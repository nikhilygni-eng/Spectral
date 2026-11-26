// E2E v6 (authored by Claude): engine-disagreement gate, stale-result protection, ghost-probe
// peek and trust marks, in a real browser against the real Spectral server and REAL ngspice.
// Disagreement/failure/slowness are induced by small wrapper scripts AROUND real ngspice
// (scale its output by 1.1 / report an aborted analysis / sleep first). Labelled as such.
// Usage: bun build.mjs && NGSPICE_BIN=/path/to/ngspice npx tsx e2e-v6.mts [outdir]
import { chromium, type Page } from "playwright";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url"; import { dirname, join } from "node:path";
import { mkdirSync, mkdtempSync, writeFileSync, chmodSync } from "node:fs"; import { tmpdir } from "node:os";
import { makeServer, type ServerConfig } from "../recognition/server/server.ts";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || join(here, "shots-v6"); mkdirSync(out, { recursive: true });
const REAL = process.env.NGSPICE_BIN || "ngspice";
const results: Array<{ name: string; ok: boolean; detail: string }> = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`); };

// ---- wrappers around the real binary (version queries always go to the real one)
const dir = mkdtempSync(join(tmpdir(), "spectral-e2e6-"));
const wrap = (name: string, body: string) => { const f = join(dir, name); writeFileSync(f, `#!/bin/sh\ncase "$1" in --version|-v) exec "${REAL}" "$@";; esac\n${body}\n`); chmodSync(f, 0o755); return f; };
// scale every value column by 1.1 (ngspice-26 pair format: even columns; newer single-scale: all but the first)
const SKEW = wrap("ngspice-skew", `"${REAL}" "$@"; rc=$?
for f in out.txt.data out.txt; do [ -f "$f" ] || continue
  awk -v pairs=$([ "$f" = out.txt.data ] && echo 1 || echo 0) '$1 ~ /^[-+0-9.]/ { for (i = 2; i <= NF; i++) if (!pairs || i % 2 == 0) $i = $i * 1.1 } { print }' "$f" > "$f.t" && mv "$f.t" "$f"
done
exit $rc`);
const FAIL = wrap("ngspice-fail", `echo "doAnalyses: TRAN:  Timestep too small; time = 1e-9, timestep = 1e-21: trouble with node out"; echo "run simulation(s) aborted"; exit 0`);
const SLOW = wrap("ngspice-slow", `sleep 2.5; exec "${REAL}" "$@"`);

