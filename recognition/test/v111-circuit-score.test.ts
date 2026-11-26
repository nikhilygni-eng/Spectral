import { test } from "node:test";
import assert from "node:assert/strict";
import { correctionEffort, type ScorablePart } from "../bench/v111-circuit-edits.ts";
import { frozenCircuits, scoreCircuitPhoto } from "../bench/v111-circuit-score.ts";

const { circuits } = frozenCircuits();
const types = { R: "resistor", C: "capacitor", V: "voltage_source" };
function output(parts: ScorablePart[]) {
  const ids = [...new Set(parts.flatMap(p => p.nodes))];
  return {
    schema_version: "2",
    ground_node: "node-0",
    nodes: ids.map(id => ({ id: `node-${id}`, label_as_written: null })),
    elements: [...parts].reverse().map(p => ({
      name: p.name, type: types[p.kind], value: p.value, unit: p.unit,
      node_1: `node-${p.nodes[0]}`, node_2: `node-${p.nodes[1]}`,
      box: [0.05, 0.15, 0.4, 0.55], confidence: 1,
    })),
  };
}

test("all 15 archived graphs match typed topology after reordering and renaming internal nodes", () => {
  assert.equal(Object.keys(circuits).length, 15);
  for (const [id, ref] of Object.entries(circuits)) {
    const score = scoreCircuitPhoto(id, output(ref), ref, 3);
    assert.equal(score.topologyCorrect, true, id);
    assert.equal(score.valuesCorrect, true, id);
    assert.deepEqual(score.edits, { status: "within-limit", minimum: 0, witness: 0 }, id);
  }
});

test("source polarity affects typed topology and correction effort, while label readings can still match", () => {
  for (const id of ["T03", "T07"]) {
    const ref = circuits[id];
    const prediction = structuredClone(ref);
    prediction.find(p => p.name === "V2")!.nodes.reverse();
    const score = scoreCircuitPhoto(id, output(prediction), ref, 3);
    assert.equal(score.topologyCorrect, false, id);
    assert.equal(score.valuesCorrect, true, id);
    assert.deepEqual(score.edits, { status: "within-limit", minimum: 1, witness: 1 }, id);
  }
});

test("a wrong unit changes the reading, and a wrong endpoint changes topology", () => {
  const ref = circuits.T02;
  const p = structuredClone(ref);
  p.find(part => part.name === "R5")!.unit = "volt";
  const reading = scoreCircuitPhoto("T02", output(p), ref, 3);
  assert.equal(reading.topologyCorrect, true);
  assert.equal(reading.valuesCorrect, false);
  assert.equal(reading.differences[0], "R5: type, value or unit differs.");
  assert.deepEqual(reading.edits, { status: "within-limit", minimum: 1, witness: 1 });

  p.find(part => part.name === "R1")!.nodes[0] = "new-net";
  const combined = scoreCircuitPhoto("T02", output(p), ref, 3);
  assert.equal(combined.topologyCorrect, false);
  assert.deepEqual(combined.edits, { status: "within-limit", minimum: 2, witness: 2 });
  assert.deepEqual(correctionEffort(ref, p, 3), combined.edits);
});

test("correction effort returns proven bounds and exposes search exhaustion", () => {
  const ref = circuits.T02;
  assert.deepEqual(correctionEffort(ref.slice(0, 2), ref, 3), { status: "above-limit", lowerBound: 4 });
  const wrong = ref.map(p => ({ ...p, value: -p.value }));
  assert.deepEqual(correctionEffort(wrong, ref, 3), { status: "above-limit", lowerBound: 4 });
  assert.deepEqual(correctionEffort(wrong, ref, 3, 0), { status: "inconclusive" });
  const invalid = scoreCircuitPhoto("T02", { ...output(ref), ground_node: "absent" }, ref, 3);
  assert.equal(invalid.topologyCorrect, false);
  assert.match(invalid.differences[0], /Ground does not reference/);
});
