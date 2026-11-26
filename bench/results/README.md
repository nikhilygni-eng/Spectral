# Benchmark results

| Benchmark | Status (2026-11-26) |
|---|---|
| **Frozen simulation kit v1.1.1** (15 circuits, 42 reference answers) | **BLOCKED: kit not received in the cloud session.** No result exists. Run `npm run bench:intake -- Spectral_benchmark_kit_v1.1.1.zip`: it checks the ZIP's SHA-256 (`97f5e877…328a`) before extracting, then verifies the internal checksums, evaluates both engines (or reports `ADAPTER_NEEDED`), and writes `kit-intake-<date>.{json,md}` here |
| **30-photo recognition benchmark** (target: ≥ 70 % correct within ≤ 2 taps) | **BLOCKED: no real photos and no live key.** No accuracy figure exists |

The two benchmarks answer different questions and are never combined: simulation correctness vs. photo-recognition accuracy.
Synthetic fixtures used by the tests are plumbing checks only and are never reported here.
