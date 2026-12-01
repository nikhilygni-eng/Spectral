# Run the pending Kiro task in a Codespace (phone-friendly)

**Status: genuine Kiro use exists for the benchmark harness (2026-11-16, imported); the app task below is still for Kiro** (see `/KIRO_LOG.md`). This folder sets up a private,
interactive terminal where Kiro can do its task, `wheatstone-regrade-session.sh`:

> Use the existing .kiro specs and Wheatstone demo to verify that editing a resistor clears the previous
> grade. Add a regression test if coverage is missing, fix any issue the test exposes, and rerun the
> relevant browser and ngspice checks.

## From a phone

1. Open GitHub in your phone's browser (desktop site works best), go to the repo, and switch to the
   `chatgpt-cloud-handoff` branch.
2. **Code → Codespaces → ⋯ → New with options**, then choose branch `chatgpt-cloud-handoff` and machine
   type **2-core**. The direct link is
   <https://codespaces.new/nikhilygni-eng/Spectral?ref=chatgpt-cloud-handoff&machine=basicLinux32gb>.
   Creation runs `setup-dev.sh`, which installs Node 22, Bun, ngspice 42, Chromium, the npm deps, the UI
   build and the Kiro CLI binary. It does not sign you in. This takes a few minutes.
3. In the Codespace terminal, run:
   ```
   bash scripts/kiro/wheatstone-regrade-session.sh
   ```
4. When it asks you to sign in, pick your existing Kiro account. It prints a URL and a one-time code
   **in this terminal only**. Open the URL in another browser tab, enter the code, and approve.
5. Watch Kiro work, and approve its tool use. Type `/quit` when it says it is done. The script then reruns
   the checks itself and saves the evidence in `kiro-session/<time>/`.
6. Hand the results back. First look at exactly what would go:
   ```
   bash scripts/kiro/hand-back.sh --dry-run
   ```
   This lists the files and shows what was left out. It scans the exact commit content, plus anything already
   staged, and pushes nothing. Then:
   ```
   bash scripts/kiro/hand-back.sh
   ```
   Type `push` to confirm. Only the files the session recorded as Kiro's changes, plus that session's evidence
   folder, are committed, to a new branch `kiro/session-<time>`. Your branch, index and files are not changed.
   A scan match stops everything and shows only the file and line, never the matching text. Nothing is merged. Claude then reviews the diff, reruns the tests, records the
   session in `KIRO_LOG.md`, and verifies CI before anything reaches `chatgpt-cloud-handoff`.
7. Run `kiro-cli logout`, then **stop or delete the Codespace** so it stops using your quota.

## Cost and privacy

- Codespaces on a personal account include a free monthly quota. With GitHub's default $0 spending
  limit, usage beyond the quota is blocked rather than billed. Check *Settings → Billing* if unsure.
- The sign-in code and token stay in the Codespace terminal and Kiro's own store. Nothing goes to
  GitHub Actions logs, artifacts or Git.
- The script secret-scans the evidence before you commit anything.

## Checked in CI without signing in

The `kiro-codespace` CI job builds this exact devcontainer, then runs
`wheatstone-regrade-session.sh --check` inside it. That check:
- installs the prerequisites;
- installs the official Kiro CLI and records its version;
- confirms it is *not* signed in;
- runs core, sim (ngspice required), the 33-check demo and the first-time judge checks.

It never signs in, and it never starts Kiro.
