---
inclusion: fileMatch
fileMatchPattern: "core/**/*.ts"
---
<!-- DRAFT by Claude. Brace globs may not be supported in fileMatchPattern; duplicate this file for sim/ and matcher/ if needed. -->
# Simulation correctness

When editing netlist, solver or simulation code:
- Run the golden-netlist and property tests before you finish. Property failures print a seed; add that seed as a fixed regression case.
- Keep SPICE sign conventions: `i(Vx)` is positive when current flows into the + node through the source, so a source delivering power reads negative.
- PULSE with `tr=0`/`tf=0`: ngspice uses TSTEP, and the preview solver mirrors this. Do not "simplify" it away.
- Transient analysis starts from the DC operating point unless `UIC` is explicitly requested.
- Every simulation path returns a typed error (`INVALID_CIRCUIT`, `SINGULAR`, `STEP_LIMIT`, `TIMEOUT`, `NON_FINITE`, `BAD_ANALYSIS`). Never return NaN and never throw into the UI.
- Comparing to references: use the tolerance defined in the frozen benchmark kit, never a new one.
