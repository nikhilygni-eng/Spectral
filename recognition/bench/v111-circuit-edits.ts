export interface ScorablePart {
  name: string;
  kind: "R" | "C" | "V";
  nodes: [string, string];
  value: number;
  unit: "ohm" | "farad" | "volt";
}

export function sameReading(a: ScorablePart, b: ScorablePart): boolean {
  return a.kind === b.kind && a.unit === b.unit &&
    (b.value === 0 ? a.value === 0 : Math.abs((a.value - b.value) / b.value) <= 0.005 + Number.EPSILON);
}

export type EditResult =
  | { status: "within-limit"; minimum: number | null; witness: number }
  | { status: "above-limit"; lowerBound: number }
  | { status: "inconclusive" };

/** Find the minimum within the frozen cutoff by trying one-to-one node maps
 *  (with ground pinned), then finding a minimum-cost partial part pairing for each.
 *  Distinct new reference nodes that have no corresponding candidate node are unmatched.
 */
export function correctionEffort(candidate: ScorablePart[], reference: ScorablePart[], cutoff: number, maxSteps = 750_000): EditResult {
  const kinds = ["R", "C", "V"] as const;
  const requiredAddsDeletes = kinds.reduce((n, kind) => n + Math.abs(
    candidate.filter(c => c.kind === kind).length - reference.filter(r => r.kind === kind).length), 0);
  if (requiredAddsDeletes > cutoff) return { status: "above-limit", lowerBound: requiredAddsDeletes };

  const nodes = (parts: ScorablePart[]) => [...new Set(parts.flatMap(p => p.nodes))].filter(n => n !== "0");
  const cn = nodes(candidate), rn = nodes(reference);
  const mapping = new Map<string, string>([["0", "0"]]);
  const used = new Set<string>();
  // An unchanged reading must be within tolerance in both directions.
  const pairs = reference.map(r => candidate.flatMap((c, index) =>
    c.kind === r.kind ? [{ index, c, valueEdit: sameReading(c, r) && sameReading(r, c) ? 0 : 1 }] : []));
  let best = cutoff + 1;
  let steps = 0;
  let exhausted = false;
  const stop = () => {
    if (best === requiredAddsDeletes) return true;
    if (++steps <= maxSteps) return false;
    exhausted = true;
    return true;
  };

  function searchPairings() {
    const costs = pairs.map((ps, i) => {
      const [a, b] = reference[i].nodes.map(n => mapping.get(n));
      return ps.flatMap(({ index, c, valueEdit }) => {
        const [x, y] = c.nodes;
        const straight = Number(x !== a) + Number(y !== b);
        const reversed = Number(x !== b) + Number(y !== a) + Number(c.kind === "V");
        const cost = Math.min(straight, reversed) + valueEdit;
        // Cost 2 or more cannot beat removing and adding the part.
        return cost < 2 ? [{ index, cost }] : [];
      }).sort((a, b) => a.cost - b.cost);
    });
    const seen = new Map<number, number>();

    function pair(i: number, usedMask: number, matched: number, partial: number) {
      const remaining = reference.length - i;
      const available = candidate.length - matched;
      if (partial + Math.abs(available - remaining) >= best || stop()) return;
      if (i === reference.length) {
        best = partial + available;
        return;
      }
      const state = (i << candidate.length) | usedMask;
      if ((seen.get(state) ?? Infinity) <= partial) return;
      seen.set(state, partial);
      for (const { index, cost } of costs[i]) {
        const bit = 1 << index;
        if (!(usedMask & bit)) pair(i + 1, usedMask | bit, matched + 1, partial + cost);
      }
      // Leaving this reference part unpaired adds it. Any unpaired candidates are removed.
      pair(i + 1, usedMask, matched, partial + 1);
    }

    pair(0, 0, 0, 0);
  }

  function mapNode(i: number) {
    if (stop()) return;
    if (i === rn.length) {
      searchPairings();
      return;
    }
    const n = rn[i];
    for (const c of cn) {
      if (used.has(c)) continue;
      mapping.set(n, c);
      used.add(c);
      mapNode(i + 1);
      used.delete(c);
      mapping.delete(n);
      if (exhausted || best === requiredAddsDeletes) return;
    }
    mapNode(i + 1);
  }

  // This routine is for the small frozen circuits (at most seven reference parts).
  // Together with the add/remove lower bound this keeps the bitmask under 31 bits.
  if (candidate.length > 20 || reference.length > 10) return { status: "inconclusive" };
  mapNode(0);
  if (best <= cutoff) return { status: "within-limit", minimum: exhausted ? null : best, witness: best };
  if (exhausted) return { status: "inconclusive" };
  return { status: "above-limit", lowerBound: cutoff + 1 };
}
