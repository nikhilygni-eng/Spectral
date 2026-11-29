# Demo video: 3-minute script and recording sequence

Target **2:45** (the rule is under 3:00). Record on the laptop at 1920×1080. Everything shown is the real app; no
recognition result is shown, because none exists ⟨unless the owner's benchmark has been scored⟩.

## Before recording (10 minutes)
1. Open <https://spectral-judge.onrender.com> once and wait for it to load, so Render is awake. Then close the tab.
2. Chrome: a fresh window with no bookmarks bar or extensions visible; zoom 125%. Close notifications (KDE: Do Not
   Disturb).
3. Kiro IDE: open `~/Projects/Spectral-gh`. Collapse the account panel and anything showing your email.
4. Terminal: font size 16, in `~/Projects/Spectral-evidence`; run `clear`.
5. Recorder: KDE **Spectacle** → Record Screen (or OBS), full screen, microphone on. Do one 10-second test take.

## Script (spoken words in quotes)
| Time | Screen | Say |
|---|---|---|
| 0:00–0:15 | Landing page | "Students draw circuits by hand, but checking an answer means rebuilding the circuit in a simulator. Spectral turns a drawing into a circuit you can simulate, and it refuses to grade when it isn't sure." |
| 0:15–0:35 | **Open the Wheatstone bridge sample** | "This bridge came from a sketch. Six parts, one reading in doubt: R4 might be 1k or 10k, only 58% sure. Spectral won't grade until I confirm it." Hover the "Not judging yet" reason. |
| 0:35–0:55 | Tap R4, show both previews, choose 10 kΩ | "Each choice previews its answer. 10k balances the bridge: both midpoints read 6.67 volts and no current flows through R5." |
| 0:55–1:15 | Type 6.67 → Check (matches). Parts list: R2 → 1k | "6.67 is right for this circuit. Now I change R2, and the old verdict vanishes immediately, because it belonged to the old circuit." |
| 1:15–1:35 | Check 6.67 (doesn't match), then 5.19 (matches) | "The old answer is now wrong; the new one, 5.19 volts, is right." |
| 1:35–1:55 | **Cross-check with ngspice** → "✓ Engines agree" | "The browser solver is fast, but Spectral doesn't trust one engine. The server runs ngspice, the Berkeley SPICE engine, and grades only when both agree. If they disagree, it withholds the verdict and explains why." |
| 1:55–2:25 | Kiro IDE: `.kiro/specs/benchmark-harness/design.md`, then the 2026-11-29 session and `core/test/engine-check.test.ts` | "We built Spectral with Kiro. In spec mode, Kiro wrote the design and task plan for our benchmark harness and implemented its first task. Today, Kiro wrote the regression tests that prove editing a resistor clears the old grade." |
| 2:25–2:40 | Terminal: `npm run test:bridge-regrade` (already passed; scroll the PASS lines) | "Every step you just saw is also an automated browser test, on desktop and an emulated phone, plus over 300 unit and property tests." |
| 2:40–2:50 | Architecture image `docs/architecture.png` | "Photo recognition is built and tested against fakes; a frozen 30-photo benchmark is next. Spectral: graded only when nothing is in doubt." |

## Recording sequence
1. Record it in one take if you can; otherwise as three clips (0:00–1:55 browser, 1:55–2:40 Kiro and terminal,
   2:40–2:50 image) and join them with KDE **Kdenlive**, or upload the clips in order to YouTube Studio's editor.
2. Run `npm run test:bridge-regrade` before recording that part, so the output is already on screen.
3. Check the length (under 3:00), that no email, key or notification is visible, and that the audio is clear.
4. Upload to YouTube as **Public** with the title "Spectral | Kiroween 2026 Demo" and the description below.
   Paste the link into Devpost.

**YouTube description:** Spectral reads a hand-drawn circuit, asks you to confirm anything it's unsure of, simulates
it with two independent engines (a browser solver and native ngspice), and grades an answer only when nothing is in
doubt. Shown: the built-in Wheatstone bridge sample on the live app. Photo recognition is built and tested against
local fakes only. Built with Kiro (spec mode and agent sessions) and Claude.
