// Authored by Claude (V6). One-command intake for the frozen benchmark kit ZIP.
//
//   npx tsx bench-integration/src/intake.ts <kit.zip> [--sha256 <expected>] [--out bench/frozen/v1.1.1]
//
// Order is strict and nothing is "fixed up":
//   1. SHA-256 of the ZIP must equal the expected value  → otherwise stop (nothing extracted)
//   2. ZIP entries are checked: no absolute paths, no "..", no symlinks → otherwise stop
//   3. Extract into a NEW directory (refuses to overwrite), then make every file read-only
//   4. Verify a checksum manifest, or use the pinned v1.1.1 archive and key hashes
//   5. Inventory netlists and answer keys; preview-parse every netlist
//   6. If the answer key matches a known shape, evaluate BOTH engines and report exact counts;
//      otherwise status ADAPTER_NEEDED — the key format is shown, never guessed.
// Simulation accuracy only. Photo-recognition accuracy is a different benchmark (recognition/bench).
import { createHash } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, readdirSync, statSync, chmodSync, writeFileSync, renameSync, rmSync, lstatSync } from "node:fs";
import { join, relative, dirname, basename, extname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { verifyKit, evaluateKit, readChecksums, KitIntegrityError, type AnswerKeyAdapter, type ExpectedAnswer } from "./frozen-kit.ts";
import { parseNetlist } from "../../recognition/bench/netlist.ts";
import { ANSWER_KEY_V111, ANSWER_KEY_V111_SHA256, evaluateV111 } from "./kit-v111.ts";
import { ngspiceVersion, defaultBin } from "../../sim/src/ngspice.ts";

export const KIT_V111_ZIP_SHA256 = "97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a";
const NETLIST_EXT = new Set([".cir", ".sp", ".spice", ".net", ".ckt", ".spi"]);
const MANIFEST_RE = /^(sha256sums?|checksums?|manifest)(\.(json|txt|sha256))?$/i;

export type IntakeStatus = "EVALUATED" | "ADAPTER_NEEDED";
export interface IntakeReport {
  status: IntakeStatus;
  zip: { path: string; sha256: string; expected: string };
  kitRoot: string;
  manifest: string;
  integrity: { ok: number; total: number };
  netlists: Array<{ path: string; preview: "parsed" | "unsupported" | "error"; detail?: string }>;
  answerKeys: Array<{ path: string; bytes: number; head: string }>;
  adapter?: string;
  evaluation?: Awaited<ReturnType<typeof evaluateV111>>;
  engines: { ngspice: string | null };
  note: string;
}

export function sha256File(p: string): string { return createHash("sha256").update(readFileSync(p)).digest("hex"); }

/** List entries with python's zipfile (always present here); refuse anything that could escape. */
function zipEntries(zip: string): Array<{ name: string; symlink: boolean }> {
  const py = `import json,sys,zipfile,stat
z=zipfile.ZipFile(sys.argv[1])
print(json.dumps([{"name":i.filename,"symlink":stat.S_ISLNK(i.external_attr>>16)} for i in z.infolist()]))`;
  const r = spawnSync("python3", ["-I", "-c", py, zip], { encoding: "utf8" });
  if (r.status !== 0) throw new KitIntegrityError(`Not a readable ZIP: ${r.stderr.trim().slice(0, 200)}`);
  return JSON.parse(r.stdout);
}

/**
 * Read-only integrity check for the frozen v1.1.1 archive (the Kiro frozen-kit guard runs this).
 * Checks the ZIP against its pinned SHA-256, every entry for safety, and the archived answer key
 * against its pinned SHA-256. If an extracted copy exists (default bench/frozen/v1.1.1), every
 * extracted file must equal the archive entry byte for byte. It never extracts or writes anything.
 */
export function verifyArchive(zip: string, opts: { expectedSha256?: string; extracted?: string | null } = {}) {
  const expected = (opts.expectedSha256 ?? KIT_V111_ZIP_SHA256).toLowerCase();
  if (!existsSync(zip)) throw new KitIntegrityError(`Archive not found: ${zip}`);
  const got = sha256File(zip);
  if (got !== expected) throw new KitIntegrityError(`ZIP SHA-256 mismatch: got ${got}, expected ${expected}.`);
  const entries = zipEntries(zip);
  const unsafe = entries.filter((e) => e.symlink || e.name.startsWith("/") || /^[A-Za-z]:/.test(e.name) || e.name.split(/[\\/]/).includes(".."));
  if (unsafe.length) throw new KitIntegrityError(`ZIP contains unsafe entries (${unsafe.map((u) => u.name).slice(0, 5).join(", ")}).`);
  const r = spawnSync("python3", ["-I", "-c", `import hashlib,json,sys,zipfile
z=zipfile.ZipFile(sys.argv[1])
print(json.dumps({i.filename: hashlib.sha256(z.read(i)).hexdigest() for i in z.infolist() if not i.is_dir()}))`, zip], { encoding: "utf8", maxBuffer: 16 << 20 });
  if (r.status !== 0) throw new KitIntegrityError(`Not a readable ZIP: ${r.stderr.trim().slice(0, 200)}`);
  const hashes = JSON.parse(r.stdout) as Record<string, string>;
  if (expected === KIT_V111_ZIP_SHA256 && hashes[ANSWER_KEY_V111] !== ANSWER_KEY_V111_SHA256)
    throw new KitIntegrityError("Frozen v1.1.1 answer key SHA-256 mismatch inside the archive.");
  const extracted = opts.extracted === undefined ? (existsSync("bench/frozen/v1.1.1") ? "bench/frozen/v1.1.1" : null) : opts.extracted;
  let extractedChecked = 0;
  if (extracted) {
    if (!existsSync(extracted)) throw new KitIntegrityError(`Extracted kit not found: ${extracted}`);
    const bad: string[] = [];
    for (const [name, sha] of Object.entries(hashes)) {
      const p = join(extracted, name);
      if (!existsSync(p)) bad.push(`${name}: missing`);
      else if (sha256File(p) !== sha) bad.push(`${name}: differs from the archive`);
      else extractedChecked++;
    }
    const extra = walk(extracted).filter((f) => !(f.split(/[\\/]/).join("/") in hashes));
    for (const f of extra) bad.push(`${f}: not in the archive`);
    if (bad.length) throw new KitIntegrityError(`Extracted kit ${extracted} failed verification (${bad.length}):\n${bad.join("\n")}`);
  }
  return { archive: zip, sha256: got, entries: Object.keys(hashes).length, answerKey: expected === KIT_V111_ZIP_SHA256 ? "verified" : "not applicable", extracted, extractedChecked };
}

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); const s = lstatSync(p); return s.isDirectory() ? walk(p, base) : s.isFile() ? [relative(base, p)] : []; });
}

