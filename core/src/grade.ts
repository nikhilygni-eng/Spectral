// Spectral core prototype — authored by Claude (Anthropic), not by Kiro.
//
// The ONLY place an answer verdict is decided. Design rule: any doubt -> "withheld".
// A verdict ("correct" / "close" / "incorrect") requires ALL of:
//   valid circuit, no unconfirmed readings, no unresolved ambiguous junctions, no unsupported
//   parts, acknowledged warnings, successful simulation, an available measurement, numerical
//   stability (transient re-solved at half step agrees), an allowed engine, and — when the
//   caller supplies one — a proven graph match.

import { Analysis, Circuit } from "./model.ts";
import { solve, SolveResult } from "./solver.ts";
import { hasErrors, Issue, validate } from "./validate.ts";
import type { MatchStatus } from "./match.ts";

export type Engine = "preview" | "ngspice";

export type Measure =
  | { kind: "op-voltage"; node: string }
  | { kind: "op-current"; component: string }
  | { kind: "tran-voltage-at"; node: string; t: number };

export type WithheldCode =
  | "CIRCUIT_INVALID"
  | "UNCONFIRMED_PARTS"
  | "AMBIGUOUS_JUNCTIONS"
  | "UNSUPPORTED_PARTS"
  | "UNACKNOWLEDGED_WARNINGS"
  | "SIMULATION_FAILED"
  | "MEASUREMENT_UNAVAILABLE"
  | "NUMERICAL_UNCERTAINTY"
  | "ENGINE_NOT_ALLOWED"
  | "MATCH_NOT_PROVEN"
  | "RECOGNITION_UNCERTAIN";

export interface WithheldReason { code: WithheldCode; message: string; ids?: string[] }

export type Verdict =
  | { kind: "correct" | "close" | "incorrect"; given: number; reference: number; relError: number; engine: Engine; message: string }
  | { kind: "withheld"; reasons: WithheldReason[]; engine: Engine }
  | { kind: "invalid_input"; message: string };

export interface GradeInput {
  circuit: Circuit;
  analysis: Analysis;
  measure: Measure;
  unit: "V" | "A";
  answer: string;
  engine?: Engine; // only "preview" exists in this package
  requireEngine?: Engine | "any";
  unconfirmed?: string[];
  ambiguousJunctions?: Array<[string, string]>;
  unsupported?: Array<{ id: string; kind: string }>;
  /** user has seen and accepted validation warnings (e.g. a dangling wire end) */
  warningsAcknowledged?: boolean;
  /** V4: doubts reported by recognition that aren't tied to one part (e.g. two reads disagree on wiring) */
  recognitionDoubts?: string[];
  /** V4: the user has reviewed those doubts */
  recognitionDoubtsAcknowledged?: boolean;
  /** when grading against a reference circuit: the matcher's status */
  matchStatus?: MatchStatus;
  /** relative bands; defaults are placeholders, use the course's or kit's values */
  tolerance?: { correct?: number; close?: number; abs?: number };
}

// ---------------------------------------------------------------- answer parsing

const SI: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3, "": 1, k: 1e3, M: 1e6 };

/**
 * Parse a student's answer. Human SI rules (NOT SPICE): "m" = milli, "M" = mega, case-sensitive.
 * Accepts "3.9", "3.9V", "3.9 V", "3900 mV", "-1.2e-3 A", unicode minus. Rejects unit mismatches,
 * thousands separators and anything ambiguous.
 */
export function parseAnswer(text: string, unit: "V" | "A"): { ok: true; value: number } | { ok: false; message: string } {
  const t = text.trim().replace(/−/g, "-");
  if (!t) return { ok: false, message: "Enter a number." };
  if (/,/.test(t)) return { ok: false, message: "Use a dot for decimals and no thousands separators (e.g. 3.9 or 3900)." };
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([pnuµμmkM]?)\s*([A-Za-zΩ]*)$/.exec(t);
  if (!m) return { ok: false, message: `Couldn't read “${text.trim()}”. Try something like 3.9 or 3900 m${unit}.` };
  const [, num, prefix, u] = m;
  if (u && u !== unit) {
    // "3.9m" without unit is fine; "3.9 mA" for a voltage is not
    return { ok: false, message: `The question asks for ${unit === "V" ? "volts" : "amps"} (${unit}), not “${u}”.` };
  }
  const value = Number(num) * SI[prefix];
  if (!Number.isFinite(value)) return { ok: false, message: "That number is out of range." };
  return { ok: true, value };
}

// ---------------------------------------------------------------- measurement

function measureFrom(r: SolveResult, m: Measure): number | null {
  if (!r.ok) return null;
  if (m.kind === "op-voltage") return r.type === "op" ? r.voltages[m.node] ?? null : null;
  if (m.kind === "op-current") return r.type === "op" ? r.currents[m.component] ?? null : null;
  if (r.type !== "tran") return null;
  const v = r.voltages[m.node];
  if (!v) return null;
  const T = r.time;
  if (m.t < 0 || m.t > T[T.length - 1] + 1e-15) return null;
  // linear interpolation between samples
  let i = T.findIndex((x) => x >= m.t);
  if (i <= 0) return v[0];
  const f = (m.t - T[i - 1]) / (T[i] - T[i - 1]);
  return v[i - 1] + f * (v[i] - v[i - 1]);
}

// ---------------------------------------------------------------- grading

