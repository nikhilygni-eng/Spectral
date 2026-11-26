import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { matchCircuits } from "../../core/src/match.ts";
import type { Circuit } from "../../core/src/model.ts";
import { isBox, ORIGINAL_ARCHIVE, readV111Archive } from "./v111-preflight.ts";
import { correctionEffort, sameReading, type ScorablePart } from "./v111-circuit-edits.ts";
import { loadV111Replay, rateMetric, record, renderMetric, writeReplayReport } from "./v111-replay.ts";

const PART_TYPES = { resistor: "R", capacitor: "C", voltage_source: "V" } as const;
const UNITS = new Set(["ohm", "farad", "volt"]);

interface FrozenCircuits {
  photos: Array<{ id: string; circuit: string }>;
  circuits: Record<string, ScorablePart[]>;
  gates: { exact_circuit: string; correction_effort: string; values_and_units: string };
}

export function frozenCircuits(): FrozenCircuits {
  return readV111Archive<FrozenCircuits>(ORIGINAL_ARCHIVE, `
manifest = json.loads(kit.read("manifest.json"))
key = json.loads(kit.read("ground_truth/answer_key.json"))
kind = {"resistor": "R", "capacitor": "C", "voltage_source": "V"}
def parts(graph):
    ground = graph["ground"]
    def node(name):
        return "0" if name == ground else "r" + str(graph["nodes"].index(name))
    return [{
        "name": p["name"], "kind": kind[p["type"]], "value": p["value"], "unit": p["unit"],
        "nodes": [node(p["node_plus"]), node(p["node_minus"])] if p["type"] == "voltage_source"
                 else [node(p["node_1"]), node(p["node_2"])],
    } for p in graph["elements"]]
print(json.dumps({
    "photos": [{"id": p["photo_id"], "circuit": p["circuit"]} for p in manifest["photos"] if p["split"] == "test"],
    "circuits": {cid: parts(row["graph"]) for cid, row in key["circuits"].items()},
    "gates": manifest["thresholds_test_set"],
}))
`);
}

function circuitFrom(raw: Record<string, unknown>): ScorablePart[] {
  if (!Array.isArray(raw.elements) || !Array.isArray(raw.nodes) || typeof raw.ground_node !== "string")
    throw new Error("Circuit output is missing elements, nodes or ground.");
  const aliases = new Map<string, string>();
  for (const n of raw.nodes as unknown[]) {
    if (!record(n) || typeof n.id !== "string" || !n.id.trim() || aliases.has(n.id) ||
        !(n.label_as_written === null || typeof n.label_as_written === "string"))
      throw new Error("Circuit output has an invalid or duplicate node ID.");
    aliases.set(n.id, n.id === raw.ground_node ? "0" : `n${aliases.size}`);
  }
  if (!aliases.has(raw.ground_node)) throw new Error("Ground does not reference a declared node.");
  return (raw.elements as unknown[]).map((p, index) => {
    if (!record(p) || typeof p.name !== "string" || typeof p.type !== "string" || !Object.hasOwn(PART_TYPES, p.type) ||
        typeof p.value !== "number" || !Number.isFinite(p.value) || typeof p.unit !== "string" || !UNITS.has(p.unit) ||
        typeof p.node_1 !== "string" || typeof p.node_2 !== "string" || !isBox(p.box) ||
        typeof p.confidence !== "number" || !(p.confidence >= 0 && p.confidence <= 1))
      throw new Error(`Invalid v2 element ${index + 1}.`);
    const a = aliases.get(p.node_1), b = aliases.get(p.node_2);
    if (a === undefined || b === undefined) throw new Error(`Element ${index + 1} references an undeclared node.`);
    return {
      name: p.name.trim(), kind: PART_TYPES[p.type as keyof typeof PART_TYPES], nodes: [a, b],
      value: p.value, unit: p.unit as ScorablePart["unit"],
    };
  });
}

function topology(parts: ScorablePart[]): Circuit {
  // The typed metric ignores the value and waveform but still respects source polarity.
  return {
    title: "v1.1.1 typed graph",
    components: parts.map(({ kind, nodes }, i) => ({
      id: `${kind}${i}`, kind, nodes, ...(kind === "V" ? { wave: { type: "dc" as const, value: 1 } } : { value: 1 }),
    })),
  };
}

