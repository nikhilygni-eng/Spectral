# TEST_RESULTS_V6

Every result below comes from commands run on 2026-11-26, in the Claude cloud sandbox ("local") or in GitHub Actions ("CI"). Raw outputs and CI logs are in `test-results-v6/`. **Nothing here is a recognition-accuracy figure, and nothing here is a result on the real frozen kit**, which was not received.

## Totals
| | V5 | V6 |
|---|---|---|
| Unit / integration | 244 | **270** |
| Browser checks | 109 | **140** |
| **All automated checks** | **353** | **410**, all passing (local, fresh clone and CI) |

## Unit and integration (node:test)
| Suite | V5 | V6 | Local (ngspice 26, REQUIRE_NGSPICE=1) | Fresh clone of v6-dev @ a401067 | CI ubuntu-24.04 (ngspice 42, REQUIRE_NGSPICE=1), run 45730233186 |
|---|---|---|---|---|---|
| core | 102 | **110** | 110 ✓ | 110 ✓ | 110 ✓ |
| recognition (fake vision API) | 114 | **124** | 124 ✓ | 124 ✓ | 124 ✓ |
| MCP | 3 | 3 | 3 ✓ | 3 ✓ | 3 ✓ |
| sim (native ngspice) | 18 | **19** | 19 ✓, 0 skipped | 19 ✓ | 19 ✓, 0 skipped |
| bench-integration (SYNTHETIC kits) | 7 | **14** | 14 ✓ | 14 ✓ | 14 ✓ |
| **Total** | 244 | **270** | **270/270** | **270/270** | **270/270** |

New tests:
- **core +8 (`engine-check.test.ts`):**
  - the `simulationKey` changes with every input that affects a result (value, node, kind, id, source, analysis, step, stop, extra part) and ignores waveform field order;
  - `ENGINE_DISAGREEMENT` withholds even a correct answer and leaks no reference value;
  - a native failure withholds;
  - agreement proceeds and says it was cross-checked;
  - a stale disagreement doesn't block and a stale agreement doesn't permit;
  - `ENGINE_CHECK_STALE` / `ENGINE_CHECK_MISSING`;
  - reasons combine;
  - property: 300 random circuits × 3 answers produce no verdict from a disagreeing or failed check.
- **recognition +10 (`hardening.test.ts`):**
  - waveform-injection regression (31 hostile forms);
  - a property test with 2,000 hostile inputs, under which no netlist ever contains an unintended line;
  - a 64-character name limit;
  - `/api/simulate`: 401 before ngspice starts (proven with a marker binary), sessions work, open on localhost without a passcode;
  - session expiry on both endpoints;
  - concurrency cap (third simultaneous request: 503 BUSY, retry-after 2);
  - 12 malformed-request cases returning 400 plus a body over 200 kB, with the injection never run;
  - error-echo truncation;
  - a hash-based CSP.
- **sim +1:** a broken or non-ngspice binary is no longer reported as installed.
- **bench-integration +7 (`intake.test.ts`, synthetic kits only):**
  - a wrong ZIP hash stops before extraction; tampering inside a correctly hashed ZIP stops;
  - zip-slip and symlink entries are refused; an existing kit is never overwritten;
  - an unknown key format gives `ADAPTER_NEEDED` with nothing evaluated, and the files are frozen read-only;
  - a known key format gives exact two-engine counts, with discrepancy and unsupported kept separate and the key untouched.

## Browser (Playwright, Chromium) and accessibility
| Suite | Checks | Local | CI |
|---|---|---|---|
| e2e-v2 | 25 | 25/25 | 25/25 |
| e2e-v3 | 36 | 36/36 | 36/36 |
| e2e-v4 (now waits for the automatic cross-check) | 25 | 25/25, also with a deliberately slow ngspice | 25/25 |
| e2e-v5 | 23 | 23/23 | 23/23 |
| **e2e-v6** | **31** | **31/31** | **31/31** |
| a11y audit | n/a | 0 blocking | 0 blocking |

