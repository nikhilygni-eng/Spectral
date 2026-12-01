// E2E checks for prototype v2 (authored by Claude). Usage: bun build.mjs && node e2e-v2.mjs [outdir]
import { chromium } from "playwright";
import { fileURLToPath } from "node:url"; import { dirname, join } from "node:path"; import { mkdirSync } from "node:fs";
const here = dirname(fileURLToPath(import.meta.url));
const url = "file://" + join(here, "dist/index.html");
const out = process.argv[2] || join(here, "shots"); mkdirSync(out, { recursive: true });
const results = []; const errs = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const b = await chromium.launch();

async function open(w, h, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!opts.touch, isMobile: !!opts.touch, deviceScaleFactor: opts.touch ? 2 : 1, reducedMotion: opts.reduced ? "reduce" : "no-preference" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(`${w}px: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/ERR_TUNNEL|fonts\.g/.test(m.text())) errs.push(`${w}px console: ${m.text()}`); });
  await p.goto(url + "#/workspace"); /* V6: bare URL is now the landing page */ await p.waitForTimeout(1500);
  return p;
}
const zoomOf = (p) => p.$eval("svg.schem", (s) => Number(s.dataset.zoom));
const txt = async (p, sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, " ").trim();

// ---------------- desktop ----------------
{
  const p = await open(1366, 900);
  await p.screenshot({ path: join(out, "v2-desktop.png") });
  check("desktop: no horizontal scroll", (await p.evaluate(() => document.documentElement.scrollWidth)) <= 1366);
  check("desktop: sample/mock data labelled", /mocks/.test(await txt(p, ".notice")) && (await txt(p, ".titleblk")).includes("sample data"));

  // correction queue ordered by impact, with answer previews per alternative
  const qText = await txt(p, ".queue");
  check("queue shows position", /Reading 1 of 2/.test(qText), qText);
  const chips = await p.locator(".fixchip").allInnerTexts();
  check("alternatives show the answer they would produce", chips.every((c) => /answer/.test(c)), chips.join(" | ").replace(/\n/g, " "));
  const first = await txt(p, ".insphead h2");
  check("highest-impact doubt selected first", first.startsWith("R2") || first.startsWith("C1"), first);

  // gate then resolve both doubts via whichever part is selected
  await p.click("button.primary"); check("verdict withheld while doubts remain", /Not judging yet/.test(await txt(p, ".verdict")));
  for (let i = 0; i < 2; i++) {
    const name = (await txt(p, ".insphead h2")).slice(0, 2);
    await p.click(name === "R2" ? ".fixchip:has-text('4.7 kΩ')" : ".fixchip:has-text('Capacitor 1 µF')");
  }
  check("completion state after 2 taps", /Resolved in 2 taps/.test(await txt(p, ".inspector .done")), await txt(p, ".inspector .done"));
  await p.fill("#ans", "3.9"); await p.click(".check button.primary");
  check("answer matches after correction", /Matches the preview simulation \(3\.92 V\)/.test(await txt(p, ".verdict")), await txt(p, ".verdict"));

  // zoom: buttons, ctrl+wheel, fit, pan
  const z0 = await zoomOf(p);
  await p.click(".zoomctl button[aria-label='Zoom in']"); const z1 = await zoomOf(p);
  check("zoom button zooms in", z1 > z0 * 1.4, `${z0} -> ${z1}`);
  const box = await p.locator("svg.schem").boundingBox();
  await p.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
  await p.keyboard.down("Control"); await p.mouse.wheel(0, -300); await p.keyboard.up("Control"); await p.waitForTimeout(100);
  const z2 = await zoomOf(p); check("ctrl+wheel zooms in gradually (not straight to max)", z2 > z1 && z2 < 5, `${z1} -> ${z2.toFixed(2)}`);
  const vb0 = await p.$eval("svg.schem", (s) => s.getAttribute("viewBox"));
  await p.mouse.move(box.x + 300, box.y + 200); await p.mouse.down(); await p.mouse.move(box.x + 200, box.y + 150, { steps: 6 }); await p.mouse.up();
  const vb1 = await p.$eval("svg.schem", (s) => s.getAttribute("viewBox"));
  check("drag pans the sheet", vb0 !== vb1, `${vb0} -> ${vb1}`);
  await p.click(".zoomctl button[aria-label='Fit to screen']"); check("fit resets zoom", (await zoomOf(p)) === 1);

  // scope: measure mode, hover readout, time zoom
  await p.locator(".wave").scrollIntoViewIfNeeded();
  const wave = await p.locator(".wave").boundingBox();
  await p.mouse.move(wave.x + wave.width * 0.3, wave.y + wave.height / 2);
  check("hover shows readout", /t = /.test(await txt(p, ".readout-float")), await txt(p, ".readout-float"));
  await p.click("button.kbtn:has-text('Measure')");
  check("measure shows Δt and ΔV", /Δt .*1\/Δt .*Δin .*Δout/.test(await txt(p, ".measure")), await txt(p, ".measure"));
  const td0 = await txt(p, ".scopebar .knob:nth-child(2)");
  await p.click("button.kbtn[aria-label='Zoom in on time']");
  const td1 = await txt(p, ".scopebar .knob:nth-child(2)");
  check("time zoom changes time/div", td0 !== td1, `${td0} -> ${td1}`);
  await p.screenshot({ path: join(out, "v2-desktop-measure.png") });

  // keyboard: tab to a part and select it
  await p.locator("[aria-label^='R1,']").focus(); await p.keyboard.press("Enter");
  check("keyboard selects part", (await txt(p, ".insphead h2")).startsWith("R1"));

  // issue -> show zooms to part
  await p.click("text=Remove R1"); await p.waitForTimeout(100);
  await p.keyboard.press("Control+z");
  await p.selectOption("#sample", "bridge"); await p.waitForTimeout(1200);
  await p.locator("[aria-label^='R5,']").focus(); await p.keyboard.press("Enter");
  await p.click("text=Remove R5"); await p.waitForTimeout(200);
  const issues = await p.locator(".issues li").count();
  check("bridge without R5 still valid (no false errors)", issues === 0, `${issues} issues`);
  await p.keyboard.press("Control+z"); await p.waitForTimeout(200);
  await p.screenshot({ path: join(out, "v2-bridge.png") });
  await p.close();
}

// ---------------- phone (touch) ----------------
{
  const p = await open(390, 844, { touch: true });
  await p.screenshot({ path: join(out, "v2-phone.png"), fullPage: true });
  await p.screenshot({ path: join(out, "v2-phone-first-screen.png") });
  check("phone: no horizontal scroll", (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  const labelPx = await p.$$eval(".plabel", (ts) => Math.min(...ts.map((t) => t.getBoundingClientRect().height)));
  check("phone: part labels ≥ 11 px on screen at fit", labelPx >= 11, `${labelPx.toFixed(1)} px`);
  const valPx = await p.$$eval(".pval", (ts) => Math.min(...ts.map((t) => t.getBoundingClientRect().height)));
  check("phone: value labels ≥ 10.5 px on screen at fit", valPx >= 10.5, `${valPx.toFixed(1)} px`);

  // two-finger pinch via real pointer events
  const z0 = await zoomOf(p);
  await p.$eval("svg.schem", (svg) => {
    const r = svg.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ev = (type, id, x) => svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: cy, bubbles: true, isPrimary: id === 1 }));
    ev("pointerdown", 1, cx - 40); ev("pointerdown", 2, cx + 40);
    for (let s = 1; s <= 10; s++) { ev("pointermove", 1, cx - 40 - s * 8); ev("pointermove", 2, cx + 40 + s * 8); }
    ev("pointerup", 1, cx - 120); ev("pointerup", 2, cx + 120);
  });
  await p.waitForTimeout(100);
  const z1 = await zoomOf(p);
  check("phone: pinch zooms by the finger-spread ratio (80→240 px = 3×)", z1 > 2.8 && z1 < 3.2, `${z0} -> ${z1.toFixed(2)}`);
  const labelPxZ = await p.$$eval(".plabel", (ts) => Math.min(...ts.map((t) => t.getBoundingClientRect().height)));
  check("phone: labels grow when zoomed", labelPxZ > labelPx, `${labelPx.toFixed(1)} -> ${labelPxZ.toFixed(1)} px`);
  await p.screenshot({ path: join(out, "v2-phone-pinched.png") });
  // tap a part still works after gestures
  await p.locator("[aria-label^='R1,']").tap({ force: true }).catch(() => {});
  await p.waitForTimeout(100);
  const sel = await p.locator(".insphead h2").first().innerText().catch(() => "");
  check("phone: tap selects a part after pinch", /^R1/.test(sel), sel);
  await p.close();
}

// ---------------- reduced motion ----------------
{
  const p = await open(1366, 900, { reduced: true });
  const anim = await p.$eval(".ghostbody", (g) => getComputedStyle(g).animationName);
  check("reduced motion disables probe animation", anim === "none", anim);
  await p.close();
}

check("no page errors", errs.length === 0, errs.join(" | "));
await b.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
