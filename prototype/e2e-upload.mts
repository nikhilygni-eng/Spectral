// E2E for the "Upload a photo" button (authored by Claude, after the owner reported it "not
// working"). In a preview with no recognizer, an upload must visibly do something honest: open
// the picker, show progress, then say the photo was received but NOT read, with the photo itself.
// Usage: bun build.mjs && npx tsx e2e-upload.mts
import { chromium, devices, type Page } from "playwright";
import { fileURLToPath, pathToFileURL } from "node:url"; import { dirname, join } from "node:path"; import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || join(here, "shots-upload"); mkdirSync(out, { recursive: true });
const URL = pathToFileURL(join(here, "dist/index.html")).href + "#/workspace";
const results: Array<{ name: string; ok: boolean; detail: string }> = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`); };
const photo = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#f4f1ea"/><path d="M150 200 H1000 V700 H150Z" stroke="#333" stroke-width="6" fill="none"/></svg>`)).jpeg().toBuffer();

const b = await chromium.launch();
for (const [name, opts] of [["iPhone 13", devices["iPhone 13"]], ["desktop", { viewport: { width: 1366, height: 900 } }]] as const) {
  const ctx = await b.newContext(opts); const p: Page = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(700);
  const btn = p.locator(".canvasfoot .upload span", { hasText: "Upload a photo" });
  check(`${name}: 'Upload a photo' is visible and ≥ 44 px`, (await btn.isVisible()) && ((await btn.boundingBox())?.height ?? 0) >= 44);
  let chooser = null;
  try { [chooser] = await Promise.all([p.waitForEvent("filechooser", { timeout: 3000 }), name === "desktop" ? btn.click() : btn.tap()]); } catch { /* reported below */ }
  check(`${name}: tapping the button opens the file picker`, !!chooser);
  if (!chooser) { await ctx.close(); continue; }
  check(`${name}: picker accepts images`, (await chooser.element().getAttribute("accept")) === "image/*");
  await chooser.setFiles({ name: "my-circuit.jpg", mimeType: "image/jpeg", buffer: photo });
  await p.waitForSelector(".recpanel", { timeout: 2000 }).catch(() => {});
  check(`${name}: progress is shown while it works`, /Reading the drawing/.test((await p.locator(".recpanel").textContent().catch(() => "")) || ""));
  await p.waitForSelector(".photonote", { timeout: 8000 }).catch(() => {});
  const note = ((await p.locator(".photonote").textContent().catch(() => "")) || "").replace(/\s+/g, " ");
  check(`${name}: result says the photo was received but not read`, /Photo received, but not read/.test(note) && /not your drawing/.test(note), note);
  check(`${name}: the user's own photo is shown in the notice`, await p.locator(".photonote img[alt='Your uploaded photo']").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0).catch(() => false));
  check(`${name}: subtitle labels the circuit as a mock result`, /Mock result: the built-in sample, not your photo/.test(await p.locator(".titleblock p").textContent() || ""));
  check(`${name}: the photo is not laid under a circuit it doesn't match`, (await p.locator(".schem image").count()) === 0);
  await p.locator(".photonote").scrollIntoViewIfNeeded();
  await p.screenshot({ path: join(out, `upload-${name.replace(/\W+/g, "-")}.png`) });
  await p.getByRole("button", { name: "Dismiss" }).click();
  check(`${name}: notice can be dismissed`, (await p.locator(".photonote").count()) === 0);
  // a second upload of the same file still fires (input value is reset)
  const [c2] = await Promise.all([p.waitForEvent("filechooser", { timeout: 3000 }).catch(() => null), name === "desktop" ? btn.click() : btn.tap()]);
  if (c2) { await c2.setFiles({ name: "my-circuit.jpg", mimeType: "image/jpeg", buffer: photo }); await p.waitForSelector(".photonote", { timeout: 8000 }).catch(() => {}); }
  check(`${name}: uploading the same photo again works`, !!c2 && (await p.locator(".photonote").count()) === 1);
  await ctx.close();
}
check("no page errors", errs.length === 0, errs.join(" | "));
await b.close();
const pass = results.filter((r) => r.ok).length;
writeFileSync(join(out, "e2e-upload-results.json"), JSON.stringify({ pass, total: results.length, results }, null, 2));
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
