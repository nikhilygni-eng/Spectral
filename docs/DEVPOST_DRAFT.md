# Devpost submission draft: Spectral (Kiroween 2026)

**DRAFT.** The submission is in preparation on `chatgpt-cloud-handoff`. The [demo is public on YouTube](https://www.youtube.com/watch?v=l5lT3MkGdDk). The development repository and CI artifacts are private.

**Rules used (read on 2026-11-26; re-checked 2026-11-27):**
- the official rules: <https://kiroween.devpost.com/rules>;
- the hackathon page's Requirements and Prizes: <https://kiroween.devpost.com/>;
- GitHub's documentation on who can download Actions artifacts: <https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts>.

**Deadline:** Friday, **4 December 2026, 2:00 pm Pacific** (5 December, 03:30 IST). No extensions. Judging runs **16 December 2026 – 29 January 2027**.

---

## 1. Official requirements and where Spectral stands

| Official requirement (paraphrased; see the rules links) | Status | What's needed |
|---|---|---|
| A new project, started in the submission period (30 Oct – 4 Dec 2026); other pre-existing work disclosed | **Likely OK.** The first commit is `d05c0d9` on 2026-11-25. | **Owner to confirm** that no Spectral work predates 30 Oct 2026. Disclose the third-party pieces listed in §4. |
| Build a working app **that uses Kiro** (IDE, CLI, Web or Crew) | **Partly met (2026-11-29).** Kiro IDE 1.4.178 was genuinely used in spec mode on 2026-11-16 for the benchmark harness: it generated the design and task plan and implemented Task 0 ([evidence](kiro-evidence/2026-11-16/README.md)). A Kiro session on the app itself is in progress. The app's other `.kiro/` files are Claude-authored. | Log the app session in KIRO_LOG.md, then fill the write-up below from it |
| `/.kiro` directory at the repo root, not git-ignored | **Present and tracked** (8 steering files, 7 specs, 6 hooks, MCP config) | It must show real Kiro usage; see the row above. |
| **Public** GitHub repo with all source, assets and instructions | **Pending.** The handoff branch and judge bundle are private. | **Owner decision:** approve a separate public release from the clean-tested judge bundle. |
| **Open-source license**, detectable in the repo's About section | **Approved: MIT** (2026-11-27), in [`/LICENSE`](../LICENSE). The public package ships it as `LICENSE`. | It must be visible in the **public** repo's About section; see [PUBLIC_RELEASE.md](PUBLIC_RELEASE.md). |
| **Working app URL**, free and unrestricted for judges until judging ends (29 Jan 2027). Credentials go in the private form field | **MET (2026-11-27): <https://spectral-judge.onrender.com>** (Render free web service; Debian 13 image at `4ea6e34`; ngspice 44.2; no key, no passcode). The live URL passed the hosted judge check 13/13 (desktop and Pixel 7 emulation) in [run 46043220919](https://github.com/nikhilygni-eng/Spectral/actions/runs/46043220919). Earlier note: a credential-free judge blueprint is ready: [`deploy/render-judge.yaml`](../deploy/render-judge.yaml). It runs the Debian 13 release image on Render's **free** web service, with ngspice 44.2, no key and no passcode; that configuration passes the hosted judge check 13/13 in CI. Render is connected to the owner's workspace; nothing has been created. | **Owner:** approve creating it (Render → New → Blueprint → `deploy/render-judge.yaml`). The free tier sleeps after 15 min idle and wakes in about a minute; say so in the testing instructions. |
| Demo video **under 3 minutes**, **public on YouTube**, showing the project **on its target device**, with no unlicensed third-party material | **Public on YouTube.** The [102-second desktop browser demo](https://www.youtube.com/watch?v=l5lT3MkGdDk) is listed on Vexo is Live. | Confirm which devices the entry claims to support. Physical-phone footage and actual Kiro usage are pending. |
| Text description of features and functionality | **Drafted** (§3) | Owner review. |
| **Kiro write-up**: how Kiro was used (IDE/CLI/Web/Crew, agents, hooks, specs, steering, MCP, property-based testing, powers) | **Cannot be written truthfully yet** | Write it only from logged Kiro sessions. The §3 template marks the slots. |
| Category and any bonus categories | Proposed: **Frankenstein** | **Owner decision:** add the Frankenstein **student** prize if eligible. It needs, for each member: LinkedIn, student email, year and degree, and school name. Best Demo needs no extra steps. Blog and Social Blitz need public posts. |
| Third-party APIs, SDKs and data used under their terms | **OK.** The Claude vision adapter exists but has made **zero live calls**. ngspice and eecircuit-engine are used locally. | Disclose them (§4). |

**Judging** has five equally weighted criteria (Potential Impact, Technological Implementation, Design, Innovation/Idea, Presentation) after a pass/fail viability check. Judges may decide on text, images and video alone.

---

## 2. Gaps and the requirements they affect

| Gap | Affects |
|---|---|
| **Actual Kiro usage is pending** | The core requirement ("a working app that uses Kiro"), the Kiro write-up, the Technological Implementation score, and the `.kiro` directory's purpose. **This is the main eligibility risk.** |
| **Real-photo recognition is pending.** No live vision call has been made, and the 30-photo benchmark needs real photos, labels and an approved API key. | The text description must not claim photo reading works. The demo shows a built-in sample instead. Potential Impact and Innovation claims stay modest. |
| **Physical-phone testing is pending.** Only desktop Chromium and an emulated Pixel 7 profile have been tested. | The "show the project on its target device" video rule, if the target is a phone, and any mobile claims. |
| The repo is private, with no license and no deployed app | Three hard submission requirements (public repo, license, working URL). Also, every GitHub link in this draft is unusable by judges today (§5). |

---

## 3. Copy-ready fields (review before pasting)

**Project name:** Spectral

**Tagline:** A hand-drawn circuit, stitched back to life: read, confirmed, simulated by two engines, and graded only when nothing is in doubt.

**Category:** Frankenstein *(student category: owner decision)*

### What it does
Spectral turns a hand-drawn circuit into one you can simulate and check, and refuses to grade when it isn't sure.

- **Confirm, don't guess.** Each part carries a confidence score. An uncertain reading, such as a smudged "1k or 10k", is flagged, and each alternative previews the answer it would produce. The demo uses the built-in Wheatstone bridge: choosing 10 kΩ for R4 balances the bridge at 6.67 V.
- **Two simulators.** An in-browser TypeScript solver (modified nodal analysis) updates instantly as you edit. The Spectral server runs **ngspice**, the Berkeley SPICE engine, as an independent cross-check.
- **Grades only when everything agrees.** One gate withholds the verdict for 14 coded reasons, including unconfirmed parts, ambiguous junctions, numerical uncertainty, a missing or stale engine check, and **engine disagreement** ([`core/src/grade.ts`](../core/src/grade.ts)).
- **No stale answers.** Results are bound to the exact circuit they were computed for, so editing a part invalidates them.
- **Photo recognition (in progress).** A server-side vision adapter and a frozen 30-photo benchmark harness are built and tested only against local fakes. No live recognition result exists yet.

### How we built it
- **TypeScript** throughout:
  - a core circuit model, validator, SPICE netlist emitter, preview MNA solver and answer grader;
  - a **Node** server with passcode sessions, rate and spend limits, and native **ngspice**;
  - a **React** single-file UI.
- **Testing** (CI [run 46009938928](https://github.com/nikhilygni-eng/Spectral/actions/runs/46009938928) on the release candidate, all 8 jobs green):
  - 297 unit, integration and property tests: core 110, recognition 146, MCP server 5, native SPICE 19, frozen-kit integration 17;
  - 355 browser checks on desktop and an *emulated* Pixel 7, including the 33-check judge-demo rehearsal and 31 first-time-judge checks (keyboard only, phone widths);
  - hardened container, cloud-hosting contract and clean judge-bundle jobs;
  - 0 blocking accessibility findings.
  - One property test simulates 150 random resistor networks in both engines: worst relative difference 2.73e-9 on ngspice 42.
- **Frozen benchmark:** for the 15-circuit v1.1.1 kit, all **42/42** reference values match. That holds for the kit's own ngspice validator, the app's native ngspice runner, the app's preview solver, and the ngspice 44.2 **inside the Docker release image**, where it is required in CI ([reports](../bench/results/README.md)).
- **Who built it:**
  - Most code and docs were written with **Claude** (Anthropic) in cloud sessions.
  - Frozen-benchmark tooling was committed from the owner's account; the README credits Codex.
  - **Kiro:** ⟨fill only from logged sessions in KIRO_LOG.md⟩.

### How we used Kiro *(only what the logs show; see [KIRO_LOG.md](../KIRO_LOG.md))*
- **Spec-driven development (genuine, 2026-11-16).** We wrote the benchmark-harness requirements, with 10 reviewed decisions, and gave them to Kiro IDE in spec mode. **Kiro generated the 965-line design and the 13-group task plan.** We reviewed them, Kiro revised them for six architecture defects, and it checked its output with `validate_spec_format`. The harness was then built task by task from that plan.
- **Kiro wrote code (genuine).** **Kiro implemented Task 0**: the package skeleton and AST import-isolation tests, which prove the model-calling code can never import the answer key (6 passing, with synthetic negative controls). Claude Code implemented Tasks 1–3 from Kiro's spec, while Kiro was paused, to avoid concurrent edits.
- **Property-based testing:** Kiro's task plan specified the Hypothesis property tests for the SPICE prefix parser, for round-trips and the "1M means milli" trap. Claude Code implemented them (399 tests).
- **Steering:** Kiro worked under the harness's steering files: benchmark rules, product and tech ([copies](kiro-evidence/2026-11-16/steering/)).
- **Supervision:** Kiro asked before acting. Its session record shows 66 tool calls and 26 permission prompts the owner answered ([session summary](kiro-evidence/2026-11-16/kiro-session-summary.json)).
- **On the app (2026-11-29):** ⟨fill from the logged Kiro session on the resistor-edit task, or delete this line⟩
- **Hooks and MCP:** the app's 6 hooks and the `spectral-bench` MCP server are configured. ⟨Claim them only if a logged Kiro session ran them.⟩

### Challenges
- SPICE suffixes: in SPICE "1M" means milli and "1MEG" means mega, but students write "1M" for mega. The unit parser flags a bare M/m ([`core/src/units.ts`](../core/src/units.ts)).
- Making disagreement understandable, not just detected. When the engines disagree, grading pauses and the app explains why.
- Keeping the benchmark honest: frozen inputs, pinned hashes, answer keys never reach the model-calling code, and the recording and capture tools label anything synthetic.

### Accomplishments
- 42/42 frozen reference values match with both engines and the kit validator.
- A judge demo recorded from the real app, with ngspice 42 agreeing. It was verified from the MP4 itself: every frame decodes, and OCR reads back all 13 captions and the matching app value in each.

### What's next
- Run the real 30-photo recognition benchmark.
- Physical-phone testing.
- Nonlinear parts.
- Classroom offline mode.

### Built with
TypeScript · React · Node.js · ngspice · Render · eecircuit-engine (WebAssembly ngspice, phone check) · sharp · Playwright · Docker · GitHub Actions · Model Context Protocol · Claude (Anthropic) · ⟨Kiro, once used⟩

### Judge demo steps (for judges trying the app)
1. Open **<https://spectral-judge.onrender.com>**. It is free, with no sign-in. On the free host the first visit can take about a minute to wake up.
2. Under "Judging?", choose **Open the Wheatstone bridge sample**. It says "6 parts · 1 to confirm" and shows three **Try this** steps. The line under the notice says which mode you're in.
3. Tap **R4** ("58% sure · read as '1k or 10k (smudged)'") and choose **10 kΩ**. Nodes a and b both read **6.67 V**.
4. Open **Parts list** and change R2 to `1k`. Back on **Node voltages**, a = **5.19 V** and b = **5.38 V**.
5. Type `6.67` and press **Check**: "Doesn't match. The preview simulation gives 5.19 V." Type `5.19`: "Matches the preview simulation (5.19 V)".
6. *Server deployment only:* **Cross-check with ngspice**. It shows "✓ Engines agree", and the grade reads "Cross-checked: ngspice ⟨version⟩ agrees".

Script and rehearsal: [JUDGE_DEMO.md](JUDGE_DEMO.md); automated by [`prototype/e2e-demo.mts`](../prototype/e2e-demo.mts) and, from a judge's first visit, [`prototype/e2e-judge.mts`](../prototype/e2e-judge.mts). Re-recording workflow: [DEMO_RECORDING_WORKFLOW.md](DEMO_RECORDING_WORKFLOW.md).

### Demo video

[Public YouTube video](https://www.youtube.com/watch?v=l5lT3MkGdDk)

### Video description (for YouTube)
Spectral judge demo, 102 seconds, recorded from the real app with the Spectral server and native ngspice 42. Built-in Wheatstone bridge sample: no photo is read and no vision API is called. Real-photo recognition, physical-phone testing and Kiro usage are pending.

---

## 4. Disclosures
- **Third-party software:**
  - ngspice (native, installed separately);
  - eecircuit-engine 1.9.0 (its LICENSE is embedded in the phone-check HTML);
  - React; sharp; Playwright;
  - Instrument Sans, IBM Plex Mono and Nothing You Could Do (SIL OFL, texts in `prototype/fonts/`).
- **AI assistance:** Claude (Anthropic) authored most code and docs. Commit authorship is in `git log`, and file headers say so.
- **Third-party API:** the Claude Messages API adapter exists for future recognition. No live call has been made (`KIROWEEN_STATUS.md`).

---

## 5. Evidence and links
The YouTube video is public. The GitHub repository and its artifacts are private. The artifacts require sign-in with read access and expire.

| Evidence | Link | Who can open it now | Before judges can use it |
|---|---|---|---|
| Public demo video (102 seconds) | [Spectral \| Kiroween 2026 Demo](https://www.youtube.com/watch?v=l5lT3MkGdDk) | Public on Vexo is Live | Use this link in the submission form |
| Source recording and verification report | [Private CI artifact](https://github.com/nikhilygni-eng/Spectral/actions/runs/45821219890/artifacts/15117952799) | Repo members, signed in. Expires 2026-12-26 | Retain as private verification evidence |
| Simulation reports (42/42) | [bench/results/README.md](../bench/results/README.md), [validator report](../bench/results/native-reference-2026-11-26.md), [app engines](../bench/results/kit-intake-2026-11-26.md) | Repo members | Public repo (owner decision). Note that they print the reference values |
| Latest passing CI | [Run 46009938928](https://github.com/nikhilygni-eng/Spectral/actions/runs/46009938928) (`4f4aa5d`, 8/8 jobs) | Repo members | Share separately approved evidence |
| Clean-tested judge source bundle | [Spectral_Judge_Release](https://github.com/nikhilygni-eng/Spectral/actions/runs/45998979147/artifacts/15197417243) | Repo members, signed in. Expires 2026-12-27 | Use as the candidate for a separately approved public release |
| Screenshots (desktop and Pixel 7 emulation) | [docs/screenshots](screenshots/README.md) | Repo members | Use in the Devpost image gallery |
| Readiness verdict | [SUBMISSION_READINESS.md](../SUBMISSION_READINESS.md) | Repo members | — |
| Mobile intake ZIP (for collecting photos; not judge-facing) | [Spectral_Mobile_Intake artifact](https://github.com/nikhilygni-eng/Spectral/actions/runs/45822226132/artifacts/15116694974) | Repo members, signed in. Expires 2026-12-26 | Keep private. It's for the owner and drafters |
| Judge demo script, Kiro evidence, status | [JUDGE_DEMO.md](JUDGE_DEMO.md), [KIRO_EVIDENCE.md](KIRO_EVIDENCE.md), [KIROWEEN_STATUS.md](../KIROWEEN_STATUS.md) | Repo members | Public repo |
| App URL | <https://spectral-judge.onrender.com> | **Public** | Paste it into the submission form |

---

## 6. Decisions and evidence still needed before submission
1. **Complete substantive project work in Kiro** and log the session. Then write the Kiro section from the log. *(blocking)*
2. **Choose an open-source license and approve a public source release.** The clean-tested judge bundle is the release candidate. The private benchmark archive and its answer key are excluded from it. *(blocking)*
3. **Provide a working app URL** that stays free until 29 Jan 2027: GitHub Pages for the static app, or an approved server deployment for the ngspice cross-check. *(blocking)*
4. **Confirm the target devices for the entry.** The [public video](https://www.youtube.com/watch?v=l5lT3MkGdDk) shows the desktop browser flow. Physical-phone footage is pending.
5. Confirm the project started on or after 30 Oct 2026, and choose bonus categories: student, blog, social.
6. Optional but strengthening:
   - the real 30-photo recognition benchmark, which needs photos, labels, approval and a key;
   - physical-phone results.
   Until then, keep them marked pending everywhere.
7. Final read of this draft against the rules page on submission day. Then **the owner** submits.
