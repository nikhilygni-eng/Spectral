# Kiro plan for the real-recognition phase (V4)

*By Claude, 2026-11-25. This is a plan only. No Kiro session has run, and nothing below has been done. It extends `KIRO_INTEGRATION_CHECKLIST.md`; do that first.*

**Authorship rule:** everything in this package is "imported from Claude draft". The Kiro specs below should be **created and executed in Kiro**, and KIRO_LOG.md should record exactly what Kiro generated, what you changed, and what was imported.

## Specs to create in Kiro (in order)
1. **`recognition-server`**: give Kiro `docs/RECOGNITION_INTEGRATION.md` and `docs/PRODUCTION_READINESS.md` as context. Let it write requirements in EARS form (for example: "WHEN the vision provider returns no tool call THE SYSTEM SHALL return 502 NO_STRUCTURED_OUTPUT"). Compare them with the imported code and tests, and have Kiro close the open items: authentication or passcode, TLS notes, deployment.
2. **`task3-provider`**: a translator from the Task 3 recognition output into `spectral.recognition/0.1`, behind the same adapter. Acceptance: the 93 recognition tests still pass, plus golden tests on your own photos.
3. **`benchmark-run`**: capture protocol tasks (`docs/BENCHMARK_HARNESS.md` §1), freezing the kit, the first full run, and the report into `docs/`. Kiro can drive the runner; *you* take the photos and write the references.
4. **`live-smoke`**: one real photo through the live server. Record model, latency, usage tokens and cost, and the result. This is the first time live recognition is actually tested.

## Steering additions
- **`recognition.md`** (`fileMatch: recognition/**`):
  - never repair or invent model output; validate, then flag;
  - no accuracy claims without a benchmark report path;
  - mocks are always labelled;
  - the API key only ever comes from the server env.
- Append to **`evidence-honesty.md`**: "Recognition accuracy is quoted only from `bench/results/*/report.md` of a non-PARTIAL run on the frozen kit."

## Hooks (v1 JSON format; check your Kiro version)
| Hook | Trigger | Action |
|---|---|---|
| Recognition tests on save | PostFileSave, `recognition/(src\|server\|bench\|test)/.*\.ts$` | `npx tsx --test --test-concurrency=1 recognition/test/*.test.ts` |
| Photo kit guard | PostFileSave, `^bench/photos/` | re-check every SHA-256 in `manifest.json`; fail loudly on change |
| Secret scan | PreToolUse on write tools, or PostFileSave | refuse if a file contains `sk-ant-` or `x-api-key:` with a literal value |
| Evidence log | Stop | append a KIRO_LOG.md entry with exact test counts (existing draft) |

## MCP
- **Extend `spectral-bench`** with a read-only `bench_recognition_report` tool that returns the latest `report.json` summary. Kiro can then cite real numbers instead of remembering them.
- **Keep the vision key out of MCP.** Kiro should start the recognition server as a process, not hold the key in its own config.

## Evidence to capture for judges
- Kiro generating each spec above.
- The recognition-tests hook going red on a deliberate bug, then green.
- The photo-kit guard catching a changed photo.
- MCP returning the real benchmark summary.
- The `live-smoke` result.
