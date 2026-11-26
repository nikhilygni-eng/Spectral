# KIRO_LOG

A dated record of Kiro activity on Spectral. **Authorship must be exact.**

## Status (2026-11-26)
**No Kiro session has been run on this repository.** Claude (Anthropic) wrote every file so far in a cloud session, and the files were imported. Everything in the `.kiro/` directory is a Claude-authored draft, and each file says so.

## Imported Claude-authored work (not Kiro)
| Date | Commit | What |
|---|---|---|
| 2026-11-25 | d05c0d9 | V1–V4 package: core engine, recognition adapter/server/harness, UI prototype, MCP server, docs, drafts |
| 2026-11-25 | 1c98e3a | V5 native ngspice backend (`sim/`) |
| 2026-11-25 | 2c8dafc | V5 passcode auth, `/api/simulate`, frozen-kit interface |
| 2026-11-25 | V5 Kiro milestone | `.kiro/` steering, specs, hooks, MCP config, and this log |
| 2026-11-26 | v6-dev (merged to main) | V6: engine-agreement grading gate, stale-result protection, simulate auth, validator injection fix, CSP, hardened-compose CI, UI banner and probe peek, `.kiro` spec updates, presentation docs |
| 2026-11-26 | chatgpt-cloud-handoff | Claude (not Kiro) fixed the `frozen-kit-guard` hook and `mcp.json` to target the real v1.1.1 archive and its pinned SHA-256, and checked both outside Kiro. See docs/KIRO_EVIDENCE.md. No Kiro was available in that cloud session, so no Kiro session was run. |

## Kiro sessions
_None yet._ Use this template for each entry:

```
### YYYY-MM-DD HH:MM — <what Kiro was asked to do>
- Kiro generated: <files / spec sections>
- User edited: <...>
- Imported from Claude draft: <...>
- Commands run and results (copied from output): <npm run test:core → 102 pass, 0 fail ...>
- Unverified / follow-ups: <...>
```
