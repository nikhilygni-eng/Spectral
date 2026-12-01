# KIRO_LOG

A dated record of Kiro activity on Spectral. **Authorship must be exact.**

## Status (corrected 2026-11-29)
**Kiro has been used for real, but not on this repository's app code.** On **2026-11-16** the owner used Kiro IDE
1.4.178 in spec mode on the original local **benchmark-harness** repo, which was never pushed. Kiro **generated the
`benchmark-harness` design and task plan** and revised them for 6 reviewed defects. It then **implemented Task 0**,
the package skeleton with AST import-isolation tests, 6 passing.

That work was imported unchanged on 2026-11-29:
- [/.kiro/specs/benchmark-harness/](.kiro/specs/benchmark-harness/) holds the spec;
- [bench-harness-py/](bench-harness-py/) holds the harness code;
- [docs/kiro-evidence/2026-11-16/](docs/kiro-evidence/2026-11-16/README.md) holds the session summary from Kiro's own
  records, the owner's log, the git history and the install verification.

**Everything else in this repository was written by Claude** (and reviewed by ChatGPT): the app, the server, the
other `.kiro/` specs, steering and hooks. That stays true until a session is logged below.

## Imported Claude-authored work (not Kiro)
| Date | Commit | What |
|---|---|---|
| 2026-11-25 | d05c0d9 | V1–V4 package: core engine, recognition adapter/server/harness, UI prototype, MCP server, docs, drafts |
| 2026-11-25 | 1c98e3a | V5 native ngspice backend (`sim/`) |
| 2026-11-25 | 2c8dafc | V5 passcode auth, `/api/simulate`, frozen-kit interface |
| 2026-11-25 | V5 Kiro milestone | `.kiro/` steering, specs, hooks, MCP config, and this log |
| 2026-11-26 | v6-dev (merged to main) | V6: engine-agreement grading gate, stale-result protection, simulate auth, validator injection fix, CSP, hardened-compose CI, UI banner and probe peek, `.kiro` spec updates, presentation docs |
| 2026-11-26 | chatgpt-cloud-handoff | Claude (not Kiro) fixed the `frozen-kit-guard` hook and `mcp.json` to target the real v1.1.1 archive and its pinned SHA-256, and checked both outside Kiro. See docs/KIRO_EVIDENCE.md. No Kiro was available in that cloud session, so no Kiro session was run. |

## Kiro task: editing a resistor clears the previous grade (blocked 2026-11-26; done 2026-11-29)
**Done in Kiro IDE on 2026-11-29 (session `sess_62c06102`), accepted by the owner on 2026-12-01; see [docs/kiro-evidence/2026-11-29/](docs/kiro-evidence/2026-11-29/README.md).** The original task, verbatim:

> Use the existing .kiro specs and Wheatstone demo to verify that editing a resistor clears the previous grade. Add a regression test if coverage is missing, fix any issue the test exposes, and rerun the relevant browser and ngspice checks.

Claude did not attempt the task itself, so Kiro can still do it. It is left for Kiro.

**Exact blocker.** The owner requires an interactive private terminal for Kiro's official sign-in. Sign-in codes and tokens must stay out of GitHub Actions logs and artifacts. No such terminal was available:
- **Claude cloud sandbox (Ubuntu 24.04, x86_64).** Its egress proxy refuses every Kiro host with `CONNECT tunnel failed, response 403`. That includes `cli.kiro.dev/install`, `kiro.dev` and `desktop-release.q.us-east-1.amazonaws.com`, so the CLI cannot be installed or signed in.
- **Desktop Commander.** The only device, `escanor`, has been offline for about 10 days. The owner asked for work without the laptop.
- **GitHub Actions runner.** Kiro CLI 3.6.2 installs and runs there; the `kiro-cli-probe` workflow on branch `claude/kiro-cli-probe`, run 45836206318, did this with no sign-in. Device-flow sign-in would print its code in the job log, and that log is shown live. The owner declined this, so no sign-in job was pushed. Headless `KIRO_API_KEY` mode was not used either: it would put a credential in GitHub secrets.

**Recorded from the probe.** The probe captured the CLI's help text:
- `kiro-cli --version` printed `kiro-cli 3.6.2`;
- `kiro-cli login` has `--use-device-flow`, `--license free|pro` and `--social google|github`;
- `kiro-cli chat` has `--no-interactive`, `--trust-all-tools` and `--trust-workspace`.

**To pick it up from a phone (2026-11-27).** Open a GitHub Codespace on `chatgpt-cloud-handoff`. `.devcontainer/` installs every prerequisite on creation but doesn't sign in. Then follow [scripts/kiro/README.md](scripts/kiro/README.md). CI run 45930854719 built that exact devcontainer and ran the session script's `--check` mode, which installed kiro-cli 3.6.2. It confirmed "not signed in", passed core, sim, demo 33/33 and judge 31/31, and never started Kiro. **Still no Kiro session.**

**To pick it up anywhere else.** Use any interactive terminal you control, with a browser reachable for sign-in. The script needs Node 22, bun and ngspice.
```
git switch chatgpt-cloud-handoff && git pull
bash scripts/kiro/wheatstone-regrade-session.sh
```
The script does six things:
1. Preflights the environment.
2. Installs Kiro CLI if it is missing and records its version.
3. Signs in with `kiro-cli login --use-device-flow`, using your existing account. This step is outside the recording, so neither the code nor the token is saved.
4. Opens an interactive Kiro chat seeded with the task above and records the transcript.
5. Reruns core, sim (ngspice required), build, the Wheatstone demo and the full browser e2e suite. It does this itself, separately from Kiro.
6. Secret-scans the evidence in `kiro-session/<timestamp>/`. The evidence includes the task, the base commit, the transcript, the session list, the diff, the check results and the logs.

