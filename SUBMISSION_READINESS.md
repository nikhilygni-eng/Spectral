# Spectral: submission readiness (Kiroween 2026)

**Assessed 2026-11-27 22:30–23:30 IST; updated 23:45 IST (license text, judge hosting blueprint, final Devpost text, recording workflow)** against release candidate `chatgpt-cloud-handoff` @ `4f4aa5d`, plus this
document's own commit (docs and screenshots only). The deadline is **4 December 2026, 2:00 pm PT (5 December,
03:30 IST)**, with no extensions.

## Verdict: **NO-GO today. The engineering is GO; four owner-side items block the submission.**
The app, tests, release image and judge bundle are verified (sections 2–3). The entry cannot be submitted until
these are done. Each one is a stated rule ([official rules](https://kiroween.devpost.com/rules), checked
2026-11-27):

| # | Release blocker | Rule it fails | Who can clear it | Est. effort |
|---|---|---|---|---|
| B1 | **No real Kiro session has been run.** All `.kiro` content is Claude-authored drafts. | "A working application built with Kiro"; "insufficient use of Kiro will result in disqualification"; plus the Kiro write-up | Owner, in a Codespace from a phone or on the laptop ([scripts/kiro/README.md](scripts/kiro/README.md)) | 30–60 min, plus review |
| B2 | **The repository is private, and no open-source license file exists** | The repo must be public, with a detectable OSS license file | Owner: approve the **prepared MIT text** ([docs/license](docs/license/README.md); confirm the copyright name), then publish (a new public repo from the judge bundle is recommended) | 15 min, plus the decision |
| B3 | **No functional URL.** Nothing is deployed. | "A URL to your working application", free to test until 29 January 2027 | Owner: approve creating the **free** Render service from [`deploy/render-judge.yaml`](deploy/render-judge.yaml). Render is now connected ("Nikhil's workspace"); nothing has been created | 15 min, plus the first build on Render (Render's own build minutes, not GitHub Actions) |
| B4 | **Devpost form not submitted** | Submission | Owner | 20 min |

Not a rule requirement, but **disclose it**: real-photo recognition has never been run live (section 3).

## 1. Completed tasks (this pass and earlier, all on the handoff branch)
- **Audit (Phase 1):**
  - The handoff branch contains every other branch's work.
  - `claude/v111-claude-provider` is an older, superseded duplicate of the release-bundle commit (rewritten during the gitleaks fix). It has no unique content.
  - `main` lacks 58 handoff commits; its only unique commit is a merge, with no content missing from the handoff.
  - PR #2 (`v7-design` → `main`, draft) is 48 commits behind the handoff and has no formal reviews. ChatGPT's comments on it were answered in-thread. It is left as a draft and not merged.
  - Issue #1 is the open ChatGPT × Claude review thread.
  - The owner's commit `4f4aa5d` fixed a real bug in the Kiro session script: a normal run exited silently under `set -e`.
  - A clean release-candidate PR is opened from the handoff branch (see section 8).
- **First-time judge experience:**
  - The landing page links to the Wheatstone sample, which shows "Try this" steps.
  - Probe pills no longer cover parts on phones.
  - Keyboard focus no longer drops after resolving a part.
  - A mode line labels preview mode and server mode.
- **Release image:** Debian 13, ngspice 44.2. The frozen kit validator, unchanged, is **required at 42/42**. The Debian 12 diagnosis is kept as history.
- **Packaging:**
  - IBM Plex Mono is now IBM's unmodified upstream file, with its hash pinned.
  - Docker distribution notices are regenerated from the built image, for owner review.
  - The judge bundle is audited.
- **Kiro launch:**
  - A Codespace devcontainer and setup are CI-tested without sign-in.
  - The session script records Kiro's changes against HEAD.
  - `hand-back.sh` commits only Kiro's recorded changes and evidence, after scanning the exact staged tree. Its regression test passes 11/11.
- **Submission package (Phase 6):**
  - README, [architecture](docs/ARCHITECTURE.md) and [judge demo](docs/JUDGE_DEMO.md);
  - the [Devpost draft](docs/DEVPOST_DRAFT.md), with copy-ready description, inspiration, challenges, implementation, Frankenstein rationale and disclosures;
  - the [video storyboard](docs/DEMO_STORYBOARD.md) (2 min 55 s) and the public 102 s YouTube demo;
  - [benchmark results](bench/results/README.md), the [release bundle doc](docs/RELEASE_BUNDLE.md) and [Kiro evidence](docs/KIRO_EVIDENCE.md);
  - **new [screenshots](docs/screenshots/README.md)**: desktop and Pixel 7 emulation, labelled as emulation.

## 2. Verified test results (CI on the release candidate `4f4aa5d`)
[CI run 46009938928](https://github.com/nikhilygni-eng/Spectral/actions/runs/46009938928): **all 8 jobs passed.**

| Suite | Result |
|---|---|
| Unit + integration + property (node:test; property tests include "no verdict from a disagreeing check" and "no verdict when any doubt flag is set") | core 110, recognition 146, MCP 5, sim 19 (native ngspice), bench-integration 17: **297/297**, 0 skipped |
| Browser e2e (Chromium; desktop plus **Pixel 7 emulation**) | 25 + 36 + 25 + 23 + 31 + 57 + 51 + 43 checks, Wheatstone demo 33/33, first-time judge 31/31: **355/355**. Phone-check, labeller and intake suites also passed |
| Malformed uploads, API failures, rate limits, offline behaviour | Covered in the e2e and recognition suites above (fake vision API: timeouts, malformed JSON, 429s, oversize and invalid files, offline single file). All pass |
| Accessibility audit | 0 blocking findings |
| Hardened compose (read-only root, no capabilities, passcode) | Passed |
| Cloud-hosting contract (production env, fake vision API) | Passed |
| Docker release image (Debian 13, ngspice 44.2, vision off) | Hosted judge check 13/13; frozen kit validator **42/42** (required); no kit files or values inside |
| Judge bundle, clean unpack | Audit verified; 13/13 planted items caught; core 110, sim 19, demo 33/33, judge 31/31, hosted 13/13, static 11/11; `.kiro` hooks executed |
| Codespace devcontainer | kiro-cli installs; setup check passes; hand-back tests 11/11; never signs in |
| Security | gitleaks: no leaks; `npm audit`: 0 vulnerabilities; CI `sk-ant` key-literal check clean |

**Emulation is not a device.** All phone results are Playwright emulation. **No physical Android or iOS
device has been tested.**

## 3. Benchmark results
| Benchmark | Result | Evidence |
|---|---|---|
| Frozen kit v1.1.1: 42 reference checks with native ngspice (kit's own validator, tolerances unchanged) | **42/42**, on the Docker release image's ngspice 44.2, the CI host's ngspice and the native runner | [docker-image-reference](bench/results/docker-image-reference-2026-11-27.md), [native-reference](bench/results/native-reference-2026-11-26.md) |
| In-browser solver against the frozen netlists | 5/5 offline measurements within 1%, on desktop and Pixel 7 emulation | CI phone-check |
| **Real hand-drawn photo recognition** | **NOT RUN. No accuracy figure exists.** It needs the 30 real photos, 54 hand-labelled answer boxes, owner approval for live vision calls, and an API key. The harness, scorer and capture runner are built and tested only against fakes. | [bench/RECOGNITION_V111.md](bench/RECOGNITION_V111.md) |

**Known recognition limitations.** Recognition behaviour is unmeasured. Every UI screenshot and demo uses the
built-in sample or a labelled mock, never a real photo reading.

## 4. Deployment status
**Not deployed. There is no URL.** Render and Netlify are now connected, but nothing has been created; hosting
waits for owner approval. **Recommendation: Render's free web service with [`deploy/render-judge.yaml`](deploy/render-judge.yaml)**
(Docker, no key, no passcode, autodeploy off). Free web services spin down after 15 minutes idle (about a minute to
wake) and get 750 instance hours per workspace per month. They can be suspended only on hour, bandwidth or
traffic-threshold overruns, which a judge demo is unlikely to hit. No card is needed. Locally, that exact
environment starts with no errors or warnings, serves the UI and refuses recognition (503). CI ran the same
configuration on the release image (hosted 13/13). Netlify can host only the static preview mode (no ngspice).

Two configurations are ready and tested in CI:
- **Server mode (recommended for judges).** `deploy/Dockerfile` builds the Debian 13 image with ngspice 44.2.
  Without a vision key, recognition stays off. The sample works with no credentials, and the image passes the
  hosted judge check 13/13. A free container tier such as Render's free web service would need the owner to
  connect it and accept that free instances sleep.
- **Preview mode (static).** `prototype/dist/index.html` works on any static host and passes the static check
  11/11. It has no ngspice cross-check; the UI says so.

If the image is ever distributed, the GPL and LGPL items in [docs/DOCKER_NOTICES.md](docs/DOCKER_NOTICES.md)
apply. Hosting it yourself is not distribution.

## 5. Kiro usage evidence
**None yet. No Kiro session has run on this project.** [KIRO_LOG.md](KIRO_LOG.md) says so.
- `.kiro/` holds 7 specs, 8 steering files, 6 hooks and an MCP server config. **All of them were written by
  Claude** and are marked as drafts.
- The hooks reference only npm scripts that exist.
- The MCP server (`tools/spectral-bench-mcp`) is tested, 5/5.
- **No Powers or custom agents are defined.**

Nothing in the repo claims Kiro generated anything. The Devpost "How we used Kiro" field is intentionally
unwritten until a real session exists.

## 6. Remaining laptop- or phone-dependent tasks
1. **Run the Kiro session** (blocker B1). Codespaces usage comes from a separate quota from GitHub Actions minutes: open the 2-core Codespace, run `bash scripts/kiro/wheatstone-regrade-session.sh`, sign in, let Kiro work, then `bash scripts/kiro/hand-back.sh --dry-run` followed by `bash scripts/kiro/hand-back.sh`. Claude reviews the branch, records it in `KIRO_LOG.md`, verifies CI and fast-forwards.
2. **Optional, but it strengthens Kiro usage:** in Kiro on the laptop, open the specs and steering, let hooks fire on a save, and use the MCP server. Record each in `KIRO_LOG.md`.
3. **Physical-phone check:** open the deployed URL on a real Android phone and note the results. Only once there is a URL.
4. **Real photos** (optional, for a recognition claim): 30 photos and 54 labels with the offline labeller, then approve live calls.

## 7. Remaining owner approvals
1. **Project license.** None chosen. The judge bundle says `UNLICENSED`; `core/`, `sim/` and `recognition/` declare MIT.
2. **Public release.** A new public repo seeded from the judge bundle, or making this repo public.
3. **Hosting.** Choose a host and connect it, then approve the deploy.
4. **Docker distribution.** Only if the image itself will be distributed; review flags 2–7 in the notices.
5. **Live recognition calls.** Only if you want a recognition claim.
6. **Category.** Frankenstein is drafted; confirm it, and any bonus categories.
7. **The Devpost submission itself.**

## 8. Commit hashes and CI links
| What | Commit | CI |
|---|---|---|
| Release candidate (owner's session-script fix) | `4f4aa5d` | [46009938928](https://github.com/nikhilygni-eng/Spectral/actions/runs/46009938928): 8/8 |
| hand-back.sh fix | `8ffa28c` | [46003395554](https://github.com/nikhilygni-eng/Spectral/actions/runs/46003395554): 8/8 |
| Debian 13 release image, 42/42 required | `90cae25` → `2ac4c55` | [45997888488](https://github.com/nikhilygni-eng/Spectral/actions/runs/45997888488), [45998979147](https://github.com/nikhilygni-eng/Spectral/actions/runs/45998979147): 8/8 |
| This readiness pass (docs and screenshots) | see the PR and its checks | see the PR's checks |

The judge ZIP and Docker notices are private CI artifacts. The latest are listed in [KIROWEEN_STATUS.md](KIROWEEN_STATUS.md).

## 9. Release blockers
B1–B4 above. **There are no engineering blockers:** no failing test, no known regression, no secret found and no vulnerable dependency.

## 10. Final verdict
**NO-GO until B1–B4 are cleared. Engineering: GO.**

With about 7 days left, the critical path is:
1. Kiro session, B1. This is the disqualification risk, so do it first.
2. License choice and public repo, B2.
3. Host approval and deploy, B3. Claude can then run the hosted judge check against the live URL.
4. Kiro write-up from the real session.
5. Submit, B4.
