# Real recognition integration (V4)

*By Claude, 2026-11-25.*

> **Status: implemented and tested end-to-end against a local fake of the vision API. Live recognition has NOT been tested.**
> No vision API key was available in the build environment, so there is no live result and no accuracy figure anywhere in this package. The first live run, and every accuracy number, must come from your laptop with your key and the real-photo benchmark.

## Architecture
```
Phone/laptop browser                         Spectral recognition server (Node)                 Vision provider
─────────────────────                        ──────────────────────────────────                 ───────────────
upload ─► adapter.recognizeCircuit()  POST   /api/recognize                                    Anthropic Messages API
          (timeout, cancel, stale-guard) ──► rate limit · daily cap · concurrency cap
          httpProvider (no key)              size limit · magic-byte sniff · pixel cap
                                             sharp: EXIF-rotate, strip metadata, ≤2576 px,
                                                    quality checks, shadow correction
                                             callClaude() ── x-api-key (server only) ───────► claude-opus-5-5 (default)
                                             parse tool call → wire→schema → validate          strict tool, tool_choice auto
                                             [optional 2nd read → consensus doubts]
          ◄── spectral.recognition/0.1 JSON ◄ meta: quality warnings, doubts, model, reads
validate again → toCandidate → flags, alternatives, ambiguous junctions, unsupported parts, doubts
→ correction UI → gradeAnswer() (withholds on any doubt)
```

## Run it (laptop)
```bash
cd prototype && bun build.mjs                      # or your bundler
SPECTRAL_VISION_API_KEY=sk-ant-… \
SPECTRAL_STATIC_FILE=$PWD/dist/index.html \
npx tsx ../recognition/server/server.ts            # http://localhost:8787
```
Open `http://localhost:8787`, choose **Test provider → Live: Spectral recognition server** (the note should say "Server ready"), and upload a photo.

| Env var | Default | Notes |
|---|---|---|
| `SPECTRAL_VISION_API_KEY` (or `ANTHROPIC_API_KEY`) | none | **Server only.** Without it, `/api/recognize` answers 503 NOT_CONFIGURED |
| `SPECTRAL_VISION_MODEL` | `claude-opus-5-5` | Any vision model; `claude-sonnet-5-5` and `claude-haiku-5-5` are cheaper |
| `SPECTRAL_VISION_LONG_EDGE` | 2576 | High-resolution tier (Claude 4.7 and later). Use 1568 for standard-tier models |
| `SPECTRAL_VISION_READS` | 1 | 2 = independent double read with consensus (anti-fabrication, 2× cost) |
| `SPECTRAL_DAILY_CAP` | 300 | Vision calls per UTC day across all users (cost guard) |
| `SPECTRAL_ALLOWED_ORIGINS` | none | Comma list for cross-origin use; same-origin needs none |
| `SPECTRAL_TRUST_PROXY` | off | Set 1 only behind a trusted reverse proxy (rate limiting by X-Forwarded-For) |

## Model interface (checked against platform.claude.com docs, 2026-11-25)
- **Image block:** base64, placed before the text, as the docs recommend. JPEG output is ≤ 2576 px, far below the 10 MB limit.
- **Tool choice:** forced `tool_choice` returns 400 on Opus 5.5 / Sonnet 5.5, so the request uses `tool_choice: auto` with a **strict** tool. The parser treats "no tool call", "truncated" and "refused" as structured errors, never as an empty circuit.
- **Strict schema:** flat, every field required, `additionalProperties: false` everywhere, no min/max (all tested). Enum casing is normalised because structured outputs don't guarantee it.
- **Retries:** only for 5xx/529/network errors, once, with backoff. 401/403/400 are not retried. 429 is passed back to the client with Retry-After.

## Recognition quality measures (implemented; their effect on accuracy is unmeasured)
| Problem | Measure |
|---|---|
| Rotated photos | EXIF auto-orient on the server (tested with orientation 6); the browser shows the photo with the same orientation so boxes line up. The prompt tells the model the image may be rotated |
| Shadows / uneven light | Measured (background unevenness); flat-field correction plus auto-levels applied only when detected (tested: unevenness at least halved) |
| Blur / dark / faint | Measured (Laplacian variance, mean brightness, paper-minus-ink contrast) → warnings shown to the user. Not "fixed": deblurring can invent strokes |
| Small handwriting | 2576 px long edge for high-resolution-tier models |
| Handwritten values | Copied verbatim (no normalising), with value confidence and alternatives. SPICE "M" trap flagged |
| Ambiguous crossings | Nets kept separate and reported as junctions → user asked "connected or crossing?" |
| Unclear source polarity | `polarity_confidence` → flagged, with a one-tap "Reverse polarity" alternative |

## Anti-fabrication: five layers
1. **Prompt and schema:** "report only what is drawn"; every part needs a bbox; empty strings instead of guesses; ground only if drawn.
2. **Structural validation:** terminals must belong to real parts, each terminal in at most one net, bboxes inside the image. Invalid readings are rejected (502 SCHEMA_INVALID), never repaired.
3. **Conversion:** unsupported kinds are excluded and listed, so grading is withheld. A missing ground stays missing.
4. **Optional double read** (`READS=2`): parts seen in only one read are downgraded and become doubts; parts only the second read saw are reported, never silently added; value, kind and wiring disagreements become doubts or alternatives.
5. **Grading gate:** doubts, flags, junctions and warnings all withhold the verdict until the user resolves them, and the user always has the parts editor.

## Cost estimate (not measured)
Using the docs' formula (one visual token per 28×28 px), a 2576×1449 image is about 4,784 tokens. Add about 1.5k prompt and schema tokens and about 1–2k output. With the published Opus 5.5 prices, that's about **$0.045–0.065 per read** (≈ $0.025 input + $0.02–0.04 output) (double for READS=2). Measure the real cost from `usage` on the first live runs.

## Tests (all against fakes; see `test-results-v4/`)
| Suite | Count |
|---|---|
| `recognition/test/vision-claude.test.ts` | request shape, parsing, schema rules, error mapping, retries, abort |
| `recognition/test/preprocess.test.ts` | formats, EXIF rotate and strip, blur, dark, faint, shadow, bomb, too small |
| `recognition/test/consensus.test.ts` | one-read-only parts, value, kind and wiring disagreements |
| `recognition/test/server.test.ts` | limits, rate limit, daily cap, concurrency, timeouts, upstream errors, leaks, CORS, disconnect, end-to-end |
| `recognition/test/bench.test.ts` | netlist reader, metrics, taps oracle, manifest guards, runner |
| `prototype/e2e-v4.mts` | the live path in a browser with the real server and a fake upstream (25 checks) |
