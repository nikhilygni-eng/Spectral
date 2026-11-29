# Devpost: final copy-ready text (Kiroween 2026)

Prepared by Claude on 2026-11-29 from verified results only. **⟨Angle brackets⟩ mark the only slots left**; fill
or delete them before submitting. The deadline is 4 Dec 2026, 2:00 pm PT (5 Dec, 03:30 IST). This supersedes the
copy-ready fields in `DEVPOST_DRAFT.md`, which keeps the rules analysis.

**Project name:** Spectral
**Tagline:** A hand-drawn circuit, stitched back to life: read, confirmed, simulated by two engines, and graded only
when nothing is in doubt.
**Category:** Frankenstein ⟨add the student prize only if eligible⟩
**App URL:** https://spectral-judge.onrender.com
**Repository:** ⟨public repo URL, once published⟩
**Video:** ⟨new YouTube URL⟩ (the earlier 102-second video, https://www.youtube.com/watch?v=l5lT3MkGdDk, also works)

## Inspiration
Electronics students sketch circuits on paper, but checking a homework answer means redrawing the circuit in a
simulator, where a misread value silently gives a confident wrong answer. We wanted a checker that is honest about
what it doesn't know.

## What it does
- **Confirm, don't guess.** Every part carries a confidence. An uncertain reading, such as a smudged "1k or 10k",
  is flagged, and each alternative previews the answer it would give.
- **Two engines.** A TypeScript modified-nodal-analysis solver in the browser updates on every edit; the server runs
  native **ngspice** as an independent cross-check.
- **Grades only when nothing is in doubt.** One gate withholds the verdict for 14 coded reasons: unconfirmed parts,
  ambiguous junctions, numerical doubt, a missing or stale cross-check, or the engines disagreeing. It never reveals
  the expected value while withholding.
- **No stale answers.** Every verdict and cross-check is bound to a hash of the exact circuit. Edit a resistor and
  the old grade disappears at once.
- **Photo recognition, honestly labelled.** A server-side vision pipeline and a frozen 30-photo benchmark are built
  and tested against local fakes. ⟨Replace with the scored v1.1.1 result if the owner's benchmark run completes;
  otherwise keep: "No real-photo accuracy is claimed yet."⟩

## How we built it
- TypeScript throughout: circuit model, validator, SPICE netlist emitter, preview solver and grader (`core/`); a Node
  server with rate and spend limits and sandboxed ngspice (`recognition/server`); a React single-file UI.
- **307 unit, integration and property tests** (core 110, recognition 156, MCP server 5, native SPICE 19, frozen-kit
  integration 17), plus browser suites on desktop and an emulated Pixel 7: judge demo 33/33, first-time judge
  31/31, stale-result 31/31, bridge regrade 19/19, 0 blocking accessibility findings.
- Property tests run random resistor networks through both engines.
- A frozen 15-circuit kit: all **42/42** reference values match across the kit's validator, native ngspice 45.2 and
  the in-browser solver.
- Deployed on Render's free plan from a hardened Docker image with ngspice.

## How we used Kiro
*(Every claim here is backed by Kiro's own session records in `docs/kiro-evidence/`.)*
- **Spec-driven development (2026-11-16, Kiro IDE 1.4.178, spec mode).** We gave Kiro our benchmark-harness
  requirements. **Kiro generated the 965-line design and a 13-group task plan**, revised both for six architecture
  defects we raised, and checked them with `validate_spec_format`. It worked under three steering files.
- **Kiro wrote code.** Kiro implemented Task 0 of that plan: the package skeleton and AST import-isolation tests that
  prove the model-calling code can never import the answer key. The session recorded 66 tool calls and 26 permission
  prompts the owner answered. Claude Code implemented Tasks 1–3 from Kiro's plan.
- **Agent session on the app (2026-11-29, Kiro IDE, vibe mode).** We asked Kiro to verify, using the existing `.kiro`
  specs and the Wheatstone demo, that editing a resistor clears the previous grade. Kiro read the specs and the
  grading code, **wrote 7 regression tests** (key sensitivity for all six bridge components, stale agreeing and
  disagreeing checks, the unconfirmed-R4 flow, the balanced bridge), ran the core suite (117/117) and the browser
  demo and stale-result suites with ngspice (33/33, 31/31), and recorded its work in the specs' task lists. 47 tool
  calls. We then reproduced every result independently and added a browser test for the same behaviour.
  ⟨Keep this bullet only after accepting Kiro's changes in the Kiro window.⟩
- **Steering and specs** live in `.kiro/`: 8 steering files and 8 specs. The app's hooks and MCP server are configured,
  but we don't claim Kiro ran them, because no session record shows it.

## Challenges
- SPICE suffixes: "1M" means milli in SPICE but mega to students. The unit parser flags a bare M.
- Making engine disagreement understandable rather than just detected.
- Keeping a benchmark honest: frozen inputs, pinned hashes, and an answer key the model-calling code provably can't
  import.

## Accomplishments
- 42/42 frozen reference values match with both engines.
- A grader that would rather say "not judging yet" than be confidently wrong.

## What's next
Run the real 30-photo benchmark ⟨if not done⟩, test on physical phones, add nonlinear parts and an offline classroom mode.

## Built with
TypeScript, React, Node.js, ngspice, Kiro, Claude (Anthropic), Playwright, sharp, Docker, Render, Model Context
Protocol, eecircuit-engine.

## Disclosures
- **AI assistance:** Claude (Anthropic) wrote most code and documentation; Kiro's contributions are listed above and
  recorded in `docs/kiro-evidence/`. Commit history and file headers say who wrote what.
- **Third-party software:** ngspice, eecircuit-engine 1.9.0, React, sharp, Playwright; fonts under the SIL OFL.
- **APIs:** a Claude vision adapter and a Gemini adapter exist. ⟨"No live call has been made", or the benchmark's
  actual model and request count.⟩
