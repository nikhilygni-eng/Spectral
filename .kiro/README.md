<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# .kiro in this repository

Everything here was **written by Claude as drafts**, so the project is Kiro-ready. **The app's drafts here have not yet been run through Kiro.** Genuine Kiro output: `specs/benchmark-harness/design.md` and `tasks.md` (2026-11-16) (see `/KIRO_LOG.md`).

How to make it genuine Kiro work (do this in Kiro, on the laptop):
1. Open the repo in Kiro; confirm steering files load (Kiro shows active steering).
2. For each spec, ask Kiro to review/regenerate requirements → design → tasks from the code and docs; keep Kiro's version and note differences in KIRO_LOG.md.
3. Check the hook format your Kiro version reads (v1 JSON here); have Kiro create one hook itself and compare.
4. MCP: `spectral-bench` reads the official archive `bench/incoming/Spectral_benchmark_kit_v1.1.1.zip`, verified against its pinned SHA-256 on every call. It also checks the optional extracted copy `bench/frozen/v1.1.1`. This has been checked against the real kit outside Kiro (docs/KIRO_EVIDENCE.md). Start it from Kiro and log the result.
5. Execute the open tasks (live smoke test, Task 3 translator, frozen-kit run, 30-photo benchmark) with Kiro and log every run.