After the script finishes:
- add a dated entry below, using the template;
- review Kiro's diff;
- commit;
- let CI pass before fast-forwarding `chatgpt-cloud-handoff`.

**2026-11-27, owner fix.** In `4f4aa5d` the owner fixed the session script, which exited silently on a normal (non-`--check`) run under `set -e`. Since `8ffa28c`, `scripts/kiro/hand-back.sh` commits only Kiro's recorded changes and the selected evidence, after scanning the exact staged tree; its tests pass 11/11. **Still no Kiro session.**

## Kiro sessions
### 2026-11-16: benchmark-harness spec and Task 0 (Kiro IDE 1.4.178, spec mode; imported 2026-11-29)
- **Kiro authored:** `.kiro/specs/benchmark-harness/design.md` and `tasks.md`, plus the Task 0 code and tests
  (`bench-harness-py/` skeleton and `tests/test_isolation.py`).
- **Not Kiro:** the requirements v1.2 (owner, Claude and ChatGPT), and harness Tasks 1–3 (Claude Code).
- **Session:** `sess_25ace0d7…`, "Apply 6 spec defect fixes": 66 tool calls, including `validate_spec_format` × 4,
  2 sub-agents, and 26 permission prompts answered by the owner.
- **Result:** `pytest tools/benchmark/tests/test_isolation.py` gave 6 passed (owner's log, 2026-11-16).
- **Evidence:** [docs/kiro-evidence/2026-11-16/](docs/kiro-evidence/2026-11-16/README.md).

### 2026-12-01 — Progress stepper fix (Kiro IDE, session sess_93d6dcb9)

> **Corrected by Claude, 2026-12-01.** Kiro's evidence-log hook dated this entry 2026-11-30; the session records show
> 2026-12-01 08:55–09:23 UTC (14:25–14:53 IST). The session ran in **vibe mode**; the code and tests were written
> first (14:27–14:48 IST) and the `.kiro/specs/progress-stepper/` documents during a follow-up pass at the end of the
> session (14:46–14:47 IST). No "Review changes" prompt occurred; the owner declared the task complete at 14:55 IST.
> Claude's review then removed an unused variable, a duplicated CSS block, and gave done steps an accessible
> status (separate commit). Evidence: [docs/kiro-evidence/2026-12-01/](docs/kiro-evidence/2026-12-01/README.md).

- **Kiro generated:**
  - `prototype/src/progress.ts` — pure `computeProgress(input: ProgressInput): StepInfo[]`; no React, no DOM imports; exports `StepStatus`, `CheckMark`, `StepInfo`, `ProgressInput`
  - `prototype/src/progress.test.ts` — 32 table-driven unit tests exercising every step state and mark combination
  - `prototype/e2e-stepper.mts` — 60 Playwright e2e tests covering desktop 1366 px and three mobile widths (360/390/412 px): Wheatstone bridge full workflow, aria-current, badge marks (✓/✗/!), AT-visible accessible names on `<li>` elements, horizontal overflow after every verdict kind
  - `.kiro/specs/progress-stepper/requirements.md`, `design.md`, `tasks.md`
- **Kiro modified:**
  - `prototype/src/App.tsx` — replaced old `stage` integer + `steps` string array with `computeProgress({source, recognizing, needsCorrection, verdict})`; updated stepper render to badge glyphs, `aria-current="step"` on both `current` and `checked` status, `data-mark` on step 5, `aria-label` on `<li>` for skipped and checked steps (all badges `aria-hidden`)
  - `prototype/src/styles.css` — added `.steps .skip`, `.steps .checked`, `[data-mark=correct/incorrect/withheld]` colour rules; fixed mobile selector from `.steps li:not(.now)` to `.steps li:not(.now):not(.checked)` so "Check" label stays visible after every verdict
  - `package.json` — added `test:progress` script; added `tsx e2e-stepper.mts` to `test:e2e`
- **Imported from Claude draft:** none — all files generated fresh in this session
- **Commands run and results (copied from terminal output):**
  - `npm run typecheck` → exit 0
  - `npm test` → 316 pass (117 core, 158 recognition, 5 mcp, 19 sim, 17 kit), 0 fail, 0 skip
  - `npm run test:progress` → 32 pass, 0 fail, 0 skip
  - `npm run build:ui` → dist/index.html 571.1 KB, exit 0
  - `npx tsx e2e-stepper.mts` (from `prototype/`) → 60/60 passed
  - `npx tsx e2e-v6.mts` → 31/31 passed
  - `npx tsx e2e-demo.mts` → 33/33 passed
  - `npx tsx e2e-judge.mts` → 31/31 passed
  - `npx tsx e2e-bridge-regrade.mts` → 19/19 passed
  - `node audit-a11y.mjs` → 0 blocking findings
- **Unverified:** e2e-v5, e2e-landing, e2e-upload, e2e-hosted not re-run (none cover the stepper). No live recognition provider exercised. Physical devices not tested; mobile overflow and label visibility verified via Playwright at exact 360/390/412 px viewport widths.

_Use this template for each subsequent entry:_

```
### YYYY-MM-DD — <task description> (Kiro IDE, session <sess_id>)
- Kiro generated: <files>
- Kiro modified: <files>
- Imported from Claude draft: <files, or "none">
- Commands run and results: <exact counts from terminal>
- Unverified: <...>
```
