---
inclusion: always
---
<!-- DRAFT by Claude. Reconcile with the real stack on the laptop before use — the existing Task 0–3 code was not visible when this was written. -->
# Spectral — tech

- TypeScript (strict) everywhere; React for the UI.
- Simulation: ngspice compiled to WebAssembly, run in a Web Worker with a hard timeout (terminate the worker; never block the UI thread). Native ngspice is used for benchmark validation.
- Preview solver: linear MNA (R, C, L, V, I) in `core/`, used for ghost probes while editing. Its numbers carry a "preview" label.
- Netlists are produced only by the deterministic emitter. It validates first, sorts elements, and refuses names outside `[A-Za-z0-9_]`, so there is no injection of `.include`/`.control`.
- SPICE units: `M` = milli and `MEG` = mega. Any recognizer or UI path that accepts "M" must warn.
- Tests: `node:test` via `tsx`. Property tests use a seeded PRNG and print the seed on failure.
- No network calls at runtime except loading static assets. No API keys in the client.
