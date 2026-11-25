# Graph-matching contract (proposal)

*By Claude, 2026-11-25. Implemented in `core/src/match.ts` on **Claude's own circuit model**, with 25 tests in `core/test/match.test.ts`. It has **not** been checked against the real Task 3 recognition schema or the frozen benchmark circuits, because neither reached this workspace. It is a contract to compare against, not an integration.*

## Question it answers
Is the candidate circuit (recognised, then corrected by the user) the same circuit as the reference? If not, what is the smallest explanation the UI can turn into a one-tap fix?

## Input
- `candidate: Circuit` and `reference: Circuit`. Wires must already be merged into nodes (`joinNodes` helps).
- `relTol`: relative value tolerance. **Must come from the frozen kit.** The 1% default is a placeholder.
- `ambiguousJunctions?: [nodeA, nodeB][]`: places where the recogniser couldn't tell a crossing from a junction (at most 6).

## Equivalence rules
| Aspect | Rule | Tested by |
|---|---|---|
| Node names | arbitrary; ground `0` ↔ ground `0` only | "node renaming", "ground on the wrong node" |
| Component ids / order | irrelevant | "component order", property (300 circuits) |
| R, C, L orientation | irrelevant | "orientation does not matter", property |
| V, I orientation | **matters** | "reversed voltage/current source" |
| Values | `|a−b| ≤ relTol·|ref|` (absTol when ref = 0) | "values within tolerance" |
| Parallel duplicates | paired by maximum value-compatible matching, not by order | "parallel parts…", property (300) |
| Source waveforms | type equal; every parameter within tolerance | "wrong source waveform parameter" |

## Output
`{ status: "match" | "mismatch" | "ambiguous", nodeMap?, componentMap?, diffs[], resolutions? }`

| Diff code | Meaning | UI fix it maps to |
|---|---|---|
| VALUE_MISMATCH | Structure matches; a value is outside tolerance (names both ids) | Value chips on that part |
| POLARITY_REVERSED | Flipping one source makes it match | "Flip V1" |
| KIND_MISMATCH | Changing one part's kind makes it match | Kind switch |
| MISSING_WIRE | Joining two candidate nodes makes it match | "Connect a and b" |
| EXTRA_WIRE | Candidate joins two reference nodes (short) | "Disconnect…" |
| MISSING_COMPONENT / EXTRA_COMPONENT | One part missing or extra (prefers the explanation with the fewest value diffs) | Add / remove part |
| TOPOLOGY_MISMATCH | More than one edit away. Never guesses a single cause | Manual review |

`ambiguous` means some resolutions of the uncertain junctions match and others don't. The product rule is: **ask the user, don't grade.** If every resolution matches, the result is `match`; if none does, it is `mismatch`.

## Algorithm
Backtracking node isomorphism with ground pinned, node-signature pruning (a multiset of terminal types, where polarised terminals count as distinct), and incremental edge-count checks. Then components inside each `(kind, endpoints)` group are paired by Kuhn maximum matching on value compatibility. The mapping with the fewest value diffs wins, and the search stops early on a perfect match (cap 20 000 mappings). Diagnosis tries single edits in a fixed order: polarity → kind → missing wire → extra wire → missing part → extra part.

## Questions for the real schema (laptop)
1. Does Task 3 emit wires as segments with junction flags? If so, `joinNodes` runs before matching, and unflagged crossings become `ambiguousJunctions`.
2. What tolerance does the kit define, and is it per kind or global?
3. Are reference circuits ever drawn with series elements in a different order? Those are electrically equivalent but **not** graph-isomorphic. This contract treats them as different, and that choice needs a decision.
4. Do any of the 15 circuits contain parts outside R/C/L/V/I (diodes, op-amps)? If so, add those kinds, with pin roles, to the signature function.
