# Spectral: judge release (Kiroween 2026)

Spectral turns a hand-drawn circuit into one you can simulate and check, and refuses to grade when it isn't sure. This bundle holds the app, its server and the built-in Wheatstone bridge demo. The server runs **native ngspice** to cross-check the in-browser solver and needs **no vision API key**.

> **Not in this bundle:** the frozen benchmark kit and its answer key, benchmark tooling and reports, photos, labels and credentials.
> **Still pending:** real-photo recognition (no live vision call has been made), physical-phone testing, and actual Kiro usage. The `.kiro/` directory holds Claude-authored drafts, and no Kiro session is recorded.
> **License:** not chosen yet (`"license": "UNLICENSED"` in `package.json`). See `THIRD_PARTY_NOTICES.md` for the components this uses.

## Requirements
- Node.js 22 and npm
- [Bun](https://bun.sh) 1.x, which builds the single-file UI
- ngspice, for example `sudo apt-get install ngspice` (Debian/Ubuntu) or `brew install ngspice` (macOS)
- For the automated demo check only: Playwright's Chromium (`npx playwright install chromium`)

## Run the demo with native ngspice
```sh
npm install
npm run build:ui                 # writes prototype/dist/index.html
npm run server                   # http://127.0.0.1:8787 — ngspice on, vision recognition off
```
`npm run server` (`serve.mjs`) removes `SPECTRAL_VISION_API_KEY` and `ANTHROPIC_API_KEY` from its environment, so no paid API can be called even if your shell sets them. Photo upload answers "Live recognition isn't configured". Set `NGSPICE_BIN` if ngspice isn't on your `PATH`.

Open <http://127.0.0.1:8787/#/workspace>, then:
1. Pick **Wheatstone bridge** from the sample list. It says "6 parts · 1 to confirm".
2. Tap **R4**. It reads "58% sure · read as '1k or 10k (smudged)'", and each choice previews its answer. Choose **10 kΩ**: the bridge balances, and nodes a and b both read **6.67 V**.
3. Open **Parts list** and change R2 to `1k`. Back on **Node voltages**: a = **5.19 V**, b = **5.38 V**.
4. Press **Cross-check with ngspice**: "✓ Engines agree".
5. Type `6.67` and press **Check**: "Doesn't match. The preview simulation gives 5.19 V." Type `5.19`: "Matches the preview simulation (5.19 V) … Cross-checked: ngspice ⟨version⟩ agrees."

Without the server, you can open `prototype/dist/index.html` directly. Steps 1–3 and 5 work with the in-browser solver only, and the page says the grade is not cross-checked.

## Check it yourself
```sh
npm run test:core                              # circuit model, validator, solver, grader
REQUIRE_NGSPICE=1 npm run test:sim             # native ngspice vs the preview solver
npx playwright install chromium && REQUIRE_NGSPICE=1 npm run test:demo
```
`test:demo` replays steps 1–5 in a real browser, against the offline file and against this server with ngspice. It compares every displayed voltage with an independent nodal solve.

## What's here
| Path | What |
|---|---|
| `prototype/src`, `prototype/build.mjs`, `prototype/fonts` | React UI built into one offline HTML file; fonts under SIL OFL 1.1 |
| `core/` | Circuit model, validator, SPICE netlist emitter, preview MNA solver, matcher, grader, and their tests |
| `sim/` | Native ngspice runner and engine comparison, with tests |
| `recognition/server`, `recognition/src` | The server: static app, `/api/simulate` (ngspice), and the vision adapter, which is off without a key |
| `.kiro/` | Steering, specs, hooks and MCP config: Claude-authored drafts. The frozen-kit guard hook and the `spectral-bench` MCP server read the private frozen benchmark archive, which isn't included, so they're inert here. Other hooks refer to scripts in the full development repository. |
| `tools/spectral-bench-mcp/server.mjs` | The MCP server referenced by `.kiro/settings/mcp.json` (no benchmark data) |
| `RELEASE_MANIFEST.txt` | SHA-256 of every file and the source commit |
