<!-- DRAFT by Claude. -->
# Design: simulation, ghost probes and waveforms

```
UI edit ──► validate() ──► preview solve (main thread, <5 ms) ──► ghost probes update
                 │
                 └─► toNetlist() ──debounce 300ms──► sim.worker (ngspice-WASM)
                                                       │  postMessage({netlist, id})
                                                       ▼
                                          raw vectors ─► parse ─► SimResult{engine:"ngspice"}
                                                       │
                                     timeout 5 s → worker.terminate(); new Worker()
```

- **Two engines, one result shape.** `{engine, type, time?, voltages, currents}`. The UI always shows `engine`.
- **Stale results.** Each request has an increasing id, and the UI ignores results whose id is not the latest.
- **Preview vs ngspice disagreement.** For linear R, C, L, V, I circuits they should agree to within the BE discretisation error. A difference above 1% on a linear circuit is logged as a bug, which gives a free cross-check.
- **Output parsing.** Prefer `.control` + `wrdata`, or the shared-library vector API if the WASM build exposes it, over scraping stdout. Which ngspice-WASM build to use is an open decision (see TECH_REVIEW risk R2).
