# Judge demo: two minutes on the Wheatstone bridge

The demo uses the app's **built-in Wheatstone bridge sample**. Every step and number below is rehearsed automatically by [`prototype/e2e-demo.mts`](../prototype/e2e-demo.mts):
- **The numbers:** each voltage on screen is compared with an independent nodal solve in that test.
- **Offline file:** checked on desktop and on an emulated Pixel 7.
- **Server:** checked in CI against the real server with native ngspice.

It uses no photo and no vision API. Live photo recognition is still being benchmarked, so don't demo it or claim it.

## Why this circuit
R4 is the one reading the sample marks as uncertain: "1k or 10k (smudged)". Choosing 10 kΩ makes R1/R2 = R3/R4 (1/2 = 5/10), so the bridge balances. Nodes a and b both read 6.67 V, and no current flows through R5. A judge can check that in their head.

## Before you start
- **Hosted (recommended once deployed):** open the app URL, then under "Judging?" choose **Open the Wheatstone bridge sample**. The free host can take about a minute to wake on the first visit. The line under the notice says **Server mode** with native ngspice. The ready blueprint is [`deploy/render-judge.yaml`](../deploy/render-judge.yaml): no key, no passcode.
- **Offline (no server):** `npm run build:ui`, then open `prototype/dist/index.html` in a browser and go to **Open Spectral**. Everything works except the ngspice cross-check in step 5.
- **With the ngspice cross-check:** run `npm run build:ui`, then `SPECTRAL_STATIC_FILE=prototype/dist/index.html NGSPICE_BIN=$(which ngspice) npm run server`. Open http://127.0.0.1:8787/#/workspace. This needs no API key: recognition stays off, and the server only runs ngspice.
- **Reset between takes:** reload the page. Edits are kept in memory only.

## Script (about 2:00)

| Time | Do | Say | On screen (verified) |
|---|---|---|---|
| 0:00–0:15 | Landing page → **Open the Wheatstone bridge sample** (under "Judging?") | "Spectral turns a hand-drawn circuit into one you can simulate and check, and it refuses to grade when it isn't sure. This is a built-in sample sketch, not a live photo read." | Workspace with the sample sketch |
| 0:15–0:30 | The bridge opens with its **Try this** steps | "A lab pre-lab: a bridge with five resistors. Spectral read every part, but one reading is uncertain." | "6 parts · 1 to confirm"; a ? on R4 |
| 0:30–0:55 | Tap **R4**. Point at both choices, then tap **10 kΩ** | "R4 is smudged: 1k or 10k. Before you choose, Spectral shows what each reading would make the answer. Choosing 10k balances the bridge: R1 over R2 equals R3 over R4." | "58% sure · read as '1k or 10k (smudged)'"; choices "10 kΩ: answer 6.67 V" and "1 kΩ: answer 4.97 V". After: a = 6.67 V, b = 6.67 V, "all confirmed" |
| 0:55–1:15 | **Parts list** tab: R2 value `2k` → `1k`, Enter. Back to **Node voltages** | "Change any value and everything re-simulates." | a = 5.19 V, b = 5.38 V |
| 1:15–1:35 | Answer box: type `6.67` → **Check**, then `5.19` → **Check** | "A student who kept the old answer gets told plainly, with the simulated value." | "Doesn't match. The preview simulation gives 5.19 V." Then "Matches the preview simulation (5.19 V), within 2.0%." |
| 1:35–1:50 | *Server mode:* **Cross-check with ngspice**. *Offline:* point at the note under Check | Server: "It also runs ngspice, the Berkeley SPICE engine. A grade is cross-checked only when both engines agree." Offline: "Without the server it says so: this grade is not cross-checked." | Server: "✓ Engines agree" and "Cross-checked: ngspice ⟨version⟩ agrees". The version is 44.2 on the Docker release image and 42 in the CI bundle check. Offline: "no second engine here, so it is not cross-checked" |
| 1:50–2:00 | Close | "Its simulators reproduce all 42 values in the frozen 15-circuit benchmark. Recognition of real handwritten photos is being benchmarked next." | No other numbers |

## Say only what is verified
- **Simulation:** 42/42 for the kit's own ngspice validator (including the ngspice 44.2 inside the Docker release image), the app's native ngspice runner and the app's preview solver ([reports](../bench/results/README.md)).
- **Not yet measured:** real-photo recognition accuracy, physical-phone results, and any live vision API call. Present these as pending.
- **Kiro:** Genuine Kiro use is recorded for the benchmark harness: on 2026-11-16 Kiro generated its design and task plan and implemented Task 0 (evidence: [docs/kiro-evidence/2026-11-16/README.md](docs/kiro-evidence/2026-11-16/README.md)). The app's other `.kiro/` files are Claude-authored drafts.
- **Labels:** keep "sample sketch" and "sample data" visible. Don't use the "Mock:" providers in the demo.

## Recording
[`prototype/demo-video.mts`](../prototype/demo-video.mts) records this demo from the real app, using Playwright at 1280×720. It burns in short captions, and each one carries a "Built-in sample circuit · no photo read" label. Before each caption appears, the recorder asserts that the app shows exactly what the caption says. The ngspice beat is recorded only when the real Spectral server runs with native ngspice.

[`prototype/demo-video-verify.mts`](../prototype/demo-video-verify.mts) then checks the exported MP4 itself:
- it is H.264, 1280×720, between 90 and 120 s, and every frame decodes;
- at each caption's midpoint, OCR reads back the caption, the label, and the caption's key value from the app area.

The [demo-video workflow](../.github/workflows/demo-video.yml) does both with ngspice installed, and saves the MP4, captions (`.srt`), caption log and verification report as a private artifact. The video is never committed. The verified recording from CI is linked from [KIROWEEN_STATUS.md](../KIROWEEN_STATUS.md). To record locally: `npm run build:ui && npm run demo:video`. That needs ffmpeg and tesseract; without ngspice it records the offline version.

## Rehearse
```sh
npm run build:ui && npm run test:demo                       # offline desktop + Pixel 7 profile
NGSPICE_BIN=$(which ngspice) REQUIRE_NGSPICE=1 npm run test:demo   # adds the server + ngspice beat
```
