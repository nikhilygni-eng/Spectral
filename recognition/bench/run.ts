// Spectral recognition benchmark runner. Authored by Claude (Anthropic), not by Kiro.
//
//   npx tsx recognition/bench/run.ts --manifest bench/photos/manifest.json \
//        --endpoint http://localhost:8787/api/recognize --out bench/results/run-YYYYMMDD
//
// Guarantees:
//  * REAL PHOTOS ONLY: every entry must declare "source": "real-photo" and "synthetic": false,
//    and carry the capture fields. Any synthetic/rendered entry makes the run refuse to start.
//  * FROZEN INPUTS: every photo and reference is SHA-256 checked against the manifest first.
//  * EXACTLY 30 entries, unless --allow-partial, in which case the report is stamped PARTIAL and
//    may not be quoted as the benchmark result.
//  * The 70 %-within-2-taps target is evaluated exactly as defined in metrics.ts.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { parseNetlist } from "./netlist.ts";
import { scoreImage, percentile, type ImageMetrics } from "./metrics.ts";
import { recognizeCircuit, type RecognitionProvider } from "../src/adapter.ts";
import { httpProvider } from "../src/http-provider.ts";
import type { Circuit } from "../../core/src/model.ts";

export const REQUIRED_COUNT = 30;
export const TARGET = { rate: 0.7, taps: 2 };

export interface ManifestEntry {
  id: string;
  photo: string; // path relative to the manifest
  photoSha256: string;
  reference: string; // SPICE netlist (.cir) or core Circuit JSON (.json), relative path
  referenceSha256: string;
  source: "real-photo";
  synthetic: false;
  capture: { device: string; date: string; conditions?: string };
}
export interface Manifest { benchmark: string; version: string; tolerance: number; entries: ManifestEntry[] }

export class ManifestError extends Error {}

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export function loadManifest(path: string, opts: { allowPartial?: boolean } = {}): { manifest: Manifest; base: string; partial: boolean } {
  const base = dirname(resolve(path));
  const m = JSON.parse(readFileSync(path, "utf8")) as Manifest;
  const problems: string[] = [];
  if (!Array.isArray(m.entries)) throw new ManifestError("manifest.entries must be an array");
  if (!(m.tolerance > 0 && m.tolerance < 1)) problems.push("tolerance must be a relative value in (0, 1), e.g. 0.05");
  const ids = new Set<string>();
  for (const [i, e] of m.entries.entries()) {
    const at = `entries[${i}] (${e.id ?? "?"})`;
    if (!e.id || ids.has(e.id)) problems.push(`${at}: missing or duplicate id`); ids.add(e.id);
    if (e.source !== "real-photo" || e.synthetic !== false) problems.push(`${at}: only real photographs are allowed (source "real-photo", synthetic false). Synthetic or rendered images can't stand in for the frozen benchmark.`);
    if (!e.capture?.device || !e.capture?.date) problems.push(`${at}: capture.device and capture.date are required`);
    for (const [k, h] of [["photo", "photoSha256"], ["reference", "referenceSha256"]] as const) {
      const rel = e[k];
      if (!rel || isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) { problems.push(`${at}: ${k} must be a relative path inside the benchmark folder`); continue; }
      const abs = join(base, rel);
      if (!existsSync(abs)) { problems.push(`${at}: ${k} not found: ${rel}`); continue; }
      const real = realpathSync(abs);
      if (relative(realpathSync(base), real).startsWith("..")) { problems.push(`${at}: ${k} escapes the benchmark folder`); continue; }
      if (sha(readFileSync(real)) !== String(e[h]).toLowerCase()) problems.push(`${at}: ${k} SHA-256 mismatch (file changed since the manifest was frozen)`);
    }
  }
  const partial = m.entries.length !== REQUIRED_COUNT;
  if (partial && !opts.allowPartial) problems.push(`the benchmark needs exactly ${REQUIRED_COUNT} photos; this manifest has ${m.entries.length}. Use --allow-partial for a clearly labelled trial run.`);
  if (problems.length) throw new ManifestError(problems.join("\n"));
  return { manifest: m, base, partial };
}

function loadReference(path: string): { circuit: Circuit; unsupported: string[] } {
  const text = readFileSync(path, "utf8");
  if (path.endsWith(".json")) return { circuit: JSON.parse(text) as Circuit, unsupported: [] };
  return parseNetlist(text);
}

