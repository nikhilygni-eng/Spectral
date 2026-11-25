// Authored by Claude (V6). Engine-agreement gate: a disagreement or a failed native run must
// withhold the verdict; a check made for other inputs (stale) must never permit or block one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeAnswer, simulationKey, GradeInput, EngineCheck, WithheldCode, Circuit, Analysis } from "../src/index.ts";
import { C, R, V, circuit } from "./helpers.ts";

const div = (r2 = 1e3) => circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", r2));
const OP: Analysis = { type: "op" };
const base = (over: Partial<GradeInput> = {}): GradeInput => ({ circuit: div(), analysis: OP, measure: { kind: "op-voltage", node: "out" }, unit: "V", answer: "5", ...over });
const codes = (v: ReturnType<typeof gradeAnswer>): WithheldCode[] => (v.kind === "withheld" ? v.reasons.map((r) => r.code) : []);
const check = (c: Circuit, a: Analysis, status: EngineCheck["status"], extra: Partial<EngineCheck> = {}): EngineCheck => ({ key: simulationKey(c, a), status, engine: "ngspice 42", maxRelDiff: status === "agree" ? 2e-7 : 0.08, ...extra });

test("simulationKey: deterministic, and sensitive to every input that changes a result", () => {
  const k = simulationKey(div(), OP);
  assert.equal(k, simulationKey(div(), OP));
  assert.match(k, /^sk1-[0-9a-f]{16}$/);
  const variants: Array<[string, Circuit, Analysis]> = [
    ["value", div(1001), OP],
    ["node", circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "x", 1e3)), OP],
    ["kind", circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), C("R2", "out", "0", 1e3)), OP],
    ["id", circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R3", "out", "0", 1e3)), OP],
    ["source", circuit("div", V("V1", "in", "0", 9), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3)), OP],
    ["analysis", div(), { type: "tran", step: 1e-5, stop: 1e-3 }],
    ["extra part", circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3), R("R4", "out", "0", 1e6)), OP],
  ];
  const seen = new Set([k]);
  for (const [what, c, a] of variants) { const kk = simulationKey(c, a); assert.ok(!seen.has(kk), `key unchanged after ${what} edit`); seen.add(kk); }
  // transient step and stop both count
  assert.notEqual(simulationKey(div(), { type: "tran", step: 1e-5, stop: 1e-3 }), simulationKey(div(), { type: "tran", step: 2e-5, stop: 1e-3 }));
  assert.notEqual(simulationKey(div(), { type: "tran", step: 1e-5, stop: 1e-3 }), simulationKey(div(), { type: "tran", step: 1e-5, stop: 2e-3 }));
  // waveform parameter order doesn't matter, values do
  const w1 = circuit("w", V("V1", "a", "0", { type: "pulse", v1: 0, v2: 5, td: 0, tr: 1e-6, tf: 1e-6, pw: 1e-3, per: 0 }), R("R1", "a", "0", 1));
  const w2 = circuit("w", V("V1", "a", "0", { per: 0, pw: 1e-3, tf: 1e-6, tr: 1e-6, td: 0, v2: 5, v1: 0, type: "pulse" } as never), R("R1", "a", "0", 1));
  const w3 = circuit("w", V("V1", "a", "0", { type: "pulse", v1: 0, v2: 5, td: 0, tr: 1e-6, tf: 1e-6, pw: 2e-3, per: 0 }), R("R1", "a", "0", 1));
  assert.equal(simulationKey(w1, OP), simulationKey(w2, OP));
  assert.notEqual(simulationKey(w1, OP), simulationKey(w3, OP));
});

test("ENGINE_DISAGREEMENT: a current disagreeing check withholds, even for a 'correct' answer", () => {
  const v = gradeAnswer(base({ engineCheck: check(div(), OP, "disagree") }));
  assert.equal(v.kind, "withheld");
  assert.deepEqual(codes(v), ["ENGINE_DISAGREEMENT"]);
  assert.ok(!("reference" in v), "no reference value leaks when withheld");
  const msg = v.kind === "withheld" ? v.reasons[0].message : "";
  assert.match(msg, /disagree/); assert.match(msg, /ngspice 42/); assert.match(msg, /8\.0%/);
  // holds whether or not agreement is required
  assert.deepEqual(codes(gradeAnswer(base({ engineCheck: check(div(), OP, "disagree"), requireEngineAgreement: true }))), ["ENGINE_DISAGREEMENT"]);
});

