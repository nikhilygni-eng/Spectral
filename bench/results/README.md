# Benchmark results

| Check | Nov 26, 2026 cloud run |
|---|---:|
| Original kit validator running the 15 frozen netlists with ngspice 44.2 | 42/42 |
| App native ngspice 44.2 runner against the frozen references | 42/42 |
| App preview solver against the frozen references | 42/42 |
| Real-photo recognition benchmark | Pending. The original kit has zero photos and no live provider calls were made. |

The numerical reference checks use the original validator's threshold of 0.1% relative error with a `1e-9` absolute SI floor. The archived netlists, answer key and protocol retained their original bytes. The checks cover simulation measurements, including signed currents and transient threshold crossings. The kit specifies separate metrics for the 10 development and 20 test photos. See the [offline recognition input check](../RECOGNITION_V111.md) and the original archive's `manifest.json` and `INSTRUCTIONS.md` for the drawing, capture and annotation requirements.

- [App engine results and method](kit-intake-2026-11-26.md)
- [Original validator report](native-reference-2026-11-26.md)