/** Adapters for answer-key shapes we know. Each returns null when the shape doesn't fit (never guesses). */
const ADAPTERS: Array<{ name: string; try: (kitRoot: string, keyRel: string) => ExpectedAnswer[] | null }> = [
  {
    name: "json {answers:[{id, netlist, node|source, analysis, at?, expected, tolerance}]}",
    try: (root, key) => {
      if (extname(key).toLowerCase() !== ".json") return null;
      let j: any; try { j = JSON.parse(readFileSync(join(root, key), "utf8")); } catch { return null; }
      const list = Array.isArray(j?.answers) ? j.answers : null;
      if (!list?.length) return null;
      const ok = list.every((x: any) => x && x.id !== undefined && typeof x.netlist === "string" && (x.node !== undefined || x.source !== undefined) && x.analysis && typeof x.expected === "number" && typeof x.tolerance === "number");
      if (!ok) return null;
      return list.map((x: any) => ({ id: String(x.id), netlist: join(dirname(key), x.netlist).replace(/^\.\//, ""), quantity: x.node !== undefined ? { kind: "v", node: String(x.node) } : { kind: "i", source: String(x.source) }, analysis: x.analysis, at: x.at, expected: x.expected, tolerance: x.tolerance }));
    },
  },
];

export async function intake(zip: string, opts: { expectedSha256?: string; out?: string; ngspiceBin?: string } = {}): Promise<IntakeReport> {
  const expected = (opts.expectedSha256 ?? KIT_V111_ZIP_SHA256).toLowerCase();
  // 1. archive checksum — before anything is extracted
  const got = sha256File(zip);
  if (got !== expected) throw new KitIntegrityError(`ZIP SHA-256 mismatch: got ${got}, expected ${expected}. Nothing was extracted.`);
  // 2. entry safety
  const entries = zipEntries(zip);
  const bad = entries.filter((e) => e.symlink || e.name.startsWith("/") || /^[A-Za-z]:/.test(e.name) || e.name.split(/[\\/]/).includes(".."));
  if (bad.length) throw new KitIntegrityError(`ZIP contains unsafe entries (${bad.map((b) => b.name).slice(0, 5).join(", ")}). Nothing was extracted.`);
  // 3. extract into a fresh directory, then freeze
  const out = resolve(opts.out ?? "bench/frozen/v1.1.1");
  if (existsSync(out)) throw new KitIntegrityError(`${out} already exists; refusing to overwrite a frozen kit.`);
  const staging = `${out}.staging-${process.pid}`;
  mkdirSync(staging, { recursive: true });
  const ux = spawnSync("unzip", ["-q", "-n", zip, "-d", staging], { encoding: "utf8" });
  if (ux.status !== 0) { rmSync(staging, { recursive: true, force: true }); throw new KitIntegrityError(`unzip failed: ${ux.stderr.slice(0, 200)}`); }
  mkdirSync(dirname(out), { recursive: true });
  renameSync(staging, out);
  for (const f of walk(out)) chmodSync(join(out, f), 0o444);
  // 4. locate the kit's own manifest (the kit may sit in a top-level folder inside the ZIP)
  const files = walk(out);
  const manifests = files.filter((f) => MANIFEST_RE.test(basename(f)));
  if (!manifests.length) throw new KitIntegrityError(`No checksum manifest found in the kit (looked for SHA256SUMS*, checksums*, manifest*). Files: ${files.slice(0, 20).join(", ")}`);
  const isV111 = got === KIT_V111_ZIP_SHA256;
  let integrity: { ok: number; total: number } | null = null; let manifest = ""; let kitRoot = out; const errors: string[] = [];
  if (isV111) {
    // manifest.json describes the recognition protocol. The original ZIP does
    // not contain an internal checksum manifest. Its pinned SHA covers every entry.
    if (sha256File(join(out, ANSWER_KEY_V111)) !== ANSWER_KEY_V111_SHA256)
      throw new KitIntegrityError("Frozen v1.1.1 answer key SHA-256 mismatch");
    integrity = { ok: 1, total: 1 };
    manifest = ANSWER_KEY_V111;
  }
  for (const m of isV111 ? [] : manifests) {
    const root = join(out, dirname(m));
    try { readChecksums(root, basename(m)); } catch (e) { errors.push(`${m}: ${(e as Error).message}`); continue; }
    const v = verifyKit(root, basename(m)); // throws on any mismatch/missing/escape
    integrity = { ok: v.ok, total: v.total }; manifest = m; kitRoot = root; break;
  }
  if (!integrity) throw new KitIntegrityError(`No usable checksum manifest: ${errors.join("; ")}`);
  // 5. inventory
  const kitFiles = walk(kitRoot);
  const netlists = kitFiles.filter((f) => NETLIST_EXT.has(extname(f).toLowerCase())).sort().map((path) => {
    try { const p = parseNetlist(readFileSync(join(kitRoot, path), "utf8")); return p.unsupported.length ? { path, preview: "unsupported" as const, detail: p.unsupported.join(", ") } : { path, preview: "parsed" as const }; }
    catch (e) { return { path, preview: "error" as const, detail: (e as Error).message.slice(0, 160) }; }
  });
  const answerKeys = kitFiles.filter((f) => /answer|key|expected|reference|results?/i.test(basename(f)) && /\.(json|csv|ya?ml|tsv|txt|md)$/i.test(f) && !MANIFEST_RE.test(basename(f)))
    .sort().map((path) => { const buf = readFileSync(join(kitRoot, path)); return { path, bytes: buf.length, head: buf.toString("utf8", 0, Math.min(buf.length, 600)) }; });
  const ngspice = await ngspiceVersion(opts.ngspiceBin ?? defaultBin());
  // 6. evaluate only with an adapter that fits exactly
  if (isV111) {
    const evaluation = await evaluateV111(kitRoot, opts.ngspiceBin);
    return {
      status: "EVALUATED", zip: { path: zip, sha256: got, expected }, kitRoot, manifest, integrity,
      netlists, answerKeys, adapter: "Spectral v1.1.1 frozen reference measurements", evaluation, engines: { ngspice },
      note: "Simulation only, using the numerical tolerance of the kit validator (0.1% relative, 1e-9 SI floor).",
    };
  }
  for (const k of answerKeys) for (const a of ADAPTERS) {
    const answers = a.try(kitRoot, k.path);
    if (!answers) continue;
    const adapter: AnswerKeyAdapter = () => answers;
    const evaluation = await evaluateKit(kitRoot, adapter, { ngspiceBin: opts.ngspiceBin, checksumsName: basename(manifest) });
    return { status: "EVALUATED", zip: { path: zip, sha256: got, expected }, kitRoot, manifest, integrity, netlists, answerKeys, adapter: `${a.name} ← ${k.path}`, evaluation, engines: { ngspice }, note: "Simulation benchmark only; says nothing about photo recognition." };
  }
  return { status: "ADAPTER_NEEDED", zip: { path: zip, sha256: got, expected }, kitRoot, manifest, integrity, netlists, answerKeys, engines: { ngspice },
    note: "Kit verified and frozen. The answer-key format matches no known adapter, so NOTHING was evaluated. Write an adapter for the format shown in answerKeys[].head (tolerances must come from the key), then rerun evaluation." };
}

export function reportMarkdown(r: IntakeReport): string {
  const L: string[] = [];
  L.push(`# Frozen kit intake — ${r.status}`, "", `*Generated by bench-integration/src/intake.ts. ${r.note}*`, "");
  L.push(`- ZIP SHA-256: \`${r.zip.sha256}\` (expected \`${r.zip.expected}\`) — **match**`);
  if (r.zip.sha256 === KIT_V111_ZIP_SHA256) {
    L.push(`- Answer-key SHA-256 (\`${r.manifest}\`): **verified**`);
  } else {
    L.push(`- Internal checksums (${r.manifest}): **${r.integrity.ok}/${r.integrity.total} verified**`);
  }
  L.push(`- Netlists: ${r.netlists.length} (preview parser: ${r.netlists.filter((n) => n.preview === "parsed").length} parsed, ${r.netlists.filter((n) => n.preview === "unsupported").length} unsupported, ${r.netlists.filter((n) => n.preview === "error").length} errors)`);
  L.push(`- Answer-key candidates: ${r.answerKeys.map((k) => `\`${k.path}\``).join(", ") || "none found"}`);
  L.push(`- Native engine: ${r.engines.ngspice ?? "not installed"}`, "");
  if (r.evaluation) {
    const e = r.evaluation;
    L.push(`## Results (${e.answers} answers, adapter: ${r.adapter})`, "", "| Engine | match | discrepancy | unsupported | failed |", "|---|---|---|---|---|");
    for (const eng of ["ngspice", "preview"] as const) { const t = e[eng] as Record<string, number>; L.push(`| ${eng} | ${t.match} | ${t.discrepancy} | ${t.unsupported} | ${t.failed} |`); }
    L.push("", "## Every non-match", "", "| id | engine | outcome | got | expected | rel. error | detail |", "|---|---|---|---|---|---|---|");
    for (const x of e.results.filter((x) => x.outcome !== "match")) L.push(`| ${x.id} | ${x.engine} | ${x.outcome} | ${x.got ?? "—"} | ${x.expected} | ${x.relErr === undefined ? "—" : x.relErr.toExponential(2)} | ${x.detail ?? ""} |`);
  } else {
    L.push("## Not evaluated", "", "The answer key's format isn't recognised. First bytes of each candidate:", "");
    for (const k of r.answerKeys) L.push(`### ${k.path} (${k.bytes} bytes)`, "```", k.head, "```", "");
  }
  L.push("", "## Netlists", "", "| file | preview parser |", "|---|---|", ...r.netlists.map((n) => `| ${n.path} | ${n.preview}${n.detail ? ` (${n.detail})` : ""} |`));
  return L.join("\n") + "\n";
}

// CLI
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2);
  const zip = args.find((a) => !a.startsWith("--"));
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  if (!zip) { console.error("usage: intake.ts <kit.zip> [--sha256 <hex>] [--out <dir>] [--results bench/results]\n       intake.ts <kit.zip> --verify [--extracted <dir>]   (read-only check; extracts and writes nothing)"); process.exit(2); }
  if (args.includes("--verify")) {
    try {
      const v = verifyArchive(zip, { expectedSha256: opt("--sha256"), extracted: opt("--extracted") });
      console.log(`VERIFIED ${v.archive}: SHA-256 ${v.sha256} matches the pin; ${v.entries} entries; answer key ${v.answerKey}; ${v.extracted ? `extracted copy ${v.extracted}: ${v.extractedChecked}/${v.entries} files identical` : "no extracted copy present"}.`);
      process.exit(0);
    } catch (e) {
      console.error(`FROZEN KIT CHECK FAILED: ${(e as Error).message}`); process.exit(1);
    }
  }
  try {
    const r = await intake(zip, { expectedSha256: opt("--sha256"), out: opt("--out") });
    const dir = opt("--results") ?? "bench/results"; mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10);
    writeFileSync(join(dir, `kit-intake-${stamp}.json`), JSON.stringify(r, null, 2));
    writeFileSync(join(dir, `kit-intake-${stamp}.md`), reportMarkdown(r));
    console.log(reportMarkdown(r));
    if (!r.evaluation) process.exit(3);
    if (r.zip.sha256 === KIT_V111_ZIP_SHA256 && (
      r.evaluation.answers !== 42 || r.evaluation.ngspice.match !== r.evaluation.answers ||
      r.evaluation.preview.match !== r.evaluation.answers
    )) process.exit(4);
  } catch (e) {
    console.error(`STOPPED: ${(e as Error).message}`); process.exit(1);
  }
}