export interface ImageResult { id: string; ok: boolean; error?: string; latencyMs: number; attempts: number; metrics?: Omit<ImageMetrics, "taps"> & { taps: { needed: number | null; reachable: boolean; note: string; within2: boolean } } }

export async function runBenchmark(args: { manifestPath: string; provider: RecognitionProvider; allowPartial?: boolean; timeoutMs?: number; mime?: (p: string) => string; sleep?: (ms: number) => Promise<void> }) {
  const { manifest, base, partial } = loadManifest(args.manifestPath, { allowPartial: args.allowPartial });
  const sleep = args.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const results: ImageResult[] = [];
  for (const e of manifest.entries) {
    const bytes = new Uint8Array(readFileSync(join(base, e.photo)));
    const ref = loadReference(join(base, e.reference));
    const mime = (args.mime ?? guessMime)(e.photo);
    let attempts = 0, out;
    const t0 = performance.now();
    for (;;) {
      attempts++;
      out = await recognizeCircuit(args.provider, { bytes, mime }, { timeoutMs: args.timeoutMs ?? 120_000 });
      // respect rate limits/busy: retry up to 3 times with the server's advice
      const wait = !out.ok && /wait (\d+) s|busy/i.exec(out.error.message);
      if (wait && attempts < 4) { await sleep(1000 * (Number(wait[1]) || 5)); continue; }
      break;
    }
    const latencyMs = out.durationMs ?? performance.now() - t0;
    if (!out.ok) { results.push({ id: e.id, ok: false, error: `${out.error.code}: ${out.error.message}`, latencyMs, attempts }); continue; }
    const m = scoreImage(out.candidate, ref.circuit, manifest.tolerance, ref.unsupported);
    results.push({ id: e.id, ok: true, latencyMs, attempts, metrics: { ...m, taps: { needed: m.taps.needed, reachable: m.taps.reachable, note: m.taps.note, within2: m.taps.successWithin(TARGET.taps) } } });
  }
  return summarise(manifest, results, partial);
}

export function summarise(manifest: Manifest, results: ImageResult[], partial: boolean) {
  const n = manifest.entries.length;
  const ok = results.filter((r) => r.ok);
  const sum = (f: (r: ImageResult) => number) => ok.reduce((a, r) => a + f(r), 0);
  const tp = sum((r) => r.metrics!.components.tp), fp = sum((r) => r.metrics!.components.fp), fn = sum((r) => r.metrics!.components.fn);
  const within2 = results.filter((r) => r.ok && r.metrics!.taps.within2).length;
  const lat = results.map((r) => r.latencyMs);
  const summary = {
    label: partial ? "PARTIAL TRIAL RUN — NOT THE BENCHMARK RESULT" : `${manifest.benchmark} v${manifest.version}`,
    images: n, recognised: ok.length, failed: n - ok.length,
    componentPrecision: tp + fp ? tp / (tp + fp) : null, componentRecall: tp + fn ? tp / (tp + fn) : null,
    valueAccuracy: sum((r) => r.metrics!.values.total) ? sum((r) => r.metrics!.values.correct) / sum((r) => r.metrics!.values.total) : null,
    topologyAccuracy: ok.length ? ok.filter((r) => r.metrics!.topologyCorrect).length / n : 0,
    exactNoTaps: results.filter((r) => r.ok && r.metrics!.exactNoTaps).length / n,
    within2Taps: within2 / n, // failures count as misses: denominator is ALL images
    target: { rate: TARGET.rate, taps: TARGET.taps, met: !partial && within2 / n >= TARGET.rate },
    latencyMs: { p50: percentile(lat, 0.5), p95: percentile(lat, 0.95), max: Math.max(...lat) },
  };
  return { summary, results };
}

function guessMime(p: string) { return /\.png$/i.test(p) ? "image/png" : /\.webp$/i.test(p) ? "image/webp" : /\.hei[cf]$/i.test(p) ? "image/heic" : "image/jpeg"; }

