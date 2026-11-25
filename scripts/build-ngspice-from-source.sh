#!/usr/bin/env bash
# Builds ngspice from source when no package manager is available (this is how the Claude cloud
# environment got a native ngspice on 2026-11-25). Authored by Claude.
# NOTE: the only reachable source there was the GitHub mirror github.com/ngspice/ngspice, whose newest
# revision is ngspice 26 (2015). Prefer your OS package (apt install ngspice) or a current release.
# Usage: scripts/build-ngspice-from-source.sh [prefix]   (default ./.tools/ngspice)
set -euo pipefail
PREFIX="${1:-$PWD/.tools/ngspice}"
WORK="$(mktemp -d)"
git clone --depth 1 https://github.com/ngspice/ngspice "$WORK/ngspice"
cd "$WORK/ngspice"
./autogen.sh
mkdir -p release && cd release
# XSPICE needs flex; CIDER is not needed for Spectral's linear circuits
../configure --prefix="$PREFIX" --without-x --disable-debug --disable-xspice --disable-cider --enable-openmp=no
make -j"$(nproc)"
make install
"$PREFIX/bin/ngspice" -v | head -1
echo "export NGSPICE_BIN=$PREFIX/bin/ngspice"
