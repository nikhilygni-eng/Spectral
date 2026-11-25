# Spectral technical review

*By Claude, 2026-11-25. Based on the project brief, the prototype built in this session, and general engineering judgement. The laptop code (Tasks 0–3) was **not** visible, so risks that depend on it are marked "verify".*

**Bottom line:** the highest risk is not the UI or SPICE. It is **recognition accuracy on real photos**, followed by **getting ngspice-WASM running reliably in the browser**. Both need the laptop and real photos. Everything in the correction flow should assume recognition will be wrong often, and make being wrong cheap.

## 1. Architectural risks (ranked)

| # | Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|---|
| R1 | Recognition misses wires, junction dots or ground on real pencil photos | Demo fails and the ≥70% target is missed | High | Strong correction UX (§3); validator turns topology errors into one-tap fixes; constrain inputs (dark pen, white paper, one circuit per photo) and say so in the UI; demo with a photo you have tested |
| R2 | ngspice-WASM build: availability, size (several MB), license, output parsing | No in-browser simulation | Medium | Decide the build **this week**. Fallbacks in order: (a) WASM in worker; (b) native ngspice behind a local dev server for the demo, labelled; (c) preview solver only, with grading disabled. Never present preview numbers as ngspice's |
| R3 | 30 real circuit photos don't exist yet | Recognition benchmark blocked; no honest accuracy number | High | Photograph them now (phone is enough): 30 drawings × 1 photo, varied lighting. Without them, submit with "recognition benchmark: not yet run" rather than a guess |
| R4 | Graph matcher equivalence rules (Task 4) ambiguous: series order, redrawn layouts, node naming | False "wrong answer" verdicts | Medium | Canonicalise before matching (merge wire-only nodes, sort parallel elements); make equivalence explicit in the spec; property tests for invariance (PROPERTY_TESTING §B2) |
| R5 | Task 3 schema differs from this prototype's model | Integration friction | Medium (verify) | Adapter layer (`docs/INTEGRATION.md`); never change the frozen schema to fit the UI |
| R6 | Silent unit errors (`M` vs `MEG`, µ read as u or m) | Results off by 10⁹ with no error | Medium | Parser flags `M`; recognizer outputs unit tokens separately; sanity range per kind (e.g. R outside 0.1 Ω–100 MΩ → flag) |
| R7 | LLM explanation states numbers that disagree with the simulation | Destroys trust, and judges notice | Medium | The LLM gets simulation values as structured input and must quote them; post-check that every number in its text appears in the result set (±1%), otherwise fall back to template text |
| R8 | Tight timeline (Dec 4 deadline, single developer, laptop currently unavailable) | Unfinished core flow | High | Freeze scope: RC + divider + bridge + one op-amp-free transient. Cut AI explanations before cutting correction or simulation |
| R9 | Evidence integrity: Kiro vs Claude authorship blurred | Disqualification or credibility risk | Low if disciplined | `evidence-honesty.md` steering, Stop hook log, the clear labels in this package |
| R10 | Mobile performance: SVG re-render plus solver on each edit | Laggy demo on a phone | Low | Preview solve is 0.2–7 ms in headless Chromium here; debounce ngspice; memoise the SVG |

## 2. Handling recognition errors

Treat the recognizer as a **proposal engine**, not an oracle.

1. **Calibrated confidence.** Raw detector scores are not probabilities. On the 30-photo set, fit a simple calibration (isotonic or temperature) so that a stated 0.6 means right about 60% of the time. Set the flag threshold (prototype: 0.8) from the calibration curve so most errors are flagged without flagging everything.
2. **Alternatives, not just a score.** For each part, return the top 2–3 readings: kind alternatives (C vs R) and value alternatives (4.7 vs 4.7k vs 47k). A correction is then a tap rather than typing.
3. **Topology from validation.** Many recognition errors show up as electrical impossibilities: no ground, a floating island, a node reached only through capacitors, dangling ends. `core/validate.ts` already detects these. The next step is mapping each to a concrete fix (spec design table).
4. **Plausibility priors.** Flag values outside typical ranges, and E-series mismatches (4.6k is suspicious, 4.7k is not).
5. **Answer-aware ordering.** Ask the user first about the parts that change the asked quantity. A sensitivity check is cheap: re-solve with each alternative and see whether the answer moves.
6. **Graceful bail-out.** After 3 failed corrections, offer manual schematic entry (the same editor without a photo). A student should never be stuck.

## 3. Failure handling and correction workflow

| Stage | Failure | What the user sees | Recovery |
|---|---|---|---|
| Upload | Not an image, too large, very dark | "That photo is too dark to read. Retake in daylight or with flash." | Retake; sample circuits always available |
| Recognize | Nothing detected | "No circuit found." Tips: dark pen, plain paper, fill the frame | Retake, or draw manually |
| Recognize | Low confidence | Dashed coral halo, "needs confirmation", alternatives as chips | One tap per doubt; auto-advance |
| Validate | Topology error | Message naming nodes and parts, highlighted on the canvas | Suggested fix button; undo |
| Netlist | Invalid name or value | Inline field error; no netlist emitted | Edit the value |
| Simulate | Timeout, singular matrix, step limit | "Simulation stopped: …" with the code; no numbers shown | Fix or undo; worker restarts automatically |
| Check | Unconfirmed parts or errors | "Not judging yet: confirm R2 and C1" | Confirm, then re-check |
| Check | Engine mismatch (preview vs ngspice differ > 1%) | Grade with ngspice and log the discrepancy | Bug report |

Principles: every failure says **what** happened, **why it matters**, and **the next action**. No stage shows a number from a failed stage, and Undo always works.

## 4. Prioritised implementation checklist

**P0: the demo cannot work without these**
1. ☐ Restore laptop access and run the existing Task 0–3 tests; record exact results in `KIROWEEN_STATUS.md` *(laptop)*
2. ☐ Re-run the native ngspice benchmark on the 15 reference netlists and record the real count. A 42/42 checksum result is not simulation correctness *(laptop)*
3. ☐ Integrate `core/` (validate, netlist, preview solver) with an adapter to the Task 3 schema; run its 49 tests in the repo *(laptop + Kiro)*
4. ☐ Task 4 graph matcher, specified in Kiro after verifying the reference data *(laptop + Kiro)*
5. ☐ Choose an ngspice-WASM build, worker wrapper and timeout; get the divider netlist running in the browser *(laptop + Kiro)*
6. ☐ Recognition pipeline producing the RecognizedComponent shape, end-to-end on at least 3 of your own photos *(laptop)*
7. ☐ Port the prototype UI (canvas, inspector, probes, waveforms, answer check) onto real recognition and ngspice results

**P1: needed to win**
8. ☐ Photograph the 30-image recognition set and run the benchmark: report exact success at ≤2 taps, even if it is below 70%
9. ☐ Validation → suggested-fix buttons
10. ☐ Playwright e2e of the demo path, run 5× in a row
11. ☐ README, architecture doc, real benchmark report, `.kiro` evidence, `KIRO_LOG.md`
12. ☐ Deployment (static hosting; nothing paid without approval)
13. ☐ Record the demo video (storyboard in `docs/DEMO_STORYBOARD.md`)

**P2: if time allows**
14. ☐ Grounded LLM explanation with a numeric post-check (R7)
15. ☐ Sensitivity-ordered flag review
16. ☐ fast-check migration for shrinking
17. ☐ Phone canvas zoom/pan (schematic text is small at 390 px; see HANDOFF known issues)
