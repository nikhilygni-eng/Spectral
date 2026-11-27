# KIROWEEN_STATUS.md: Spectral

**Updated 2026-11-27.** The handoff repository is private. The demo is public on YouTube. App deployment and Devpost submission are pending.
**Deadline:** 2026-12-04 14:00 PT (2026-12-05 03:30 IST).

## Links
- **Latest passing CI** [Run 45930854719](https://github.com/nikhilygni-eng/Spectral/actions/runs/45930854719) on `fd38032` passed all eight jobs. These include the clean-bundle job and the new Codespace and Kiro CLI setup check. The docs-only follow-up has its own run, listed in its commit's checks.
- **Public judge demo** [Spectral on YouTube](https://www.youtube.com/watch?v=l5lT3MkGdDk) (102 seconds, Vexo is Live).
- **Judge demo recording (private, sign-in required, expires 2026-12-26):** [Spectral_Judge_Demo](https://github.com/nikhilygni-eng/Spectral/actions/runs/45821219890/artifacts/15117952799). It downloads as a zip holding `Spectral_Judge_Demo.mp4` (102.2 s, H.264 1280×720), the `.srt` captions, the caption log and `verify.json`. It was recorded and verified by [demo-video run 45821219890](https://github.com/nikhilygni-eng/Spectral/actions/runs/45821219890) on `32e706b`. [All runs on this branch](https://github.com/nikhilygni-eng/Spectral/actions?query=branch%3Achatgpt-cloud-handoff).
- **Clean-tested judge source bundle** [Spectral_Judge_Release](https://github.com/nikhilygni-eng/Spectral/actions/runs/45930854719/artifacts/15167813856) (private, 102 files from `fd38032`, expires 2026-12-27).
- **Mobile intake ZIP (private, sign-in required, expires 2026-12-26):** [Spectral_Mobile_Intake](https://github.com/nikhilygni-eng/Spectral/actions/runs/45822226132/artifacts/15116694974). It was verified in that run; its ZIP SHA-256 `998d0216…f290f` matches the earlier builds.
- **Judge demo script and rehearsal:** [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md), automated by [prototype/e2e-demo.mts](prototype/e2e-demo.mts).
- **Devpost submission draft (not submitted):** [docs/DEVPOST_DRAFT.md](docs/DEVPOST_DRAFT.md). It covers the official requirements check (rules read 2026-11-26), copy-ready fields, link access and the decisions still needed.
- **Kiro evidence review and configuration checks:** [docs/KIRO_EVIDENCE.md](docs/KIRO_EVIDENCE.md).

## Status

| Area | Status | Evidence |
|---|---|---|
| Frozen kit v1.1.1 simulation (15 circuits, 42 reference values) | **42/42** with the kit's own ngspice 44.2 validator, the app's native ngspice runner, and the app's preview solver | [bench/results](bench/results/README.md): [validator report](bench/results/native-reference-2026-11-26.md), [app engines](bench/results/kit-intake-2026-11-26.md) |
| Unit and integration tests | core 110/110, recognition 146/146, mcp 5/5, sim 19/19 (native ngspice), bench-integration 17/17; no skips | CI run 45814558980 |
| Browser tests | e2e 25 + 36 + 25 + 23 + 31 + 57 + 51 + 43 checks plus the demo (33) and the new first-time-judge checks (31), all passed. Accessibility: 0 blocking findings | CI run 45930854719 |
| **First-time judge flow** (clean bundle, vision off, no runbook) | **Tested, 31/31**, from the landing page with the keyboard only at 390 px and on desktop: resolve R4, edit R2, grade. Pill overlap is checked at 360 px, 390 px, Pixel 7 and desktop. Fixes from this review:<br>• the landing page links straight to the Wheatstone sample;<br>• the sample shows three "Try this" steps;<br>• node labels no longer cover R2's value or R4 on phones;<br>• keyboard focus no longer drops to the page after R4 is resolved.<br>The 33-check demo is unchanged and still passes. | [prototype/e2e-judge.mts](prototype/e2e-judge.mts); CI run 45930854719 (browser, clean-bundle and Codespace jobs) |
| **Hosting readiness** (nothing deployed) | **Tested in CI, not deployed.** A judge in a browser (desktop and Pixel 7) opens the bridge, sees the mode line, gets "✓ Engines agree" and a cross-checked grade. This passed on:<br>• the Docker image (ngspice 39 on Debian), 13/13;<br>• the bundle's `npm run server` (ngspice 42, vision keys in the shell removed), 13/13;<br>• the static build on a plain static host, labelled "Preview mode", 11/11.<br>The hosted image no longer embeds the private claude.ai preview link. | [prototype/e2e-hosted.mts](prototype/e2e-hosted.mts); CI run 45930854719 |
| Judge demo recording | **Recorded from the real app**, with the Spectral server and native ngspice 42, in CI. It covers the built-in Wheatstone bridge sample (labelled on every caption):<br>• resolve the smudged R4 to 10 kΩ, so the bridge balances at 6.67 V<br>• edit R2 to 1 kΩ (5.19 V and 5.38 V)<br>• ngspice agrees<br>• 6.67 V rejected, 5.19 V accepted (cross-checked)<br>• a closing card marking pending items<br>**Verified from the MP4:** every frame decodes, and OCR reads back all 13 captions plus the matching app value in each frame. The footage uses a built-in circuit and skips live recognition. The demo is public on YouTube. | Recording link above; [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md#recording) |
| Judge demo (bridge sample) | Rehearsed **33/33** in CI. This covers the offline file on desktop and an emulated Pixel 7, and the real server with native ngspice 42 ("✓ Engines agree", grade cross-checked). Every number is checked against an independent nodal solve. | [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md); CI run 45814558980 |
| Recognition pipeline (Claude vision adapter, capture runner, scorers, readiness check) | Built and tested **against local fakes only**. CLI is fixture-only; zero live vision calls. | [bench/RECOGNITION_V111.md](bench/RECOGNITION_V111.md) |
| **Real-photo recognition benchmark** | **PENDING**: needs the 30 real photos, 54 hand-labelled boxes, owner approval for live calls, and an API key | [readiness check](bench/RECOGNITION_V111.md#check-readiness-before-approving-live-calls), [smoke-test runbook](bench/V111_SMOKE_TEST.md) |
| Photo collection and labelling kit | Ready: verified ZIP with worksheets, checklist, blank labels, offline labeller | Mobile intake link above |
| **Physical-phone results** (labeller, simulator check, upload) | **PENDING**: tested only in browser profiles (desktop Chromium, emulated Pixel 7) | [label tool test](bench/label-tool/browser.test.mjs), [phone check](bench/RECOGNITION_V111.md#run-the-phone-simulator-check) |
| **Kiro** | **No Kiro session recorded.** A Codespace setup is ready and tested in CI *without* sign-in: the devcontainer installs kiro-cli 3.6.2, ngspice 42, Bun and Chromium. Inside it, the session script's `--check` mode passed core 110/110, sim 19/19, demo 33/33 and judge 31/31. The resistor-edit task is left for Kiro ([scripts/kiro/README.md](scripts/kiro/README.md)). Earlier, no Kiro was available in the cloud session. `.kiro/` holds Claude-authored drafts: 8 steering files, 7 specs, 6 hooks, 1 MCP config. The frozen-kit guard hook and MCP config now target the real v1.1.1 archive and pinned SHA-256. Both were checked outside Kiro: the guard accepts the official archive and rejects a modified copy, and the MCP server verifies 37/37 files. | [docs/KIRO_EVIDENCE.md](docs/KIRO_EVIDENCE.md#frozen-kit-guard-and-mcp-fixed-and-checked-2026-11-26), [KIRO_LOG.md](KIRO_LOG.md) |
| Security and hosting | Passcode sessions, rate, concurrency and daily-cap limits, USD budget, hardened container; npm audit and gitleaks run in CI | CI; [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Devpost submission | **Draft ready.** Open requirements include actual Kiro usage, a public repository with an open-source license, and a working app URL. The public YouTube link is ready. | [Submission draft](docs/DEVPOST_DRAFT.md#6-decisions-and-evidence-still-needed-before-submission) |
| App hosting and Devpost submission | **Pending owner approval.** | [Submission draft](docs/DEVPOST_DRAFT.md#6-decisions-and-evidence-still-needed-before-submission) |

## Exact remaining blockers (2026-11-27)
1. **Kiro session.** Sign-in needs you in an interactive terminal. The Claude sandbox's proxy returns 403 for Kiro's hosts, and GitHub Actions logs were ruled out for sign-in codes. Next step: open a Codespace on `chatgpt-cloud-handoff` and run `bash scripts/kiro/wheatstone-regrade-session.sh`.
2. **Project license.** Not chosen (bundle says `UNLICENSED`; three sub-packages say MIT). The Devpost rules need an open-source license on the public repo. Font subsetting and hosted-image notices also need decisions ([docs/RELEASE_BUNDLE.md](docs/RELEASE_BUNDLE.md#needs-the-owners-approval)).
3. **App URL / hosting.** Static and server modes are tested but not deployed. This needs your approval and a choice of host.
4. **Public repository.** A public repo seeded from the bundle is recommended, rather than making this repo public. This needs your approval.
5. **Real-photo recognition and physical-phone results.** Still pending: 30 photos, 54 labels, approval for live calls.
6. **Devpost submission.** Draft ready; not submitted.

## Before submission
See [docs/DEVPOST_DRAFT.md §6](docs/DEVPOST_DRAFT.md#6-decisions-and-evidence-still-needed-before-submission) for the full list, mapped to the official rules.
1. Complete substantive project work in Kiro and log the session ([checklist](docs/KIRO_EXECUTION_CHECKLIST.md)).
2. Collect the 30 photos and label the 54 boxes with the mobile intake kit. Record physical-phone results.
3. With approval: run the API smoke test, then the 20-photo test capture and the offline scorers.
4. Use the [public YouTube video](https://www.youtube.com/watch?v=l5lT3MkGdDk) for the Devpost draft and confirm the target devices for the entry.
