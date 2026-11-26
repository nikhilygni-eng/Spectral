# Spectral V8 test results

Commit `91dde16` on `v7-design` (PR #2). Authored by Claude in Claude Cloud. Kiro has not run on this project.

## CI (GitHub Actions)
- Push run **45754322289** and PR run **45754327515** passed on all 6 jobs: unit + native SPICE, browser e2e + accessibility, dependency audit + secret scan, container smoke, hardened compose, and the new **cloud-hosting contract** job.
- Native SPICE ran with `REQUIRE_NGSPICE=1`, so a missing ngspice fails the run instead of skipping. There were 0 skips.

## Unique automated checks: 549

| Suite | Checks |
|---|---|
| core | 110 |
| recognition | 112 (94 earlier + 10 production + 8 kit) |
| mcp | 3 |
| sim (native SPICE) | 19 |
| bench-integration | 14 |
| **Unit total** | **258** |
| e2e v2 / v3 / v4 / v5 / v6 | 25 / 36 / 25 / 23 / 31 |
| landing / upload / v7 | 57 / 51 / 43 |
| **Browser total** | **291** |
| Accessibility audit | 0 blocking findings |

### Count correction
Before V8, four recognition test files each imported test cases from `vision-claude.test.ts`, so those 10 tests ran 4 times each. That added 30 duplicate executions to every total since V4:
- The V7 figure of **557 was really 527 unique checks**.
- The "124 recognition tests" were really 94.

V8 moves the shared fixtures to `recognition/test/fixtures.ts`. Each test now runs once, and the counts above are unique tests. No check was removed. 527 + 10 production + 8 kit + 4 more upload checks = 549.

## Cloud-hosting contract (CI, production container, fake vision API)
- `/api/health`: the server reports that it is configured and needs a sign-in.
- Without a session the server answers 401 and makes no upstream call. A wrong passcode also gets 401.
- The session cookie is HttpOnly, Secure and SameSite=Strict.
- With a daily cap of 3: 3 reads succeed, the 4th gets 503 `DAILY_LIMIT`, and exactly 3 upstream calls were made.
- The fake key never appears in the container logs.
- Started with NODE_ENV=production and no session secret, the server refuses to start (exit 2) and names `SPECTRAL_SESSION_SECRET`.
- `docker stop` triggers SIGTERM; the server exits 0 in under 1 s.

## Benchmark tooling (synthetic fixtures test the TOOLS only, never a benchmark)
- `kit.ts init` creates the kit folders; `freeze` refuses a kit that isn't ready; `check` does its checks offline.
- The runner refuses an invalid manifest (exit 1) and exits 4 without `--confirm-spend`. Against a protected server it exits 5 without `--passcode-env`. All three exits happen with 0 upstream calls.
- A signed-in run completes and is stamped PARTIAL. The passcode is never printed.

## Not verified
- **Android upload on the owner's phone.** This is the PR #2 merge gate.
- Live recognition with a real key. No paid call was made.
- The 30-photo benchmark: no photos exist yet.
- The original frozen benchmark: the ZIP is still absent from `bench/incoming` on v6-dev and v7-design.
- Any cloud deployment: none was made, which is intended.
- Upload e2e: one keyboard-activation check flaked in this sandbox (0 choosers within 1.2 s in about 1 run in 4). The check now waits up to 5 s for the first chooser and still requires exactly one. It then passed 8 of 8 local runs and passed in CI.
