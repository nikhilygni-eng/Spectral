#!/bin/sh
# Stand-in for the `ngspice` executable that runs the ngspice binary INSIDE the Spectral release image
# (authored by Claude). The frozen kit's validator calls it as `<exe> -v` and `<exe> -b <netlist>`.
#   SPECTRAL_IMAGE=<image id>  SPECTRAL_KIT_NETLISTS=<abs dir>  python3 validate_ngspice.py --ngspice deploy/ci/ngspice-in-image.sh
# The container has no network, a read-only root, no capabilities, runs as `node`, and sees ONLY the netlist
# folder (read-only, at the same absolute path). The answer key and the rest of the kit never enter it, and
# --rm leaves no container behind; the image itself is never modified.
set -eu
: "${SPECTRAL_IMAGE:?set SPECTRAL_IMAGE}" "${SPECTRAL_KIT_NETLISTS:?set SPECTRAL_KIT_NETLISTS}"
exec docker run --rm -i --network none --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges --user node -w /tmp \
  -v "$SPECTRAL_KIT_NETLISTS:$SPECTRAL_KIT_NETLISTS:ro" \
  --entrypoint ngspice "$SPECTRAL_IMAGE" "$@"
