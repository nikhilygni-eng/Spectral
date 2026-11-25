// Authored by Claude. Benchmark harness tests. The temp "photos" below are arbitrary bytes used to
// test MANIFEST HANDLING ONLY (the provider is a mock that ignores them). They are not images and
// not benchmark data; the harness itself refuses anything not declared as a real photograph.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { parseNetlist } from "../bench/netlist.ts";
import { componentScores, scoreImage, tapsOracle, valueAccuracy, percentile } from "../bench/metrics.ts";
import { loadManifest, runBenchmark, ManifestError, renderMarkdown } from "../bench/run.ts";
import { toCandidate } from "../src/adapter.ts";
import { fixtureProvider, RC_FIXTURE } from "../src/mock.ts";

const REF_CIR = `* RC low-pass reference\nV1 in 0 PULSE(0 5 0.5m 1u 1u 3m 0)\nR1 in out 1k\nC1 out 0 1u\nR2 out 0 4.7k\n.tran 5u 6m\n.end\n`;
const ref = () => parseNetlist(REF_CIR).circuit;
const cand = (mut?: (r: typeof RC_FIXTURE) => void) => { const r = structuredClone(RC_FIXTURE); mut?.(r); return toCandidate(r); };

test("netlist reader: R/C/L/V/I, PULSE/SIN/DC, continuations, comments, unsupported lines reported", () => {
  const { circuit, unsupported } = parseNetlist(`* t\nV1 a 0 DC 5 ; comment\nI1 0 b 2m\nR1 a b 1k\n+ \nC1 b gnd 10u\nL1 b c 1m\nV2 c 0 SIN(0 1 1k)\nD1 c 0 dmod\nQ1 a b c npn\n.model dmod D\n.op\n.end\nR9 x y 1\n`);
  assert.deepEqual(circuit.components.map((c) => c.id), ["V1", "I1", "R1", "C1", "L1", "V2"]);
  assert.deepEqual(unsupported, ["D1", "Q1"]);
  assert.deepEqual(circuit.components.find((c) => c.id === "C1")!.nodes, ["b", "0"]);
  assert.deepEqual(circuit.components.find((c) => c.id === "V2")!.wave, { type: "sin", vo: 0, va: 1, freq: 1000, td: 0 });
  assert.deepEqual(parseNetlist(REF_CIR).circuit.components[0].wave, { type: "pulse", v1: 0, v2: 5, td: 5e-4, tr: 1e-6, tf: 1e-6, pw: 3e-3, per: 0 });
});

test("component scores count fabricated parts as false positives and missed parts as false negatives", () => {
  const extra = { ...ref(), components: [...ref().components, { id: "R9", kind: "R" as const, nodes: ["out", "0"] as [string, string], value: 1 }] };
  assert.deepEqual(componentScores(extra, ref()), { tp: 4, fp: 1, fn: 0, precision: 0.8, recall: 1, f1: 2 * 0.8 / 1.8 });
  const missing = { ...ref(), components: ref().components.slice(0, 3) };
  const s = componentScores(missing, ref());
  assert.equal(s.fn, 1); assert.equal(s.fp, 0);
});

test("value accuracy uses the matcher's mapping when topology matches", () => {
  const c = cand(); // R2 read as 4.7 ohm
  const v = valueAccuracy(c.circuit, ref(), 0.05);
  assert.deepEqual([v.correct, v.total, v.approximate], [3, 4, false]);
});

test("taps oracle: the RC fixture (2 flags, right answers among the alternatives) succeeds in 2 taps", () => {
  const t = tapsOracle(cand(), ref(), 0.05);
  assert.equal(t.reachable, true);
  assert.equal(t.needed, 2);
  assert.equal(t.successWithin(2), true);
  assert.equal(t.successWithin(1), false);
});

test("taps oracle: a wrong value that is NOT flagged can't be fixed by taps", () => {
  const t = tapsOracle(cand((r) => { r.parts[1].value = { text: "2.2k", confidence: 0.99 }; }), ref(), 0.05);
  assert.equal(t.reachable, false);
  assert.equal(t.successWithin(2), false);
});

test("taps oracle: three flags exceed the 2-tap budget even if all are fixable", () => {
  const t = tapsOracle(cand((r) => { r.parts[1].confidence = 0.5; r.parts[1].alternatives = [{ valueText: "1k", confidence: 0.5 }]; }), ref(), 0.05);
  assert.equal(t.needed, 3);
  assert.equal(t.successWithin(2), false);
});

test("taps oracle: an ambiguous junction costs a tap and resolves correctly", () => {
  const c = cand((r) => {
    r.nets[1].terminals = r.nets[1].terminals.filter((x) => x !== "R2.1");
    r.nets.push({ id: "out2", terminals: ["R2.1"], confidence: 0.9 });
    r.junctions = [{ nets: ["out", "out2"], kind: "crossing", confidence: 0.5 }];
    r.parts[2].confidence = 0.99; delete r.parts[2].alternatives; // C1 no longer flagged
  });
  const t = tapsOracle(c, ref(), 0.05);
  assert.equal(t.reachable, true);
  assert.equal(t.needed, 2, t.note); // R2 value + junction
});

