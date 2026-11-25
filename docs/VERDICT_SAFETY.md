# Verdict safety: when Spectral may say "correct"

*By Claude, 2026-11-25. Implemented in `core/src/grade.ts`, tested in `core/test/grade.test.ts` (18 tests). The prototype UI uses this function and has no grading logic of its own.*

**Rule:** a verdict (correct / close / incorrect) is given only if **every** check below passes. Otherwise the result is `withheld`, and **all** the reasons are listed so the student knows what to fix. A withheld result never shows a reference value.

| # | Check | Withheld code | Why |
|---|---|---|---|
| 1 | No validation errors (ground, floating parts, DC path, voltage loops, values, names) | CIRCUIT_INVALID | There's no trustworthy reference |
| 2 | Validation warnings acknowledged by the user (e.g. a dangling wire end) | UNACKNOWLEDGED_WARNINGS | Warnings are often missed wires |
| 3 | No unconfirmed low-confidence readings | UNCONFIRMED_PARTS | The answer may depend on them |
| 4 | No unresolved ambiguous junctions | AMBIGUOUS_JUNCTIONS | The topology itself is uncertain |
| 5 | No unsupported parts (diode, BJT, op-amp, …) | UNSUPPORTED_PARTS | The preview solver can't model them |
| 6 | If a reference circuit is supplied, the matcher proved `match` | MATCH_NOT_PROVEN | Covers mismatch, ambiguous and inconclusive |
| 7 | The engine is allowed (`requireEngine: "ngspice"` refuses preview) | ENGINE_NOT_ALLOWED | Final grading can demand ngspice |
| 8 | Simulation succeeded | SIMULATION_FAILED | Singular, timeout, step limit, … |
| 9 | The asked quantity exists (node or part present, time inside the run, right analysis) | MEASUREMENT_UNAVAILABLE | |
| 10 | **Transient result converged:** re-solving at half the time step changes the answer by ≤ ¼ of the "correct" tolerance | NUMERICAL_UNCERTAINTY | Backward Euler error is first order, so a coarse step could flip a verdict |

**Answer parsing** follows human SI rules, not SPICE: `m` is milli and `M` is mega, and the parser is case-sensitive. It accepts "3.9", "3.9 V", "3900 mV" and the unicode minus sign. It rejects thousands separators, commas used as decimals, and the wrong unit (for example "mA" for a voltage question); those return `invalid_input`, never a verdict.

**Bands** are placeholders: correct ≤ 2%, close ≤ 10%, with an absolute floor of 1e-6 so that answers near zero don't divide by zero. Use the course's or the kit's tolerances. Every verdict message names the engine that produced the reference.

**Tests that pin this down:** one test per withheld code, combined reasons, near-zero references (a balanced bridge), current direction, and a property test: **all 217 combinations of doubt flags and answers** are withheld.

**UI consequences in the prototype:**
- The answer check lists every withheld reason.
- There's an "I've checked these" button for warnings.
- An uncertain crossing gets a "Connected / Just crossing" question card.
- After the topology is edited, the templated "Why" explanation is withdrawn, because it was written for the drawn circuit.
