#!/usr/bin/env bash
# After a real Kiro session (authored by Claude): commit Kiro's changes plus the evidence folder to a NEW branch
# kiro/session-<UTC time> and push only that branch, for review and CI. Never touches chatgpt-cloud-handoff.
#   bash scripts/kiro/hand-back.sh
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
EV=$(ls -d kiro-session/*/ 2>/dev/null | grep -v -- '-check/$' | sort | tail -1)
[ -n "$EV" ] && [ -s "$EV/transcript.txt" ] || { echo "No session evidence with a transcript in kiro-session/. Run wheatstone-regrade-session.sh first."; exit 1; }
echo "Evidence: $EV"

echo "== Secret check on everything that would be committed"
git add -A -N
PAT='sk-ant-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|PRIVATE KEY|(refresh|access|id)_?token["'"'"' :=]|aws_secret|[?&]user_code=|device_code'
if git diff | grep -nEi "$PAT"; then echo "!! Possible credential or sign-in code above. Nothing was committed. Remove it and rerun."; git reset -q; exit 1; fi
for f in .env .env.local; do [ -e "$f" ] && { echo "!! $f exists; not committing"; git reset -q; exit 1; }; done
git reset -q

B="kiro/session-$(date -u +%Y%m%dT%H%M%SZ)"
git switch -c "$B"
git add -A
git -c user.name="${GIT_AUTHOR_NAME:-$(git config user.name || echo owner)}" commit -q -m "Kiro CLI session: resistor-edit regrade task (unreviewed)" \
  -m "Evidence: $EV ($(cat "$EV/kiro-version.txt" 2>/dev/null)). Checks rerun by the session script: $(tr '\n' ';' < "$EV/checks.txt" 2>/dev/null)"
git push -u origin "$B"
echo
echo "Pushed $B. Nothing was merged. Tell Claude the branch name; it reviews the diff and evidence and runs CI."
echo "Then: kiro-cli logout   and stop or delete this Codespace."
