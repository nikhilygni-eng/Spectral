// Adapter for the SHA-pinned Spectral v1.1.1 archive. The netlists' analysis
// and .meas controls define the measurements; the key supplies their references.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Analysis, Component } from "../../core/src/model.ts";
import { solve } from "../../core/src/solver.ts";
import { parseValue } from "../../core/src/units.ts";
import { parseNetlist } from "../../recognition/bench/netlist.ts";
import { simulateNative } from "../../sim/src/ngspice.ts";
import { KitIntegrityError, tallyAnswers, type AnswerResult } from "./frozen-kit.ts";

export const ANSWER_KEY_V111 = "ground_truth/answer_key.json";
export const ANSWER_KEY_V111_SHA256 = "df50ad10047e30e70a00132fbaa2790ee94305817f7fcffbbf6939dc64a20ff0";

// Reference validation limits from tools/validate_ngspice.py. The key's
// separate 2% tolerance applies to handwritten student answers only.
const REL_TOL = 1e-3;
const ABS_TOL = 1e-9;

interface Question {
  id: string;
  quantity: string;
  check: { closed_form_si: number };
  direction_arrow: { from_node: string; to_node: string } | null;
}

interface ReferenceCircuit {
  analysis: "DC operating point" | "transient";
  netlist_file: string;
  questions: Question[];
}

type Measurement =
  | { kind: "voltage"; node: string }
  | { kind: "current"; part: Component; sign: number }
  | { kind: "sample"; node: string; at: number }
  | { kind: "rise"; node: string; threshold: number };

type Series = Record<string, number | number[]>;

export async function evaluateV111(root: string, bin?: string) {
  const { circuits } = JSON.parse(readFileSync(join(root, ANSWER_KEY_V111), "utf8")) as {
    circuits: Record<string, ReferenceCircuit>;
  };
  const results: AnswerResult[] = [];
  for (const [id, reference] of Object.entries(circuits)) {
    const text = readFileSync(join(root, "ground_truth", reference.netlist_file), "utf8");
    const parsed = parseNetlist(text);
    if (parsed.unsupported.length) throw new KitIntegrityError(`${id}: unsupported parts: ${parsed.unsupported.join(", ")}`);
    const { circuit } = parsed;
    const controls = /^\.control\s*\n([\s\S]*?)^\.endc\b/im.exec(text.replace(/\r/g, ""))?.[1] ?? "";
    const analysis = analysisFrom(reference, controls);
    const preview = solve(circuit, analysis);
    const native = await simulateNative(circuit, analysis, { bin });
    for (const q of reference.questions) {
      const measurement = measurementFrom(q, controls, circuit.components);
      const expected = q.check.closed_form_si;
      if (!Number.isFinite(expected)) throw new KitIntegrityError(`${id}/${q.id}: missing closed-form reference`);
      const answerId = `${id}/${q.id}`;
      results.push(preview.ok
        ? judge(answerId, "preview", expected, measure(measurement, preview.voltages, preview.currents, preview.type === "tran" ? preview.time : undefined))
        : judge(answerId, "preview", expected, undefined, preview.error.code));
      results.push(native.ok
        ? judge(answerId, "ngspice", expected, measure(measurement, native.voltages, native.branchCurrents, native.time))
        : judge(answerId, "ngspice", expected, undefined, native.error.code));
    }
  }
  return tallyAnswers(results);
}

function analysisFrom(reference: ReferenceCircuit, controls: string): Analysis {
  if (reference.analysis === "DC operating point" && /^\s*op\s*$/im.test(controls)) return { type: "op" };
  const tr = /^\s*tran[ \t]+(\S+)[ \t]+(\S+)(?:[ \t]+\S+)*[ \t]*$/im.exec(controls);
  if (reference.analysis === "transient" && tr) {
    return { type: "tran", step: number(tr[1]), stop: number(tr[2]) };
  }
  throw new KitIntegrityError(`Unknown analysis for ${reference.netlist_file}`);
}

