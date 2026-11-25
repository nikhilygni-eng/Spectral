<!-- DRAFT by Claude. Each task should be executed in Kiro and logged in KIRO_LOG.md. -->
# Tasks: recognition correction workflow

- [ ] 1. Map the existing Task 3 recognition schema to `RecognizedComponent`, writing an adapter instead of changing the schema. _Req 1_
- [ ] 2. Port `core/` (validate, netlist, solver) from the Claude contribution package and run its 49 tests in the repo. _Req 2, 3_
- [ ] 3. Correction event log, tap counter and undo, with unit tests for undo of each event kind. _Req 1.5, 2.4_
- [ ] 4. Inspector: alternatives as chips, "Looks right", kind switch, value field with SPICE parse and "M" warning. _Req 1, 4_
- [ ] 5. Auto-advance to the next flagged part, ordered by answer impact, with a test on the RC sample. _Req 1.3_
- [ ] 6. Validation → suggested fix actions (table in design.md), with one test per code. _Req 2.3_
- [ ] 7. Answer gating on the ngspice result, with an engine label, plus tests for each refusal path. _Req 3_
- [ ] 8. Playwright e2e: load a sample, fix 2 flags, check an answer, assert the verdict text; run 5× to catch flakiness. _all_
- [ ] 9. Tap logging for the recognition benchmark (blocked until real photos exist). _Req 5_
