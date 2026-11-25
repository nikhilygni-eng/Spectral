# TEST_RESULTS_V5

All results below come from commands run on 2026-11-25/26, in the Claude cloud sandbox ("local") or in GitHub Actions ("CI"). Raw outputs are in `test-results-v5/`. Nothing here is a recognition-accuracy figure.

## Unit and integration (node:test)
| Suite | Tests | Local (ngspice 26, REQUIRE_NGSPICE=1) | Fresh clone of v5-dev @ b659115 | CI ubuntu-24.04 (ngspice 42, REQUIRE_NGSPICE=1) |
|---|---|---|---|---|
| core | 102 | 102 pass | 102 pass | 102 pass |
| recognition (fake vision API) | 114 | 114 pass | 114 pass | 114 pass |
| MCP (spectral-bench) | 3 | 3 pass | 3 pass | 3 pass |
| sim (native ngspice) | 18 | 18 pass, 0 skipped | 18 pass, 0 skipped | 18 pass, 0 skipped |
| bench-integration (synthetic kit) | 7 | 7 pass | 7 pass | 7 pass |
| **Total** | **244** | **244/244** | **244/244** | **244/244** |

Type checks:
- core, recognition, sim and bench-integration: clean, locally, in the fresh clone and in CI.
- UI (`tsc -p prototype`): clean in CI (0 errors). It's blocked locally only because @types/react can't be installed (the registry is blocked), and it's now a blocking CI step.

## Browser (Playwright, Chromium) and accessibility
| Suite | Checks | Local | CI |
|---|---|---|---|
| e2e-v2 (correction flow) | 25 | 25/25 | 25/25 |
| e2e-v3 (recognition states, editor, gate) | 36 | 36/36 | 36/36 |
| e2e-v4 (live path vs fake vision API) | 25 | 25/25 | 25/25 |
| **e2e-v5 (ngspice cross-check, passcode unlock, mobile, reduced motion)** | 23 | 23/23 | 23/23 |
| a11y audit | n/a | 0 blocking | 0 blocking |

Grand total: 244 + 109 = **353 automated checks**, all passing, up from 284 at V4.

e2e-v5 highlights:
- The RC transient agreed with ngspice (max difference 4.4e-4, tolerance 1 %).
- The bridge DC case agreed (2.9e-8), and so did a live reading (6.7e-8).
- An edit clears an earlier cross-check.
- While locked, an upload is refused with 0 upstream calls. A wrong passcode is rejected.
- The session cookie is HttpOnly, SameSite=Strict, Path=/api, and page JavaScript can't read it.
- At 320 and 390 px there's no horizontal scroll and buttons are 44 px tall.
- With reduced motion, the stamp animation is `none`.

## Native SPICE versus the preview solver
- 150 random resistor networks: worst op difference 2.64e-7. That's ngspice's print precision, under the 1e-6 tolerance.
- Error classification is checked with both real and fake ngspice: TIMEOUT, NETLIST_ERROR, SINGULAR, CONVERGENCE, NOT_INSTALLED, OUTPUT_TOO_LARGE, and the "no such vector" masking regression.
- wrdata formats parse for ngspice 26 (pairs, `.data` suffix) and for newer versions; the suite passes on versions 26 and 42.

## Deployment and security (CI run 45676442804, commit ec6d957; all 4 jobs green)
- `docker build` of `deploy/Dockerfile` succeeded. The container's `/api/health` reports `ngspice 39`, `/api/simulate` agrees on a divider, and `/` serves the UI.
- With a key set and no passcode, the container refuses to start (exit 2). This was also verified locally.
- `npm audit --audit-level=high`: 0 vulnerabilities. gitleaks over the full history: no leaks. No tracked `.env` files.

## Not tested / blocked
- **Live recognition with a real key**: not run. No accuracy claim of any kind.
- **Frozen 15-netlist kit v1.1.1**: unavailable in the cloud. Only the interface is tested, on a synthetic kit labelled as such.
- **30-photo benchmark**: no real photos yet.
- `docker compose` with its hardening options: not run.
- **Kiro**: no session run, so nothing to test.
- Earlier CI attempts failed twice, both in the docker job: an invalid container name (run 45675472487), then tsx dropped by `--omit=dev` (run 45675968655). Both are fixed, and the failures are recorded here rather than hidden.
