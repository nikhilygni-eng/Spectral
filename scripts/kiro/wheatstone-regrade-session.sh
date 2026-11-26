#!/usr/bin/env bash
# Run the pending Kiro task "editing a resistor clears the previous grade" in a REAL Kiro CLI session,
# in an interactive terminal you control (laptop, or a private cloud shell with a browser handy).
#
#   bash scripts/kiro/wheatstone-regrade-session.sh
#
# Sign-in happens OUTSIDE the recorded transcript, so the device code and tokens are never written to
# kiro-session/. Kiro's own credentials stay in Kiro's store (~/.local/share/kiro-cli); nothing here
# reads, prints or commits them. Afterwards the checks are rerun independently and the evidence is
# left in kiro-session/<timestamp>/ for KIRO_LOG.md. Nothing is committed or pushed by this script.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

TASK='Use the existing .kiro specs and Wheatstone demo to verify that editing a resistor clears the previous grade. Add a regression test if coverage is missing, fix any issue the test exposes, and rerun the relevant browser and ngspice checks.'
OUT="kiro-session/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"

echo "== 1/6 Preflight (Node 22, bun, ngspice, deps, Chromium, UI build)"
node --version; bun --version
NGSPICE_BIN="${NGSPICE_BIN:-$(command -v ngspice || true)}"
[ -n "$NGSPICE_BIN" ] || { echo "ngspice missing: sudo apt-get install -y ngspice"; exit 1; }
export NGSPICE_BIN; "$NGSPICE_BIN" --version | head -2
npm install --no-audit --no-fund
npx playwright install chromium
(cd prototype && bun build.mjs)

echo "== 2/6 Official Kiro CLI"
if ! command -v kiro-cli >/dev/null; then
  curl -fsSL https://cli.kiro.dev/install | bash
  export PATH="$HOME/.local/bin:$PATH"
fi
kiro-cli --version | tee "$OUT/kiro-version.txt"

echo "== 3/6 Sign in (not recorded). Pick your existing account; on a headless box use the device flow."
if ! kiro-cli whoami >/dev/null 2>&1; then
  kiro-cli login --use-device-flow
fi
kiro-cli whoami >/dev/null 2>&1 && echo "Signed in (identity not recorded)."

echo "== 4/6 Kiro session (recorded to $OUT/transcript.txt)"
git rev-parse HEAD > "$OUT/base-commit.txt"
printf '%s\n' "$TASK" > "$OUT/task.txt"
# Interactive: you watch Kiro work and approve its tool use. Type /quit when it is done.
script -q -e -c "kiro-cli chat --trust-workspace $(printf '%q' "$TASK")" "$OUT/transcript.raw.txt" || true
sed -E 's/\x1b\[[0-9;?]*[A-Za-z]//g' "$OUT/transcript.raw.txt" > "$OUT/transcript.txt"; rm -f "$OUT/transcript.raw.txt"
kiro-cli chat --list-sessions -f json > "$OUT/sessions.json" 2>/dev/null || true

echo "== 5/6 Independent rerun of the checks (by this script, not Kiro)"
git diff --stat > "$OUT/diff-stat.txt"; git diff > "$OUT/diff.patch"
git ls-files --others --exclude-standard | grep -v '^kiro-session/' > "$OUT/new-files.txt" || true
run() { if bash -c "$2" > "$OUT/check-$1.log" 2>&1; then r=PASS; else r=FAIL; fi; echo "$1: $r" | tee -a "$OUT/checks.txt"; }
run core  "npm run test:core"
run sim   "REQUIRE_NGSPICE=1 npm run test:sim"
run build "cd prototype && bun build.mjs"
run demo  "npm run test:demo"
run e2e   "npm run test:e2e"

echo "== 6/6 Secret check on the evidence"
if grep -rnE 'sk-ant-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|PRIVATE KEY|(refresh|access)_?token' "$OUT" "$OUT/diff.patch"; then
  echo "!! Possible credential in $OUT. Remove it before committing anything."; exit 1
fi
echo "Done. Evidence: $OUT. Next: add a dated session entry to KIRO_LOG.md (template inside), review the diff, commit, let CI pass."