test("taps oracle: recognition doubts cost one acknowledgement tap; unsupported parts fail", () => {
  const c = cand(); c.doubts = ["two reads disagree"];
  assert.equal(tapsOracle(c, ref(), 0.05).needed, 3);
  const u = cand(); u.unsupported = [{ id: "D1", kind: "diode" }];
  assert.equal(tapsOracle(u, ref(), 0.05).reachable, false);
});

test("scoreImage: exact-with-no-taps only when nothing is flagged and everything matches", () => {
  const perfect = cand((r) => { r.parts[2].confidence = 0.99; delete r.parts[2].alternatives; r.parts[3].value = { text: "4.7k", confidence: 0.99 }; delete r.parts[3].alternatives; });
  const m = scoreImage(perfect, ref(), 0.05);
  assert.equal(m.exactNoTaps, true);
  assert.equal(m.taps.needed, 0);
  assert.equal(scoreImage(cand(), ref(), 0.05).exactNoTaps, false);
});

test("percentile", () => { assert.equal(percentile([5, 1, 3, 2, 4], 0.5), 3); assert.equal(percentile([1, 2, 3, 4, 100], 0.95), 100); });

// ---------------- manifest guards and runner ----------------
const sha = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
function makeKit(n: number, over: (i: number) => Record<string, unknown> = () => ({})) {
  const dir = mkdtempSync(join(tmpdir(), "bench-kit-"));
  mkdirSync(join(dir, "photos")); mkdirSync(join(dir, "references"));
  const entries = Array.from({ length: n }, (_, i) => {
    const photo = `photos/p${i}.jpg`, refp = `references/p${i}.cir`;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, i]); // placeholder bytes, see header comment
    writeFileSync(join(dir, photo), bytes); writeFileSync(join(dir, refp), REF_CIR);
    return { id: `p${i}`, photo, photoSha256: sha(bytes), reference: refp, referenceSha256: sha(REF_CIR), source: "real-photo", synthetic: false, capture: { device: "test", date: "2026-11-25" }, ...over(i) };
  });
  const path = join(dir, "manifest.json");
  writeFileSync(path, JSON.stringify({ benchmark: "spectral-recognition-30", version: "test", tolerance: 0.05, entries }));
  return { dir, path };
}

test("manifest guard: refuses synthetic or undeclared entries", () => {
  const k = makeKit(30, (i) => (i === 7 ? { synthetic: true, source: "rendered" } : {}));
  assert.throws(() => loadManifest(k.path), (e: ManifestError) => /p7.*only real photographs/.test(e.message));
  const k2 = makeKit(30, (i) => (i === 3 ? { capture: {} } : {}));
  assert.throws(() => loadManifest(k2.path), /capture\.device/);
});

test("manifest guard: refuses changed files (checksums) and paths outside the kit", () => {
  const k = makeKit(30);
  writeFileSync(join(k.dir, "references/p4.cir"), REF_CIR.replace("4.7k", "47k"));
  assert.throws(() => loadManifest(k.path), /p4.*reference SHA-256 mismatch/);
  const k2 = makeKit(30, (i) => (i === 0 ? { photo: "../../etc/passwd" } : {}));
  assert.throws(() => loadManifest(k2.path), /relative path inside the benchmark folder/);
});

test("manifest guard: needs exactly 30 unless --allow-partial (then labelled PARTIAL)", () => {
  const k = makeKit(3);
  assert.throws(() => loadManifest(k.path), /exactly 30 photos/);
  assert.equal(loadManifest(k.path, { allowPartial: true }).partial, true);
});

test("runner: end to end with a MOCK provider; partial runs can never 'meet' the target", async () => {
  const k = makeKit(3);
  const r = await runBenchmark({ manifestPath: k.path, provider: fixtureProvider(RC_FIXTURE), allowPartial: true });
  assert.match(r.summary.label, /PARTIAL/);
  assert.equal(r.summary.within2Taps, 1);
  assert.equal(r.summary.target.met, false, "partial runs never count as meeting the target");
  const md = renderMarkdown(r, { model: "mock" });
  assert.match(md, /PARTIAL TRIAL RUN/);
});

test("runner: failures count as misses (denominator is all images) and 30/30 with a mock can 'meet' only as plumbing", async () => {
  const k = makeKit(30);
  let n = 0;
  const flaky = { id: "mock-flaky", async recognize() { n++; if (n % 3 === 0) throw new Error("upstream 500"); return structuredClone(RC_FIXTURE); } };
  const r = await runBenchmark({ manifestPath: k.path, provider: flaky, sleep: async () => {} });
  assert.equal(r.summary.failed, 10);
  assert.equal(r.summary.within2Taps, 20 / 30);
  assert.equal(r.summary.target.met, false); // 66.7 % < 70 %
});
