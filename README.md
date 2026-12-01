# Spectral

Hand-drawn circuit photo → recognised, user-corrected, SPICE-simulated circuit, with answer checking that refuses to judge when anything is uncertain. Kiroween 2026 entry (Frankenstein category).

> **Status (2026-11-26):** see **[KIROWEEN_STATUS.md](KIROWEEN_STATUS.md)** for the latest passing CI, the mobile intake ZIP and the judge demo ([docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md)). Frozen kit v1.1.1 passed for all 15 circuits and all 42 reference values with the original ngspice validator, the app's native runner and the browser preview solver ([benchmark results](bench/results/README.md)). **Pending:** real-photo recognition (no live vision call has been made) and physical-phone results.
>
> **Authorship:** Claude built the existing app and Kiro drafts. Codex added frozen-archive integration and cloud hosting hardening. Kiro sessions on 16 Nov, 29 Nov and 1 Dec are recorded in [KIRO_LOG.md](KIRO_LOG.md) and `docs/kiro-evidence/`.

## Quick start
```bash
npm install                      # sharp, react, tsx, typescript, playwright
npm test                         # unit and integration suites
REQUIRE_NGSPICE=1 npm test       # same, but fail instead of skipping when ngspice is missing
npm run build:ui && npm run test:e2e   # browser end-to-end tests and accessibility audit
npm run bench:intake -- bench/incoming/Spectral_benchmark_kit_v1.1.1.zip
cp .env.example .env             # add your key, then:
npm run server                   # http://127.0.0.1:8787 (serves the app if SPECTRAL_STATIC_FILE is set)
```
Deployment, Docker and limits: `docs/DEPLOYMENT.md`. CI: `.github/workflows/ci.yml`.

## Package history

For Claude’s prior work, see [HANDOFF_REPORT_V8.md](HANDOFF_REPORT_V8.md). The Kiro execution checklist is in `docs/KIRO_EXECUTION_CHECKLIST.md`.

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
bench-integration/       frozen kit intake and dual-engine reference evaluation
deploy/                  Dockerfile, docker-compose (localhost, hardened), Caddyfile example
.github/workflows/       CI: tests + native SPICE, browser e2e + a11y, audit + gitleaks, docker smoke
.kiro/                   8 steering files, 9 specs, 6 hooks, MCP config (Kiro-written: benchmark-harness and progress-stepper specs; records: docs/kiro-evidence/)
tools/spectral-bench-mcp read-only MCP server for the frozen benchmark (archive mode for the real v1.1.1 kit) + 5 tests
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
npm test                                          # CI on a9789e4: core 110, recognition 146, mcp 5, sim 19, bench-integration 17 (all pass)
npm run build:ui && npm run test:demo             # judge-demo rehearsal (docs/JUDGE_DEMO.md)
SPECTRAL_VISION_API_KEY=… npx tsx recognition/server/server.ts         # live server (key required)
cd core && npx tsc -p tsconfig.json               # needs @types/node
npm run build:ui && npm run test:e2e              # all browser suites + demo rehearsal + a11y audit
```
(`core/node_modules` and `prototype/node_modules` were symlinks in the cloud workspace and are excluded from the ZIP. Install `react`, `react-dom`, `tsx`, `typescript` and `@types/node` locally.)