function measurementFrom(q: Question, controls: string, parts: Component[]): Measurement {
  const cmd = controls.split("\n").map(line => line.trim().split(/\s+/))
    .find(tokens => tokens[0] === "meas" && tokens[1] === "tran" && tokens[2] === q.id.toLowerCase());
  if (cmd) {
    const sample = /^v\(([^)]+)\)$/i.exec(cmd[4]);
    const at = /^at=(\S+)$/i.exec(cmd[5]);
    if (cmd[3] === "find" && sample && at) return { kind: "sample", node: sample[1], at: number(at[1]) };
    const rise = /^v\(([^)]+)\)=(\S+)$/i.exec(cmd[4]);
    if (cmd[3] === "when" && rise && cmd[5] === "rise=1") return { kind: "rise", node: rise[1], threshold: number(rise[2]) };
    throw new KitIntegrityError(`Unsupported transient measurement: ${cmd.join(" ")}`);
  }
  const v = /^V\(([^)]+)\)$/.exec(q.quantity);
  if (v) return { kind: "voltage", node: v[1] };
  const i = /^I\(([^)]+)\)$/.exec(q.quantity);
  const part = i && parts.find(p => p.id === i[1]);
  if (part?.kind === "V") return { kind: "current", part, sign: -1 }; // kit measures supply current out of the + terminal
  if (part?.kind === "R" && q.direction_arrow) {
    const { from_node: from, to_node: to } = q.direction_arrow;
    if (part.nodes[0] === from && part.nodes[1] === to) return { kind: "current", part, sign: 1 };
    if (part.nodes[1] === from && part.nodes[0] === to) return { kind: "current", part, sign: -1 };
  }
  throw new KitIntegrityError(`Unsupported quantity: ${q.quantity}`);
}

function number(token: string): number {
  const value = parseValue(token);
  if (value === null || !Number.isFinite(value)) throw new KitIntegrityError(`Invalid SPICE value: ${token}`);
  return value;
}

function measure(m: Measurement, v: Series, i: Series, t?: number[]): number | undefined {
  if (m.kind === "current") {
    const measured = i[m.part.id];
    if (typeof measured === "number") return m.sign * measured;
    const [a, b] = m.part.nodes.map(n => v[n]);
    if (m.part.kind === "R" && typeof a === "number" && typeof b === "number")
      return m.sign * (a - b) / m.part.value!;
    return;
  }
  const node = Object.keys(v).find(n => n.toLowerCase() === m.node.toLowerCase());
  const y = node === undefined ? undefined : v[node];
  if (m.kind === "voltage") return typeof y === "number" ? y : undefined;
  if (!t || !Array.isArray(y) || t.length !== y.length) return;
  if (m.kind === "sample") {
    const end = t.length - 1;
    if (m.at < t[0] || m.at > t[end] + Math.abs(m.at) * 1e-12) return;
    const j = t.findIndex(x => x >= m.at);
    if (j < 0) return y[end]; // rounding at the final point only
    if (j === 0) return y[0];
    return y[j - 1] + (y[j] - y[j - 1]) * (m.at - t[j - 1]) / (t[j] - t[j - 1]);
  }
  const j = y.findIndex((x, index) => index > 0 && y[index - 1] < m.threshold && x >= m.threshold);
  if (j > 0) return t[j - 1] + (t[j] - t[j - 1]) * (m.threshold - y[j - 1]) / (y[j] - y[j - 1]);
}

function judge(id: string, engine: AnswerResult["engine"], expected: number, got?: number, detail?: string): AnswerResult {
  if (got === undefined || !Number.isFinite(got))
    return { id, engine, expected, outcome: "failed", detail: detail ?? "measurement unavailable" };
  const error = Math.abs(got - expected);
  const outcome = error <= Math.max(REL_TOL * Math.abs(expected), ABS_TOL) ? "match" : "discrepancy";
  return { id, engine, expected, got, outcome, relErr: error / Math.max(Math.abs(expected), 1e-30) };
}
