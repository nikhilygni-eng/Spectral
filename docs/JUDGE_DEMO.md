# Judge demo: two minutes on the Wheatstone bridge

The demo uses the app's **built-in Wheatstone bridge sample**. Every step and number below is rehearsed automatically by [`prototype/e2e-demo.mts`](../prototype/e2e-demo.mts):
- **The numbers:** each voltage on screen is compared with an independent nodal solve in that test.
- **Offline file:** checked on desktop and on an emulated Pixel 7.
- **Server:** checked in CI against the real server with native ngspice.

It uses no photo and no vision API. Live photo recognition is still being benchmarked, so don't demo it or claim it.

## Why this circuit
R4 is the one reading the sample marks as uncertain: "1k or 10k (smudged)". Choosing 10 kΩ makes R1/R2 = R3/R4 (1/2 = 5/10), so the bridge balances. Nodes a and b both read 6.67 V, and no current flows through R5. A judge can check that in their head.

## Before you start
- **Offline (no server):** `npm run build:ui`, then open `prototype/dist/index.html` in a browser and go to **Open Spectral**. Everything works except the ngspice cross-check in step 5.
- **With the ngspice cross-check:** run `npm run build:ui`, then `SPECTRAL_STATIC_FILE=prototype/dist/index.html NGSPICE_BIN=$(which ngspice) npm run server`. Open http://127.0.0.1:8787/#/workspace. This needs no API key: recognition stays off, and the server only runs ngspice.
- **Reset between takes:** reload the page. Edits are kept in memory only.

## Script (about 2:00)

| Time | Do | Say | On screen (verified) |
|---|---|---|---|
| 0:00–0:15 | Landing page → **Open Spectral** | "Spectral turns a hand-drawn circuit into one you can simulate and check, and it refuses to grade when it isn't sure. This is a built-in sample sketch, not a live photo read." | Workspace with the sample sketch |
| 0:15–0:30 | Sample list → **Wheatstone bridge** | "A lab pre-lab: a bridge with five resistors. Spectral read every part, but one reading is uncertain." | "6 parts · 1 to confirm"; a ? on R4 |
| 0:30–0:55 | Tap **R4**. Point at both choices, then tap **10 kΩ** | "R4 is smudged: 1k or 10k. Before you choose, Spectral shows what each reading would make the answer. Choosing 10k balances the bridge: R1 over R2 equals R3 over R4." | "58% sure · read as '1k or 10k (smudged)'"; choices "10 kΩ: answer 6.67 V" and "1 kΩ: answer 4.97 V". After: a = 6.67 V, b = 6.67 V, "all confirmed" |
| 0:55–1:15 | **Parts list** tab: R2 value `2k` → `1k`, Enter. Back to **Node voltages** | "Change any value and everything re-simulates." | a = 5.19 V, b = 5.38 V |
| 1:15–1:35 | Answer box: type `6.67` → **Check**, then `5.19` → **Check** | "A student who kept the old answer gets told plainly, with the simulated value." | "Doesn't match. The preview simulation gives 5.19 V." Then "Matches the preview simulation (5.19 V), within 2.0%." |
| 1:35–1:50 | *Server mode:* **Cross-check with ngspice**. *Offline:* point at the note under Check | Server: "It also runs ngspice, the Berkeley SPICE engine. A grade is cross-checked only when both engines agree." Offline: "Without the server it says so: this grade is not cross-checked." | Server: "✓ Engines agree" (CI: ngspice 42, max difference 4.6e-10) and "Cross-checked: ngspice 42 agrees". Offline: "no second engine here, so it is not cross-checked" |
| 1:50–2:00 | Close | "Its simulators reproduce all 42 values in the frozen 15-circuit benchmark. Recognition of real handwritten photos is being benchmarked next." | No other numbers |

## Say only what is verified
- **Simulation:** 42/42 for the kit's own ngspice validator, the app's native ngspice runner and the app's preview solver ([reports](../bench/results/README.md)).
- **Not yet measured:** real-photo recognition accuracy, physical-phone results, and any live vision API call. Present these as pending.
- **Kiro:** the `.kiro` specs, steering and hooks are Claude-authored drafts, and no Kiro session is recorded ([KIRO_EVIDENCE.md](KIRO_EVIDENCE.md)). Don't describe Kiro as having built or run anything until a logged session exists.
- **Labels:** keep "sample sketch" and "sample data" visible. Don't use the "Mock:" providers in the demo.

## Rehearse
```sh
npm run build:ui && npm run test:demo                       # offline desktop + Pixel 7 profile
NGSPICE_BIN=$(which ngspice) REQUIRE_NGSPICE=1 npm run test:demo   # adds the server + ngspice beat
```
