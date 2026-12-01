<!-- Written by Claude (2026-11-25, updated 2026-12-01). Kiro's own work is listed below and in KIRO_LOG.md. -->
# .kiro in this repository

Most steering files and specs here were written by Claude. Kiro wrote the `benchmark-harness` spec and its Task 0 code (spec mode, 16 Nov), the bridge regression tests (29 Nov) and the `progress-stepper` logic, tests and spec (1 Dec, with the repo's `secret-scan` and `evidence-log-on-stop` hooks running); records in `docs/kiro-evidence/`. The other steering files and specs are Claude-authored.

How to make it genuine Kiro work (do this in Kiro, on the laptop):
1. Open the repo in Kiro; confirm steering files load (Kiro shows active steering).
2. For each spec, ask Kiro to review/regenerate requirements → design → tasks from the code and docs; keep Kiro's version and note differences in KIRO_LOG.md.
3. Check the hook format your Kiro version reads (v1 JSON here); have Kiro create one hook itself and compare.
4. MCP: `spectral-bench` reads the official archive `bench/incoming/Spectral_benchmark_kit_v1.1.1.zip`, verified against its pinned SHA-256 on every call. It also checks the optional extracted copy `bench/frozen/v1.1.1`. This has been checked against the real kit outside Kiro (docs/KIRO_EVIDENCE.md). Start it from Kiro and log the result.
5. Execute the open tasks (live smoke test, Task 3 translator, frozen-kit run, 30-photo benchmark) with Kiro and log every run.
