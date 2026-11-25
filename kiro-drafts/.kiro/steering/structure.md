---
inclusion: always
---
<!-- DRAFT by Claude. Paths are a proposal; adjust to the existing repo layout. -->
# Spectral — structure

```
bench/            frozen benchmark kit v1.1.1 — READ ONLY (answer keys, thresholds, reference netlists, manifest)
core/             circuit model, validation, netlist emitter, preview solver (pure TS, no DOM)
recognition/      image → candidate graph (+ confidences, alternatives)
matcher/          deterministic graph matching against references (Task 4)
sim/              ngspice-WASM worker wrapper, result parsing
app/              React UI (canvas, inspector, probes, waveforms, answer check)
tools/            dev tools, incl. spectral-bench MCP server
docs/             architecture, benchmark report, demo script
KIRO_LOG.md       dated log of Kiro sessions: what Kiro did, what a human or Claude did, tests run with exact counts
```

Rules:
- Nothing under `bench/` is edited, regenerated or "fixed". If it looks wrong, write it up in `docs/BENCH_ISSUES.md`.
- `core/` must not import from `app/`.
