# Kiro execution checklist (final, V6)

*Claude's draft. It's the plan for the laptop session. Nothing here has been done in Kiro yet. Each step says what to log in `KIRO_LOG.md`. Log only what Kiro actually did, copying exact command output.*

## 0. Before opening Kiro (about 10 min)
- [ ] `git clone` the private repo (or `git pull` on `main`). If an existing clone's remote uses lowercase `spectral`, run `git remote set-url origin https://github.com/nikhilygni-eng/Spectral.git`.
- [ ] `npm install`. Install ngspice (`apt install ngspice` / `brew install ngspice`).
- [ ] `REQUIRE_NGSPICE=1 npm test`. Expect core 110, recognition 124, mcp 3, sim 19 and kit 7: 263 in total, all passing.
- [ ] `npm run build:ui && npm run test:e2e`. Expect 25 + 36 + 25 + 23 + 31 browser checks, plus the a11y audit with 0 blocking findings.

## 1. Load the project in Kiro (about 20 min) → log it
- [ ] Open the repo folder in Kiro. Confirm the **steering** files load (8 files in `.kiro/steering/`: 5 always included, 3 that apply to matching files).
- [ ] Confirm the **MCP** server `spectral-bench` starts (`.kiro/settings/mcp.json`). Run `bench_list`.
- [ ] Check the **hooks**: does your Kiro version accept `.kiro/hooks/*.json` (v1 schema)? If not, ask Kiro to create the "Core + native SPICE tests on save" hook itself, and keep Kiro's version.
- **Log:** "Kiro loaded N steering files, MCP status, hook format result".

## 2. Make the specs genuinely Kiro's (about 45 min) → log each spec
For each of the 7 specs in `.kiro/specs/`:
- [ ] Ask Kiro to review `requirements.md` against the code and regenerate or refine it, then do the same for `design.md`, then `tasks.md`.
- [ ] Keep Kiro's output. Note the differences from Claude's draft in the log ("Kiro generated", "user edited", "imported from Claude draft").

## 3. Frozen benchmark kit v1.1.1 (about 45 min) → log exact counts
- [ ] Check the ZIP: `sha256sum Spectral_benchmark_kit_v1.1.1.zip` must equal `97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a`.
- [ ] Unzip it to `bench/frozen/` and never edit it. Run `bench_verify` through MCP (in Kiro) and `verifyKit` (CLI).
- [ ] Ask Kiro to write the **real answer-key adapter** in `bench-integration/src/` from the kit's actual key format. Tolerances must come from the key, so if the key has none, stop and ask. **Never change the keys.**
- [ ] Run `evaluateKit` with both engines. Record the match, discrepancy, unsupported and failed counts per engine, plus every discrepancy with its circuit ID.
- [ ] Commit `bench/results/kit-v1.1.1-<date>.json` (results only, not the kit if its license forbids it).

## 4. Live recognition smoke test (about 15 min, costs a few cents) → log model, latency, tokens and cost
- [ ] Put `SPECTRAL_VISION_API_KEY` in `.env` (git-ignored). Run `npm run server` on 127.0.0.1.
- [ ] Use **one** real photo. Record the result honestly, even if it's wrong.
- [ ] Never commit the key. Check that `git status` is clean of `.env`.

## 5. 30-photo recognition benchmark (about 2–3 h) → only then quote accuracy
- [ ] Capture 30 real photos and write the reference netlists by hand. Freeze them with checksums (`docs/BENCHMARK_HARNESS.md`).
- [ ] Run the harness. Quote only `bench/results/*/report.md` from a non-PARTIAL run.

## 6. Laptop Task 0–3 work
- [ ] Merge it with Kiro's help. Rerun every suite. Log the counts.

## 7. Demo and submission
- [ ] Record the video per `docs/DEMO_STORYBOARD.md`: real Kiro footage, labelled mock and skew scenes, no placeholders.
- [ ] Fill in `docs/DEVPOST_DRAFT.md` from logged facts only. Re-read the **official 2026 rules**.
- [ ] Ask the owner before making the repo public, deploying publicly, or using any paid service.

## Stop conditions
- Stop if any checksum mismatches: don't evaluate, report it.
- Stop if a test fails after a Kiro edit: fix it or revert it before continuing. Log both.
- Stop if Kiro suggests editing frozen keys, thresholds or reference netlists: refuse, and log that it suggested it.
