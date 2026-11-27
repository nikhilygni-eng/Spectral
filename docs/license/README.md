# Proposed project license (awaiting owner approval)

`MIT-LICENSE.proposed.txt` is the standard MIT text, prepared for approval. **It is not in effect.** The file is
deliberately not named `LICENSE`, so GitHub doesn't detect it before you decide.

**Before approving, check the copyright line.** It reads "Nikhil (github.com/nikhilygni-eng)". Replace it with
the name you want to hold the copyright.

## On approval (one small, batched commit)
1. In the **public** repository, the one seeded from the judge bundle, add this text as `LICENSE` at the root.
   The Devpost rules need it to be detectable in the repo's About section.
2. In `scripts/release/build-bundle.mjs`, change the generated `"license": "UNLICENSED"` to `"license": "MIT"`.
   The `core/`, `sim/` and `recognition/` package files already declare MIT.

## What MIT does not cover
- **Fonts:** OFL 1.1. Their texts live in `prototype/fonts/`, and IBM Plex Mono ships unmodified.
- **npm dependencies:** their own licenses; see `THIRD_PARTY_NOTICES.md` in the bundle.
- **Docker image contents:** see `docs/DOCKER_NOTICES.md`. Running the image on your own host is not distribution.
- **The frozen benchmark kit and its answer key:** not part of the release. They must never be published, and
  the bundle audit enforces this.
