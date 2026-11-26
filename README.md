# Spectral

Hand-drawn circuit photo → recognised, user-corrected, SPICE-simulated circuit, with answer checking that refuses to judge when anything is uncertain. Kiroween 2026 entry (Frankenstein category).

> **Status (2026-11-26):** V6. Grading now requires the two simulators (the in-browser preview and native ngspice) to agree whenever ngspice is reachable; a disagreement withholds the verdict (`ENGINE_DISAGREEMENT`). Stale results can't affect a grade. The simulator endpoint, CSP and hardened container are verified in CI (5 jobs). **Live recognition has not been tested, no accuracy figure exists, and the frozen benchmark kit hasn't been run** (see `bench/results/README.md`).
>
> **Authorship:** Claude (Anthropic) wrote all the code in this repository. **No Kiro session has run yet** (see `KIRO_LOG.md`). `.kiro/` contains Claude-authored drafts. Read **HANDOFF_REPORT_V6.md** first, then `docs/KIRO_EXECUTION_CHECKLIST.md`.

## Quick start
```bash
npm install                      # sharp, react, tsx, typescript, playwright
npm test                         # core 110 + recognition 124 + MCP 3 + sim 19 + kit 14 = 270
REQUIRE_NGSPICE=1 npm test       # same, but fail instead of skipping when ngspice is missing
npm run build:ui && npm run test:e2e   # browser e2e v2–v6 (140 checks) + a11y audit
npm run bench:intake -- <kit.zip>      # frozen benchmark kit: verify, freeze, evaluate both engines
cp .env.example .env             # add your key, then:
npm run server                   # http://127.0.0.1:8787 (serves the app if SPECTRAL_STATIC_FILE is set)
```
Deployment, Docker and limits: `docs/DEPLOYMENT.md`. CI: `.github/workflows/ci.yml`.

## Package history

This is independent engineering work for Spectral (Kiroween 2026), written by **Claude (Anthropic)**, not by Kiro. It is meant to be integrated into the laptop repo `~/Projects/spectral-staging/` through Kiro. Read **HANDOFF_REPORT_V6.md** first (V1–V5 kept for history), then **docs/RECOGNITION_INTEGRATION.md** and **docs/KIRO_PLAN_V4.md**.

**Live recognition has not been tested** (no API key in the build environment). Everything recognition-related is tested against a local fake of the vision API.

```
HANDOFF_REPORT.md        what is verified, drafted, blocked, or needs the laptop
KIROWEEN_STATUS.md       one-table project status
core/                    circuit model, validator, SPICE netlist emitter, preview MNA solver, graph matcher, answer grader + 102 tests
recognition/src          adapter, schema, browser HTTP provider, mock providers
recognition/server       recognition server: Claude vision provider, sharp preprocessing, consensus, limits
recognition/bench        30-photo benchmark harness (runner, metrics, taps oracle, manifest template)
recognition/test         114 tests (all against fakes; no live API)
sim/                     native ngspice runner + engine comparison + 18 tests
bench-integration/       frozen 15-netlist kit verify/evaluate interface + 7 tests (synthetic kit only)
deploy/                  Dockerfile, docker-compose (localhost, hardened), Caddyfile example
.github/workflows/       CI: tests + native SPICE, browser e2e + a11y, audit + gitleaks, docker smoke
.kiro/                   steering, 7 specs, 6 hooks, MCP config (Claude drafts; KIRO_LOG.md)
tools/spectral-bench-mcp read-only MCP server for the frozen benchmark + 3 tests
prototype/               React/TS UI prototype v3 (src/, build.mjs, dist/index.html, e2e-v2.mjs, e2e-v3.mjs, audit-a11y.mjs)
kiro-drafts/.kiro/       older V1 drafts (superseded by .kiro/)
docs/                    TECH_REVIEW, INTEGRATION, PROPERTY_TESTING, DEMO_STORYBOARD, DEVPOST_DRAFT, JUDGE_QA
test-results/            v1 raw outputs (morning)
test-results-v2/         v2 raw outputs + screenshots
test-results-v3/         v3 raw outputs + screenshots
test-results-v4/         v4 raw outputs + screenshots
test-results-v5/         v5 raw outputs + screenshots
test-results-v6/         v6 raw outputs, CI logs + screenshots (current)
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
