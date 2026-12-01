# Public repository package (prepared, not published)

The original development repository **stays private**. The public repository is a separate, history-free tree,
built from the audited judge bundle by `node scripts/release/build-public-repo.mjs`.

**Contents (117 files):**
- the app, its server and the `.kiro/` drafts;
- `LICENSE` (MIT, approved 2026-11-27), README and third-party notices;
- `deploy/Dockerfile` and `deploy/render-judge.yaml`, so the public repo can deploy itself on Render's free tier;
- the screenshots.

**Left out:**
- the frozen benchmark kit, its answer key and every benchmark folder;
- CI workflows, internal reports and handoff and status docs;
- photos, labels, credentials and `.env` files;
- every private artifact link, claude.ai link and the owner's email.

**Audit (in the script):** forbidden paths, credential patterns, private links, the owner's email, and the frozen
kit's 34 answer values and 22 netlist lines. It also checks the license. `scripts/release/build-public-repo.test.sh`
plants 10 kinds of leak; each must fail the audit without printing the secret, and the clean package must pass
(11/11 locally on 2026-11-27).

**Run from a clean unzip (2026-11-27, this sandbox):** core 110/110, UI build OK, first-time judge checks 31/31,
secret scan clean.

The candidate is pushed as branch `public-release-candidate` in the **private** repo: one commit, no shared
history, no `.github` folder, so no Actions run.

## To publish (owner approval: "after final review")
1. On GitHub (phone browser is fine): **+ → New repository**. Name it `spectral-kiroween` (or similar; the private
   repo already uses `Spectral`). Make it **Public**, and do **not** add a README, license or .gitignore.
2. Tell Claude the repo name. Claude adds it to the session and pushes `public-release-candidate` as its `main`.
3. In the new repo's About section, check that "MIT license" is detected. Add the live URL
   <https://spectral-judge.onrender.com> as the website.
4. Optional: point the Render service at the public repo. It currently deploys the private `chatgpt-cloud-handoff`
   at `4ea6e34`. The Docker build is identical either way.
5. After the real Kiro session, rebuild the package so the public `.kiro/` and README carry the real evidence. Then
   push again.
