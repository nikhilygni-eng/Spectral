# Judge release bundle (private, reviewable)

`Spectral_Judge_Release.zip` holds what judges need to run Spectral:
- the app source, its fonts and the root `.kiro/` configuration;
- instructions for the built-in Wheatstone bridge demo with **native ngspice** and **no vision key**.

Nothing has been published. The bundle is built in CI and saved as a **private** artifact. Its output folder `dist-release/` is git-ignored.

## Build and verify
```sh
node scripts/release/build-bundle.mjs          # dist-release/Spectral_Judge_Release.zip (+ unpacked folder)
node scripts/release/verify-bundle.mjs         # audit: integrity, required pieces, exclusions
node scripts/release/verify-bundle.test.mjs    # the audit catches 9 kinds of planted leaks
```
The CI job **"judge release bundle"** in [ci.yml](../.github/workflows/ci.yml) does all three. Then it copies only the ZIP to a clean directory outside the checkout, and there it:
- executes every shipped `.kiro` command hook and the MCP handshake (`npm run check:kiro -- --run`). This reruns the 33-check Wheatstone demo with ngspice and saves the report as a private artifact;
- tests the optional kit path. The private kit is copied in temporarily from the private checkout and is never packaged. The check must print `VERIFIED`, the MCP server must verify 37/37 files, and a modified copy must be rejected;
- runs `npm install` and builds the UI;
- runs `test:core`, `test:sim` and `test:demo` with native ngspice required;
- smoke-tests the server with dummy vision keys in the shell: recognition must stay off, `/api/simulate` must agree with ngspice, and the keys must not reach the log;
- writes a license inventory of the clean install.

## What's in it, and what isn't
- **Allowlist:** in [build-bundle.mjs](../scripts/release/build-bundle.mjs). It covers `.kiro/`, `core/`, `sim/`, `recognition/src` and `recognition/server`, the UI source, fonts and build, the demo test, and the MCP server script. It adds the bundle's own README, third-party notices, `package.json` and SHA-256 manifest.
- **Excluded, and checked by path and content:**
  - the frozen benchmark archive, answer key, netlists and answer lines;
  - `bench/` and all benchmark tooling and reports;
  - photos, labels and images;
  - `.env` and credential-like strings;
  - handoff and status reports, `docs/`, CI and deploy files, build output, `node_modules`;
  - private preview links.
- **Release `.kiro` overlay:** the repo's `.kiro/hooks` and `.kiro/settings` drive the private benchmark workflow, and they stay unchanged in the repo. The bundle replaces them with [scripts/release/overlay/.kiro](../scripts/release/overlay/.kiro). Steering and specs ship unchanged.

  | Hook | In the bundle |
  |---|---|
  | `core-and-sim-tests` | Unchanged |
  | `ui-checks` | Runs `build:ui` plus the Wheatstone demo |
  | `secret-scan` | Runs `check:secrets`, which needs no git repository |
  | `frozen-kit-guard` | **Optional and disabled.** Runs `check:frozen-kit`, which compares the archive with its pinned SHA-256 and skips with instructions when the kit is absent |
  | `recognition-tests` | Dropped: its tests don't ship |

  The `spectral-bench` MCP server is **disabled** by default because it needs the private kit. `npm run check:kiro -- --run` executes every command hook and an MCP handshake. It doesn't run Kiro.
- **Release-only changes:**
  - the bundle's `package.json` says `"license": "UNLICENSED"`;
  - its `server` script runs `serve.mjs`, which removes `SPECTRAL_VISION_API_KEY` and `ANTHROPIC_API_KEY` from the environment;
  - the copied `build.mjs` drops the default link to the owner's private preview.