const servers: Server[] = [];
async function server(cfg: Partial<ServerConfig> = {}) {
  const s = makeServer({ staticFile: join(here, "dist/index.html"), log: () => {}, ngspiceBin: REAL, simulateRate: { capacity: 100, refillPerSec: 20 }, ...cfg });
  servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}/`;
}
const b = await chromium.launch();
async function open(url: string, w = 1366, h = 900, reduced = false): Promise<Page> {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: reduced ? "reduce" : "no-preference" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_TUNNEL|net::ERR|status of (4|5)\d\d/.test(m.text())) errs.push(m.text()); });
  await p.goto(url + "#/workspace"); /* V6: bare URL is now the landing page */ await p.waitForFunction(() => /ngspice|server|engine/i.test(document.querySelector(".engine")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(300); return p;
}
const txt = async (p: Page, sel: string) => ((await p.locator(sel).first().textContent({ timeout: 3000 }).catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
async function resolveRC(p: Page) {
  for (let i = 0; i < 2; i++) {
    const name = (await txt(p, ".insphead h2")).slice(0, 2);
    await p.click(name === "R2" ? ".fixchip:has-text('4.7 kΩ')" : ".fixchip:has-text('Capacitor 1 µF')");
  }
}
async function grade(p: Page, ans: string) {
  await p.fill("#ans", ans); await p.click(".check button.primary");
  await p.waitForSelector(".verdict", { timeout: 20000 }).catch(() => {});
}

// A. agreement: Check cross-checks automatically, then grades; pills carry ✓
{
  const p = await open(await server());
  await resolveRC(p);
  await grade(p, "3.9");
  const v = await txt(p, ".verdict");
  check("agree: Check runs ngspice first, then grades correct", /Matches the preview simulation \(3\.92 V\).*Cross-checked: ngspice \d+(?:\.\d+)* agrees/.test(v), v);
  check("agree: no disagreement banner", (await p.locator(".enginealert").count()) === 0);
  check("agree: probe pills marked ✓ (cross-checked)", (await p.locator(".ghost.verified").count()) > 0 && /✓/.test(await txt(p, ".ghost.verified .ghosttext")), await txt(p, ".ghost .ghosttext"));
  // verdict is bound to its inputs: an edit hides it at once
  await p.getByRole("tab", { name: "Parts list" }).click();
  const r1 = p.getByLabel(/R1 value in/);
  await r1.fill("2.2k"); await r1.press("Enter"); await p.waitForTimeout(300);
  check("edit after grading: old verdict disappears (bound to the old circuit)", (await p.locator(".verdict").count()) === 0, await txt(p, ".check"));
  check("edit after grading: old cross-check no longer shown", (await p.locator(".stamp").count()) === 0 && !/ngspice ✓/.test(await txt(p, ".titleblk")));
  await grade(p, "3.9");
  check("re-grade after edit cross-checks the NEW circuit", /Cross-checked: ngspice \d+(?:\.\d+)* agrees/.test(await txt(p, ".verdict")) || /Doesn't match|Close/.test(await txt(p, ".verdict")), await txt(p, ".verdict"));
  await p.close();
}
// B. disagreement (real ngspice, output skewed ×1.1)
{
  const p = await open(await server({ ngspiceBin: SKEW }));
  await resolveRC(p);
  await grade(p, "3.9");
  const v = await txt(p, ".verdict");
  check("disagree: verdict withheld with the ENGINE_DISAGREEMENT reason", /Not judging yet/.test(v) && /two simulators disagree/.test(v), v);
  check("disagree: no reference value revealed", !/3\.92/.test(v), v);
  const banner = p.locator(".enginealert");
  check("disagree: prominent banner (role=alert) explains grading is paused", (await banner.count()) === 1 && (await banner.getAttribute("role")) === "alert" && /grading is paused/.test(await txt(p, ".enginealert")), await txt(p, ".enginealert"));
  check("disagree: banner states how far apart", /% apart/.test(await txt(p, ".enginealert .dtitle")), await txt(p, ".enginealert .dtitle"));
  check("disagree: title block shows ngspice ✗", /ngspice ✗/.test(await txt(p, ".titleblk")));
  check("disagree: probe pills marked disputed (?)", (await p.locator(".ghost.disputed").count()) > 0 && /\?/.test(await txt(p, ".ghost.disputed .ghosttext")));
  await p.screenshot({ path: join(out, "v6-desktop-disagree.png"), fullPage: true });
  await p.getByRole("button", { name: "Review parts" }).click();
  check("disagree: 'Review parts' opens the parts list", (await p.getByRole("tab", { name: "Parts list" }).getAttribute("aria-selected")) === "true");
  await p.close();
}
// C. native failure while the preview succeeds
{
  const p = await open(await server({ ngspiceBin: FAIL }));
  await resolveRC(p);
  await grade(p, "3.9");
  const v = await txt(p, ".verdict");
  check("ngspice failure: withheld, says ngspice couldn't simulate", /Not judging yet/.test(v) && /couldn't simulate this circuit/.test(v), v);
  check("ngspice failure: banner shown", /ngspice couldn't simulate this circuit/.test(await txt(p, ".enginealert .dtitle")));
  await p.close();
}
// D. stale results: an edit while ngspice is running drops its result and its grade
{
  const p = await open(await server({ ngspiceBin: SLOW }));
  await resolveRC(p);
  await p.fill("#ans", "3.9"); await p.click(".check button.primary");
  await p.waitForSelector(".check button.primary:has-text('Cross-checking')", { timeout: 3000 }).catch(() => {});
  check("slow: Check shows 'Cross-checking…' while ngspice runs", /Cross-checking/.test(await txt(p, ".check button.primary")));
  await p.getByRole("tab", { name: "Parts list" }).click();
  const r1 = p.getByLabel(/R1 value in/); await r1.fill("1.5k"); await r1.press("Enter");
  await p.waitForTimeout(3500); // the slow run finishes for the OLD circuit
  check("stale: no verdict from the run that started before the edit", (await p.locator(".verdict").count()) === 0, await txt(p, ".check"));
  check("stale: no 'Engines agree' stamp for the old circuit", (await p.locator(".stamp").count()) === 0, await txt(p, ".engine"));
  // a manual cross-check started, then an edit: result dropped
  await p.getByRole("button", { name: /Cross-check with ngspice/ }).click();
  await p.waitForTimeout(400);
  await r1.fill("1.2k"); await r1.press("Enter");
  await p.waitForTimeout(3500);
  check("stale: manual cross-check result dropped after an edit", (await p.locator(".stamp").count()) === 0 && !/ngspice ✓/.test(await txt(p, ".titleblk")));
  await p.close();
}
// E. locked server: preview grading is allowed but labelled "not cross-checked"
{
  const p = await open(await server({ auth: { passcode: "correct-horse-9", secret: "s".repeat(32) } }));
  await resolveRC(p);
  await grade(p, "3.9");
  check("locked: preview grade without cross-check (stated)", /Matches the preview simulation \(3\.92 V\)/.test(await txt(p, ".verdict")) && !/Cross-checked/.test(await txt(p, ".verdict")) && /not cross-checked/.test(await txt(p, ".check")), await txt(p, ".check"));
  await p.close();
}
// F. ghost-probe peek (hover + keyboard focus) and value-bearing labels
{
  const p = await open(await server());
  const sel = ".wirehit[aria-label^='Probe node']:not([aria-label*='ground'])";
  if ((await p.locator(sel).count()) === 0) { // every node already probed: unpin one (keyboard, no hover side effects)
    await p.locator(".wirehit[aria-label^='Remove probe from']:not([aria-label*='ground'])").first().focus();
    await p.keyboard.press("Enter"); await p.waitForTimeout(200); await p.locator("#ans").focus();
  }
  const unprobed = p.locator(sel).first();
  const label = (await unprobed.getAttribute("aria-label")) ?? "";
  check("probe targets announce the node voltage", /node \w+, (-?[\d.]+ ?[mµnkM]?V|no value)/.test(label), label);
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(100); // V7: taller layout; bring the canvas back into view before hovering
  const mid = await unprobed.evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(mid.x, mid.y, { steps: 3 }); await p.waitForTimeout(250);
  check("hover previews a ghost probe ('tap to pin')", (await p.locator(".ghost.peek").count()) === 1 && /tap to pin/.test(await txt(p, ".ghost.peek")), await txt(p, ".ghost.peek"));
  await p.screenshot({ path: join(out, "v6-peek.png") });
  await p.mouse.move(5, 5); await p.waitForTimeout(150);
  check("moving away hides the preview", (await p.locator(".ghost.peek").count()) === 0);
  await unprobed.focus(); await p.waitForTimeout(150);
  check("keyboard focus previews it too", (await p.locator(".ghost.peek").count()) === 1);
  const before = await p.locator(".ghost:not(.peek)").count();
  await p.keyboard.press("Enter"); await p.waitForTimeout(200);
  check("Enter pins it (peek replaced by a real probe)", (await p.locator(".ghost:not(.peek)").count()) === before + 1 && (await p.locator(".ghost.peek").count()) === 0);
  await p.close();
}
// G. mobile + reduced motion with the banner up
{
  const url = await server({ ngspiceBin: SKEW });
  for (const w of [320, 390]) {
    const p = await open(url, w, 844);
    await resolveRC(p); await grade(p, "3.9");
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    check(`mobile ${w}px: banner shown, no horizontal scroll`, (await p.locator(".enginealert").count()) === 1 && sw <= w, `scrollWidth=${sw}`);
    const hs = await p.locator(".enginealert .dact button").evaluateAll((bs) => bs.map((x) => x.getBoundingClientRect().height));
    check(`mobile ${w}px: banner buttons ≥ 44px`, hs.length === 2 && hs.every((h) => h >= 44), hs.join(","));
    await p.locator(".enginealert").scrollIntoViewIfNeeded();
    await p.screenshot({ path: join(out, `v6-mobile-${w}-disagree.png`) });
    await p.close();
  }
  const p = await open(url, 1366, 900, true);
  await resolveRC(p); await grade(p, "3.9");
  check("reduced motion: banner does not animate", (await p.locator(".enginealert").evaluate((e) => getComputedStyle(e).animationName)) === "none");
  await p.close();
}

check("no page errors", errs.length === 0, errs.join(" | "));
await b.close(); servers.forEach((s) => { s.closeAllConnections(); s.close(); });
const pass = results.filter((r) => r.ok).length;
writeFileSync(join(out, "e2e-v6-results.json"), JSON.stringify({ pass, total: results.length, results }, null, 2));
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