export function renderMarkdown(r: ReturnType<typeof summarise>, provenance: Record<string, unknown>): string {
  const s = r.summary, pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1)}%`);
  return [
    `# Recognition benchmark report`, ``, `**${s.label}**`, ``,
    `Provenance: ${Object.entries(provenance).map(([k, v]) => `${k}=${v}`).join(", ")}`, ``,
    `| Metric | Value |`, `|---|---|`,
    `| Images | ${s.images} (${s.recognised} recognised, ${s.failed} failed) |`,
    `| **Correct within ${s.target.taps} taps** | **${pct(s.within2Taps)}** (target ${pct(s.target.rate)}: ${s.target.met ? "MET" : "NOT MET"}) |`,
    `| Exact with no taps | ${pct(s.exactNoTaps)} |`,
    `| Topology correct | ${pct(s.topologyAccuracy)} |`,
    `| Component precision / recall | ${pct(s.componentPrecision)} / ${pct(s.componentRecall)} |`,
    `| Value accuracy | ${pct(s.valueAccuracy)} |`,
    `| Latency p50 / p95 / max | ${Math.round(s.latencyMs.p50)} / ${Math.round(s.latencyMs.p95)} / ${Math.round(s.latencyMs.max)} ms |`,
    ``, `| Image | Result | Taps | Topology | Values | Latency |`, `|---|---|---|---|---|---|`,
    ...r.results.map((x) => `| ${x.id} | ${x.ok ? (x.metrics!.taps.within2 ? "✓ within 2" : "✗") : "error"} | ${x.ok ? x.metrics!.taps.note : x.error} | ${x.ok ? (x.metrics!.topologyCorrect ? "ok" : "wrong") : "—"} | ${x.ok ? `${x.metrics!.values.correct}/${x.metrics!.values.total}${x.metrics!.values.approximate ? " ≈" : ""}` : "—"} | ${Math.round(x.latencyMs)} ms |`),
    ``, `Failures count as misses: every rate uses all ${s.images} images as the denominator.`,
  ].join("\n");
}

// ---------------------------------------------------------------- CLI
if (process.argv[1]?.endsWith("run.ts")) {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const manifestPath = get("--manifest"), endpoint = get("--endpoint") ?? "http://localhost:8787/api/recognize", outDir = get("--out");
  if (!manifestPath || !outDir) { console.error("usage: run.ts --manifest <manifest.json> --out <dir> [--endpoint url] [--allow-partial] [--passcode-env VAR] --confirm-spend"); process.exit(2); }
  const allowPartial = a.includes("--allow-partial");
  const passcodeVar = get("--passcode-env");
  (async () => {
    // V8: refuse before any network call if the manifest isn't valid (counts, real-photo attestation, checksums)
    const { manifest } = loadManifest(manifestPath, { allowPartial });
    let health: any = {};
    const base = endpoint.replace(/\/api\/recognize$/, "");
    try { health = await (await fetch(`${base}/api/health`)).json(); } catch { /* reported below */ }
    if (!health.configured) { console.error(`Recognition server at ${endpoint} is not reachable or has no vision key. Live benchmark is blocked.`); process.exit(3); }
    const calls = manifest.entries.length * (health.reads ?? 1);
    console.error(`This run makes ${calls} paid vision call(s) (${manifest.entries.length} photos × ${health.reads ?? 1} read(s)) with model ${health.model}.`);
    if (!a.includes("--confirm-spend")) { console.error("Nothing was sent. Re-run with --confirm-spend once the owner has approved the cost."); process.exit(4); }
    const headers: Record<string, string> = {};
    if (health.authRequired) {
      const pass = passcodeVar ? process.env[passcodeVar] : undefined;
      if (!pass) { console.error("This server needs the access passcode: pass --passcode-env <ENV_VAR_NAME> (the passcode itself never goes on the command line)."); process.exit(5); }
      const lr = await fetch(`${base}/api/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passcode: pass, wantToken: true }) });
      const lj: any = await lr.json().catch(() => ({}));
      if (!lr.ok || !lj.token) { console.error(`Sign-in failed (${lr.status}).`); process.exit(5); }
      headers.authorization = `Bearer ${lj.token}`;
    }
    const r = await runBenchmark({ manifestPath, provider: httpProvider(endpoint, "spectral-server", { headers }), allowPartial });
    mkdirSync(outDir, { recursive: true });
    const provenance = { date: new Date().toISOString(), endpoint, model: health.model, reads: health.reads, manifestSha256: sha(readFileSync(manifestPath)) };
    writeFileSync(join(outDir, "report.json"), JSON.stringify({ provenance, ...r }, null, 2));
    writeFileSync(join(outDir, "report.md"), renderMarkdown(r, provenance));
    console.log(renderMarkdown(r, provenance).split("\n").slice(0, 14).join("\n"));
  })().catch((e) => { console.error(e instanceof ManifestError ? `Manifest refused:\n${e.message}` : e); process.exit(1); });
}
