# Devpost submission draft: Spectral

*Draft by Claude. Placeholders in ⟨angle brackets⟩ must be filled with verified facts from the laptop run, or the sentence must be removed. Check the category list and judging criteria against the live 2026 Kiroween rules page before submitting. The criteria referenced here are from the 2025 edition.*

**Tagline:** Your pencil circuit, brought back to life: recognised, corrected, simulated with real SPICE, and checked.

**Category:** Frankenstein

## Inspiration
Every electronics student knows the late-night moment: the circuit is solved on paper, but nothing tells you whether the answer is right. Simulators exist, but they need you to redraw everything in a CAD tool. Answer keys give a number, not understanding. We wanted the sketch you already have to become something you can probe.

## What it does
- Photograph or upload a hand-drawn circuit.
- Spectral recognises components, values and wires, and **flags what it isn't sure about**, offering one-tap alternatives.
- The corrected circuit becomes a SPICE netlist and is simulated with **ngspice** ⟨in the browser via WebAssembly — verify⟩.
- **Ghost probes:** tap any wire to see its voltage; scrub through time on the waveform.
- **Answer checking that knows its limits:** it won't grade you while any part your answer depends on is unconfirmed, or while the circuit is electrically invalid.
- Explanations ⟨grounded in the simulation values — only if implemented⟩.

## The Frankenstein part
Spectral stitches together things that were never meant to touch:
- **Graphite on paper:** fuzzy, analog, ambiguous.
- **Computer vision** that turns pencil strokes into a component graph.
- **SPICE**, a Berkeley engine from the 1970s–80s lineage, compiled to **WebAssembly** and run in a browser worker.
- A **React** canvas where ghosts float over live wires.
- **Kiro**, orchestrating specs, steering, hooks and a custom MCP server that guards a frozen benchmark.

The result is a dead drawing that gets a pulse.

## How we built it
- **Kiro specs** for ⟨list the specs actually created in Kiro⟩: requirements in EARS form, design, then task-by-task implementation.
- **Steering** for product rules (never give a verdict without support; ngspice is ground truth), tech rules (SPICE units, sign conventions) and evidence honesty.
- **Hooks:** core tests run on every save; any edit under `bench/` re-verifies checksums; at the end of each agent run, Kiro appends an honest log entry.
- **MCP:** a small spectral-bench server lets Kiro list, verify, read and simulate the frozen benchmark, but never modify it.
- **Testing:** golden netlists, failure-mode tests (singular, timeout, step limit), and property tests: KCL, Tellegen's theorem, linearity and the maximum principle over hundreds of random circuits.
- Some components were first drafted with Claude (Anthropic) as a design and engineering assistant and then integrated through Kiro. `KIRO_LOG.md` records which is which.

## Challenges
- SPICE's unit system: "1M" is one *milli*ohm. We flag it.
- Recognition is never perfect, so we designed for correction instead of pretending.
- ⟨real challenges from the laptop work⟩

## Accomplishments
- ⟨N⟩/15 reference circuits match native ngspice ⟨verify⟩.
- ⟨X⟩% of 30 real photos correct within ≤2 taps ⟨only if measured; otherwise omit⟩.
- A demo path that works end to end on a phone.

## What we learned
⟨your words⟩

## What's next
Nonlinear parts (diodes, transistors) in the correction UI, TA dashboards, and offline-first classroom use.

## Built with
Kiro · TypeScript · React · ngspice ⟨WASM build name⟩ · ⟨recognition stack⟩ · Model Context Protocol · Playwright

## Submission checklist
- ☐ Public repo with an OSI license (proposal: MIT) and a root `.kiro/` directory
- ☐ Demo video under 3 minutes, public on YouTube or Vimeo
- ☐ Working deployment link (no paid services without approval)
- ☐ Category selected: Frankenstein
- ☐ All numbers verified against real runs on the laptop
- ☐ The user's explicit approval before pressing submit
