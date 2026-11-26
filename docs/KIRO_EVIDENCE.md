# Kiro evidence review (2026-11-26)

Reviewed in a cloud session by Claude, from the repository and its git history only. Kiro was not available in this session, so nothing below was run in Kiro.

## Bottom line
**No Kiro session is verifiable in this repository.** Every file under `.kiro/` is a Claude-authored draft, and [`KIRO_LOG.md`](../KIRO_LOG.md) records no Kiro session. The git history shows commits only from `Claude <noreply@anthropic.com>` and the owner account `nikhilygni-eng`. No commit is attributed to Kiro, and none mentions a Kiro run. The owner-account commits are the frozen-benchmark tools; their messages make no Kiro claim.

## What exists (all Claude-authored drafts)

| Kind | Files | Verified here |
|---|---|---|
| Steering (8) | [product](../.kiro/steering/product.md), [tech](../.kiro/steering/tech.md), [structure](../.kiro/steering/structure.md), [security](../.kiro/steering/security.md), [evidence-honesty](../.kiro/steering/evidence-honesty.md) (always); [recognition](../.kiro/steering/recognition.md), [simulation-correctness](../.kiro/steering/simulation-correctness.md), [ui](../.kiro/steering/ui.md) (file-match) | Each opens with a "CLAUDE-AUTHORED DRAFT" header. Front matter uses `inclusion: always` or `fileMatch`. Not loaded in Kiro. |
| Specs (7) | [answer-grading-safety](../.kiro/specs/answer-grading-safety/), [benchmark-evaluation](../.kiro/specs/benchmark-evaluation/), [correction-workflow](../.kiro/specs/correction-workflow/), [deployment-auth](../.kiro/specs/deployment-auth/), [native-spice](../.kiro/specs/native-spice/), [property-testing](../.kiro/specs/property-testing/), [recognition-pipeline](../.kiro/specs/recognition-pipeline/) | Each has requirements, design and tasks. Tasks ticked: 4/4, 2/4, 2/3, 3/4, 6/7, 4/6, 3/5 (24 of 33). The ticks record Claude's implementation, not Kiro's. |
| Hooks (6) | [core-and-sim-tests](../.kiro/hooks/core-and-sim-tests.json), [recognition-tests](../.kiro/hooks/recognition-tests.json), [ui-checks](../.kiro/hooks/ui-checks.json), [secret-scan](../.kiro/hooks/secret-scan.json), [frozen-kit-guard](../.kiro/hooks/frozen-kit-guard.json), [evidence-log-on-stop](../.kiro/hooks/evidence-log-on-stop.json) | The npm scripts and files they call exist (`test:core`, `test:sim`, `test:recognition`, `e2e-v3.mjs`, `audit-a11y.mjs`, `verifyKit`). The `"version": "v1"` JSON format has not been checked against a current Kiro build. |
| MCP (1) | [settings/mcp.json](../.kiro/settings/mcp.json) → [tools/spectral-bench-mcp](../tools/spectral-bench-mcp/server.mjs) | The server's own tests pass in CI (3/3). It has not been started from Kiro. |
| Older drafts | [`kiro-drafts/.kiro/`](../kiro-drafts/.kiro/) | Superseded by `.kiro/`. |

## Gaps found in this review
- **The frozen-kit guard hook and the MCP config don't match the real kit yet.**
  - Both point at `bench/frozen/` with a `SHA256SUMS.json`.
  - `npm run bench:intake` extracts to `bench/frozen/v1.1.1/`, and the original v1.1.1 archive ships no `SHA256SUMS.json` (its checksum manifest is `manifest.json`).
  - Against the real kit, both would fail to find their manifest.
  - Fix this in Kiro and log it, rather than changing the drafts here.
- **The hook format is unverified.** Have Kiro create one hook itself and compare it with these files.

## What would make this genuine Kiro work
Follow [`docs/KIRO_EXECUTION_CHECKLIST.md`](KIRO_EXECUTION_CHECKLIST.md) on the laptop:
1. Open the repository in Kiro.
2. Confirm the steering files load.
3. Have Kiro review or regenerate at least one spec, and run one hook.
4. Start the MCP server from Kiro, after fixing its path.
5. Record each session in `KIRO_LOG.md` with Kiro's own output.

Only then should the demo or the Devpost text say Kiro was used.
