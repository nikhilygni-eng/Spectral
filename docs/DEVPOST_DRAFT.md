# Devpost submission draft: Spectral (V6)

*Claude's draft. Before submitting:*
- *Check every requirement against the **official 2026 Kiroween rules page**. I couldn't open it from the cloud session. A public listing confirms the December 4, 2026 deadline and a Best Frankenstein prize, but the judging criteria below are unverified.*
- *Fill ⟨angle brackets⟩ only from logged runs, or delete the sentence.*
- *Describe Kiro usage only from KIRO_LOG.md.*

**Tagline:** A pencil circuit, stitched back to life: read, corrected, simulated twice, and graded only when both hearts agree.

**Category:** Frankenstein

## Inspiration
It's 1 a.m. and the circuit is solved on paper. Is 3.9 V right? Simulators make you redraw everything in CAD, and answer keys give a number but no understanding. Every "AI homework checker" we tried would confidently mark a wrong reading as right. We wanted the sketch you already have to become something you can probe, and a checker that knows when it doesn't know.

## What it does
- **Reads a hand-drawn circuit** from a photo and **flags exactly what it isn't sure about**, with one-tap alternatives that show the answer each would produce.
  - *Status:* built and tested against a fake vision API. **Live recognition has not been tested yet**, and the demo's recognition flow is a labelled mock unless stated otherwise.
- **Simulates it twice:**
  - an instant TypeScript solver in your browser, which drives live ghost probes and waveforms;
  - **ngspice**, the Berkeley SPICE engine, on the server.
- **Grades only when everything agrees.** A single gate withholds the verdict for 14 reasons, including unconfirmed parts, ambiguous wire crossings and numerical doubt. The newest reason is **`ENGINE_DISAGREEMENT`**: if the two simulators disagree, grading pauses and a banner explains why.
- **No stale answers:** every result is bound to a fingerprint of the exact circuit. Edit anything and old results are discarded, even ones still computing.
- **Ghost probes:** hover or focus a wire to preview its voltage, tap to pin it. Probe pills show ✓ when cross-checked and ? when disputed.

## The Frankenstein part
Spectral is a chimera of things that were never meant to touch:
- **Graphite on paper:** analog, smudged, ambiguous.
- **A vision model** that turns pencil strokes into a validated component graph, never "repaired".
- **ngspice**, a C engine from the 1980s SPICE lineage, running natively behind a passcode-guarded API.
- **A modern TypeScript MNA solver**, the second heart, beating in the browser.
- **A React canvas** where ghosts float over live wires.
- **Kiro**, orchestrating specs, steering, hooks and a custom MCP server that guards a frozen benchmark.

The monster's defining trait: **two hearts, one pulse**. Spectral trusts neither engine alone, and when they fall out of sync it refuses to pretend.

## How we built it
- **Kiro:** ⟨only from KIRO_LOG.md: which specs Kiro generated or refined, which hooks ran, MCP usage⟩.
- Much of the engineering was first written with Claude (Anthropic) as an assistant, then reviewed and integrated in Kiro. **KIRO_LOG.md records exactly which is which.**
- **Testing:** 400+ automated checks.
  - property tests: KCL, Tellegen, passivity, linearity, the maximum principle, 150 random networks compared with ngspice, 2,000 hostile netlists for injection;
  - Playwright browser tests (one induces engine disagreement with a skewed real ngspice);
  - an accessibility audit;
  - CI with five jobs, including a hardened-container check.
- **Security:**
  - the passcode guards both the paid vision endpoint and the CPU-heavy simulator;
  - hash-based CSP;
  - the container is read-only and non-root, with all capabilities dropped.
  - V6 also found and fixed a netlist-injection gap in waveform validation.

## Challenges
- SPICE units: "1M" is one *milli*ohm in SPICE but "mega" to a student. We handle both, explicitly.
- ngspice exits with status 0 even when an analysis fails, so we classify failures from its log text.
- Making disagreement *understandable*, not just detected.
- ⟨laptop-side challenges⟩

## Accomplishments
- ⟨N⟩ / 15 reference circuits on the frozen kit v1.1.1 match the answer keys with ⟨engine⟩. *Only after the kit run; otherwise delete.*
- ⟨X⟩ % of 30 real photos correct within ≤ 2 taps. *Only if measured; otherwise write "recognition benchmark in progress".*
- Preview and ngspice agree to 1e-6 on 150 random networks (ngspice 26, 39, 42).

## What's next
Nonlinear parts (diodes, transistors) in the correction UI; TA dashboards; classroom offline mode.

## Built with
Kiro · TypeScript · React · ngspice · Node.js · sharp · Claude vision (server-side) · Model Context Protocol · Playwright · Docker · GitHub Actions

## Submission checklist
- ☐ Rules re-read on the official 2026 page (requirements, license, video length, the `.kiro/` directory)
- ☐ Repo visibility changed only with the owner's approval (it's private now)
- ☐ Demo video uses no placeholders and labels the mock or skewed scenes
- ☐ KIRO_LOG.md has real Kiro sessions
- ☐ The owner presses submit
