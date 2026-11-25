// Spectral recognition benchmark — metrics. Authored by Claude (Anthropic), not by Kiro.
//
// Definitions (fixed here so results are comparable across runs):
//  component P/R/F1  multiset of kinds; extra parts (incl. fabricated) are false positives,
//                    missed parts false negatives. Unsupported kinds count by their own kind.
//  value accuracy    of reference passives/sources, the share whose recognised value is within
//                    tolerance, using the matcher's component mapping when the topology matches;
//                    otherwise an approximate kind+value pairing (flagged as approximate).
//  topology correct  matcher says "match" when values are ignored.
//  exact             matcher says "match" with values (no taps).
//  taps              what THIS UI needs: 1 tap per flagged reading (pick an alternative or
//                    "Looks right"), 1 per ambiguous junction, 1 to acknowledge recognition
//                    doubts, 1 to acknowledge validation warnings. A success within N taps means
//                    SOME choice of those taps yields an exact match and the tap count <= N.
//                    Wrong readings that are NOT flagged can't be fixed by a tap (they need the
//                    parts editor), so they make "within N taps" fail. No editor edits are assumed.

import type { Circuit, Component } from "../../core/src/model.ts";
import { matchCircuits, joinNodes } from "../../core/src/match.ts";
import { validate } from "../../core/src/validate.ts";
import type { RecognizedCandidate } from "../src/adapter.ts";

export interface ImageMetrics {
  components: { tp: number; fp: number; fn: number; precision: number; recall: number; f1: number };
  values: { correct: number; total: number; accuracy: number; approximate: boolean };
  topologyCorrect: boolean;
  exactNoTaps: boolean;
  taps: { needed: number | null; successWithin: (n: number) => boolean; reachable: boolean; note: string };
}

const kindCount = (c: Circuit, extra: string[] = []) => {
  const m = new Map<string, number>();
  for (const k of c.components) m.set(k.kind, (m.get(k.kind) ?? 0) + 1);
  for (const k of extra) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
};

export function componentScores(cand: Circuit, ref: Circuit, candUnsupported: string[] = [], refUnsupported: string[] = []) {
  const a = kindCount(cand, candUnsupported), b = kindCount(ref, refUnsupported);
  let tp = 0, fp = 0, fn = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k) ?? 0, y = b.get(k) ?? 0;
    tp += Math.min(x, y); fp += Math.max(0, x - y); fn += Math.max(0, y - x);
  }
  const precision = tp + fp ? tp / (tp + fp) : 1, recall = tp + fn ? tp / (tp + fn) : 1;
  return { tp, fp, fn, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 };
}

function scalar(c: Component): number | undefined {
  if (c.value !== undefined) return c.value;
  const w = c.wave;
  return !w ? undefined : w.type === "dc" ? w.value : w.type === "pulse" ? w.v2 : w.va;
}
const within = (a: number | undefined, b: number | undefined, tol: number) => a !== undefined && b !== undefined && Math.abs(a - b) <= Math.max(1e-12, tol * Math.abs(b));

export function valueAccuracy(cand: Circuit, ref: Circuit, tol: number) {
  const structural = matchCircuits(cand, ref, { relTol: 1e9 });
  const total = ref.components.length;
  if (structural.status === "match" && structural.componentMap) {
    const byId = new Map(ref.components.map((k) => [k.id, k]));
    let correct = 0;
    for (const c of cand.components) if (within(scalar(c), scalar(byId.get(structural.componentMap[c.id])!), tol)) correct++;
    return { correct, total, accuracy: total ? correct / total : 1, approximate: false };
  }
  // approximate: pair by kind, closest value first
  const pool = [...cand.components];
  let correct = 0;
  for (const r of ref.components) {
    const i = pool.findIndex((c) => c.kind === r.kind && within(scalar(c), scalar(r), tol));
    if (i >= 0) { correct++; pool.splice(i, 1); }
  }
  return { correct, total, accuracy: total ? correct / total : 1, approximate: true };
}

/** Exhaustively evaluate the taps policy (bounded). */
export function tapsOracle(cand: RecognizedCandidate, ref: Circuit, tol: number, maxCombos = 4096): ImageMetrics["taps"] {
  const flagged = cand.readings.filter((r) => r.flagged);
  const options: Array<Array<Partial<Component> | null>> = flagged.map((r) => [null, ...r.alternatives.map((a) => a.patch)]);
  const amb = cand.ambiguousJunctions;
  const combos = options.reduce((n, o) => n * o.length, 1) * 2 ** amb.length;
  const baseTaps = flagged.length + amb.length + (cand.doubts.length ? 1 : 0);
  if (cand.unsupported.length) return { needed: null, successWithin: () => false, reachable: false, note: "contains unsupported parts" };
  if (combos > maxCombos) return { needed: null, successWithin: () => false, reachable: false, note: `too many combinations (${combos})` };
  const idx = new Array(options.length).fill(0);
  for (let c = 0; c < combos; c++) {
    // decode combination c
    let rem = c;
    for (let i = 0; i < options.length; i++) { idx[i] = rem % options[i].length; rem = Math.floor(rem / options[i].length); }
    const joinMask = rem;
    let comps = cand.circuit.components.map((k) => {
      const fi = flagged.findIndex((r) => r.id === k.id);
      const patch = fi >= 0 ? options[fi][idx[fi]] : null;
      return patch ? { ...k, ...patch } : k;
    });
    let circ: Circuit = { ...cand.circuit, components: comps };
    const joins = amb.filter((_, j) => joinMask & (1 << j));
    if (joins.length) circ = joinNodes(circ, joins);
    if (matchCircuits(circ, ref, { relTol: tol }).status === "match") {
      const warnTap = validate(circ).some((i) => i.severity === "warning") ? 1 : 0;
      const needed = baseTaps + warnTap;
      return { needed, successWithin: (n) => needed <= n, reachable: true, note: needed ? `${needed} tap(s)` : "exact with no taps" };
    }
    comps = [];
  }
  return { needed: null, successWithin: () => false, reachable: false, note: "no combination of taps reaches the reference (needs the parts editor)" };
}

export function scoreImage(cand: RecognizedCandidate, ref: Circuit, tol: number, refUnsupported: string[] = []): ImageMetrics {
  return {
    components: componentScores(cand.circuit, ref, cand.unsupported.map((u) => u.kind), refUnsupported.map((n) => n[0].toUpperCase())),
    values: valueAccuracy(cand.circuit, ref, tol),
    topologyCorrect: matchCircuits(cand.circuit, ref, { relTol: 1e9 }).status === "match",
    exactNoTaps: !cand.readings.some((r) => r.flagged) && !cand.ambiguousJunctions.length && !cand.unsupported.length && !cand.doubts.length
      && !validate(cand.circuit).some((i) => i.severity === "warning") && matchCircuits(cand.circuit, ref, { relTol: tol }).status === "match",
    taps: tapsOracle(cand, ref, tol),
  };
}

export function percentile(xs: number[], p: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}
