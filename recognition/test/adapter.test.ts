// Authored by Claude. Recognition adapter tests with MOCK providers only (no real recognition exists here).
import { test } from "node:test";
import assert from "node:assert/strict";
import { recognizeCircuit, sanitize, toCandidate, type Stage } from "../src/adapter.ts";
import { validateRecognition, SCHEMA_ID } from "../src/schema.ts";
import { RC_FIXTURE, failingProvider, fixtureProvider, hangingProvider, rawProvider } from "../src/mock.ts";
import { matchCircuits, solve, validate, gradeAnswer } from "../../core/src/index.ts";

const img = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), mime: "image/jpeg" };
const clone = <T>(x: T): T => structuredClone(x);

test("fixture: validates, converts, flags low-confidence readings, reports stages in order", async () => {
  const stages: Stage[] = [];
  const out = await recognizeCircuit(fixtureProvider(RC_FIXTURE), img, { onStage: (s) => stages.push(s) });
  assert.ok(out.ok, JSON.stringify(!out.ok && out.error));
  if (!out.ok) return;
  assert.deepEqual(stages, ["checking-image", "waiting-for-provider", "checking-result", "building-circuit"]);
  const { circuit, readings, unsupported, ambiguousJunctions } = out.candidate;
  assert.equal(circuit.components.length, 4);
  assert.deepEqual(readings.filter((r) => r.flagged).map((r) => r.id).sort(), ["C1", "R2"]);
  assert.deepEqual(unsupported, []);
  assert.deepEqual(ambiguousJunctions, []);
  assert.deepEqual(validate(circuit).filter((i) => i.severity === "error"), []);
  const r2 = readings.find((r) => r.id === "R2")!;
  assert.deepEqual(r2.alternatives.map((a) => a.patch.value), [4700, 47000, 4.7]);
});

test("fixture converts to the same circuit as the hand-built sample (proven by the matcher)", async () => {
  const out = await recognizeCircuit(fixtureProvider(RC_FIXTURE), img);
  assert.ok(out.ok);
  if (!out.ok) return;
  const fixed = { ...out.candidate.circuit, components: out.candidate.circuit.components.map((c) => (c.id === "R2" ? { ...c, value: 4700 } : c)) };
  const ref = { title: "ref", components: [
    { id: "V1", kind: "V" as const, nodes: ["a", "0"] as [string, string], wave: { type: "pulse" as const, v1: 0, v2: 5, td: 0.5e-3, tr: 1e-6, tf: 1e-6, pw: 3e-3, per: 0 } },
    { id: "R1", kind: "R" as const, nodes: ["a", "b"] as [string, string], value: 1e3 },
    { id: "C1", kind: "C" as const, nodes: ["b", "0"] as [string, string], value: 1e-6 },
    { id: "R2", kind: "R" as const, nodes: ["b", "0"] as [string, string], value: 4.7e3 },
  ] };
  assert.equal(matchCircuits(fixed, ref).status, "match");
});

test("input checks: empty, too large, wrong type, pre-cancelled", async () => {
  const p = fixtureProvider(RC_FIXTURE);
  const code = async (o: Promise<{ ok: boolean; error?: { code: string } }>) => ((await o) as { error: { code: string } }).error.code;
  assert.equal(await code(recognizeCircuit(p, { bytes: new Uint8Array(), mime: "image/png" })), "INPUT_INVALID");
  assert.equal(await code(recognizeCircuit(p, { bytes: new Uint8Array(100), mime: "image/png" }, { maxBytes: 50 })), "INPUT_INVALID");
  assert.equal(await code(recognizeCircuit(p, { bytes: new Uint8Array(10), mime: "application/pdf" })), "INPUT_INVALID");
  const ac = new AbortController(); ac.abort();
  assert.equal(await code(recognizeCircuit(p, img, { signal: ac.signal })), "CANCELLED");
});

test("timeout: a hanging provider is stopped and reported as retryable TIMEOUT", async () => {
  const t0 = Date.now();
  const out = await recognizeCircuit(hangingProvider(true), img, { timeoutMs: 80 });
  assert.equal(out.ok, false);
  if (!out.ok) { assert.equal(out.error.code, "TIMEOUT"); assert.equal(out.error.retryable, true); }
  assert.ok(Date.now() - t0 < 1000);
});

