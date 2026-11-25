# Spectral handoff report V4: real-recognition phase. Claude cloud session, 2026-11-25 (night)

**Author:** Claude (Anthropic). **Reviewer:** ChatGPT (supervisor), then the project owner.
**No Kiro session ran. Nothing is integrated with Task 3. Live recognition has NOT been tested. There is no recognition accuracy figure.**
Supersedes V3 (V1–V3 kept).

**Bottom line:** the real vision integration is built end to end:
- browser → Spectral recognition server (API key kept server-side) → Claude vision via a strict tool;
- every failure mode handled, and five layers against fabricated parts or wires;
- a 30-photo benchmark harness that refuses synthetic images.

It is proven against a **local fake of the vision API** with 93 recognition tests and a 25-check browser suite. The one thing missing is a **real API key**, so the first live call and every accuracy number must happen on your laptop.

---

## 1. Completed and verified (raw output: `test-results-v4/`)

| Suite | Result |
|---|---|
| Core (validator, netlist, solver, matcher, grader) | **102 / 102** (+1: RECOGNITION_UNCERTAIN gate) |
| Recognition: adapter, provider, preprocessing, consensus, server, benchmark harness | **93 / 93** (V3: 16) |
| MCP server (synthetic fixture) | **3 / 3** |
| Strict `tsc`: core; recognition (src, server, bench, tests) | **0 errors** each |
| Matcher scale audit | **23 / 23** correct |
| Browser e2e v2 / v3 (preserved) | **25 / 25**, **36 / 36** |
| **Browser e2e v4: live path, real server + fake vision API** | **25 / 25** |
| Accessibility audit (incl. new live-mode controls) | **0 blocking findings** |

### Mission 1: real recognition integration (`docs/RECOGNITION_INTEGRATION.md`)
- **Server** (`recognition/server/server.ts`): plain `node:http`, no framework. `POST /api/recognize` and `GET /api/health`; it can also serve the app. The key comes only from the server env.
- **Vision provider** (`server/vision-claude.ts`): Claude Messages API with the image block first, then a **strict** flat tool schema.
  - The docs say forced `tool_choice` returns 400 on Opus/Sonnet 5.5, so it uses `tool_choice: auto` and treats a missing tool call as an error.
  - Errors are mapped, keys never leak, and retries happen only for 5xx and network failures.
- **Output:** components, values (verbatim), terminals, nets (wires), junctions/crossings with confidence, source polarity confidence (new: unclear polarity → one-tap "Reverse polarity"), ground (only if drawn), plus image-quality notes. Results are translated to `spectral.recognition/0.1` and validated twice (server and browser).
- **Browser** (`src/http-provider.ts`, UI):
  - a "Live" provider with a health-checked status ("Server ready / no key / no server") and a privacy notice;
  - readings drawn as boxes **on the user's own photo** (orientation-matched);
  - a DC node question for photos;
  - one-tap fixes, doubts and quality warnings in the "Check the drawing" card.

### Mission 2: recognition quality
- **Preprocessing** (`server/preprocess.ts`, sharp):
  - EXIF auto-rotation, and **all metadata stripped** (GPS tested);
  - up to 2576 px for high-res-tier models (configurable, 1568 for standard);
  - blur, dark and faint detection with user warnings;
  - shadow detection with flat-field correction (unevenness at least halved in tests).
- **Anti-fabrication:** prompt rules, required bboxes, structural validation (rejected, never repaired), unsupported kinds excluded, no guessed ground, an **optional two-read consensus** (one-read-only parts, value, kind and wiring disagreements become doubts), and the grading gate.
- **Two real bugs found by tests and fixed:**
  - **Contrast:** the metric (p95−p5) called every clean line drawing "faint", because sketches are more than 95% paper. It now uses paper level minus ink level, pinned by a regression test.
  - **Server hang:** described under Mission 4.
- **Correction workflow preserved:** chips, "Looks right", parts editor, undo, junction questions. Live readings use the same flow.

### Mission 3: benchmark harness (`docs/BENCHMARK_HARNESS.md`, `recognition/bench/`)
- **Runner:** a CLI and module that refuses entries not declared `real-photo` / `synthetic: false` with capture info, checksum mismatches, and paths outside the kit. It requires **exactly 30** photos; otherwise the run is stamped **PARTIAL** and can never "meet" the target.
- **Metrics:** component precision and recall (fabrications count as false positives), value accuracy, topology accuracy, exact-with-no-taps, latency p50/p95/max. **Correct within 2 taps** is computed by an exhaustive oracle that mirrors the UI's actual tap actions, and failures count as misses (the denominator is always 30).
- **Also included:** a harness-local SPICE reference reader and a manifest template.

### Mission 4: production readiness (`docs/PRODUCTION_READINESS.md`)
- **Limits and protections, each tested:**
  - limits: 12 MB upload, 40 MP decode, magic-byte sniffing;
  - throttling: per-client rate limit, concurrency cap, **daily cost cap**;
  - timeouts: upload and upstream;
  - security headers and a CORS allowlist;
  - no image, key or raw IP in logs;
  - client disconnect aborts the upstream call.
- **Bug found and fixed:** on an upstream timeout the server **sent no response** (it misread `req.destroyed` as a client disconnect), leaving the browser waiting forever. It's fixed, with a regression test and per-request test deadlines.
- **Stale responses:** new uploads abort old ones, results are identity-checked, and the e2e test proves a slow live response can't overwrite a newer upload.
- **Offline:** samples, mocks, editor and grading still work with no network; the preview explains that there's no server.

### Mission 5: Kiro readiness (`docs/KIRO_PLAN_V4.md`)
Four specs to generate in Kiro (recognition-server, task3-provider, benchmark-run, live-smoke), steering and hook additions, an MCP extension for benchmark reports, and the evidence list for judges. None of it has been executed.

## 2. Drafted but untested
- **Live recognition** with a real key: request format, prompt and schema behaviour on the real model, latency, cost (estimated at about $0.045–0.065 per read, not measured).
- **Effect of preprocessing and consensus on accuracy:** unmeasured. Thresholds (blur 60, faint 60, uneven 0.35) were tuned only on synthetic renders.
- **UI strict type-check:** still impossible offline (no `@types/react`).
- **Real devices:** no real Android phone or screen-reader pass.
- **HEIC:** sharp here reports HEIF support, but iPhone HEIC (HEVC) decoding is untested. The server returns a clear "use JPEG" message if decoding fails.

## 3. Blocked
| Item | Blocked on |
|---|---|
| Live recognition test and every accuracy number | A vision API key and network, on the laptop |
| 30-photo benchmark | 30 real photos plus hand-written reference netlists (protocol in BENCHMARK_HARNESS §1) |
| Task 3 integration | Task 3 code and schema (laptop) |
| Native ngspice | Laptop |

## 4. Next steps on the laptop (in order)
1. Run `live-smoke`: start the server with your key, read one real photo, and record model, latency, tokens and cost in KIRO_LOG.md.
2. Take the 30 photos and write the references by hand before seeing any results; freeze the kit.
3. Run `recognition/bench/run.ts` and quote only that report.
4. Do the Kiro specs and hooks from KIRO_PLAN_V4, and add a passcode or authentication before any public URL.

## Authorship
Everything in this package was written by Claude. Integrate it through Kiro with "imported from Claude draft". Kiro's own specs and code are Kiro's.
