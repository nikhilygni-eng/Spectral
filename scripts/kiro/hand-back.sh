#!/usr/bin/env bash
# After a real Kiro session (authored by Claude): push ONLY Kiro's recorded changes plus the selected session
# evidence to a NEW branch kiro/session-<UTC time>, for review and CI. Never touches chatgpt-cloud-handoff,
# never switches branches, and never changes your working tree or your index.
#
#   bash scripts/kiro/hand-back.sh --dry-run            # list what would be pushed, scan it, push nothing
#   bash scripts/kiro/hand-back.sh                      # same, then asks you to type "push" to confirm
#   bash scripts/kiro/hand-back.sh --yes                # no prompt (after you reviewed a dry run)
#   options: --evidence kiro-session/<dir>   --remote <name> (default origin)
#
# What is committed: the paths the session script recorded right after Kiro ran (<evidence>/changed-files.txt and
# new-files.txt), as they are in your working tree now, plus the evidence folder. Nothing else: not other edits,
# not other evidence folders, not anything you had staged.
# What is scanned: every file in that exact commit tree, AND everything currently staged in your real index (the old
# worktree-diff scan could not see fully staged files). A match reports file:line only, never the matching text.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
DRY=0 YES=0 EV="" REMOTE=origin
while [ $# -gt 0 ]; do case "$1" in
  --dry-run) DRY=1;; --yes) YES=1;; --evidence) EV="${2%/}"; shift;; --remote) REMOTE="$2"; shift;;
  *) echo "unknown option: $1"; exit 2;; esac; shift; done

[ -n "$EV" ] || EV=$(ls -d kiro-session/*/ 2>/dev/null | grep -v -- '-check/$' | sort | tail -1 | sed 's#/$##')
[ -n "$EV" ] && [ -d "$EV" ] && [ -s "$EV/transcript.txt" ] || { echo "No session evidence with a transcript (looked for kiro-session/<time>/). Run wheatstone-regrade-session.sh first."; exit 1; }
case "$EV" in kiro-session/*) ;; *) echo "evidence must be under kiro-session/"; exit 2;; esac

# ---- the selection: Kiro's recorded paths + the evidence folder --------------------------------------------------
declare -a SEL=()
if [ -f "$EV/changed-files.txt" ]; then mapfile -t A < "$EV/changed-files.txt"; else mapfile -t A < <(sed -n 's#^diff --git a/\(.*\) b/.*#\1#p' "$EV/diff.patch" 2>/dev/null); fi
mapfile -t B < <(cat "$EV/new-files.txt" 2>/dev/null || true)
for p in "${A[@]}" "${B[@]}"; do
  [ -n "$p" ] || continue
  case "$p" in kiro-session/*) continue;; esac
  case "$p" in .env|.env.*|*/.env|*/.env.*|*.pem|*.key|bench/incoming/*|*ground_truth*|*answer_key*|.git/*)
    echo "REFUSED: $p is a protected path (credentials or the frozen kit) and will never be handed back"; exit 1;; esac
  SEL+=("$p")
done
mapfile -t SEL < <(printf '%s\n' "${SEL[@]}" | sort -u | sed '/^$/d')

# ---- build the exact commit tree in a temporary index (your index and worktree are untouched) ------------------
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
export GIT_INDEX_FILE="$TMP/index"
git read-tree HEAD
for p in "${SEL[@]}"; do if [ -e "$p" ]; then git add -f -- "$p"; else git rm -q --cached --ignore-unmatch -- "$p"; fi; done
git add -f -- "$EV"
TREE=$(git write-tree)
mapfile -t CHANGED < <(git diff --cached --name-only HEAD)
unset GIT_INDEX_FILE

# ---- scan: the exact staged tree, plus anything staged in the real index ---------------------------------------
PAT='sk-ant-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|(refresh|access|id)_?token["'"'"' :=]|aws_secret|[?&]user_code=|device_code'
hits=0
scan_blob() { # $1 label, $2 blob id. Prints only line numbers, never content.
  local lines; lines=$(git cat-file blob "$2" | grep -naEi -- "$PAT" | cut -d: -f1 | paste -sd, - || true)
  if [ -n "$lines" ]; then echo "  MATCH  $1  (line $lines)"; hits=$((hits+1)); fi
}
echo "== Scanning the exact content that would be committed (${#CHANGED[@]} files)"
for p in "${CHANGED[@]}"; do id=$(git rev-parse -q --verify "$TREE:$p" 2>/dev/null || true); [ -n "$id" ] && scan_blob "$p" "$id"; done
mapfile -t STAGED < <(git diff --cached --name-only)
if [ ${#STAGED[@]} -gt 0 ]; then
  echo "== Also scanning ${#STAGED[@]} file(s) already staged in your index (these are NOT committed by this script)"
  for p in "${STAGED[@]}"; do id=$(git rev-parse -q --verify ":$p" 2>/dev/null || true); [ -n "$id" ] && scan_blob "[staged] $p" "$id"; done
fi
if [ $hits -gt 0 ]; then echo "!! $hits file(s) match a credential or sign-in-code pattern (text not shown). Nothing was committed or pushed."; exit 1; fi
echo "  no matches"

# ---- report ---------------------------------------------------------------------------------------------------
BR="kiro/session-$(date -u +%Y%m%dT%H%M%SZ)"
echo "== Would push to $REMOTE/$BR (a new branch; nothing is merged):"
git diff --stat HEAD "$TREE" | sed 's/^/  /'
mapfile -t OTHER < <( { git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u | grep -vxF -f <(printf '%s\n' "${CHANGED[@]}") || true)
[ ${#OTHER[@]} -gt 0 ] && { echo "== Left out (not recorded as Kiro's changes, or other evidence):"; printf '  %s\n' "${OTHER[@]}"; }
if [ -f "$EV/diff.patch" ] && [ ${#SEL[@]} -gt 0 ] && ! git diff HEAD -- "${SEL[@]}" | cmp -s - "$EV/diff.patch"; then
  echo "== Note: these files changed after the session's diff was recorded. Review before pushing: git diff HEAD -- ${SEL[*]}"
fi
[ $DRY = 1 ] && { echo "Dry run: nothing committed or pushed."; exit 0; }
if [ $YES = 0 ]; then read -r -p "Type push to commit exactly the files above and push $BR: " ans; [ "$ans" = push ] || { echo "Not pushed."; exit 1; }; fi

C=$(git commit-tree "$TREE" -p HEAD -m "Kiro CLI session: resistor-edit regrade task (unreviewed)" \
  -m "Evidence: $EV ($(head -1 "$EV/kiro-version.txt" 2>/dev/null)). Checks rerun by the session script: $(tr '\n' ';' < "$EV/checks.txt" 2>/dev/null)")
git push "$REMOTE" "$C:refs/heads/$BR"
echo
echo "Pushed $BR ($C). Your branch, index and working tree are unchanged. Tell Claude the branch name."
echo "Then: kiro-cli logout   and stop or delete this Codespace."