test("timeout also works when the provider ignores the abort signal", async () => {
  const out = await recognizeCircuit(hangingProvider(false), img, { timeoutMs: 60 });
  assert.ok(!out.ok && out.error.code === "TIMEOUT");
});

test("user cancellation mid-flight returns CANCELLED and the late result is discarded", async () => {
  const ac = new AbortController();
  const p = recognizeCircuit(fixtureProvider(RC_FIXTURE, 200), img, { signal: ac.signal });
  setTimeout(() => ac.abort(), 20);
  const out = await p;
  assert.ok(!out.ok && out.error.code === "CANCELLED");
});

test("provider exceptions become PROVIDER_ERROR with sanitised text", async () => {
  const out = await recognizeCircuit(failingProvider("GPU exploded\u0000\u001b[31m" + "x".repeat(1000)), img);
  assert.ok(!out.ok && out.error.code === "PROVIDER_ERROR");
  if (!out.ok) { assert.ok(!/[\u0000-\u001f]/.test(out.error.message)); assert.ok(out.error.message.length < 400); }
  assert.equal(sanitize("a\nb"), "a b");
});

test("malformed outputs are SCHEMA_INVALID with JSON paths, never a circuit", async () => {
  const cases: unknown[] = [
    "not json at all",
    null,
    { schema: "other/9", image: { width: 10, height: 10 }, parts: [], nets: [] },
    { ...clone(RC_FIXTURE), parts: [{ ...clone(RC_FIXTURE.parts[1]), confidence: 1.7 }] },
    { ...clone(RC_FIXTURE), parts: [...clone(RC_FIXTURE.parts), clone(RC_FIXTURE.parts[1])] }, // duplicate id
    { ...clone(RC_FIXTURE), nets: [...clone(RC_FIXTURE.nets), { id: "x", terminals: ["Z9.1"], confidence: 1 }] }, // unknown terminal
    { ...clone(RC_FIXTURE), nets: [...clone(RC_FIXTURE.nets), { id: "x", terminals: ["R1.1"], confidence: 1 }] }, // terminal in 2 nets
    { ...clone(RC_FIXTURE), parts: [{ ...clone(RC_FIXTURE.parts[1]), bbox: [1500, 0, 400, 10] }] }, // outside image
    { ...clone(RC_FIXTURE), parts: [{ ...clone(RC_FIXTURE.parts[1]), kind: "flux-capacitor" }] },
    { ...clone(RC_FIXTURE), parts: [{ ...clone(RC_FIXTURE.parts[1]), terminals: ["a", "b", "c"] }] },
    { ...clone(RC_FIXTURE), ground: { net: "nope", confidence: 1 } },
    { ...clone(RC_FIXTURE), parts: Array.from({ length: 301 }, (_, i) => ({ ...clone(RC_FIXTURE.parts[1]), id: `R${i}`, terminals: [`R${i}.1`, `R${i}.2`] })) },
  ];
  for (const [i, raw] of cases.entries()) {
    const out = await recognizeCircuit(rawProvider(raw), img);
    assert.ok(!out.ok && out.error.code === "SCHEMA_INVALID", `case ${i}: ${JSON.stringify(out.ok ? "ok" : out.error)}`);
    if (!out.ok) assert.ok(out.error.issues!.every((x) => x.path.startsWith("$")), `case ${i}`);
  }
});

test("empty result is EMPTY_RESULT (retryable), not an empty circuit", async () => {
  const out = await recognizeCircuit(rawProvider({ schema: SCHEMA_ID, image: { width: 10, height: 10 }, parts: [], nets: [] }), img);
  assert.ok(!out.ok && out.error.code === "EMPTY_RESULT" && out.error.retryable);
});

test("unsupported parts are excluded from the circuit and listed (so grading is withheld)", () => {
  const r = clone(RC_FIXTURE);
  r.parts.push({ id: "D1", kind: "diode", terminals: ["D1.a", "D1.k"], bbox: [700, 500, 80, 40], confidence: 0.9 });
  r.nets[1].terminals.push("D1.a"); r.nets[2].terminals.push("D1.k");
  assert.ok(validateRecognition(r).ok);
  const c = toCandidate(r);
  assert.deepEqual(c.unsupported, [{ id: "D1", kind: "diode" }]);
  assert.ok(!c.circuit.components.some((k) => k.id === "D1"));
  const v = gradeAnswer({ circuit: c.circuit, analysis: { type: "op" }, measure: { kind: "op-voltage", node: "out" }, unit: "V", answer: "1", unsupported: c.unsupported });
  assert.equal(v.kind, "withheld");
});

