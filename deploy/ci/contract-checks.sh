#!/usr/bin/env bash
# Cloud-hosting contract checks (authored by Claude, V8). Run against a Spectral server started the way
# a cloud platform would start it (see .github/workflows/ci.yml job "cloud"):
#   NODE_ENV=production, PORT set by the platform, behind TLS (TRUST_PROXY, COOKIE_SECURE),
#   passcode + session secret, vision key pointing at deploy/ci/fake-vision.mjs, cap 3 calls/day.
# Usage: contract-checks.sh <base-url> <fake-vision-url>     (no real key, no spend)
set -euo pipefail
B=$1; FV=$2; PHOTO=$(dirname "$0")/test-photo.jpg; J=$(mktemp); fail() { echo "FAIL: $*"; exit 1; }; ok() { echo "ok   $*"; }
code() { curl -s -o "$J" -w '%{http_code}' "$@"; }

H=$(curl -fsS "$B/api/health")
echo "$H" | grep -q '"configured":true'   || fail "vision not configured: $H"; ok "health: vision configured"
echo "$H" | grep -q '"authRequired":true' || fail "auth not required: $H";     ok "health: passcode required"

[ "$(code -X POST "$B/api/recognize" -H 'content-type: image/jpeg' --data-binary @"$PHOTO")" = 401 ] || fail "recognize without session not 401"
grep -q AUTH_REQUIRED "$J" || fail "no AUTH_REQUIRED code"; ok "recognize without a session: 401, no spend"
[ "$(curl -s "$FV/calls")" = 0 ] || fail "upstream was called while locked"; ok "upstream untouched while locked"

[ "$(code -X POST "$B/api/session" -H 'content-type: application/json' -d '{"passcode":"wrong-passcode-123"}')" = 401 ] || fail "wrong passcode accepted"; ok "wrong passcode: 401"
HDR=$(curl -s -D - -o /dev/null -c cookies.txt -X POST "$B/api/session" -H 'x-forwarded-proto: https' -H 'content-type: application/json' -d '{"passcode":"ci-passcode-1234"}' | tr -d '\r')
echo "$HDR" | grep -qi '^set-cookie: spectral_session=.*HttpOnly' || fail "no HttpOnly session cookie"
echo "$HDR" | grep -qi '^set-cookie: .*Secure'   || fail "cookie not Secure behind TLS"
echo "$HDR" | grep -qi '^set-cookie: .*SameSite=Strict' || fail "cookie not SameSite=Strict"; ok "login: HttpOnly, Secure, SameSite=Strict cookie"
sed -i 's/^#HttpOnly_//' cookies.txt; sed -i 's/\tTRUE\t\/api\tTRUE\t/\tTRUE\t\/api\tFALSE\t/' cookies.txt  # replay the Secure cookie over the CI's plain-HTTP hop

for i in 1 2 3; do
  c=$(code -b cookies.txt -X POST "$B/api/recognize" -H 'content-type: image/jpeg' --data-binary @"$PHOTO")
  [ "$c" = 200 ] || { cat "$J"; fail "recognize #$i: $c"; }
  grep -q '"parts"' "$J" || fail "recognize #$i: no parts"
done; ok "3 recognitions with a session: 200 with parts (fake vision API)"
[ "$(code -b cookies.txt -X POST "$B/api/recognize" -H 'content-type: image/jpeg' --data-binary @"$PHOTO")" = 503 ] || fail "4th call not refused"
grep -q DAILY_LIMIT "$J" || fail "4th call: no DAILY_LIMIT"; ok "daily cap (3): 4th call refused with DAILY_LIMIT"
[ "$(curl -s "$FV/calls")" = 3 ] || fail "upstream calls != 3"; ok "exactly 3 upstream calls were made"
echo "ALL CLOUD CONTRACT CHECKS PASSED"