e2e-v6 runs against the real server and **real ngspice**. Disagreement, failure and slowness are produced by small wrappers *around* real ngspice: one scales its output by 1.1, one reports an aborted analysis, one sleeps 2.5 s.
- **Agreement:**
  - Check cross-checks first and then grades, saying "Cross-checked: ngspice N agrees"; the probes show ✓;
  - an edit hides the old verdict and the old stamp;
  - re-grading cross-checks the new circuit.
- **Disagreement:**
  - the verdict is withheld with the disagreement reason and no reference value;
  - the banner has role=alert, says "grading is paused" and states the 9.1 % gap;
  - the title block shows ✗, the probes show "?", and "Review parts" opens the parts list.
- **ngspice failure:** the verdict is withheld and the banner appears.
- **Stale results:** an edit during a slow Check produces no verdict and no stamp; an edit during a manual cross-check drops its result.
- **Locked server:** grading falls back to preview only and says "not cross-checked".
- **Probes:** wire targets announce their voltage; hover and keyboard focus show a "tap to pin" preview; Enter pins it.
- **Layout and errors:**
  - at 320 and 390 px there's no horizontal scroll and the banner buttons are 44 px;
  - the banner doesn't animate with reduced motion;
  - the page reports no errors, now under the CSP.

## CI, all 5 jobs on a401067 (run 45730233186)
| Job | Result |
|---|---|
| unit + integration + native SPICE (ngspice 42, REQUIRE_NGSPICE=1; UI type check blocking) | ✓ |
| build + browser e2e v2–v6 + accessibility | ✓ |
| dependency audit (0 vulnerabilities) + gitleaks (no leaks) + no tracked env files | ✓ |
| container build + smoke (ngspice 39 in Debian) | ✓ |
| **hardened compose (new)** | ✓ "ALL HARDENING CHECKS PASSED" |

The compose job checks:
- the port is published on 127.0.0.1 only, and the process isn't root;
- CapEff is 0, NoNewPrivs is 1, the root filesystem is read-only and `/tmp` is writable;
- memory is 768 MB and the PID limit is 128;
- simulate returns 401 and recognize is refused while locked; a wrong passcode gets 401; login works;
- simulate with a session runs ngspice in the tmpfs, and the injection attempt is refused with no file created;
- the page has a CSP with a script hash.

### Failures on the way, kept on record
| Run | Failure | Cause → fix |
|---|---|---|
| 45728041242 | unit (UI type check) | `boolean \| undefined` prop → `!!`. The blocking UI type check caught it |
| 45728041242 | compose `/tmp writable` | **Latent V5 bug:** the tmpfs wasn't writable by the non-root user, so ngspice would have failed in the hardened container → `mode=1777` |
| 45728041242 | e2e-v4 | It read the verdict while the new automatic cross-check was still running on the slower ngspice 42 → the test now waits for grading to finish |
| 45728486924 | compose | My check expected 401 from recognize; with no key the server answers 503 NOT_CONFIGURED first (also no spend) → accept 401 or 503 |
| 45728841546 | compose | `curl -I` sends HEAD; the page is served on GET only → use GET |
| (none) | CI didn't run on v6-dev at first | The workflow triggered only on main and v5-dev → now runs on all branches |

## Security findings fixed in V6
1. **Validator gap (defence in depth):** string-valued waveform fields passed `validate()`. Only the number formatter's exception kept crafted text (`.control … shell …`) out of the netlist. Probing confirmed it was not exploitable, but it now has exact per-type numeric fields, plus a 2,000-case property test.
2. **The simulator could be used without the passcode** when one was set → it now needs a session (401 before any ngspice work).
3. **Engine detection:** a failing wrapper's error line was reported as the ngspice "version", so a broken engine looked installed → fixed.
4. **Hardened compose `/tmp`** wasn't writable for the non-root user → fixed and verified in CI.
5. **No CSP on the app page** → added a hash-based CSP (no `unsafe-inline` for scripts).

## Not tested / blocked
- **Frozen kit v1.1.1:** the ZIP never reached the cloud session. **No simulation-benchmark result exists.** `npm run bench:intake -- <zip>` is ready.
- **Live recognition** with a real key: not run.
- **30-photo benchmark:** no photos.
- **Kiro:** no session run.
