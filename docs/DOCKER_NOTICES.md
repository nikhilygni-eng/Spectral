# Docker image: distribution notices (for owner review)

**Status: prepared for review, not a compliance sign-off, and nothing is published or deployed.** This
covers the **Debian 13 (trixie)** release image built from `deploy/Dockerfile` (CI job "container build + smoke"). It replaced the Debian 12 image on 2026-11-27, so the frozen kit passes 42/42. The judge source ZIP
redistributes none of these binaries.

- **Generated inventory:** [docs/DOCKER_INVENTORY.md](DOCKER_INVENTORY.md). This lists every component's
  version and source link. It was produced from the *built* image in
  [CI run 45997888488](https://github.com/nikhilygni-eng/Spectral/actions/runs/45997888488) (commit `90cae25`, image `sha256:63743d47…0b9c`).
- **Verbatim license texts:** 121 files, in the private artifact
  [Spectral_Docker_Notices](https://github.com/nikhilygni-eng/Spectral/actions/runs/45997888488/artifacts/15195944363)
  (sign-in required, expires 2026-12-27). It holds `licenses/node/LICENSE`, npm/corepack licenses,
  `licenses/debian/<pkg>/copyright` for every Debian package, and `licenses/npm/sharp/**` and `licenses/npm/@img/**`.
- **Regenerate:** `bash deploy/ci/image-inventory.sh <image> <out-dir>`. CI does this on every push.

## What the image ships

| Component | Version in the image | License (as declared) | Source reference | License text |
|---|---|---|---|---|
| Base OS | Debian 13.8 (trixie), from `node:22-trixie-slim` `node@sha256:f0960f8d…b9e6` | Per package: 108 Debian packages | snapshot.debian.org link per package in the inventory | `licenses/debian/<pkg>/copyright` |
| Node.js | v22.23.5 | MIT, plus the bundled third-party licenses in its LICENSE: V8, OpenSSL, ICU, libuv, … | <https://github.com/nodejs/node/tree/v22.23.5> | `/usr/local/LICENSE` in the image (145 KB); copied |
| npm, corepack, yarn (from the base image; **unused by Spectral**) | npm 10.9.9, corepack 0.36.0, yarn 1.22.22 | Artistic-2.0, MIT, BSD-2-Clause | npm, nodejs/corepack, yarnpkg/yarn at those versions | npm and corepack LICENSE copied |
| ngspice (Debian) | **44.2+ds-1** ("ngspice-44.2") | BSD-3-clause for most of the code. The copyright file also lists BSD-4-clause, GPL-2+, LGPL-2, CC-BY-SA-4.0, Expat, PostgreSQL and public-domain parts | <https://snapshot.debian.org/package/ngspice/44.2+ds-1/> | `licenses/debian/ngspice/copyright` |
| Libraries ngspice loads | libX11/Xaw/Xt/Xmu/Xft/Xpm/… (X11 family), **GNU readline 8.2 (`libreadline8t64`, GPL-3+)**, libgomp, libstdc++, libc6, libfreetype, libfontconfig, libpng, zlib, libbz2, libbrotli, libexpat, libuuid, libtinfo | Per package | Per package in the inventory | Per package |
| sharp | 0.35.5 | Apache-2.0 | <https://github.com/lovell/sharp> | copied |
| libvips + bundled libraries (`@img/sharp-libvips-linux-x64`) | 1.3.4: libvips 8.18.7, glib 2.90.0, cairo 1.18.6, pango 1.58.2, harfbuzz 14.5.0, librsvg 2.63.2, libtiff 4.7.2, mozjpeg, libpng 1.6.58, libheif 1.23.5, aom 3.15.1, … (full list in the inventory) | **LGPL-3.0-or-later** for the package. The bundled libraries carry their own licenses, which its README tables | libvips <https://github.com/libvips/libvips/tree/v8.18.7>; build recipe and per-library versions <https://github.com/lovell/sharp-libvips/tree/v1.3.4> | `licenses/npm/@img/sharp-libvips-linux-x64/*` |
| `@img/sharp-wasm32` (**unused on x64**) | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later AND MIT | sharp repo | copied |
| Spectral's other npm runtime packages | tsx 4.23.15, esbuild 0.28.2, semver, tslib, detect-libc, @emnapi/runtime, @img/colour | MIT, ISC, 0BSD, Apache-2.0 | npm | in `node_modules` |
| Fonts in the served page | Instrument Sans (subset), IBM Plex Mono (**unmodified** upstream WOFF2, hashes match), Nothing You Could Do (subset) | SIL OFL 1.1 | [prototype/fonts/SOURCES.md](../prototype/fonts/SOURCES.md) | `/app/licenses/fonts/*-OFL.txt` (added to the image 2026-11-27) |
| Spectral's own code | — | **Not chosen** (owner decision; existing MIT declarations left as they are) | this repo | — |

## Flagged for owner review
1. **Distributing versus running.** GPL and LGPL duties (source or a written offer, license texts) apply when you
   *give the image to others*, for example by pushing it to a public registry or handing it out. Running it on a
   host you control, where judges use only the web page, is not distribution of these binaries. Decide which you
   intend before hosting.
2. **GPL and LGPL binaries from the Debian base.** These include bash, coreutils, grep, sed, tar, glibc, util-linux,
   libgmp, libidn2, nettle, PAM and others. If you distribute the image, the usual practice is to ship the copyright
   files (they are in the image) and point to the exact Debian sources (snapshot.debian.org links per package).
   Confirm that is acceptable to you.
3. **libvips (LGPL-3.0-or-later) and its bundled LGPL libraries** (glib, cairo, pango, …). They are linked
   dynamically as separate `.so` files, which keeps relinking possible. If you distribute the image, include the
   LGPL text and the sharp-libvips 1.3.4 source reference, both listed above.
4. **ngspice's mixed terms.** Its copyright file includes a BSD-4-clause part (advertising clause), GPL-2+ and
   LGPL-2 parts, and CC-BY-SA-4.0 documentation. Review whether anything beyond shipping that file is needed.
5. **23 Debian copyright files are not machine-readable.** These include libstdc++6, libgcc-s1, libcrypt1, libgomp1, fontconfig and the X11
   libraries. Their texts are copied verbatim, but no one has read them for this review.
6. **Unused components you could drop** to shrink what is distributed: npm, corepack and yarn from the base image,
   and `@img/sharp-wasm32`. Not changed here; this is your call.
7. **New with Debian 13: ngspice links GNU readline (GPL-3+).** Debian 12's ngspice 39 used BSD libedit. Spectral
   runs ngspice as a separate process and does not link against it, so this does not reach Spectral's own code.
   But if you distribute the image, the ngspice binary combined with readline is GPL-3+. Its corresponding source
   (ngspice 44.2+ds-1 and readline 8.2-6, both linked above) must then be offered, alongside flag 2.
8. **Project license.** Spectral's own license is still undecided, and the existing MIT declarations in
   `core/`, `sim/` and `recognition/` are left as they are for you.

## History
The Debian 12 image (ngspice 39.3, 117 packages, 130 license files, libedit instead of readline) was replaced on
2026-11-27. Its ngspice exited 1 on the frozen kit's `.control`-only netlists: 0/42 under the validator, although
all values matched. See [the historical report](../bench/results/docker-image-reference-2026-11-27.md).
Its inventory is in the Git history of [DOCKER_INVENTORY.md](DOCKER_INVENTORY.md) at commit `e6c75e0`.
