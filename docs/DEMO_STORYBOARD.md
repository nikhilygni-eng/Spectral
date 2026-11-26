# Demo storyboard (V6): 2 min 55 s

*Claude's draft. Record every shot from the real app. A shot marked **[needs live]** requires a real recognition run on a real photo. If that hasn't happened, use the labelled mock flow ("Mock: fixed result for the RC sketch" stays visible on screen) and say "mock" in the voiceover, or cut the shot. A shot marked **[needs Kiro]** must be real Kiro footage. Never put a number on screen that wasn't produced by a logged run.*

**The hook:** an answer checker that **refuses to grade you when its own two simulators disagree**.

| Time | Shot | Voiceover | On screen |
|---|---|---|---|
| 0:00–0:10 | Night desk; a phone photographs a pencil RC circuit | "1 a.m. You've solved the circuit. Is 3.9 volts right? Simulators don't read handwriting, and answer keys don't explain." | Title: **Spectral** |
| 0:10–0:28 | Upload → the sketch appears; ink schematic draws over it | "Spectral reads the drawing and stitches it back to life as a circuit you can simulate." | **[needs live]** real photo; otherwise the labelled mock |
| 0:28–0:48 | Two coral flags. Tap "4.7 kΩ", auto-advance, tap "Capacitor 1 µF" | "It shows you exactly what it's unsure of. A smudged 4.7 could be ohms or kilohms, so it asks. Two taps." | Tap counter: 2 |
| 0:48–1:05 | Hover a wire: a translucent "tap to pin" ghost; tap; ghost probes rise; scrub the waveform | "Touch any wire to see its voltage, at any instant." | Peek ghost, then pinned probes |
| 1:05–1:25 | Type 3.9 → *Check* → "Cross-checking…" → green verdict; the probe pills gain ✓ | "When you check, Spectral solves your circuit twice: once in your browser, once with ngspice, the Berkeley SPICE engine. They agree, so you get a verdict." | "Cross-checked: ngspice ⟨version⟩ agrees" |
| 1:25–1:50 | **The monster scene.** Switch to the demo server with the *skewed* engine. Same answer → the coral banner shakes in: "The two simulators disagree (9.1% apart). Grading is paused." Probe pills show "?" | "And when the two hearts beat out of sync, it says so. No verdict, no fake confidence, just why, and what to check." | Banner + "Review parts". **Say on screen and in voice: "deliberately skewed engine for this demo".** |
| 1:50–2:05 | Edit R1 while "Cross-checking…" runs → the verdict never appears for the old circuit | "Change anything, and every old result is thrown away. No stale answers." | |
| 2:05–2:40 | Kiro: steering files, a spec's requirements → tasks, a hook running tests on save, the spectral-bench MCP verifying checksums, KIRO_LOG.md | "Built with Kiro: specs drove the features, steering kept it honest, hooks run the tests on every save, and an MCP server guards a frozen benchmark that nothing may edit." | **[needs Kiro]** real recording only |
| 2:40–2:55 | Numbers card | Say only numbers that exist: "N of 15 reference circuits match ngspice" (once the kit has run) and "recognition benchmark: in progress" (unless the 30-photo run has happened) | **No placeholders on screen** |

## How to stage the disagreement honestly
The skew is a wrapper around real ngspice that multiplies its output by 1.1. It's the one used in `prototype/e2e-v6.mts`.
1. Run a second local server with that wrapper: `NGSPICE_BIN=/path/to/ngspice-skew npm run server`.
2. Leave the label visible on screen: "deliberately skewed engine".

Real disagreements are rare by design, and the story is that Spectral catches them when they happen.

## Production notes
- Desktop at 1366×900; phone shots on a real phone (the layout is verified at 320 and 390 px).
- Captions on. Keep the reduced-motion version as a fallback recording.
- Keep "sample data" and "Mock:" labels visible in any shot that uses them.
