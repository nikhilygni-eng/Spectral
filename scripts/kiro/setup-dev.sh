#!/usr/bin/env bash
# Prerequisites for the Kiro session (authored by Claude): Node 22, Bun, native ngspice, Chromium, the
# repo's npm deps, the built UI, and the official Kiro CLI binary. It does NOT sign in to Kiro.
# Runs automatically when the Codespace is created (.devcontainer/devcontainer.json -> postCreateCommand),
# and works on any Debian/Ubuntu machine with sudo:   bash scripts/kiro/setup-dev.sh
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"

echo "== Node"; node --version
case "$(node --version)" in v22.*) ;; *) echo "Node 22 is required (found $(node --version))"; exit 1;; esac

echo "== ngspice (native SPICE engine)"
if ! command -v ngspice >/dev/null; then $SUDO apt-get update -qq && $SUDO apt-get install -y -qq ngspice >/dev/null; fi
ngspice --version | grep -m1 -i "ngspice"

echo "== Bun (builds the single-file UI)"
if ! command -v bun >/dev/null; then npm install -g --no-audit --no-fund bun@1 >/dev/null; fi
bun --version

echo "== npm dependencies"
npm install --no-audit --no-fund

echo "== Chromium for the browser checks"
npx playwright install --with-deps chromium

echo "== Build the UI"
(cd prototype && bun build.mjs)

echo "== Official Kiro CLI (binary only; sign-in happens later, in your terminal)"
if ! command -v kiro-cli >/dev/null && [ ! -x "$HOME/.local/bin/kiro-cli" ]; then
  curl -fsSL https://cli.kiro.dev/install | bash || echo "Kiro CLI install failed; the session script retries it."
fi
"$HOME/.local/bin/kiro-cli" --version 2>/dev/null || kiro-cli --version 2>/dev/null || true

echo
echo "Ready. Next: bash scripts/kiro/wheatstone-regrade-session.sh"
