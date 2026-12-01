#!/usr/bin/env bash
# Regression tests for hand-back.sh (authored by Claude). Runs in throwaway repos with a bare "origin"; no network.
# The fake credential is assembled at run time so this file never contains one.
#   bash scripts/kiro/hand-back.test.sh
set -euo pipefail
HB="${HAND_BACK:-$(cd "$(dirname "$0")" && pwd)/hand-back.sh}"   # HAND_BACK=<path> tests another version
FAKE="$(printf '%s-%s-' sk ant)api03-$(printf 'Z%.0s' $(seq 1 40))"
pass=0 fail=0
ok()  { echo "PASS  $1"; pass=$((pass+1)); }
bad() { echo "FAIL  $1"; fail=$((fail+1)); }

setup() { # fresh repo with one Kiro change (app.ts) and a session evidence folder that records it
  W=$(mktemp -d); git init -q --bare "$W/origin.git"; git init -q -b main "$W/repo"; cd "$W/repo"
  git config user.email t@example.invalid; git config user.name test
  echo "export const x = 1;" > app.ts; echo "notes" > other.md; git add -A; git commit -q -m base
  git remote add origin "$W/origin.git"
  echo "export const x = 2; // Kiro's fix" > app.ts
  EV=kiro-session/20261127T000000Z; mkdir -p "$EV"
  echo "transcript: Kiro edited app.ts" > "$EV/transcript.txt"; echo "kiro-cli 3.6.2" > "$EV/kiro-version.txt"
  echo "core: PASS" > "$EV/checks.txt"; git diff HEAD > "$EV/diff.patch"; git diff HEAD --name-only > "$EV/changed-files.txt"; : > "$EV/new-files.txt"
}
remote_branches() { git --git-dir="$W/origin.git" for-each-ref --format='%(refname:short)' refs/heads/ | grep -c . || true; }

# 1. THE BYPASS: a secret fully staged (index == worktree, so a worktree `git diff` shows nothing), while the
#    selected change is only a harmless marker. Must be caught, reported by path only, and nothing pushed.
setup
echo "harmless marker" >> app.ts
echo "key=$FAKE" > leak.txt; git add leak.txt
out=$(bash "$HB" --yes 2>&1) && rc=0 || rc=$?
[ $rc -ne 0 ] && grep -q "MATCH  \[staged\] leak.txt" <<<"$out" && ok "fully staged secret beside a harmless marker is caught" || bad "fully staged secret bypassed the scan: $out"
grep -qF "$FAKE" <<<"$out" && bad "scan output printed the secret text" || ok "scan output does not print the matching text"
[ "$(remote_branches)" = 0 ] && ok "nothing pushed after a match" || bad "something was pushed after a match"

# 2. A harmless marker staged in the selected file, the secret only in the worktree version of it: the commit uses the
#    worktree content, so the exact-tree scan must catch it.
setup
echo "// marker" >> app.ts; git add app.ts; echo "const k = '$FAKE';" >> app.ts
out=$(bash "$HB" --yes 2>&1) && rc=0 || rc=$?
[ $rc -ne 0 ] && grep -q "MATCH  app.ts" <<<"$out" && ! grep -qF "$FAKE" <<<"$out" && ok "secret in a selected file is caught (path only)" || bad "secret in selected file not caught: $out"

# 3. Clean case: only the recorded change + evidence are pushed; other edits, other evidence and staged files are left out.
setup
echo "unrelated edit" >> other.md; echo "scratch" > scratch.txt
mkdir -p kiro-session/20261101T000000Z && echo old > kiro-session/20261101T000000Z/transcript.txt
echo "staged but unrelated" > staged-only.txt; git add staged-only.txt
before_idx=$(git diff --cached --name-only | paste -sd,); before_head=$(git rev-parse HEAD)
out=$(bash "$HB" --yes 2>&1) && rc=0 || rc=$?
br=$(git --git-dir="$W/origin.git" for-each-ref --format='%(refname:short)' refs/heads/ | head -1)
files=$( [ -n "$br" ] && git --git-dir="$W/origin.git" diff --name-only "$before_head" "$br" | paste -sd, - )
[ $rc = 0 ] && [ "$files" = "app.ts,kiro-session/20261127T000000Z/changed-files.txt,kiro-session/20261127T000000Z/checks.txt,kiro-session/20261127T000000Z/diff.patch,kiro-session/20261127T000000Z/kiro-version.txt,kiro-session/20261127T000000Z/new-files.txt,kiro-session/20261127T000000Z/transcript.txt" ] \
  && ok "push contains exactly Kiro's change and the selected evidence" || bad "wrong commit content ($rc): $files :: $out"
[[ "$br" == kiro/session-* ]] && ok "pushed to a new kiro/session-* branch" || bad "branch name: $br"
[ "$(git rev-parse HEAD)" = "$before_head" ] && [ "$(git diff --cached --name-only | paste -sd,)" = "$before_idx" ] && [ "$(git branch --show-current)" = main ] \
  && ok "local branch, HEAD and index unchanged" || bad "local state changed"
grep -q "other.md" <<<"$out" && grep -q "scratch.txt" <<<"$out" && ok "left-out files are listed" || bad "left-out files not listed"

# 4. Dry run: lists, scans, pushes nothing.
setup
out=$(bash "$HB" --dry-run 2>&1) && rc=0 || rc=$?
[ $rc = 0 ] && grep -q "Would push to origin/kiro/session-" <<<"$out" && grep -q "app.ts" <<<"$out" && grep -q "Dry run: nothing committed or pushed" <<<"$out" && [ "$(remote_branches)" = 0 ] \
  && ok "dry run lists the files and pushes nothing" || bad "dry run: $out"

# 5. Protected paths are refused even if recorded as changed.
setup
mkdir -p bench/incoming && echo zip > bench/incoming/kit.zip && echo "bench/incoming/kit.zip" > "$EV/new-files.txt"
out=$(bash "$HB" --yes 2>&1) && rc=0 || rc=$?
[ $rc -ne 0 ] && grep -q "REFUSED: bench/incoming/kit.zip" <<<"$out" && [ "$(remote_branches)" = 0 ] && ok "frozen-kit path refused" || bad "protected path: $out"

# 6. No confirmation, no push.
setup
out=$(echo nope | bash "$HB" 2>&1) && rc=0 || rc=$?
[ $rc -ne 0 ] && [ "$(remote_branches)" = 0 ] && ok "without typing push, nothing is pushed" || bad "pushed without confirmation"

echo; echo "hand-back tests: $pass passed, $fail failed"
[ $fail = 0 ]