export function gradeAnswer(g: GradeInput): Verdict {
  const engine = g.engine ?? "preview";
  const parsed = parseAnswer(g.answer, g.unit);
  if (!parsed.ok) return { kind: "invalid_input", message: parsed.message };

  const reasons: WithheldReason[] = [];
  const issues: Issue[] = validate(g.circuit);
  if (hasErrors(issues)) reasons.push({ code: "CIRCUIT_INVALID", message: "The circuit has electrical errors.", ids: issues.filter((i) => i.severity === "error").flatMap((i) => i.componentIds) });
  const warnings = issues.filter((i) => i.severity === "warning");
  if (warnings.length && !g.warningsAcknowledged) reasons.push({ code: "UNACKNOWLEDGED_WARNINGS", message: `Check ${warnings.length === 1 ? "this warning" : `these ${warnings.length} warnings`} first: ${warnings.map((w) => w.message).join(" ")}`, ids: warnings.flatMap((w) => w.componentIds) });
  if (g.unconfirmed?.length) reasons.push({ code: "UNCONFIRMED_PARTS", message: `Confirm ${g.unconfirmed.join(", ")} first; the answer may depend on ${g.unconfirmed.length > 1 ? "them" : "it"}.`, ids: g.unconfirmed });
  if (g.ambiguousJunctions?.length) reasons.push({ code: "AMBIGUOUS_JUNCTIONS", message: `Say whether ${g.ambiguousJunctions.map(([a, b]) => `${a}–${b}`).join(", ")} ${g.ambiguousJunctions.length > 1 ? "are" : "is"} connected.` });
  if (g.unsupported?.length) reasons.push({ code: "UNSUPPORTED_PARTS", message: `This circuit contains parts the checker can't simulate yet (${g.unsupported.map((u) => `${u.id}: ${u.kind}`).join(", ")}).`, ids: g.unsupported.map((u) => u.id) });
  if (g.recognitionDoubts?.length && !g.recognitionDoubtsAcknowledged) reasons.push({ code: "RECOGNITION_UNCERTAIN", message: `Recognition wasn't sure about: ${g.recognitionDoubts.join(" ")} Review and confirm first.` });
  if (g.matchStatus && g.matchStatus !== "match") reasons.push({ code: "MATCH_NOT_PROVEN", message: g.matchStatus === "mismatch" ? "This isn't the circuit the question is about." : `Couldn't confirm this is the question's circuit (${g.matchStatus}).` });
  const allowed = g.requireEngine ?? "any";
  if (allowed !== "any" && allowed !== engine) reasons.push({ code: "ENGINE_NOT_ALLOWED", message: `Final grading requires ${allowed}; only the ${engine} solver ran.` });

  // only simulate when the circuit itself is valid (otherwise there is no reference to report)
  if (!reasons.some((r) => r.code === "CIRCUIT_INVALID")) {
    const r = solve(g.circuit, g.analysis, { timeoutMs: 1500 });
    if (!r.ok) reasons.push({ code: "SIMULATION_FAILED", message: `Simulation failed (${r.error.code}): ${r.error.message}` });
    else {
      const ref = measureFrom(r, g.measure);
      if (ref === null || !Number.isFinite(ref)) reasons.push({ code: "MEASUREMENT_UNAVAILABLE", message: "The asked quantity isn't available from this simulation (missing node or time outside the run)." });
      else if (g.analysis.type === "tran") {
        // step-halving check: backward Euler error is first order, so halving h roughly halves it
        const r2 = solve(g.circuit, { ...g.analysis, step: g.analysis.step / 2 }, { timeoutMs: 3000 });
        const ref2 = measureFrom(r2, g.measure);
        const tolC = g.tolerance?.correct ?? 0.02;
        const absT = g.tolerance?.abs ?? 1e-6;
        if (ref2 === null || Math.abs(ref2 - ref) > Math.max(absT, 0.25 * tolC * Math.abs(ref2)))
          reasons.push({ code: "NUMERICAL_UNCERTAINTY", message: "The simulation isn't converged enough at this time step to grade within tolerance (half-step result differs)." });
      }
      if (!reasons.length) return judge(parsed.value, ref!, engine, g);
    }
  }
  return { kind: "withheld", reasons, engine };
}

function judge(given: number, reference: number, engine: Engine, g: GradeInput): Verdict {
  const tolC = g.tolerance?.correct ?? 0.02, tolN = g.tolerance?.close ?? 0.1, abs = g.tolerance?.abs ?? 1e-6;
  const err = Math.abs(given - reference);
  const rel = err / Math.max(Math.abs(reference), abs);
  const ok = (band: number) => err <= Math.max(abs, band * Math.abs(reference));
  const unit = g.unit;
  if (ok(tolC)) return { kind: "correct", given, reference, relError: rel, engine, message: `Matches the ${engine} simulation (${fmt(reference)} ${unit}), within ${pct(tolC)}.` };
  if (ok(tolN)) return { kind: "close", given, reference, relError: rel, engine, message: `Close: ${pct(rel)} off the ${engine} simulation (${fmt(reference)} ${unit}).` };
  return { kind: "incorrect", given, reference, relError: rel, engine, message: `Doesn't match. The ${engine} simulation gives ${fmt(reference)} ${unit}.` };
}

const fmt = (x: number) => (Math.abs(x) >= 1e-3 && Math.abs(x) < 1e4 ? Number(x.toPrecision(3)).toString() : x.toExponential(2));
const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;