function valueDifferences(candidate: ScorablePart[], reference: ScorablePart[]): string[] {
  const labels = new Map<string, ScorablePart[]>();
  for (const p of candidate) {
    const name = p.name.toLowerCase();
    const group = labels.get(name) ?? [];
    group.push(p);
    labels.set(name, group);
  }
  const differences: string[] = [];
  if (candidate.length !== reference.length) differences.push("Element count differs.");
  for (const r of reference) {
    const reads = labels.get(r.name.toLowerCase()) ?? [];
    if (!reads.length) differences.push(`${r.name}: missing label.`);
    else if (reads.length > 1) differences.push(`${r.name}: duplicate readings.`);
    else if (!sameReading(reads[0], r)) differences.push(`${r.name}: type, value or unit differs.`);
  }
  return differences;
}

export function scoreCircuitPhoto(id: string, output: Record<string, unknown> | null, expected: ScorablePart[], editCutoff: number) {
  if (output === null) return {
    id, topologyCorrect: false, valuesCorrect: false, edits: null, differences: ["Recognition failed."],
  };
  let parsed: ScorablePart[];
  try {
    parsed = circuitFrom(output);
  } catch (e) {
    return { id, topologyCorrect: false, valuesCorrect: false, edits: null, differences: [(e as Error).message] };
  }
  const graph = parsed.length === expected.length ? matchCircuits(topology(parsed), topology(expected)) : null;
  const values = valueDifferences(parsed, expected);
  return {
    id, topologyCorrect: graph?.status === "match", valuesCorrect: values.length === 0,
    edits: correctionEffort(parsed, expected, editCutoff),
    differences: [...new Set([...(graph?.diffs.map(d => d.message) ?? ["Element count differs."]), ...values])],
  };
}

function fractionMetric(count: number, total: number, threshold: string) {
  const gate = /^>=\s*(\d+)\/(\d+)/.exec(threshold);
  if (!gate || Number(gate[2]) !== total) throw new Error("Frozen threshold denominator differs from test set size.");
  return rateMetric(count, total, Number(gate[1]) / total);
}

export async function scoreV111Circuits(inputs: string, predictions: Buffer) {
  const { outputs, provenance } = await loadV111Replay(inputs, predictions);
  const frozen = frozenCircuits();
  const cutoff = /need <= (\d+) edits/.exec(frozen.gates.correction_effort);
  if (!cutoff) throw new Error("Missing correction edit cutoff in the frozen manifest.");
  const maxEdits = Number(cutoff[1]);
  const photos = frozen.photos.map(({ id, circuit }) => scoreCircuitPhoto(id, outputs.get(id)!, frozen.circuits[circuit], maxEdits));
  const total = photos.length;
  return {
    scope: "Frozen v1.1.1 circuit recognition replay",
    ...provenance,
    maxEdits,
    typedCircuit: fractionMetric(photos.filter(p => p.topologyCorrect).length, total, frozen.gates.exact_circuit),
    valuesAndUnits: fractionMetric(photos.filter(p => p.valuesCorrect).length, total, frozen.gates.values_and_units),
    correctionEffort: fractionMetric(photos.filter(p => p.edits?.status === "within-limit").length, total, frozen.gates.correction_effort),
    photos,
  };
}

function markdown(report: Awaited<ReturnType<typeof scoreV111Circuits>>) {
  return [
    "# Frozen v1.1.1 circuit recognition replay", "",
    "The report covers only the circuit recognition gates on saved v2 outputs.", "",
    "| Metric | Result | 95% Wilson interval | Frozen threshold | Status |", "|---|---:|---:|---:|---|",
    renderMetric("Exact typed circuit", report.typedCircuit),
    renderMetric("Values and units", report.valuesAndUnits),
    renderMetric(`At most ${report.maxEdits} correction edits`, report.correctionEffort), "",
    "## Photos", "", "| Photo | Typed circuit | Values and units | Correction edits | Differences |", "|---|---|---|---|---|",
    ...report.photos.map(p => {
      const e = p.edits;
      const edits = e?.status === "within-limit" ? (e.minimum ?? `≤ ${e.witness}`) :
        e?.status === "above-limit" ? `≥ ${e.lowerBound}` : e?.status === "inconclusive" ? "Inconclusive" : "—";
      return `| ${p.id} | ${p.topologyCorrect ? "PASS" : "FAIL"} | ${p.valuesCorrect ? "PASS" : "FAIL"} | ${edits} | ${p.differences.join(" ").replace(/\|/g, "\\|")} |`;
    }), "",
  ].join("\n");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [inputs, predictionsPath, out, ...extra] = process.argv.slice(2);
  if (!inputs || !predictionsPath || !out || extra.length) {
    console.error("Usage: v111-circuit-score.ts <inputs-dir> <saved-run.json> <new-report-dir>");
    process.exitCode = 2;
  } else {
    try {
      const report = await scoreV111Circuits(inputs, readFileSync(predictionsPath));
      console.log(`Saved circuit score in ${writeReplayReport(out, report, markdown(report))}`);
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 1;
    }
  }
}
