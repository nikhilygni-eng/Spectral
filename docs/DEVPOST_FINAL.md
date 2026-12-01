# Devpost: final copy-ready text (1 Dec 2026)

Prepared by Claude from verified results only. **All three links are filled in. [Square brackets] mark the only owner decisions left.**
Deadline: 4 Dec 2026, 2:00 pm PT (5 Dec, 03:30 IST); internal target 3 Dec, 03:30 IST.

**Project name:** Spectral

**Tagline:** One smudged resistor can make every answer wrong. Spectral reads a hand-drawn circuit, asks before it
guesses, simulates it with two engines, and grades only when nothing is in doubt.

**Category:** Frankenstein: a hand-drawn sketch, a vision pipeline, a browser solver and the Berkeley SPICE lineage
(native ngspice) stitched into one checker. [Add Best Student Project only if eligible.]

**Links:** App https://spectral-judge.onrender.com · Repo https://github.com/nikhilygni-eng/spectral-kiroween · Video https://youtu.be/d84BVUamKy4

## Inspiration
Electronics students sketch circuits on paper, but checking an answer means redrawing the circuit in a simulator.
One misread value gives a confident wrong answer. We wanted a checker that is honest about what it doesn't know.

## What it does
- **Confirm, don't guess.** Every part carries a confidence. A smudged "1k or 10k" is flagged, and each choice
  previews its answer: 4.97 V or 6.67 V at the same node.
- **Two engines.** A TypeScript solver in the browser updates on every edit; the server runs native **ngspice** as an
  independent cross-check.
- **Grades only when nothing is in doubt.** One gate withholds the verdict for 14 coded reasons, among them an
  unconfirmed part, an ambiguous junction, engines disagreeing, or a stale or missing cross-check. It never reveals
  the expected value while withholding.
- **No stale answers.** Verdicts and cross-checks are bound to a hash of the exact circuit. Edit a resistor and the
  old grade disappears at once. The progress bar shows where you are and how the last check went (✓, ✗ or !).
- **Photo recognition, honestly labelled.** A server-side vision pipeline (Claude and Gemini adapters) and a frozen
  30-photo benchmark are built and tested against local fakes. **No real-photo accuracy is claimed yet.**
  [Replace with the scored v1.1.1 result only if the benchmark run is completed and scored.]

## How we built it
- TypeScript throughout: circuit model, validator, SPICE netlist emitter, preview solver and grader; a Node server
  with rate and spend limits and sandboxed ngspice; a single-file React UI.
- **348 unit, integration and property tests** and **434 browser checks** on desktop Chrome and an emulated Pixel 7
  (360–412 px widths), with 0 blocking accessibility findings. Property tests push random resistor networks through
  both engines.
- A frozen 15-circuit kit: all 42/42 reference values match across the kit's validator, native ngspice and the
  in-browser solver.
- Deployed free on Render from a hardened Docker image with ngspice.

## How we used Kiro
*Every claim is backed by Kiro's own session records in `docs/kiro-evidence/` (counts only, no chat text).*
- **Spec-driven development (16 Nov, Kiro IDE 1.4.178, spec mode).** We gave Kiro our benchmark-harness
  requirements. Kiro generated the 965-line design and a 13-group task plan, revised both for six architecture
  defects we raised, and checked them with `validate_spec_format`. Then it implemented Task 0: the package skeleton
  plus AST import-isolation tests proving the model-calling code can never import the answer key (6/6 pass).
  66 tool calls, 2 sub-agents, 26 permission prompts answered by us.
- **Regression tests on the app (29 Nov, agent session).** Kiro read our `.kiro` specs and the grading code and wrote
  7 regression tests proving that editing a resistor clears the previous grade (core 117/117, browser demo 33/33,
  stale-result 31/31 with ngspice). 47 tool calls.
- **A UI fix on the app (1 Dec, agent session).** Kiro moved the progress-bar logic into a pure, tested function so
  the bar shows the Check step after every answer (✓, ✗ or !) and no longer marks Upload and Recognize as done for
  built-in samples. It wrote 32 unit tests and a 60-check browser test across four screen widths, and wrote the
  feature's spec afterwards in `.kiro/specs/progress-stepper/`. The repo's own Kiro hooks ran during the session
  (secret scan 25 times, evidence log twice). 98 tool calls.
- **Review loop:** Claude reviewed and re-ran every Kiro change independently before merging it; in the 1 Dec change
  that review added an accessible "done" status for screen readers and removed dead code.
- **Steering and specs** live in `.kiro/`: 8 steering files and 9 specs. Kiro wrote the benchmark-harness and
  progress-stepper specs; the others were written with Claude.

## Challenges
- SPICE suffixes: "1M" means milli in SPICE but mega to students; the unit parser flags a bare M.
- Making engine disagreement understandable, not just detected.
- Keeping a benchmark honest: frozen inputs, pinned hashes, and an answer key the model-calling code provably cannot
  import.

## Accomplishments
- 42/42 frozen reference values match with both engines.
- A grader that would rather say "Not judging yet" than be confidently wrong.

## What's next
Run the real 30-photo benchmark, test on physical phones, add branch-current questions cross-checked by ngspice,
nonlinear parts and an offline classroom mode.

## Built with
TypeScript, React, Node.js, ngspice, Kiro, Claude (Anthropic), Playwright, sharp, Docker, Render, Model Context
Protocol, eecircuit-engine.

## Disclosures
- **AI assistance:** Claude (Anthropic) wrote most of the code and documentation. Kiro's contributions are listed
  above; commit history, file headers and `docs/kiro-evidence/` say who wrote what.
- **Project history:** the repository's first commit (25 Nov 2026) imports "Spectral V4". [Confirm and keep:
  "Versions 1–3 were developed in Claude sessions during the submission period; no work predates 30 Oct 2026."]
- **Third-party software:** ngspice (under its own licence), eecircuit-engine 1.9.0, React, sharp, Playwright; fonts
  under the SIL Open Font License.
- **APIs:** Claude and Gemini vision adapters exist; no live vision call has been made. [Change only if the benchmark
  was run: model ID and request count.]

## Testing instructions (the form's field)
Open https://spectral-judge.onrender.com. It is free with no sign-in; the free host can take about a minute to wake.
Under "Judging?", choose Open the Wheatstone bridge sample. (1) Tap R4 and choose 10 kΩ: nodes a and b read 6.67 V.
(2) Type 6.67 and press Check: it matches. (3) Open Parts list and set R2 to 1k: the previous verdict disappears at
once. (4) Check 6.67 again (doesn't match), then 5.19 (matches). (5) Press Cross-check with ngspice: "✓ Engines
agree", and the grade says it was cross-checked. Photo upload is off on the live app: no vision calls, no costs.
Tested on desktop Chrome and an emulated Pixel 7 phone.
