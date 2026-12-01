# Kiro evidence review (2026-11-26, updated after the configuration fix)

Reviewed in a cloud session by Claude, from the repository and its git history only. Kiro was not available in this session, so nothing below was run in Kiro.

## Bottom line
**Update 2026-11-29: genuine Kiro use is now verifiable.** On 2026-11-16, Kiro IDE (spec mode) generated the benchmark-harness design and task plan and implemented Task 0, imported unchanged; see [kiro-evidence/2026-11-16](kiro-evidence/2026-11-16/README.md). Everything else under `.kiro/` remains a Claude-authored draft, and [`KIRO_LOG.md`](../KIRO_LOG.md) is the record.

## What exists (all Claude-authored drafts)

| Kind | Files | Verified here |
|---|---|---|
| Steering (8) | [product](../.kiro/steering/product.md), [tech](../.kiro/steering/tech.md), [structure](../.kiro/steering/structure.md), [security](../.kiro/steering/security.md), [evidence-honesty](../.kiro/steering/evidence-honesty.md) (always); [recognition](../.kiro/steering/recognition.md), [simulation-correctness](../.kiro/steering/simulation-correctness.md), [ui](../.kiro/steering/ui.md) (file-match) | Each opens with a "CLAUDE-AUTHORED DRAFT" header. Front matter uses `inclusion: always` or `fileMatch`. Not loaded in Kiro. |
| Specs (7) | [answer-grading-safety](../.kiro/specs/answer-grading-safety/), [benchmark-evaluation](../.kiro/specs/benchmark-evaluation/), [correction-workflow](../.kiro/specs/correction-workflow/), [deployment-auth](../.kiro/specs/deployment-auth/), [native-spice](../.kiro/specs/native-spice/), [property-testing](../.kiro/specs/property-testing/), [recognition-pipeline](../.kiro/specs/recognition-pipeline/) | Each has requirements, design and tasks. Tasks ticked: 4/4, 2/4, 2/3, 3/4, 6/7, 4/6, 3/5 (24 of 33). The ticks record Claude's implementation, not Kiro's. |
| Hooks (6) | [core-and-sim-tests](../.kiro/hooks/core-and-sim-tests.json), [recognition-tests](../.kiro/hooks/recognition-tests.json), [ui-checks](../.kiro/hooks/ui-checks.json), [secret-scan](../.kiro/hooks/secret-scan.json), [frozen-kit-guard](../.kiro/hooks/frozen-kit-guard.json), [evidence-log-on-stop](../.kiro/hooks/evidence-log-on-stop.json) | The npm scripts and files they call exist (`test:core`, `test:sim`, `test:recognition`, `e2e-v3.mjs`, `audit-a11y.mjs`, `bench:intake --verify`). The frozen-kit guard now targets the real archive; [see below](#frozen-kit-guard-and-mcp-fixed-and-checked-2026-11-26). The `"version": "v1"` JSON format has not been checked against a current Kiro build. |
| MCP (1) | [settings/mcp.json](../.kiro/settings/mcp.json) → [tools/spectral-bench-mcp](../tools/spectral-bench-mcp/server.mjs) | Now points at the real archive and its pinned SHA-256. The server's tests pass (5: 3 synthetic, 2 on the official kit). It has not been started from Kiro. |
| Older drafts | [`kiro-drafts/.kiro/`](../kiro-drafts/.kiro/) | Superseded by `.kiro/`. |

## Frozen-kit guard and MCP: fixed and checked (2026-11-26)
The first review found that both drafts pointed at `bench/frozen/` with a `SHA256SUMS.json`. The real v1.1.1 archive ships no internal checksum file: its `manifest.json` describes the photo protocol and holds no file hashes. Its integrity rests on two pinned hashes, both already used by `bench:intake`: the archive SHA-256 `97f5e877…7328a` (`KIT_V111_ZIP_SHA256`) and the answer key's SHA-256 (`ANSWER_KEY_V111_SHA256`).

Claude fixed both drafts in a cloud session, without Kiro. The archive and the scoring rules are unchanged.
- **[frozen-kit-guard.json](../.kiro/hooks/frozen-kit-guard.json)** now runs the existing intake command in a new read-only mode: `npm run --silent bench:intake -- bench/incoming/Spectral_benchmark_kit_v1.1.1.zip --verify`. [`verifyArchive`](../bench-integration/src/intake.ts) checks:
  - the archive against its pinned SHA-256, and every entry for safety;
  - the archived answer key against its pinned SHA-256;
  - if an extracted copy exists at `bench/frozen/v1.1.1`, every file against the archive's own bytes.
  It never extracts or writes.
- **[mcp.json](../.kiro/settings/mcp.json)** now starts the server in a new archive mode:
  - `SPECTRAL_BENCH_ARCHIVE` is the official ZIP, and `SPECTRAL_BENCH_ARCHIVE_SHA256` is its pin.
  - Every tool call re-hashes the ZIP and refuses on a mismatch.
  - Files are read straight from the verified archive.
  - `SPECTRAL_BENCH_ROOT` is the optional extracted copy, checked file by file.

### Checks
Automated:
- [`bench-integration/test/guard.test.ts`](../bench-integration/test/guard.test.ts), 3 tests:
  - runs the hook's exact command from its JSON: it accepts the official archive and extracts nothing;
  - rejects a modified throwaway copy (exit 1, "ZIP SHA-256 mismatch");
  - catches a changed, missing or extra file in an extracted copy.
- [`tools/spectral-bench-mcp/server.test.mjs`](../tools/spectral-bench-mcp/server.test.mjs), 2 new tests. They start the server with the environment from `mcp.json`:
  - verify, list and read the official kit (37/37 files);
  - refuse path traversal;
  - detect a modified extracted copy, and refuse a modified archive copy with `SHA-256 mismatch … Refusing to read it`;
  - run ngspice on `D01.cir` where ngspice is installed.

In CI [run 45814558980](https://github.com/nikhilygni-eng/Spectral/actions/runs/45814558980) on `a9789e4`, all 6 jobs passed with native ngspice installed:
- bench-integration 17/17, including the 3 guard tests;
- mcp 5/5, including both archive-mode tests and the ngspice run on `D01.cir`.

Manual smoke test in the cloud session, with output copied as printed:
```
$ npm run --silent bench:intake -- bench/incoming/Spectral_benchmark_kit_v1.1.1.zip --verify
VERIFIED bench/incoming/Spectral_benchmark_kit_v1.1.1.zip: SHA-256 97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a matches the pin; 37 entries; answer key verified; no extracted copy present.
exit=0

MCP server started as .kiro/settings/mcp.json specifies (command node tools/spectral-bench-mcp/server.mjs, ${workspaceFolder} = repo root), driven over stdio:
initialize -> {"name":"spectral-bench","version":"0.2.0"}
tools/list -> bench_list, bench_verify, bench_read, bench_run_ngspice
bench_verify -> {"isError":false,"source":"archive","archiveSha256":"97f5e877…7328a","pinned":"97f5e877…7328a","extracted":null,"total":37,"ok":37,"failed":0}
bench_list -> 37 files, e.g. ground_truth/netlists/T05.cir, manifest.json, kiro/recognition_prompt_v2.md
bench_read T05.cir -> {"isError":false,"firstLine":"* Spectral benchmark T05: Divider feeding a capacitor (step)"}
bench_read ../README.md -> {"isError":true,"body":"Path not allowed: ../README.md"}
bench_run_ngspice D01.cir -> ngspice not found (this sandbox has no ngspice; the CI test runs it)
```

## Kiro access in the cloud session
No Kiro was available at zero cost:
- no `kiro` binary;
- no Kiro configuration or environment variable;
- no Kiro tool or connector in the session.

**Update 2026-12-01:** Kiro has since worked on the app itself: 29 Nov (bridge regression tests) and 1 Dec (progress stepper, with hooks running). See [kiro-evidence/2026-11-29](kiro-evidence/2026-11-29/README.md) and [kiro-evidence/2026-12-01](kiro-evidence/2026-12-01/README.md).

## Still open
- **The hook format is unverified.** Have Kiro create one hook itself and compare it with these files.

## What would make this genuine Kiro work
Follow [`docs/KIRO_EXECUTION_CHECKLIST.md`](KIRO_EXECUTION_CHECKLIST.md) on the laptop:
1. Open the repository in Kiro.
2. Confirm the steering files load.
3. Have Kiro review or regenerate at least one spec, and run one hook.
4. Start the MCP server from Kiro, after fixing its path.
5. Record each session in `KIRO_LOG.md` with Kiro's own output.

Only then should the demo or the Devpost text say Kiro was used.