test("ENGINE_DISAGREEMENT: a native failure (preview succeeded) withholds", () => {
  const v = gradeAnswer(base({ engineCheck: check(div(), OP, "failed", { detail: "CONVERGENCE", maxRelDiff: null }) }));
  assert.deepEqual(codes(v), ["ENGINE_DISAGREEMENT"]);
  assert.match(v.kind === "withheld" ? v.reasons[0].message : "", /couldn't simulate.*CONVERGENCE/);
});

test("agreeing current check: verdict proceeds and says it was cross-checked", () => {
  for (const [a, kind] of [["5", "correct"], ["5.3", "close"], ["2", "incorrect"]] as const) {
    const v = gradeAnswer(base({ answer: a, engineCheck: check(div(), OP, "agree"), requireEngineAgreement: true }));
    assert.equal(v.kind, kind, a);
    assert.match("message" in v ? v.message : "", /Cross-checked: ngspice 42 agrees\./);
  }
});

test("stale check is ignored: a stale DISAGREE does not block, a stale AGREE does not permit", () => {
  const edited = div(2e3); // user changed R2 after the cross-check
  const staleDisagree = check(div(), OP, "disagree");
  const staleAgree = check(div(), OP, "agree");
  // not required: stale disagreement about another circuit must not withhold this one
  const v1 = gradeAnswer(base({ circuit: edited, answer: "6.667", engineCheck: staleDisagree }));
  assert.equal(v1.kind, "correct");
  assert.doesNotMatch(v1.kind === "correct" ? v1.message : "", /Cross-checked/);
  // required: a stale agreement is not agreement
  assert.deepEqual(codes(gradeAnswer(base({ circuit: edited, answer: "6.667", engineCheck: staleAgree, requireEngineAgreement: true }))), ["ENGINE_CHECK_STALE"]);
  // analysis changed after the check
  assert.deepEqual(codes(gradeAnswer(base({ analysis: { type: "tran", step: 1e-5, stop: 1e-3 }, measure: { kind: "tran-voltage-at", node: "out", t: 5e-4 }, engineCheck: staleAgree, requireEngineAgreement: true }))), ["ENGINE_CHECK_STALE"]);
  // forged/garbage key
  assert.deepEqual(codes(gradeAnswer(base({ engineCheck: { ...staleAgree, key: "sk1-0000000000000000" }, requireEngineAgreement: true }))), ["ENGINE_CHECK_STALE"]);
});

test("ENGINE_CHECK_MISSING when agreement is required and no check was run", () => {
  assert.deepEqual(codes(gradeAnswer(base({ requireEngineAgreement: true }))), ["ENGINE_CHECK_MISSING"]);
  // not required and absent: preview-only grading still works (offline mode)
  assert.equal(gradeAnswer(base()).kind, "correct");
});

test("engine reasons combine with other doubts; all are listed", () => {
  const v = gradeAnswer(base({ engineCheck: check(div(), OP, "disagree"), unconfirmed: ["R2"], recognitionDoubts: ["wire?"] }));
  assert.deepEqual(new Set(codes(v)), new Set(["ENGINE_DISAGREEMENT", "UNCONFIRMED_PARTS", "RECOGNITION_UNCERTAIN"]));
});

test("property: no verdict is ever produced from a disagreeing or failed current check", () => {
  let seed = 0x5eed6; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 300; i++) {
    const r1 = 10 ** (1 + rnd() * 5), r2 = 10 ** (1 + rnd() * 5), vs = 0.1 + rnd() * 20;
    const c = circuit("p", V("V1", "in", "0", vs), R("R1", "in", "out", r1), R("R2", "out", "0", r2));
    const exact = (vs * r2) / (r1 + r2);
    const status = rnd() < 0.5 ? "disagree" : "failed";
    for (const ans of [exact, exact * 1.05, exact * 3]) {
      const v = gradeAnswer({ circuit: c, analysis: OP, measure: { kind: "op-voltage", node: "out" }, unit: "V", answer: String(ans), engineCheck: check(c, OP, status), requireEngineAgreement: rnd() < 0.5 });
      assert.equal(v.kind, "withheld", `seed-run ${i} ${status} ans=${ans}`);
      assert.ok(codes(v).includes("ENGINE_DISAGREEMENT"));
    }
  }
});