## Checks that ran in CI (2026-11-27, Debian 13 release image)
[Run 45997888488](https://github.com/nikhilygni-eng/Spectral/actions/runs/45997888488) on `90cae25`: all 8 jobs passed.

**Bundle.** 103 files; the audit VERIFIED it (no frozen kit, answer key, photos, labels, credentials or internal reports); 13/13 planted items caught.

**From a clean unpack:**
- core 110/110 and sim 19/19;
- demo **33/33** and first-time judge 31/31;
- hosted server 13/13 and static 11/11, with vision off.

**Docker release image** (Debian 13, ngspice 44.2):
- frozen kit validator **42/42** (required);
- hosted 13/13;
- hardened compose and the cloud contract passed;
- no kit content inside.

## Checks that ran in CI (2026-11-27, fonts and Docker notices)
[Run 45934308261](https://github.com/nikhilygni-eng/Spectral/actions/runs/45934308261) on `75bf799`: all 8 jobs passed. Bundle: 103 files (362.6 KiB). The audit VERIFIED it: no frozen kit or answer key, photos, labels, credentials or internal reports, and the Plex hashes are pinned. All 13 planted items were caught. From a clean unpack: demo 33/33, first-time judge 31/31, hosted server 13/13 and static host 11/11, with vision off. The rebuilt Docker image passed hosted 13/13; its inventory is in [DOCKER_NOTICES.md](DOCKER_NOTICES.md).

## Checks that ran in CI (2026-11-27)
[Run 45930854719](https://github.com/nikhilygni-eng/Spectral/actions/runs/45930854719) on `fd38032`: all 8 jobs passed. Bundle: 102 files (298.0 KiB), audit VERIFIED, 11/11 planted items caught. From a clean unpack:
- core 110/110 and sim 19/19 (ngspice 42);
- Wheatstone demo **33/33** and first-time judge checks **31/31**;
- hosted server **13/13** (`npm run server`, dummy vision keys in the shell removed, "✓ Engines agree" on desktop and Pixel 7);
- static host **11/11** (labelled "Preview mode");
- `.kiro` hooks executed and the optional kit path checked, as in the run below;
- license inventory of 23 packages, flagging the same two LGPL entries.

The Docker image also passed the hosted check, 13/13, with Debian's ngspice 39.

## Checks that ran in CI (2026-11-26)
[Run 45832025561](https://github.com/nikhilygni-eng/Spectral/actions/runs/45832025561) on `eafa088`: all 7 jobs passed. The judge-release job ran these from a clean unpack of the 100-file bundle.

| Check | Result |
|---|---|
| Bundle audit, plus negative tests | Verified; 11/11 planted items caught |
| `npm install`, then `build:ui`, `test:core`, `test:sim`, `test:demo` (ngspice required) | 23 packages; core 110/110; sim 19/19, 0 skipped; Wheatstone demo 33/33 |
| `.kiro` hook `core-and-sim-tests` (executed) | PASS: 110/110 and 19/19, 0 skipped |
| `.kiro` hook `ui-checks` (executed) | PASS: Wheatstone demo **33/33** again, including ngspice 42 agreement |
| `.kiro` hook `secret-scan` (executed) | PASS |
| `.kiro` hook `frozen-kit-guard` (optional, disabled; executed) | Skipped with instructions: the private kit is absent |
| `.kiro` hook `evidence-log-on-stop` | Not runnable outside Kiro (agent prompt) |
| MCP `spectral-bench` (disabled; handshake) | Started; `bench_verify`: archive not found, as expected |
| Optional kit path (kit copied in for the test only) | `VERIFIED`; MCP verified 37/37 files; a modified copy was rejected |
| Server smoke, with dummy vision keys in the shell | Recognition off (`NOT_CONFIGURED`); `/api/simulate` agrees with ngspice; no key in the log |
| License inventory | 23 packages, 12 production. Flagged: libvips (LGPL-3.0-or-later, via sharp) |

These checks run the configured commands with Node and npm. **They are not a Kiro session, and no Kiro session has run.** The report is the private `Spectral_Judge_Release_Kiro_Config_Check` artifact.

## Needs the owner's approval
1. **Project license.** There is no LICENSE file, and the bundle says `UNLICENSED`. The rules need an open-source license detectable on the public repo. Note that `core/`, `sim/` and `recognition/` `package.json` already declare `"license": "MIT"`. Claude wrote that earlier, without approval. Confirm MIT for the whole project or choose another, and add a LICENSE file. The bundle doesn't ship those `package.json` files.
2. **Hosting / app URL.** Nothing is deployed. Options:
   - GitHub Pages with the built single file (preview solver only);
   - an approved server deployment (ngspice cross-check; configs in `deploy/`, which isn't in the bundle).
3. **Public repository.** A separate public repo seeded from this bundle would meet the "public repo with `.kiro` at the root" rule without exposing the frozen benchmark kit. Making the current repo public would expose the kit, its answer key and the internal reports.
4. **Third-party review.**
   - [THIRD_PARTY_NOTICES.md](../scripts/release/overlay/THIRD_PARTY_NOTICES.md) lists React (MIT), three OFL 1.1 fonts, sharp (Apache-2.0) with libvips (LGPL-3.0-or-later, installed by npm), ngspice (BSD-style, installed separately), and the development tools.
   - Review the CI license inventory's flagged list.
   - **Font check: resolved 2026-11-27.** IBM Plex Mono carries the Reserved Font Name "Plex". The app now embeds IBM's **unmodified** upstream WOFF2 files and verbatim license (`@ibm/plex-mono` 2.5.0). The audit pins their SHA-256, and a modified copy fails it. Source and hashes are in [prototype/fonts/SOURCES.md](../prototype/fonts/SOURCES.md). The build grew by 85,776 bytes (+18.3%; +64,512 gzipped). Instrument Sans and Nothing You Could Do stay subsets, because their notices declare no Reserved Font Name.
   - **Docker image notices:** see [docs/DOCKER_NOTICES.md](DOCKER_NOTICES.md). It is generated from the built image.
   - **If the Docker image is hosted publicly:** the image redistributes Node.js, Debian's ngspice, the LGPL-3.0-or-later libvips binaries and Debian base packages. Their notices must go with it. The source bundle itself redistributes none of these.
5. **Kiro.** The bundled `.kiro/` drafts aren't evidence of Kiro use; no Kiro session has run. Their hooks now run only shipped commands, and the kit-dependent guard and MCP server are optional and off by default.
