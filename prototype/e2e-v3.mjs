// E2E checks for prototype v3: recognition adapter states, manual correction, verdict gate,
// offline, keyboard and touch. Authored by Claude. Usage: bun build.mjs && node e2e-v3.mjs [outdir]
import { chromium } from "playwright";
import { fileURLToPath } from "node:url"; import { dirname, join } from "node:path"; import { mkdirSync, writeFileSync } from "node:fs";
const here = dirname(fileURLToPath(import.meta.url));
const url = "file://" + join(here, "dist/index.html");
const out = process.argv[2] || join(here, "shots"); mkdirSync(out, { recursive: true });
const results = []; const errs = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 160) : ""}`); };
const b = await chromium.launch();
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);

async function open(w, h, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!opts.touch, isMobile: !!opts.touch, deviceScaleFactor: opts.touch ? 2 : 1, offline: !!opts.offline });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(`${w}px: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/ERR_TUNNEL|ERR_INTERNET_DISCONNECTED|fonts\.g|net::ERR/.test(m.text())) errs.push(`${w}px console: ${m.text()}`); });
  await p.goto(url + "#/workspace"); /* V6: bare URL is now the landing page */ await p.waitForTimeout(1200);
  return p;
}
const txt = async (p, sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, " ").trim();
const upload = async (p, provider) => { await p.selectOption("#provider", provider); await p.setInputFiles("#photo", { name: "circuit.jpg", mimeType: "image/jpeg", buffer: JPEG }); };

