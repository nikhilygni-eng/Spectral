#!/usr/bin/env bash
# Negative tests for the public-package audit (authored by Claude): each planted item must make it fail, and the
# matching text must not be printed. Needs a built dist-release/Spectral_Public_Repo (node scripts/release/build-public-repo.mjs).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
SRC=dist-release/Spectral_Public_Repo; [ -d "$SRC" ] || { echo "build the package first"; exit 2; }
KEY="$(printf '%s-%s-' sk ant)api03-$(printf 'Q%.0s' $(seq 1 30))"
pass=0 fail=0
try() { # $1 name, $2 expected message regex, $3 plant command (run inside the copy)
  T=$(mktemp -d); cp -r "$SRC/." "$T"; rm -rf "$T/.git"; (cd "$T" && eval "$3")
  if out=$(node scripts/release/build-public-repo.mjs --audit "$T" 2>&1); then echo "FAIL  $1: not caught"; fail=$((fail+1));
  elif grep -qE "$2" <<<"$out" && ! grep -qF "$KEY" <<<"$out"; then echo "PASS  $1"; pass=$((pass+1));
  else echo "FAIL  $1: $out"; fail=$((fail+1)); fi; rm -rf "$T"; }
node scripts/release/build-public-repo.mjs --audit "$SRC" >/dev/null && { echo "PASS  clean package passes"; pass=$((pass+1)); } || { echo "FAIL  clean package"; fail=$((fail+1)); }
try "API key in README"             'README.md: matches'                  "echo 'k=$KEY' >> README.md"
try "private artifact link"         'docs/.*matches'                      "echo 'https://github.com/x/y/actions/runs/1/artifacts/2' >> docs/screenshots/README.md"
try "claude.ai link"                'matches claude'                      "echo 'https://claude.ai/code/session_x' >> THIRD_PARTY_NOTICES.md"
try "owner email"                   'matches nikhilygni@'                 "echo 'contact nikhilygni@gmail.com' >> serve.mjs"
try "answer key file"               'forbidden path: .*answer_key'        "mkdir -p x && echo a > x/answer_key.json"
try "frozen kit folder"             'forbidden path: bench/'              "mkdir -p bench/incoming && echo z > bench/incoming/k.txt"
try "CI workflows"                  'forbidden path: \.github/'           "mkdir -p .github/workflows && echo n > .github/workflows/ci.yml"
try "env file"                      'forbidden path: \.env'               "echo X=1 > .env"
try "frozen-kit answer value"       'frozen-kit answer value'             "python3 -I -B -c 'import csv,io,re,zipfile;z=zipfile.ZipFile(\"$PWD/bench/incoming/Spectral_benchmark_kit_v1.1.1.zip\");v=[c for r in list(csv.reader(io.TextIOWrapper(z.open(\"ground_truth/answer_key.csv\"))))[1:] for c in r if re.fullmatch(r\"-?\\d+\\.\\d{4,}\",c)][0];open(\"core/src/leak.ts\",\"w\").write(\"x=\"+v)'"
try "license changed"               'LICENSE is not the approved'         "echo 'Apache' > LICENSE"
echo; echo "public audit tests: $pass passed, $fail failed"; [ $fail = 0 ]
