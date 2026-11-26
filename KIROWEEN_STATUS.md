# KIROWEEN_STATUS.md: Spectral

**Updated:** 2026-11-26 by Claude (cloud session), on branch `chatgpt-cloud-handoff`. The repository is private; nothing is deployed publicly or submitted.
**Deadline:** 2026-12-04 14:00 PT (2026-12-05 03:30 IST).

## Links
- **Latest passing CI:** [run 45810509769](https://github.com/nikhilygni-eng/Spectral/actions/runs/45810509769) on `3b8226a` (the commit that added the demo and this page); all 6 jobs passed. [All runs on this branch](https://github.com/nikhilygni-eng/Spectral/actions?query=branch%3Achatgpt-cloud-handoff).
- **Mobile intake ZIP (private, sign-in required, expires 2026-12-26):** [Spectral_Mobile_Intake](https://github.com/nikhilygni-eng/Spectral/actions/runs/45810509769/artifacts/15112448059). It was verified in that run; its ZIP SHA-256 `998d0216…f290f` matches the previous build.
- **Judge demo script and rehearsal:** [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md), automated by [prototype/e2e-demo.mts](prototype/e2e-demo.mts).
- **Kiro evidence review and configuration checks:** [docs/KIRO_EVIDENCE.md](docs/KIRO_EVIDENCE.md).

## Status

| Area | Status | Evidence |
|---|---|---|
| Frozen kit v1.1.1 simulation (15 circuits, 42 reference values) | **42/42** with the kit's own ngspice 44.2 validator, the app's native ngspice runner, and the app's preview solver | [bench/results](bench/results/README.md): [validator report](bench/results/native-reference-2026-11-26.md), [app engines](bench/results/kit-intake-2026-11-26.md) |
| Unit and integration tests | core 110/110, recognition 146/146, mcp 3/3, sim 19/19 (native ngspice), bench-integration 14/14; no skips | CI run 45810509769 |
| Browser tests | e2e 25 + 36 + 25 + 23 + 31 + 57 + 51 + 43 checks, all passed; accessibility 0 blocking | CI run 45810509769 |
| Judge demo (bridge sample) | Rehearsed **33/33** in CI. This covers the offline file on desktop and an emulated Pixel 7, and the real server with native ngspice 42 ("✓ Engines agree", grade cross-checked). Every number is checked against an independent nodal solve. | [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md); CI run 45810509769 |
| Recognition pipeline (Claude vision adapter, capture runner, scorers, readiness check) | Built and tested **against local fakes only**. CLI is fixture-only; zero live vision calls. | [bench/RECOGNITION_V111.md](bench/RECOGNITION_V111.md) |
| **Real-photo recognition benchmark** | **PENDING**: needs the 30 real photos, 54 hand-labelled boxes, owner approval for live calls, and an API key | [readiness check](bench/RECOGNITION_V111.md#check-readiness-before-approving-live-calls), [smoke-test runbook](bench/V111_SMOKE_TEST.md) |
| Photo collection and labelling kit | Ready: verified ZIP with worksheets, checklist, blank labels, offline labeller | Mobile intake link above |
| **Physical-phone results** (labeller, simulator check, upload) | **PENDING**: tested only in browser profiles (desktop Chromium, emulated Pixel 7) | [label tool test](bench/label-tool/browser.test.mjs), [phone check](bench/RECOGNITION_V111.md#run-the-phone-simulator-check) |
| **Kiro** | **No Kiro session recorded** (no Kiro was available in the cloud session). `.kiro/` holds Claude-authored drafts: 8 steering files, 7 specs, 6 hooks, 1 MCP config. The frozen-kit guard hook and MCP config now target the real v1.1.1 archive and pinned SHA-256. Both were checked outside Kiro: the guard accepts the official archive and rejects a modified copy, and the MCP server verifies 37/37 files. | [docs/KIRO_EVIDENCE.md](docs/KIRO_EVIDENCE.md#frozen-kit-guard-and-mcp-fixed-and-checked-2026-11-26), [KIRO_LOG.md](KIRO_LOG.md) |
| Security and hosting | Passcode sessions, rate, concurrency and daily-cap limits, USD budget, hardened container; npm audit and gitleaks run in CI | CI; [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Public deployment, Devpost submission, demo video | **NOT DONE on purpose**: need the owner | — |

## Before submission
1. Run Kiro on the laptop and log real sessions ([checklist](docs/KIRO_EXECUTION_CHECKLIST.md)).
2. Collect the 30 photos and label the 54 boxes with the mobile intake kit. Record physical-phone results.
3. With approval: run the API smoke test, then the 20-photo test capture and the offline scorers.
4. Record the demo video following [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md).
