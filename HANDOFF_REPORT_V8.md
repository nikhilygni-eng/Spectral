# Spectral V8 handoff

Branch `v7-design`, PR #2 (unmerged; awaiting the owner's Android test). Evidence: `TEST_RESULTS_V8.md`.

## V8 items
| # | Item | Status |
|---|---|---|
| 1 | ChatGPT's PR #2 comments | Done. Unexpected recognition errors now show a message instead of failing silently. The current-run guard stops a stale run from overwriting a newer one. Loading a sample, Dismiss and Remove photo cancel a photo decode still in progress. The ImageBitmap is closed. The docs say the claude.ai fallback link may need a sign-in. |
| 2 | Keep the existing checks | Done. 549 unique checks, all passing. The earlier total of 557 was really 527 unique because of duplicate test runs, now removed. |
| 3 | Cloud-ready backend | Done. Production config rules, a daily USD budget, an output-token cap and clean SIGTERM shutdown. |
| 4 | Secure API access, authentication, cost limits | Done. The key stays on the server only; passcode sessions; daily call cap plus a USD budget, with failed calls charged. One instance is required, plus a spend limit set in the provider console. |
| 5 | Standalone deployment | Prepared, not deployed. Render and Cloud Run configs are in `deploy/`. A same-Wi-Fi laptop option is in DEPLOYMENT.md. To point the "Open in your browser" link at a deployment, rebuild with `SPECTRAL_STANDALONE_URL`. |
| 6 | Original benchmark ZIP | Not arrived. The `frozen-kit` workflow runs intake on its own when a ZIP is pushed to `bench/incoming/`. |
| 7 | 30-photo workflow | Done. `npm run bench:kit -- init / freeze / check`, a spend gate, sign-in to a protected server, and the manual `recognition-benchmark` workflow. |
| 8 | CI verification | Done. 6/6 jobs green, including the cloud-hosting contract job. |
| 9 | Push | Done (`91dde16`). The preview was republished at https://claude.ai/artifact/A8GrtxBrb4x68TQTQdX46D |

## Blockers (owner action)
1. Test the upload on the Android phone: in the Claude app, then in Chrome. This gates merging PR #2.
2. Approve (or not) a cloud deployment, and set a provider-console spend limit before adding a key.
3. Capture 30 hand-drawn photos and write their references by hand. Then run `freeze` and `check`, then the manual benchmark workflow (paid).
4. Push the original benchmark ZIP to `bench/incoming/`.
5. Run the Kiro sessions on the laptop. No Kiro execution is claimed.
