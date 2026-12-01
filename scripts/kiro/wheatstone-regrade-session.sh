#!/usr/bin/env bash
# Run the pending Kiro task "editing a resistor clears the previous grade" in a REAL Kiro CLI session,
# in an interactive terminal you control: a GitHub Codespace (works from a phone browser), or a laptop.
#
#   bash scripts/kiro/wheatstone-regrade-session.sh           # the real session (asks you to sign in)
#   bash scripts/kiro/wheatstone-regrade-session.sh --check   # setup check only: never signs in, never runs Kiro
#
# Sign-in happens OUTSIDE the recorded transcript, in your terminal only, so the device code and tokens are
# never written to kiro-session/. Kiro keeps its own credentials in ~/.local/share/kiro-cli; nothing here
# reads, prints or commits them. Afterwards the checks are rerun independently (by this script, not Kiro)
# and the evidence is left in kiro-session/<timestamp>/ for KIRO_LOG.md. Nothing is committed or pushed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
export PATH="$HOME/.local/bin:$PATH"

TASK='Use the existing .kiro specs and Wheatstone demo to verify that editing a resistor clears the previous grade. Add a regression test if coverage is missing, fix any issue the test exposes, and rerun the relevant browser and ngspice checks.'
OUT="kiro-session/$(date -u +%Y%m%dT%H%M%SZ)"
if [ "$CHECK" = 1 ]; then OUT+="-check"; fi
mkdir -p "$OUT"

echo "== 1/6 Prerequisites (Node 22, Bun, ngspice, Chromium, deps, UI build)"
need=0
for t in node bun ngspice; do command -v "$t" >/dev/null || need=1; done
[ -d node_modules/playwright ] || need=1
[ -f prototype/dist/index.html ] || need=1
if [ $need = 1 ]; then bash scripts/kiro/setup-dev.sh; fi
NGSPICE_BIN="${NGSPICE_BIN:-$(command -v ngspice)}"; export NGSPICE_BIN
{ node --version; bun --version; "$NGSPICE_BIN" --version | grep -m1 -i ngspice; } | tee "$OUT/toolchain.txt"
(cd prototype && bun build.mjs) > /dev/null

echo "== 2/6 Official Kiro CLI"
if ! command -v kiro-cli >/dev/null; then curl -fsSL https://cli.kiro.dev/install | bash; fi
kiro-cli --version | tee "$OUT/kiro-version.txt"
command -v script >/dev/null || { echo "'script' (util-linux) is required to record the transcript"; exit 1; }

if [ $CHECK = 1 ]; then
  echo "== 3/6 Sign-in: skipped (--check). Status only, identity not printed:"
  if kiro-cli whoami >/dev/null 2>&1; then echo "already signed in" | tee "$OUT/signin.txt"; else echo "not signed in (expected for a check)" | tee "$OUT/signin.txt"; fi
  echo "== 4/6 Kiro session: skipped (--check). The task is left for Kiro:"; printf '%s\n' "$TASK" | tee "$OUT/task.txt"
else
  echo "== 3/6 Sign in (in this terminal only; not recorded). Choose your existing account."
  echo "   In a Codespace or over SSH, open the URL it prints in any browser and enter the one-time code."
  if ! kiro-cli whoami >/dev/null 2>&1; then kiro-cli login --use-device-flow; fi
  kiro-cli whoami >/dev/null 2>&1 && echo "Signed in (identity not recorded)."

  echo "== 4/6 Kiro session (recorded to $OUT/transcript.txt)"
  git rev-parse HEAD > "$OUT/base-commit.txt"
  printf '%s\n' "$TASK" > "$OUT/task.txt"
  # Interactive: you watch Kiro work and approve its tool use. Type /quit when it is done.
  script -q -e -c "kiro-cli chat --trust-workspace $(printf '%q' "$TASK")" "$OUT/transcript.raw.txt" || true
  sed -E 's/\x1b\[[0-9;?]*[A-Za-z]//g' "$OUT/transcript.raw.txt" > "$OUT/transcript.txt"; rm -f "$OUT/transcript.raw.txt"
  kiro-cli chat --list-sessions -f json > "$OUT/sessions.json" 2>/dev/null || true
fi

echo "== 5/6 Independent rerun of the checks (by this script, not Kiro)"
# against HEAD, so changes Kiro staged are recorded too; changed-files.txt is what hand-back.sh may commit
git diff HEAD --stat > "$OUT/diff-stat.txt"; git diff HEAD > "$OUT/diff.patch"; git diff HEAD --name-only > "$OUT/changed-files.txt"
git ls-files --others --exclude-standard | grep -v '^kiro-session/' > "$OUT/new-files.txt" || true
fails=0
run() { if bash -c "$2" > "$OUT/check-$1.log" 2>&1; then r=PASS; else r=FAIL; fails=$((fails+1)); fi; echo "$1: $r  $(grep -E 'passed|^# (tests|pass|fail) ' "$OUT/check-$1.log" | tr '\n' ' ' | cut -c1-120)" | tee -a "$OUT/checks.txt"; }
run core  "npm run test:core"
run sim   "REQUIRE_NGSPICE=1 npm run test:sim"
run demo  "REQUIRE_NGSPICE=1 npm run test:demo"
run judge "npm run test:judge"
[ $CHECK = 1 ] || run e2e "npm run test:e2e"

echo "== 6/6 Secret check on the evidence"
if grep -rnE 'sk-ant-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|PRIVATE KEY|(refresh|access)_?token' "$OUT"; then
  echo "!! Possible credential in $OUT. Remove it before committing anything."; exit 1
fi
if [ $CHECK = 1 ]; then
  echo "Setup check done ($fails failing). Evidence: $OUT. No sign-in happened and Kiro did not run."
  [ $fails = 0 ]
else
  echo "Done. Evidence: $OUT. Next: add a dated session entry to KIRO_LOG.md (template inside), review the diff, commit, let CI pass."
fi
