# Integrating this package with the laptop repo

*By Claude. The laptop repo was not visible, so every path here is a proposal.*

## What to copy, and where
| From this package | Suggested repo location | Notes |
|---|---|---|
| `core/src/*.ts`, `core/test/*.ts` | `core/` (or `packages/core/`) | Pure TS, no dependencies. Run `npx tsx --test core/test/*.test.ts` and expect 101 pass (includes matcher and grader). Also copy `recognition/` (16 tests). Full ordered steps: KIRO_INTEGRATION_CHECKLIST.md |
| `tools/spectral-bench-mcp/` | `tools/spectral-bench-mcp/` | No dependencies. Test: `node --test tools/spectral-bench-mcp/server.test.mjs` (3 pass) |
| `prototype/src/` | Reference for `app/`. Do not ship as-is | Uses sample recognition data |
| `kiro-drafts/.kiro/steering/` | `.kiro/steering/` after review | Log the import in KIRO_LOG.md |
| `kiro-drafts/.kiro/hooks/`, `settings/mcp.json` | `.kiro/hooks/`, `.kiro/settings/` | Check the hook file format your Kiro version reads |
| `kiro-drafts/.kiro/specs/` | **Do not copy.** Regenerate in Kiro and compare | Keeps specs genuinely Kiro's |
| `docs/*` | `docs/` | |

## Mapping to the Task 3 model (verify)
The prototype's `Component` is `{id, kind: R|C|L|V|I, nodes:[a,b], value?, wave?}`. If Task 3 uses terminals, pins, wires or a different kind enum, write `fromTask3(model): Circuit` and `toTask3(circuit)`. **Do not** change Task 3 or anything frozen. Add a round-trip test on every benchmark circuit: `toTask3(fromTask3(x)) ≡ x`.

## Suggested commits (small, testable)
1. `core: add validation, netlist emitter, preview solver, graph matcher (imported from Claude draft)` + tests
2. `tools: add spectral-bench MCP server (imported from Claude draft)` + tests
3. `kiro: add steering and hooks (Claude drafts, reviewed by <you>)`
4. `core: adapter to Task 3 model` (Kiro)

Use the attribution format your repo already uses. Say "imported from Claude draft" in the commit body.

## Known divergences from ngspice
- The preview solver uses fixed-step backward Euler. ngspice defaults to trapezoidal with adaptive steps. Expect small transient differences (under 0.2% at h = τ/2000 against the analytic answer in the tests).
- There are no nonlinear devices (diodes, transistors) in the preview solver. Circuits that contain them need ngspice for every number.
