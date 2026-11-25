// Authored by Claude. Two-read consensus tests (hand-written reads; no live API).
import { test } from "node:test";
import assert from "node:assert/strict";
import { combineReads } from "../server/consensus.ts";
import { wireToSchema } from "../server/vision-claude.ts";
import { toCandidate } from "../src/adapter.ts";
import { WIRE_RC } from "./vision-claude.test.ts";

const read = (w: unknown) => wireToSchema(w, { width: 800, height: 450 }).result;

test("identical reads: no doubts, wiring agrees", () => {
  const { result, report } = combineReads(read(WIRE_RC), read(WIRE_RC));
  assert.equal(report.matchedParts, 3);
  assert.equal(report.topologyAgrees, true);
  assert.deepEqual(result.meta!.doubts, []);
  assert.equal(result.meta!.reads, 2);
});

test("a part seen in only one read is downgraded and becomes a doubt (fabrication guard)", () => {
  const extra = structuredClone(WIRE_RC);
  extra.parts.push({ id: "C9", kind: "C", terminals: ["C9.1", "C9.2"], bbox: [600, 50, 40, 40], confidence: 0.9, value_text: "1u", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] });
  extra.nets[1].terminals.push("C9.1"); extra.nets[2].terminals.push("C9.2");
  const { result, report } = combineReads(read(extra), read(WIRE_RC));
  assert.deepEqual(report.onlyInA, ["C9"]);
  const c9 = result.parts.find((p) => p.id === "C9")!;
  assert.ok(c9.confidence <= 0.45);
  assert.ok(result.meta!.doubts!.some((d) => /C9 was found in only one/.test(d)));
  assert.equal(toCandidate(result).readings.find((r) => r.id === "C9")!.flagged, true);
});

test("a part the second read saw but the first missed is reported, never silently added", () => {
  const extra = structuredClone(WIRE_RC);
  extra.parts.push({ id: "C9", kind: "C", terminals: ["C9.1", "C9.2"], bbox: [600, 50, 40, 40], confidence: 0.9, value_text: "1u", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] });
  extra.nets[1].terminals.push("C9.1"); extra.nets[2].terminals.push("C9.2");
  const { result, report } = combineReads(read(WIRE_RC), read(extra));
  assert.deepEqual(report.onlyInB, ["C9"]);
  assert.equal(result.parts.length, 3);
  assert.ok(result.meta!.doubts!.some((d) => /second read saw a C/.test(d)));
});

test("value disagreement lowers confidence and offers the other reading", () => {
  const b = structuredClone(WIRE_RC); b.parts[1].value_text = "10k";
  const { result, report } = combineReads(read(WIRE_RC), read(b));
  assert.deepEqual(report.valueDisagreements, ["R1"]);
  const r1 = result.parts.find((p) => p.id === "R1")!;
  assert.ok(r1.value!.confidence! <= 0.45);
  assert.ok(r1.alternatives!.some((a) => a.valueText === "10k"));
  const rd = toCandidate(result).readings.find((r) => r.id === "R1")!;
  assert.ok(rd.flagged && rd.alternatives.some((a) => a.patch.value === 10000));
});

test("kind disagreement offers the other kind", () => {
  const b = structuredClone(WIRE_RC); b.parts[2].kind = "C";
  const { report, result } = combineReads(read(WIRE_RC), read(b));
  assert.deepEqual(report.kindDisagreements, ["R2"]);
  assert.ok(result.parts[2].alternatives!.some((a) => a.kind === "C"));
});

test("wiring disagreement becomes a doubt even when every part matches", () => {
  const b = structuredClone(WIRE_RC);
  b.nets = [{ id: "a", terminals: ["V1.1", "R1.1", "R2.1"], confidence: 0.9 }, { id: "b", terminals: ["R1.2"], confidence: 0.9 }, { id: "g", terminals: ["V1.2", "R2.2"], confidence: 0.9 }];
  const { result, report } = combineReads(read(WIRE_RC), read(b));
  assert.equal(report.matchedParts, 3);
  assert.equal(report.topologyAgrees, false);
  assert.ok(result.meta!.doubts!.some((d) => /disagree about how the wires connect/.test(d)));
  assert.deepEqual(toCandidate(result).doubts.length > 0, true);
});
