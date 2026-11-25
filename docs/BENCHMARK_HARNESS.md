# 30-photo recognition benchmark: protocol and harness

*By Claude, 2026-11-25. The harness (`recognition/bench/`) is built and tested with mock providers. **It has never been run on real photos or a live model.** No accuracy figure exists yet.*

**Target (unchanged):** at least 70% of the 30 photos reach the exact reference circuit within **2 correction taps**.

## 1. Capture protocol (do this before running anything)
1. **Draw 30 circuits by hand,** on paper, in your normal homework style. Cover your course's mix (dividers, RC/RL, bridges, two sources, current sources). Use at least a few each of pencil, pen, ruled paper, grid paper, crossing wires and junction dots.
2. **Write each reference netlist (`.cir`) by hand from the drawing,** before seeing any recognition output. Don't edit references after seeing results.
3. **Photograph with your phone in realistic conditions:** desk lamp, daylight, a slight angle, a few with shadows, one or two rotated. Don't retake to make a photo "easier".
4. **Freeze the kit:** compute SHA-256 for every photo and reference, fill `manifest.json` from `manifest.template.json`, and commit it. From then on the harness refuses any changed file.
5. **Never substitute** rendered, synthetic or downloaded images. The manifest must declare `"source": "real-photo"` and `"synthetic": false`, with capture device and date. The harness refuses anything else.

## 2. Run
```bash
SPECTRAL_VISION_API_KEY=… npx tsx recognition/server/server.ts &
npx tsx recognition/bench/run.ts --manifest bench/photos/manifest.json --out bench/results/$(date +%F)
```
- The runner checks `/api/health` first and stops if the server has no key.
- It runs images one at a time and honours rate-limit and busy waits (up to 3 retries).
- It writes `report.json` (every metric per image) and `report.md`, with provenance: date, endpoint, model, reads, and the manifest's SHA-256.
- `--allow-partial` runs fewer than 30 photos. The report is stamped **PARTIAL TRIAL RUN — NOT THE BENCHMARK RESULT** and can never "meet" the target.

## 3. Metrics (definitions fixed in `bench/metrics.ts`)
| Metric | Definition |
|---|---|
| **Correct within 2 taps** | Some choice of the UI's one-tap actions yields the exact reference, using ≤ 2 taps. The actions are: pick an alternative or "Looks right" per flagged reading; answer per ambiguous junction; one acknowledgement for recognition doubts; one for validation warnings. Wrong readings that were **not** flagged can't be fixed by a tap, so the image fails. **Denominator is all 30**: recognition errors count as misses |
| Exact with no taps | Nothing flagged, no doubts or warnings, and the reading already equals the reference |
| Topology accuracy | Graph match with values ignored |
| Component precision / recall | Multiset of kinds; fabricated parts are false positives, missed parts false negatives |
| Value accuracy | Share of reference parts whose value is within the kit tolerance (matcher mapping; "≈" marks the approximate fallback when topology is wrong) |
| Latency | p50, p95 and max of full recognition time per photo, including retries |

## 4. Harness tests (`recognition/test/bench.test.ts`, 15 tests)
Netlist reader; component scores counting fabrications; value accuracy; the taps oracle (2-tap success, an unflagged wrong value fails, 3 flags exceed the budget, junction cost, doubt cost, unsupported parts fail); manifest guards (synthetic refused, missing capture info, checksum mismatch, path escape, not exactly 30); runner with a mock (partial label, failures counted as misses).

## 5. What a mock run proves
That the plumbing and arithmetic work. A mock returns hand-written data, so a 100% mock score means nothing about recognition. Mock runs are only allowed as `--allow-partial` with fake kits in tests.