test("uncertain crossings become ambiguous junctions; confident junctions merge nets", () => {
  const r = clone(RC_FIXTURE);
  r.nets.push({ id: "out2", terminals: [], confidence: 0.9 });
  r.nets[1].terminals = r.nets[1].terminals.filter((t) => t !== "R2.1");
  r.nets[3].terminals = ["R2.1"];
  r.junctions = [{ nets: ["out", "out2"], kind: "crossing", confidence: 0.55 }];
  const amb = toCandidate(r);
  assert.deepEqual(amb.ambiguousJunctions, [["out", "out2"]]);
  r.junctions = [{ nets: ["out", "out2"], kind: "junction", confidence: 0.97 }];
  const joined = toCandidate(r);
  assert.deepEqual(joined.ambiguousJunctions, []);
  const r2 = joined.circuit.components.find((k) => k.id === "R2")!;
  assert.equal(r2.nodes[0], "out");
});

test("unconnected terminal becomes its own node and the validator reports it", () => {
  const r = clone(RC_FIXTURE);
  r.nets[1].terminals = r.nets[1].terminals.filter((t) => t !== "R2.1");
  const c = toCandidate(r);
  const issues = validate(c.circuit);
  assert.ok(issues.some((i) => i.code === "DANGLING_NODE"));
});

test("missing ground is a note, and the circuit then fails validation (no silent guess)", () => {
  const r = clone(RC_FIXTURE); delete r.ground;
  const c = toCandidate(r);
  assert.ok(c.notes.some((n) => /ground/i.test(n)));
  assert.ok(validate(c.circuit).some((i) => i.code === "NO_GROUND"));
});

test("hostile ids are sanitised and de-duplicated (no netlist injection via recognition)", () => {
  const r = clone(RC_FIXTURE);
  r.parts[1].id = "R1\n.include /etc/passwd"; r.nets[0].id = "in put"; r.nets[1].id = "in_put";
  assert.ok(validateRecognition(r).ok);
  const c = toCandidate(r);
  const ids = c.circuit.components.map((k) => k.id);
  assert.ok(ids.every((id) => /^[A-Za-z0-9_]+$/.test(id)));
  const nodes = new Set(c.circuit.components.flatMap((k) => k.nodes));
  assert.ok([...nodes].every((n) => /^[A-Za-z0-9_]+$/.test(n)));
  assert.ok(nodes.has("in_put") && nodes.has("in_put_2"));
});

test("SPICE 'M' trap in a recognised value is flagged", () => {
  const r = clone(RC_FIXTURE);
  r.parts[1].value = { text: "1M", confidence: 0.99 };
  r.parts[1].confidence = 0.99;
  const rd = toCandidate(r).readings.find((x) => x.id === "R1")!;
  assert.ok(rd.flagged && rd.reasons.some((s) => /milli/.test(s)));
});

test("simulation of the converted fixture works end-to-end (after the user fixes R2)", async () => {
  const out = await recognizeCircuit(fixtureProvider(RC_FIXTURE), img);
  assert.ok(out.ok);
  if (!out.ok) return;
  const fixed = { ...out.candidate.circuit, components: out.candidate.circuit.components.map((c) => (c.id === "R2" ? { ...c, value: 4700 } : c)) };
  const s = solve(fixed, { type: "op" });
  assert.ok(s.ok);
});

test("V4: unclear source polarity is flagged with a one-tap 'Reverse polarity' alternative", () => {
  const r = clone(RC_FIXTURE);
  r.parts[0].polarityConfidence = 0.55;
  assert.ok(validateRecognition(r).ok);
  const c = toCandidate(r);
  const rd = c.readings.find((x) => x.id === "V1")!;
  assert.ok(rd.flagged && rd.reasons.some((s) => /polarity/.test(s)));
  const alt = rd.alternatives.find((a) => a.label === "Reverse polarity")!;
  assert.deepEqual(alt.patch.nodes, ["0", "in"]);
  const bad = clone(RC_FIXTURE); bad.parts[1].polarityConfidence = 0.5; // a resistor has no polarity
  assert.equal(validateRecognition(bad).ok, false);
});
