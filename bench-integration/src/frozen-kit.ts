// Spectral — frozen benchmark kit integration. Authored by Claude (Anthropic), not by Kiro.
//
// Rules enforced here:
//   * SHA256SUMS.json is verified BEFORE any file is read for evaluation; any mismatch aborts.
//   * The kit is opened read-only; nothing is ever written inside it (results go elsewhere).
//   * Expected answers are never regenerated or "fixed": a disagreement is reported as a discrepancy.
//   * Circuits the engines can't handle are "unsupported", which is reported separately from "failed".
// Kits are read through an answer-key adapter for their format.

import { createHash } from "node:crypto";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { join, relative, isAbsolute } from "node:path";
import { parseNetlist } from "../../recognition/bench/netlist.ts";
import { solve } from "../../core/src/solver.ts";
import { runNetlistText } from "../../sim/src/ngspice.ts";
import type { Analysis } from "../../core/src/model.ts";

export interface KitFile { path: string; sha256: string }
export class KitIntegrityError extends Error {}

/** Accepts {"files":[{path,sha256}]} or {"<path>":"<sha256>"} (both common shapes). */
export function readChecksums(kitDir: string, name = "SHA256SUMS.json"): KitFile[] {
  const p = join(kitDir, name);
  if (!existsSync(p)) throw new KitIntegrityError(`${name} not found in ${kitDir}`);
  const raw = readFileSync(p, "utf8");
  // V6: also accept sha256sum text ("<hex>  <path>" or "<hex> *<path>")
  if (!raw.trimStart().startsWith("{") && !raw.trimStart().startsWith("[")) {
    const list = raw.split(/\r?\n/).map((l) => /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(l)).filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ path: m[2].replace(/^\.\//, ""), sha256: m[1].toLowerCase() }));
    if (!list.length) throw new KitIntegrityError(`${name} lists no files`);
    return list;
  }
  const j = JSON.parse(raw);
  const pairs = Object.entries(j);
  const list: KitFile[] = Array.isArray(j?.files)
    ? j.files.map((f: any) => ({ path: String(f.path ?? f.file), sha256: String(f.sha256 ?? f.hash).toLowerCase() }))
    : pairs.every(([, hash]) => typeof hash === "string" && /^[a-f0-9]{64}$/i.test(hash))
      ? pairs.map(([path, hash]) => ({ path, sha256: String(hash).toLowerCase() }))
      : [];
  if (!list.length) throw new KitIntegrityError(`${name} lists no files`);
  return list;
}

export function verifyKit(kitDir: string, name?: string): { ok: number; total: number; files: KitFile[] } {
  const files = readChecksums(kitDir, name);
  const root = realpathSync(kitDir);
  const bad: string[] = [];
  for (const f of files) {
    if (isAbsolute(f.path) || f.path.split(/[\\/]/).includes("..")) { bad.push(`${f.path}: path outside kit`); continue; }
    const abs = join(kitDir, f.path);
    if (!existsSync(abs)) { bad.push(`${f.path}: missing`); continue; }
    if (relative(root, realpathSync(abs)).startsWith("..")) { bad.push(`${f.path}: escapes kit`); continue; }
    const h = createHash("sha256").update(readFileSync(abs)).digest("hex");
    if (h !== f.sha256) bad.push(`${f.path}: checksum mismatch`);
  }
  if (bad.length) throw new KitIntegrityError(`Frozen kit failed verification (${bad.length}/${files.length}):\n${bad.join("\n")}`);
  return { ok: files.length, total: files.length, files };
}

/** One expected answer from the frozen key, normalised by an adapter. */
export interface ExpectedAnswer {
  id: string;
  netlist: string; // path inside the kit
  quantity: { kind: "v"; node: string } | { kind: "i"; source: string };
  analysis: Analysis;
  at?: number; // seconds, for transient answers
  expected: number;
  tolerance: number; // relative, FROM THE KIT (never invented here)
}
export type AnswerKeyAdapter = (kitDir: string) => ExpectedAnswer[];

export type Outcome = "match" | "discrepancy" | "unsupported" | "failed";
export interface AnswerResult { id: string; engine: "ngspice" | "preview"; outcome: Outcome; got?: number; expected: number; relErr?: number; detail?: string }

export async function evaluateKit(kitDir: string, adapter: AnswerKeyAdapter, opts: { ngspiceBin?: string; checksumsName?: string } = {}) {
  const integrity = verifyKit(kitDir, opts.checksumsName); // aborts on any mismatch, before evaluation
  const answers = adapter(kitDir);
  const results: AnswerResult[] = [];
  for (const a of answers) {
    const text = readFileSync(join(kitDir, a.netlist), "utf8");
    const judge = (engine: "ngspice" | "preview", got: number | undefined, detail?: string): AnswerResult => {
      if (got === undefined || !Number.isFinite(got)) return { id: a.id, engine, outcome: "failed", expected: a.expected, detail };
      const relErr = Math.abs(got - a.expected) / Math.max(Math.abs(a.expected), 1e-12);
      return { id: a.id, engine, outcome: relErr <= a.tolerance ? "match" : "discrepancy", got, expected: a.expected, relErr };
    };
    // preview solver: only what the harness-local reader supports
    const parsed = (() => { try { return parseNetlist(text); } catch (e) { return { error: (e as Error).message } as const; } })();
    if ("error" in parsed) results.push({ id: a.id, engine: "preview", outcome: "unsupported", expected: a.expected, detail: parsed.error });
    else if (parsed.unsupported.length) results.push({ id: a.id, engine: "preview", outcome: "unsupported", expected: a.expected, detail: `contains ${parsed.unsupported.join(", ")}` });
    else {
      const r = solve(parsed.circuit, a.analysis);
      if (!r.ok) results.push(judge("preview", undefined, r.error.code));
      else results.push(judge("preview", pick(r, a)));
    }
    // native ngspice: runs the netlist text as frozen (its own .control blocks are stripped by the runner)
    const vec = a.quantity.kind === "v" ? `v(${a.quantity.node.toLowerCase()})` : `i(${a.quantity.source.toLowerCase()})`;
    const n = await runNetlistText(text, [vec], { bin: opts.ngspiceBin });
    if (!n.ok) results.push({ id: a.id, engine: "ngspice", outcome: n.error.code === "NOT_INSTALLED" ? "unsupported" : "failed", expected: a.expected, detail: n.error.code });
    else {
      const col = n.columns[0];
      const got = a.at === undefined ? col[col.length - 1] : interpAt(n.scale, col, a.at);
      results.push(judge("ngspice", got));
    }
  }
  return { integrity, ...tallyAnswers(results) };
}

export function tallyAnswers(results: AnswerResult[]) {
  const tally = (e: string) => Object.fromEntries((["match", "discrepancy", "unsupported", "failed"] as Outcome[]).map((o) => [o, results.filter((r) => r.engine === e && r.outcome === o).length]));
  return { answers: results.filter(r => r.engine === "preview").length, preview: tally("preview"), ngspice: tally("ngspice"), results };
}

function pick(r: ReturnType<typeof solve>, a: ExpectedAnswer): number | undefined {
  if (!r.ok) return undefined;
  if (r.type === "op") return a.quantity.kind === "v" ? (a.quantity.node.toLowerCase() === "0" ? 0 : findCI(r.voltages, a.quantity.node)) : findCI(r.currents, a.quantity.source);
  const series = a.quantity.kind === "v" ? findCI(r.voltages, a.quantity.node) : findCI(r.currents, a.quantity.source);
  if (!series) return undefined;
  return a.at === undefined ? series[series.length - 1] : interpAt(r.time, series, a.at);
}
function findCI<T>(o: Record<string, T>, k: string): T | undefined { const key = Object.keys(o).find((x) => x.toLowerCase() === k.toLowerCase()); return key === undefined ? undefined : o[key]; }
function interpAt(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (xs[i] >= x) { const f = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1); return ys[i - 1] + f * (ys[i] - ys[i - 1]); }
  return ys[ys.length - 1];
}

/** Example adapter for a key shaped {"answers":[{id, netlist, node|source, analysis, at?, expected, tolerance}]}.
 *  Replace once the real v1.1.1 key format is known. It must READ tolerances from the key, never default them. */
export const jsonAnswerKeyAdapter = (file = "answers.json"): AnswerKeyAdapter => (kitDir) => {
  const j = JSON.parse(readFileSync(join(kitDir, file), "utf8"));
  return (j.answers as any[]).map((x) => {
    if (typeof x.tolerance !== "number") throw new KitIntegrityError(`answer ${x.id}: no tolerance in the key (refusing to invent one)`);
    return { id: String(x.id), netlist: String(x.netlist), quantity: x.node !== undefined ? { kind: "v", node: String(x.node) } : { kind: "i", source: String(x.source) }, analysis: x.analysis, at: x.at, expected: Number(x.expected), tolerance: x.tolerance };
  });
};
