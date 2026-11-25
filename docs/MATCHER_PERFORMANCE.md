# Graph-matcher performance and false-positive audit (V3)

*By Claude, 2026-11-25. All numbers come from runs in this cloud workspace (Node 22, x86_64). Raw logs are in `test-results-v3/matcher-perf-before.txt` and `matcher-perf-after.txt`; the harness is `core/bench/match-perf.ts`.*

**Finding:** the V2 matcher had **no work limit**, and its search order gave no pruning on long chains. Nine of 23 audit cases (the 81-part ladder and the 7×7 grid, in all three variants) ran for **more than 15 s** and had to be killed. A single run of the whole audit was still going after 10 minutes. V3 resolves every case correctly; the slowest takes 222 ms, and the matcher can no longer hang.

| Case (parts) | V2 | V3 | V3 steps |
|---|---|---|---|
| ladder40 scrambled (81) | **> 15 s (killed)** | match, 14 ms | 43 |
| ladder40 one value ×2 | **> 15 s** | VALUE_MISMATCH, 11 ms | 43 |
| ladder40 split node | **> 15 s** | MISSING_WIRE, 30 ms | 43 |
| grid 7×7 scrambled (85) | **> 15 s** | match, 12 ms | 51 |
| grid 7×7 one value ×2 | **> 15 s** | VALUE_MISMATCH, 10 ms | 157 |
| grid 7×7 split node | **> 15 s** | MISSING_WIRE, 222 ms | 56 |
| grid 5×5 (41), all 3 variants | 38–66 ms | 3–36 ms | ≤ 53 |
| K8 complete graph (29), value ×2 | 80 ms | 68 ms | 1959 |
| cube, K6, 30 parallel, all variants | ≤ 14 ms | ≤ 8 ms | ≤ 67 |
| K3,3 vs triangular prism (WL-indistinguishable) | mismatch | mismatch, 2 ms | 85 |

## What changed
1. **Joint colour refinement (1-WL)** of both graphs with a shared palette. Different colour histograms prove the graphs are different, and the search only pairs nodes that have the same colour.
2. **Connectivity-ordered search.** Ground first, then always the unmapped node with the most already-ordered neighbours. Candidates are restricted to neighbours of the anchor's image, which turns ladders and grids from exponential into almost linear.
3. **Budget.** `maxSteps` (default 200 000) and `timeLimitMs` (default 500 ms) are shared by the exact search, the diagnosis and every junction resolution. When the budget runs out, the result is the new status **`inconclusive`** with a `SEARCH_LIMIT` diff, never a guess.
4. **No false negatives from a partial search.** If the best mapping found has value differences but the search was not exhaustive, the result is `inconclusive`, not `mismatch`, because a perfect mapping might exist elsewhere.
5. **No false positives.** `verifyMatch()` independently re-checks every reported match: the node map is injective, ground maps to ground, parts map 1:1 by kind and endpoints with V/I polarity respected, and every value is within tolerance. If a mapping ever failed this check, the result would be `inconclusive` with `INTERNAL_VERIFY_FAILED`. That has never happened in testing.

## Tests added (`core/test/match-scale.test.ts`, 9 tests)
- All 23 audit cases are correct and each takes under 1.5 s.
- K3,3 vs prism is rejected in both directions.
- Budget exhaustion (K10, 300 steps) and an injected-clock time limit both return `inconclusive`.
- A perfect match is still found under a tiny budget, thanks to the early exit.
- `verifyMatch` catches corrupted component and node maps.
- **Property, 400 circuits:** every `match` passes independent verification.
- **Property, 300 real degree-preserving rewirings** (every node keeps its degree, so degree checks can't see the change): all detected, none inconclusive.
- **Property, 300 pairs of unrelated circuits with equal part counts:** never a match unless verified.

## Known limits
- Highly symmetric circuits that differ only in values can need many steps, because every automorphism must be tried before declaring a mismatch (K8 needs 1959 steps). At around K10 and above they will hit the budget and return `inconclusive`. That's safe (no verdict), but the UI must explain it. Student circuits are rarely this symmetric.
- Series parts drawn in a different order are electrically equivalent but not graph-isomorphic. The contract still treats them as different (see GRAPH_MATCHING_CONTRACT, question 3).
