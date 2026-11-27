# Benchmark results

| Check | Nov 26, 2026 cloud run |
|---|---:|
| Original kit validator running the 15 frozen netlists with ngspice 44.2 | 42/42 |
| App native ngspice 44.2 runner against the frozen references | 42/42 |
| App preview solver against the frozen references | 42/42 |
| **Nov 27 (historical):** kit validator with the then Docker release image's ngspice 39.3 (Debian 12) | **0/42**. Every circuit exits 1 ("no simulations run"); diagnosed as an exit-status issue, and all 42 values are within tolerance when the exit status is ignored ([report](docker-image-reference-2026-11-27.md)) |
| **Nov 27, current release image:** kit validator, unchanged, with the **Docker release image's** ngspice 44.2 (Debian 13). This is required in CI | **42/42** (run 45997888488) |
| Real-photo recognition benchmark | Pending. The original kit has zero photos and no live provider calls were made. |

The numerical reference checks use the original validator's threshold of 0.1% relative error with a `1e-9` absolute SI floor. The archived netlists, answer key and protocol retained their original bytes. The checks cover simulation measurements, including signed currents and transient threshold crossings. The kit specifies separate metrics for the 10 development and 20 test photos. See the [offline recognition input check](../RECOGNITION_V111.md) and the original archive's `manifest.json` and `INSTRUCTIONS.md` for the drawing, capture and annotation requirements.

- [App engine results and method](kit-intake-2026-11-26.md)
- [Original validator report](native-reference-2026-11-26.md)
- [Release-image run and diagnosis](docker-image-reference-2026-11-27.md)
