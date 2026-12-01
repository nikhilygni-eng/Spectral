# Demo video: 2:50 script and recording checklist (1 Dec 2026)

The rule is under 3:00; target 2:50. Everything shown is the real app or real Kiro records. No recognition result
appears (none exists). Verified numbers on screen: R4 = 1 kΩ → 4.97 V, 10 kΩ → 6.67 V; after R2 = 1k, 5.19 V.

| Time | Screen | Narration |
|---|---|---|
| 0:00–0:04 | Bridge sample, **Overlay** view, zoomed on R4 (dashed, "1 kΩ ?") | "Is this resistor 1k… or 10k?" |
| 0:04–0:10 | Tap R4: "Which did the student draw? This changes the answer by up to 25%", 10 kΩ → 6.67 V, 1 kΩ → 4.97 V | "Guess wrong, and every answer you check is wrong, with total confidence." |
| 0:10–0:15 | Hold on "58% sure"; title card **Spectral: graded only when nothing is in doubt** | "Spectral is a circuit checker that refuses to guess." |
| 0:15–0:30 | Landing → **Open the Wheatstone bridge sample**; point at "1 to confirm" and the progress bar (Upload, Recognize skipped) | "Open a sample or a drawing. Anything Spectral isn't sure about, you confirm first, with one tap." |
| 0:30–0:45 | Choose 10 kΩ; nodes a and b both 6.67 V | "10k balances the bridge: both midpoints at 6.67 volts, no current through R5." |
| 0:45–1:05 | Check 6.67 → matches, Check step ✓; Parts list, R2 → 1k → verdict vanishes, bar back to Simulate | "6.67 is right. Change R2, and the old verdict vanishes at once, because it belonged to the old circuit." |
| 1:05–1:18 | Check 6.67 → doesn't match, Check step ✗; then 5.19 → matches | "The old answer is now wrong; 5.19 volts is right." |
| 1:18–1:40 | **Cross-check with ngspice** → "✓ Engines agree" | "The browser solver is instant, but Spectral doesn't trust one engine. The server runs ngspice, the Berkeley SPICE engine, and grades only when both agree. If they disagree, it says 'Not judging yet', and why." |
| 1:40–1:55 | Real phone screen recording: same sample, tap R4, check an answer | "Same app on a phone browser, nothing to install." |
| 1:55–2:30 | Kiro IDE: `.kiro/specs/benchmark-harness/design.md`; then the 1 Dec session (or your screen recording of it) and `prototype/src/progress.ts` / `e2e-stepper.mts` | "We built with Kiro. In spec mode it designed our benchmark harness, planned it and wrote its first code, including tests proving the model can never see the answer key. On the app, Kiro wrote the regression tests for stale grades, and rebuilt the progress bar you just saw, with 32 unit tests and 60 browser checks, while the repo's own hooks scanned every change for secrets." |
| 2:30–2:42 | Terminal: `npm run test:bridge-regrade` (or `npm run test:progress`) output scrolling PASS | "Every laptop step you just saw is also an automated browser test, alongside over 360 unit and property tests." |
| 2:42–2:50 | `docs/architecture.png` | "Photo recognition is built and tested against fakes; the 30-photo benchmark is next. Spectral: graded only when nothing is in doubt." |

## Recording checklist
1. **Wake the server:** open the live URL, wait until it loads (up to a minute), reload once. Record within 15 min.
2. **Laptop:** Chrome, fresh window, zoom 125%, bookmarks bar hidden, notifications off (KDE Do Not Disturb).
   Record full screen 1920×1080 with KDE Spectacle (Record Screen) or OBS, microphone on. One 10-second test take.
3. **Cold open (0:00–0:15):** record separately with the browser zoomed to 175–200% on R4. Add the title card in
   Kdenlive (white text on the app's dark background; no third-party logos).
4. **Phone clip:** the phone's built-in screen recorder on the live URL, about 15 s. If anything misbehaves on the
   phone, drop the clip and keep the Devpost wording "tested on an emulated Pixel 7".
5. **Kiro:** open `~/Projects/Spectral-gh`; collapse the account panel; make sure no email is visible.
6. **Terminal:** font size 16; run the test first, then scroll its output on camera.
7. **Edit:** Kdenlive or YouTube Studio. No music unless you hold a licence. Total length under 3:00.
8. **Upload:** YouTube, **Public**, title "Spectral | Kiroween 2026 Demo", description below. Paste the link into
   Devpost and the README.

**YouTube description:** One smudged resistor can make every answer wrong. Spectral reads a hand-drawn circuit, asks
you to confirm anything it is unsure of, simulates it with two independent engines (a browser solver and native
ngspice), and grades an answer only when nothing is in doubt. Shown: the built-in Wheatstone bridge sample on the
live app, on a laptop and a phone. Photo recognition is built and tested against local fakes only; no accuracy is
claimed yet. Built with Kiro and Claude.
