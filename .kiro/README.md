<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# .kiro in this repository

Everything here was **written by Claude as drafts**, so the project is Kiro-ready. **No Kiro session has run on this repository yet** (see `/KIRO_LOG.md`).

How to make it genuine Kiro work (do this in Kiro, on the laptop):
1. Open the repo in Kiro; confirm steering files load (Kiro shows active steering).
2. For each spec, ask Kiro to review/regenerate requirements → design → tasks from the code and docs; keep Kiro's version and note differences in KIRO_LOG.md.
3. Check the hook format your Kiro version reads (v1 JSON here); have Kiro create one hook itself and compare.
4. MCP: `spectral-bench` points at `bench/frozen` with `SHA256SUMS.json`. If the kit uses a different manifest, update `SPECTRAL_BENCH_MANIFEST`. Note: the MCP server's manifest parser accepts sha256sum text and `{files:[...]}` JSON; verify it against the real kit first.
5. Execute the open tasks (live smoke test, Task 3 translator, frozen-kit run, 30-photo benchmark) with Kiro and log every run.
