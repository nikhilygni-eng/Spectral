# Run the pending Kiro task in a Codespace (phone-friendly)

**Status: no Kiro session has run on this repo yet** (see `/KIRO_LOG.md`). This folder sets up a private,
interactive terminal where Kiro can do its task, `wheatstone-regrade-session.sh`:

> Use the existing .kiro specs and Wheatstone demo to verify that editing a resistor clears the previous
> grade. Add a regression test if coverage is missing, fix any issue the test exposes, and rerun the
> relevant browser and ngspice checks.

## From a phone

1. Open GitHub in your phone's browser (desktop site works best), go to the repo, and switch to the
   `chatgpt-cloud-handoff` branch.
2. **Code → Codespaces → Create codespace on chatgpt-cloud-handoff.** The 2-core machine is enough.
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
6. Afterwards, run `kiro-cli logout`, then **stop or delete the Codespace** so it stops using your quota.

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
