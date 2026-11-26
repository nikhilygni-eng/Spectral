# Devpost submission draft: Spectral (Kiroween 2026)

**Status: DRAFT. Not submitted.** Prepared by Claude in a cloud session on 2026-11-26 from branch `chatgpt-cloud-handoff` (`6f854d6` and later). The repository, the video and every artifact are still **private**.

**Rules used (read on 2026-11-26):**
- the official rules: <https://kiroween.devpost.com/rules>;
- the hackathon page's Requirements and Prizes: <https://kiroween.devpost.com/>;
- GitHub's documentation on who can download Actions artifacts: <https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts>.

**Deadline:** Friday, **4 December 2026, 2:00 pm Pacific** (5 December, 03:30 IST). No extensions. Judging runs **16 December 2026 – 29 January 2027**.

---

## 1. Official requirements and where Spectral stands

| Official requirement (paraphrased; see the rules links) | Status | What's needed |
|---|---|---|
| A new project, started in the submission period (30 Oct – 4 Dec 2026); other pre-existing work disclosed | **Likely OK.** The first commit is `d05c0d9` on 2026-11-25. | **Owner to confirm** that no Spectral work predates 30 Oct 2026. Disclose the third-party pieces listed in §4. |
| Build a working app **that uses Kiro** (IDE, CLI, Web or Crew) | **BLOCKER.** No Kiro session has run. The `.kiro/` files are Claude-authored drafts ([KIRO_EVIDENCE.md](KIRO_EVIDENCE.md), [KIRO_LOG.md](../KIRO_LOG.md)). | **Owner:** use Kiro on the laptop for real work, and log it. This also drives the *Technological Implementation* score ("How thoroughly and skillfully does the project use Kiro?"). |
| `/.kiro` directory at the repo root, not git-ignored | **Present and tracked** (8 steering files, 7 specs, 6 hooks, MCP config) | It must show real Kiro usage; see the row above. |
| **Public** GitHub repo with all source, assets and instructions | **Not met: the repo is private.** | **Owner decision:** make it public. Before that, decide whether the frozen benchmark archive (`bench/incoming/…zip`, which contains the answer key) and the reference report, which prints the 42 reference values, should be public. |
| **Open-source license**, detectable in the repo's About section | **Not met: no LICENSE file** | **Owner decision:** choose a license (for example MIT or Apache-2.0) and add a `LICENSE` file. The bundled fonts already carry their OFL texts in `prototype/fonts/`. |
| **Working app URL**, free and unrestricted for judges until judging ends (29 Jan 2027). Credentials go in the private form field | **Not met.** Nothing is deployed. The earlier Claude artifact preview is shared with its owner only. | **Owner decision.** Options: (a) host the single-file app (`npm run build:ui` → `prototype/dist/index.html`) on GitHub Pages once the repo is public, giving the offline preview solver with no ngspice cross-check; (b) approve a server deployment (Render or Cloud Run configs exist; [DEPLOYMENT.md](DEPLOYMENT.md)) to get the ngspice cross-check. It needs no vision API key. A free tier may sleep. |
| Demo video **under 3 minutes**, **public on YouTube**, showing the project **on its target device**, with no unlicensed third-party material | **Partly met.** A 102.2 s recording exists ([§5](#5-evidence-and-links)) but is a private artifact. It is a 1280×720 desktop browser recording with no audio. | **Owner:** upload it to YouTube as Public, or record a narrated version. Decide whether "target device" means a phone, because nothing has been recorded on a phone. The current video has no Kiro footage. |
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
- **Testing** (CI [run 45822226132](https://github.com/nikhilygni-eng/Spectral/actions/runs/45822226132), all 6 jobs green):
  - unit and integration suites: core 110, recognition 146, MCP server 5, native SPICE 19, frozen-kit integration 17;
  - browser suites of 25, 36, 25, 23, 31, 57, 51 and 43 checks, plus a 33-check judge-demo rehearsal;
  - 0 blocking accessibility findings.
  - One property test simulates 150 random resistor networks in both engines: worst relative difference 2.73e-9 on ngspice 42.
- **Frozen benchmark:** for the 15-circuit v1.1.1 kit, all **42/42** reference values match. That holds for the kit's own ngspice validator, the app's native ngspice runner and the app's preview solver ([reports](../bench/results/README.md)).
- **Who built it:**
  - Most code and docs were written with **Claude** (Anthropic) in cloud sessions.
  - Frozen-benchmark tooling was committed from the owner's account; the README credits Codex.
  - **Kiro:** ⟨fill only from logged sessions in KIRO_LOG.md⟩.

### How we used Kiro *(required; write after real Kiro sessions)*
- **Specs:** ⟨which of the 7 specs Kiro generated or refined, and what changed⟩
- **Steering:** ⟨which steering files Kiro loaded, and what difference they made⟩
- **Hooks:** ⟨which hooks Kiro ran, with output⟩. Candidates: the frozen-kit guard (`npm run --silent bench:intake -- bench/incoming/Spectral_benchmark_kit_v1.1.1.zip --verify`) and the test hooks.
- **MCP:** ⟨Kiro starting `spectral-bench` from `.kiro/settings/mcp.json`⟩
- **Property-based testing:** ⟨only if done in Kiro⟩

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
TypeScript · React · Node.js · ngspice · eecircuit-engine (WebAssembly ngspice, phone check) · sharp · Playwright · Docker · GitHub Actions · Model Context Protocol · Claude (Anthropic) · ⟨Kiro, once used⟩

### Judge demo steps (for judges trying the app)
1. Open the app URL ⟨pending: owner decision in §1⟩ and choose **Open Spectral**.
2. Pick **Wheatstone bridge** from the sample list. It says "6 parts · 1 to confirm".
3. Tap **R4** ("58% sure · read as '1k or 10k (smudged)'") and choose **10 kΩ**. Nodes a and b both read **6.67 V**.
4. Open **Parts list** and change R2 to `1k`. Back on **Node voltages**, a = **5.19 V** and b = **5.38 V**.
5. Type `6.67` and press **Check**: "Doesn't match. The preview simulation gives 5.19 V." Type `5.19`: "Matches the preview simulation (5.19 V)".
6. *Server deployment only:* **Cross-check with ngspice**. It shows "✓ Engines agree", and the grade reads "Cross-checked: ngspice ⟨version⟩ agrees".

Script and rehearsal: [JUDGE_DEMO.md](JUDGE_DEMO.md); automated by [`prototype/e2e-demo.mts`](../prototype/e2e-demo.mts).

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
Every link below is in a **private** repository (confirmed via the GitHub API: `private: true`, no license). Today **judges cannot open any of them**. Artifacts need a GitHub sign-in with read access to the repo even when a repo is public, and they expire.

| Evidence | Link | Who can open it now | Before judges can use it |
|---|---|---|---|
| Demo video (102.2 s MP4, captions, verification report) | [Spectral_Judge_Demo artifact](https://github.com/nikhilygni-eng/Spectral/actions/runs/45821219890/artifacts/15117952799), from [demo-video run 45821219890](https://github.com/nikhilygni-eng/Spectral/actions/runs/45821219890) | Repo members, signed in. **Expires 2026-12-26** (judging ends 2027-01-29) | **Owner approval:** upload to YouTube as Public (required by the rules) |
| Simulation reports (42/42) | [bench/results/README.md](../bench/results/README.md), [validator report](../bench/results/native-reference-2026-11-26.md), [app engines](../bench/results/kit-intake-2026-11-26.md) | Repo members | Public repo (owner decision). Note that they print the reference values |
| Latest passing CI | [run 45822226132](https://github.com/nikhilygni-eng/Spectral/actions/runs/45822226132) (`6f854d6`, 6/6 jobs) | Repo members | Visible to anyone once the repo is public. Logs are kept per the repo's retention settings |
| Mobile intake ZIP (for collecting photos; not judge-facing) | [Spectral_Mobile_Intake artifact](https://github.com/nikhilygni-eng/Spectral/actions/runs/45822226132/artifacts/15116694974) | Repo members, signed in. Expires 2026-12-26 | Keep private. It's for the owner and drafters |
| Judge demo script, Kiro evidence, status | [JUDGE_DEMO.md](JUDGE_DEMO.md), [KIRO_EVIDENCE.md](KIRO_EVIDENCE.md), [KIROWEEN_STATUS.md](../KIROWEEN_STATUS.md) | Repo members | Public repo |
| App URL | *none yet* | — | Owner decision (§1) |

---

## 6. Decisions and evidence still needed before submission
1. **Use Kiro for real** (laptop) and log the sessions. Then write the Kiro section from the log. *(blocking)*
2. **Make the repo public** and **add a LICENSE file** of your choice. First decide whether the frozen kit ZIP, with its answer key, and the reference report should be public. *(blocking)*
3. **Provide a working app URL** that stays free until 29 Jan 2027: GitHub Pages for the static app, or an approved server deployment for the ngspice cross-check. *(blocking)*
4. **Publish the demo on YouTube** (Public, under 3 minutes): the existing 102 s recording, or a narrated version. Decide whether the target device must be a phone. *(blocking)*
5. Confirm the project started on or after 30 Oct 2026, and choose bonus categories: student, blog, social.
6. Optional but strengthening:
   - the real 30-photo recognition benchmark, which needs photos, labels, approval and a key;
   - physical-phone results.
   Until then, keep them marked pending everywhere.
7. Final read of this draft against the rules page on submission day. Then **the owner** submits.
