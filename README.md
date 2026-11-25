# Spectral

Hand-drawn circuit photo → recognised, user-corrected, SPICE-simulated circuit, with answer checking that refuses to judge when anything is uncertain. Kiroween 2026 entry (Frankenstein category).

> **Status (2026-11-25):** V4. Every recognition test runs against a local fake of the vision API. **Live recognition has not been tested and no accuracy figure exists yet.** Accuracy will only be quoted from the 30-photo benchmark (`docs/BENCHMARK_HARNESS.md`).
>
> **Authorship:** the code in this repository so far was written by Claude (Anthropic) as a contribution package and imported here. Kiro-generated work will be recorded separately in `KIRO_LOG.md`. The earlier Task 0–3 work on the laptop is not yet merged.

## Quick start
```bash
npm install                      # sharp, react, tsx, typescript, playwright
npm test                         # core 102 + recognition 93 + MCP 3
npm run build:ui && npm run test:e2e
cp .env.example .env             # add your key, then:
npm run server                   # http://localhost:8787 (serves the app if SPECTRAL_STATIC_FILE is set)
```

## Package history

This is independent engineering work for Spectral (Kiroween 2026), written by **Claude (Anthropic)**, not by Kiro. It is meant to be integrated into the laptop repo `~/Projects/spectral-staging/` through Kiro. Read **HANDOFF_REPORT_V4.md** first (V1–V3 kept for history), then **docs/RECOGNITION_INTEGRATION.md** and **docs/KIRO_PLAN_V4.md**.

**Live recognition has not been tested** (no API key in the build environment). Everything recognition-related is tested against a local fake of the vision API.

```
HANDOFF_REPORT.md        what is verified, drafted, blocked, or needs the laptop
KIROWEEN_STATUS.md       one-table project status
core/                    circuit model, validator, SPICE netlist emitter, preview MNA solver, graph matcher, answer grader + 102 tests
recognition/src          adapter, schema, browser HTTP provider, mock providers
recognition/server       recognition server: Claude vision provider, sharp preprocessing, consensus, limits
recognition/bench        30-photo benchmark harness (runner, metrics, taps oracle, manifest template)
recognition/test         93 tests (all against fakes; no live API)
tools/spectral-bench-mcp read-only MCP server for the frozen benchmark + 3 tests
prototype/               React/TS UI prototype v3 (src/, build.mjs, dist/index.html, e2e-v2.mjs, e2e-v3.mjs, audit-a11y.mjs)
kiro-drafts/.kiro/       steering, spec drafts, hooks, MCP config — DRAFTS for review in Kiro
docs/                    TECH_REVIEW, INTEGRATION, PROPERTY_TESTING, DEMO_STORYBOARD, DEVPOST_DRAFT, JUDGE_QA
test-results/            v1 raw outputs (morning)
test-results-v2/         v2 raw outputs + screenshots
test-results-v3/         v3 raw outputs + screenshots
test-results-v4/         v4 raw outputs + screenshots (current)
```

## Reproduce
```bash
cd core && npx tsx --test test/*.test.ts          # expect 101 pass
cd recognition && npx tsx --test --test-concurrency=1 test/*.test.ts   # expect 93 pass (needs sharp)
SPECTRAL_VISION_API_KEY=… npx tsx recognition/server/server.ts         # live server (key required)
cd core && npx tsc -p tsconfig.json               # needs @types/node
node --test tools/spectral-bench-mcp/server.test.mjs   # expect 3 pass
cd prototype && bun build.mjs && node e2e-v2.mjs && node e2e-v3.mjs && npx tsx e2e-v4.mts && node audit-a11y.mjs   # 25/25, 36/36, 25/25, 0 blocking
```
(`core/node_modules` and `prototype/node_modules` were symlinks in the cloud workspace and are excluded from the ZIP. Install `react`, `react-dom`, `tsx`, `typescript` and `@types/node` locally.)
