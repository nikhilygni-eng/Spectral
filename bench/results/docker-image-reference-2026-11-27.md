# Frozen kit v1.1.1 with the ngspice inside the Docker release image (2026-11-27)

> **Superseded the same day; kept as historical evidence.** The release image now uses `node:22-trixie-slim` with ngspice 44.2. CI now *requires* the unchanged validator to pass 42/42 on the actual release image, and the Debian 12 exception below was removed. In [run 45997888488](https://github.com/nikhilygni-eng/Spectral/actions/runs/45997888488) (commit `90cae25`), image `sha256:63743d476decab527e483b6c3e98c971dfda1726d94f8da16a4a5299bce50b9c` passed **42/42** with validator exit 0.

**Result on the release image: 0/42 under the frozen validator.** All 15 circuits fail with
"ngspice exited with code 1". The cause is diagnosed below as an exit-status behaviour of ngspice 39. All 42
printed values match the answer key within the validator's own tolerance, but the frozen result is still
0/42 and is reported as such.

- **Where:** private CI, [run 45954590006](https://github.com/nikhilygni-eng/Spectral/actions/runs/45954590006),
  commit `3f19e00`, job "container build + smoke". Vision was disabled: no key was set, and the server logged
  "vision NOT configured".
- **Image:** built from `deploy/Dockerfile` on base `node:22-bookworm-slim`, in the same job and the same
  image that passed the smoke test and the hosted judge check (13/13). Image ID
  `sha256:2357cce760ce588b0bbc826d2551df67d77c4d7e6b76a412cf3873efb76b70c9`. It is a local build that was never
  pushed, so it has no registry digest.
- **ngspice in the image:** `ngspice-39`, Debian package `ngspice 39.3+ds-1`.
- **Validator:** the archive's own `tools/validate_ngspice.py`, unchanged: 0.1% relative, `1e-9` SI absolute
  floor, and any non-zero exit counts as a failure. The archive was checked against its pin
  (`97f5e877…328a`: OK) before anything was read from it. Only the validator, the answer key and the 15 netlists
  were extracted, to the runner's temp folder.
- **How ngspice was run:** the validator's `--ngspice` pointed at
  [`deploy/ci/ngspice-in-image.sh`](../../deploy/ci/ngspice-in-image.sh). That runs the image's own `ngspice`
  with no network, a read-only root, no capabilities, as user `node`, with **only the netlist folder** mounted
  read-only. The answer key never entered a container.
- **Kit kept out:** afterwards the image ID was unchanged. A whole-filesystem `find` for kit file names found
  nothing, and a scan of `/app` for the kit's 34 distinctive answer values and 22 netlist lines found 0 hits.
  The judge ZIP audit, which checks for no kit, answer key, photos, labels, credentials or reports, passed in
  the same run.

## Failing case IDs (frozen validator)
All of D01, D02, D03, D04, D05, T01, T02, T03, T04, T05, T06, T07, T08, T09, T10, covering 42 questions. The
reason is identical for every one: `ngspice exited with code 1`.

## Diagnosis (does not change the result above)
For each netlist ngspice 39 printed every requested value and then wrote, on stderr,
`Note: No ".plot", ".print", or ".fourier" lines; no simulations run`. It then exited with status 1. The kit's
netlists run their analysis inside a `.control` block, which ngspice 39 in batch mode counts as "no
simulations" for the exit status.

[`deploy/ci/kit-exit-status-diagnosis.py`](../../deploy/ci/kit-exit-status-diagnosis.py) imports the frozen
validator unchanged. It reuses its `parse()`, `measured()` and tolerances, but ignores the exit status:

| Circuit | Exit | Questions within tolerance | Largest relative difference |
|---|---|---|---|
| D01 | 1 | 2/2 | 1.1e-08 |
| D02 | 1 | 3/3 | 2.0e-16 |
| D03 | 1 | 2/2 | 7.2e-08 |
| D04 | 1 | 3/3 | 0 |
| D05 | 1 | 2/2 | 2.1e-06 |
| T01 | 1 | 3/3 | 4.5e-07 |
| T02 | 1 | 3/3 | 3.0e-07 |
| T03 | 1 | 3/3 | 1.8e-16 |
| T04 | 1 | 3/3 | 5.2e-07 |
| T05 | 1 | 3/3 | 6.2e-06 |
| T06 | 1 | 3/3 | 2.9e-07 |
| T07 | 1 | 3/3 | 3.6e-08 |
| T08 | 1 | 3/3 | 6.0e-08 |
| T09 | 1 | 3/3 | 1.5e-06 |
| T10 | 1 | 3/3 | 1.4e-06 |
| **All** | 15 × exit 1 | **42/42** | 6.2e-06, against a 1e-3 limit |

The numbers are right; only the exit status differs. CI now passes **only in this exact diagnosed state**:
42 rows of "exited with code 1", the note on all 15 circuits, and 42/42 numeric. A wrong number or any new
failure mode fails CI.

**The app itself is not affected.** Its runner (`sim/src/ngspice.ts`) injects its own `.control` block (`run`,
`wrdata`, `quit`) around the circuit's analysis lines. That is why `/api/simulate` on this image agreed with
the preview solver in the smoke and hosted checks.

## Candidate for an engine change (adopted later on 2026-11-27)
The same Dockerfile with `--build-arg BASE=node:22-trixie-slim` (Debian 13, Debian package `ngspice 44.2+ds-1`,
`ngspice-44.2`) was run against the **unmodified** frozen validator, in a non-blocking CI job of the same run
(image `sha256:3cf86fdd112a7f789cc67eee40ec8c5fafc7a0a6f0d57367c5f992216f2fa857`): **42/42 PASS, exit 0**. On that
image, the hosted judge check with vision off also passed 13/13.

Switching the release base would change the shipped Debian package set. The
[distribution notices](../../docs/DOCKER_NOTICES.md) would need regenerating for Debian 13, so this needs the
owner's approval.
