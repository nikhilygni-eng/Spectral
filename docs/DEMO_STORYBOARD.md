# Demo storyboard: 2 min 50 s

*Draft by Claude. Every shot must show the **real** app on a real photo. Shots marked ⚠ depend on work not yet verified. If that work isn't done, cut the shot instead of mocking it.*

| Time | Shot | Voiceover (spoken) | On screen |
|---|---|---|---|
| 0:00–0:12 | Desk at night, phone photographing a pencil-drawn RC circuit on paper | "It's 1 a.m. You've solved the circuit. Is 4.1 volts right? Your textbook won't tell you, and simulators don't read handwriting." | Title card: **Spectral** with the ghost logo |
| 0:12–0:25 | Upload on the phone; pencil sketch appears on blueprint paper | "Spectral reads your drawing…" | ⚠ Real recognition running on a real photo |
| 0:25–0:40 | Ink schematic draws itself over the sketch | "…and brings it to life. Every part becomes a real, simulated component." | Ink-over-sketch animation |
| 0:40–1:05 | Two parts flagged in coral. Tap "4.7 kΩ", then auto-advance to C1, tap "Capacitor" | "It tells you what it's unsure about. A smudged 4.7 could be ohms or kilohms, so it asks. One tap each. Two taps, done." | Tap counter shows 2 |
| 1:05–1:25 | Answer 4.1 V before the fixes → "Not judging yet". After the fixes → check 3.9 → "Matches the simulation" | "And it refuses to grade you until it's sure about the parts your answer depends on. No confident wrong verdicts." | Hold state, then the green verdict |
| 1:25–1:50 | Tap wires: ghost probes float up; drag the scope cursor across the waveform | "Ghost probes let you touch any wire and see its voltage, at any instant." | Probes plus waveform scrub |
| 1:50–2:05 | Netlist tab: the generated SPICE; mention ngspice | "Under the hood it's real SPICE: ngspice, the 40-year-old Berkeley engine, compiled to WebAssembly and running in your browser." | ⚠ "ngspice" engine label visible |
| 2:05–2:40 | Kiro IDE: `.kiro/specs`, steering, a hook firing tests on save, the spectral-bench MCP server verifying checksums, KIRO_LOG.md | "We built it with Kiro. Specs drove each feature. Steering kept it honest: never touch the frozen benchmark, never fake a result. Hooks run tests on every save, and a custom MCP server lets Kiro check its work against the reference benchmark." | Real Kiro screen recording, real test output |
| 2:40–2:50 | Benchmark numbers card | "On our frozen benchmark: ⟨N⟩ of 15 circuits simulate correctly, and ⟨X⟩% of 30 real photos are right within two taps." | ⚠ **Only real numbers.** If the photo benchmark hasn't run, say "recognition benchmark in progress" |

## Production notes
- Record the screen at 1366×900 for desktop shots and on the actual phone for mobile shots.
- Use one tested photo for the hero flow. Have a backup photo ready.
- Leave the prototype's "sample data" label in any shot where recognition is still mocked, or don't use those shots.
- Captions on. Music low. No AI voice clone of a real person.