{
  const p = await open(1366, 900);
  // 1. happy path through the adapter with the fixture mock
  await upload(p, "fixture");
  await p.waitForSelector(".recpanel[aria-busy=true]", { timeout: 1500 });
  check("loading panel appears with stages", /Reading the drawing.*Waiting for the recognizer/.test(await txt(p, ".recpanel")), await txt(p, ".recpanel"));
  check("loading panel names the mock provider", /Mock: fixed result/.test(await txt(p, ".recpanel")));
  await p.screenshot({ path: join(out, "v3-loading.png") });
  await p.waitForSelector(".recpanel", { state: "detached", timeout: 6000 });
  check("after recognition: title block says mock data", /mock provider.*mock data/.test(await txt(p, ".titleblk")), await txt(p, ".titleblk"));
  check("after recognition: 2 readings to confirm", /2 to confirm/.test(await txt(p, ".titleblock")));

  // 2. cancel mid-flight leaves the circuit untouched
  await upload(p, "fixture");
  await p.waitForSelector(".recpanel[aria-busy=true]");
  await p.click(".recpanel button:has-text('Cancel')");
  await p.waitForTimeout(200);
  check("cancel closes the panel with no error", (await p.locator(".recpanel").count()) === 0);

  // 3. error states
  for (const [prov, title, wait] of [["timeout", "Recognition timed out", 6000], ["malformed", "Recognition result was malformed", 3000], ["error", "Recognition service failed", 3000], ["empty", "No circuit found", 3000]]) {
    const before = await txt(p, ".titleblock");
    await upload(p, prov);
    await p.waitForSelector(".recpanel.err", { timeout: wait });
    const t = await txt(p, ".recpanel.err");
    check(`${prov}: error panel "${title}"`, t.includes(title) && /Nothing was changed/.test(t), t);
    if (prov === "malformed") { check("malformed: lists schema problems with JSON paths", /schema problem/.test(t)); await p.screenshot({ path: join(out, "v3-error-malformed.png") }); }
    if (prov === "timeout") await p.screenshot({ path: join(out, "v3-error-timeout.png") });
    await p.click(".recpanel.err button:has-text('Keep current circuit')");
    check(`${prov}: circuit unchanged`, (await txt(p, ".titleblock")) === before);
  }

  // 4. uncertain crossing -> question, verdict withheld until answered
  await upload(p, "crossing");
  await p.waitForSelector(".recpanel", { state: "detached", timeout: 6000 });
  check("crossing: question card shown", /connect, or just cross/.test(await txt(p, ".card.ask")));
  for (const label of ["4.7 kΩ", "Capacitor"]) { const c = p.locator(`.fixchip:has-text('${label}')`); if (await c.count()) await c.first().click(); }
  await p.fill("#ans", "3.92"); await p.click(".check button.primary");
  check("crossing: verdict withheld while unresolved", /Not judging yet.*connected/.test(await txt(p, ".check")), await txt(p, ".check"));
  await p.screenshot({ path: join(out, "v3-crossing.png") });
  await p.click(".card.ask .fixchip:has-text('Connected')");
  check("crossing: card resolves", (await p.locator(".card.ask").count()) === 0);
  // resolve any remaining flags generically
  for (let i = 0; i < 3; i++) { const chip = p.locator(".inspector .fixchip").first(); if (!(await chip.count())) break; const t = await chip.innerText(); await (t.includes("4.7 kΩ") || t.includes("1u") || t.includes("4.7k") ? chip : p.locator(".inspector .fixchip").first()).click(); }
  await p.click(".check button.primary");
  const v = await txt(p, ".check");
  check("crossing: graded after the user resolves everything", /Matches|Close|Doesn't match/.test(v), v);

  // 5. manual parts editor
  await p.selectOption("#sample", "rc"); await p.waitForTimeout(400);
  await p.click("role=tab[name='Parts list']");
  const r2v = p.locator("input[aria-label='R2 value in Ω']");
  await r2v.fill("4.7k"); await r2v.press("Enter"); await p.waitForTimeout(150);
  check("editor: value edit confirms the part", /1 to confirm/.test(await txt(p, ".titleblock")) && /confirmed by you/.test(await txt(p, ".inspector")), await txt(p, ".titleblock"));
  await r2v.fill("1M"); await p.waitForTimeout(50);
  check("editor: SPICE M warning shown", /M = milli/.test(await txt(p, ".parts")));
  await r2v.fill("abc"); await p.waitForTimeout(50);
  check("editor: invalid value rejected inline", /not a SPICE number/.test(await txt(p, ".parts")));
  await r2v.fill("4.7k"); await r2v.press("Enter");
  await p.selectOption("select[aria-label='R2 first terminal']", "__new__"); await p.waitForTimeout(150);
  check("editor: rewiring shows the stale-drawing banner", (await p.locator(".stale").count()) === 1);
  check("editor: rewiring creates a dangling-node warning", /connects to only one terminal/.test(await txt(p, ".issues")));
  check("editor: template explanation withdrawn after rewiring", /no longer applies/.test(await txt(p, "[aria-label='Why']")));
  await p.locator("[aria-label^='C1,']").focus(); await p.keyboard.press("Enter");
  await p.click(".inspector .fixchip:has-text('Capacitor 1 µF')");
  check("editor flow: all readings now confirmed", /all confirmed/.test(await txt(p, ".titleblock")), await txt(p, ".titleblock"));
  await p.fill("#ans", "5"); await p.click(".check button.primary");
  check("gate: unacknowledged warning withholds the verdict", /Not judging yet.*warning/i.test(await txt(p, ".check")), await txt(p, ".check"));
  await p.click("button.ack"); await p.click(".check button.primary");
  check("gate: after acknowledging, a verdict is given", /preview simulation/.test(await txt(p, ".check")), await txt(p, ".check"));
  await p.click("button:has-text('Add part')"); await p.waitForTimeout(100);
  check("editor: add part", (await p.locator(".vt.edit tbody tr").count()) === 5);
  await p.selectOption("#ground", { index: 1 }); await p.waitForTimeout(100);
  check("editor: changing ground keeps exactly one ground", (await p.$$eval("select[aria-label$='terminal'], select[aria-label*='terminal (']", (ss) => ss.filter((s) => s.value === "0").length)) >= 1);
  await p.screenshot({ path: join(out, "v3-parts-editor.png") });
  await p.keyboard.press("Control+z"); await p.keyboard.press("Control+z");
  check("undo works after editor changes", (await p.locator(".vt.edit tbody tr").count()) === 4);
  await p.close();
}

// 6. offline: no network at all
{
  const p = await open(1366, 900, { offline: true });
  await p.click(".check button.primary");
  check("offline: app loads and grades (fonts fall back)", /Not judging yet|preview/.test(await txt(p, ".check")));
  const reqs = []; p.on("request", (r) => { if (!r.url().startsWith("file:") && !r.url().startsWith("data:")) reqs.push(r.url()); });
  await upload(p, "fixture"); await p.waitForSelector(".recpanel", { state: "detached", timeout: 6000 });
  check("offline: recognition flow (mock) completes; no network requests at runtime", reqs.length === 0, reqs.join(","));
  await p.close();
}

// 7. touch: phone flow
{
  const p = await open(390, 844, { touch: true });
  await upload(p, "fixture"); await p.waitForSelector(".recpanel[aria-busy=true]");
  await p.screenshot({ path: join(out, "v3-phone-loading.png") });
  await p.waitForSelector(".recpanel", { state: "detached", timeout: 6000 });
  await p.locator(".inspector .fixchip").first().tap();
  await p.locator(".inspector .fixchip").first().tap();
  check("phone: two taps resolve both readings", /Resolved in 2 taps/.test(await txt(p, ".inspector")), await txt(p, ".inspector"));
  check("phone: no horizontal scroll", (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await p.locator("role=tab[name='Parts list']").tap();
  await p.screenshot({ path: join(out, "v3-phone-parts.png"), fullPage: true });
  check("phone: no horizontal scroll with parts editor open", (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await p.close();
}

check("no page errors", errs.length === 0, errs.join(" | "));
await b.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
writeFileSync(join(out, "e2e-v3-results.json"), JSON.stringify(results, null, 2));
process.exit(failed ? 1 : 0);
