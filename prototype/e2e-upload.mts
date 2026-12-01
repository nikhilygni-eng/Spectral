// E2E for the "Upload a photo" button (authored by Claude, after the owner reported it "not
// working"). In a preview with no recognizer, an upload must visibly do something honest: open
// the picker, show progress, then say the photo was received but NOT read, with the photo itself.
// Usage: bun build.mjs && npx tsx e2e-upload.mts
import { chromium, devices, type Page, type BrowserContext } from "playwright";
import { createServer, type Server } from "node:http";
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os";
import { makeServer } from "../recognition/server/server.ts";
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
// ===================== V7 release blocker: real activation, file handling, embedded viewers =====================
const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#ffffff" } }).png().toBuffer();
const tall = await sharp({ create: { width: 400, height: 900, channels: 3, background: "#ddeeff" } }).jpeg().toBuffer();
const wide = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#ffeedd" } }).jpeg().toBuffer();
async function ctxOpen(opts: Parameters<typeof b.newContext>[0], url: string, init?: string): Promise<{ ctx: BrowserContext; p: Page }> {
  const ctx = await b.newContext(opts); if (init) await ctx.addInitScript({ content: init });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message)); await p.goto(url); await p.waitForTimeout(600); return { ctx, p };
}
const upBtn = (p: Page) => p.getByRole("button", { name: "Upload a photo" });
// Wait for the first chooser, then listen briefly for duplicate events from the same action.
async function captureChooser(p: Page, activate: () => Promise<void>) {
  let count = 0;
  const record = () => { count++; };
  p.on("filechooser", record);
  try {
    const [chooser] = await Promise.all([
      p.waitForEvent("filechooser", { timeout: 5000 }).catch(() => null),
      activate(),
    ]);
    if (chooser) await p.waitForTimeout(800);
    return { chooser, count };
  } finally {
    p.off("filechooser", record);
  }
}

// G. activation: mouse, Android touch, keyboard; exactly one picker; target size
{
  const viewport = { width: 1366, height: 900 };
  const actions: Array<{ name: string; activate: (p: Page) => Promise<void> }> = [
    { name: "mouse click opens exactly one native file chooser", activate: p => upBtn(p).click() },
    { name: "keyboard Enter opens exactly one file chooser", activate: p => upBtn(p).press("Enter") },
    { name: "keyboard Space opens exactly one file chooser", activate: p => upBtn(p).press("Space") },
  ];
  // Each context owns one intercepted picker. Closing it before the next action
  // avoids carrying an unresolved picker across a reload.
  for (const [index, { name, activate }] of actions.entries()) {
    const { ctx, p } = await ctxOpen({ viewport }, URL);
    try {
      if (index === 0) check("upload control is a real button (role, name, focusable)", (await upBtn(p).count()) === 1 && (await upBtn(p).evaluate(e => e.tagName)) === "BUTTON");
      const { count } = await captureChooser(p, () => activate(p));
      check(name, count === 1, `${count} chooser(s)`);
    } finally {
      await ctx.close();
    }
  }

  let { ctx, p } = await ctxOpen({ ...devices["Pixel 7"] }, URL);
  const { chooser, count } = await captureChooser(p, () => upBtn(p).tap());
  check("Android (Pixel 7 profile): a touch tap opens exactly one file chooser", count === 1);
  await chooser?.setFiles({ name: "board.png", mimeType: "image/png", buffer: png });
  if (chooser) await p.waitForSelector(".photonote img", { timeout: 8000 }).catch(() => {});
  check("Android: a PNG from the picker is received and shown", !!chooser && await p.locator(".photonote img").evaluate((i: HTMLImageElement) => i.naturalWidth > 0, undefined, { timeout: 1000 }).catch(() => false));
  await ctx.close();
  for (const w of [320, 390]) {
    ({ ctx, p } = await ctxOpen({ viewport: { width: w, height: 800 }, hasTouch: true, isMobile: true }, URL));
    const bb = await upBtn(p).boundingBox();
    check(`${w}px: upload button is ≥ 44 × 44 px and inside the screen`, !!bb && bb.height >= 44 && bb.width >= 44 && bb.x >= 0 && bb.x + bb.width <= w, JSON.stringify(bb));
    await ctx.close();
  }
}

// H. file handling robustness
{
  let { ctx, p } = await ctxOpen({ viewport: { width: 1366, height: 900 } }, URL);
  // cancel: the picker closes with no file → nothing changes, no warning, button usable
  const [ch] = await Promise.all([p.waitForEvent("filechooser"), upBtn(p).click()]);
  await ch.element().dispatchEvent("cancel"); await p.waitForTimeout(2600);
  check("cancelling the picker changes nothing and shows no warning", (await p.locator(".pickerissue").count()) === 0 && (await p.locator(".recpanel").count()) === 0 && await upBtn(p).isEnabled());
  // unsupported file
  await p.setInputFiles("#photo", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
  await p.waitForTimeout(3500);
  const st = await p.evaluate(() => ({ running: !!document.querySelector(".recpanel:not(.err)"), err: document.querySelector(".recpanel.err h2")?.textContent ?? "" }));
  check("unsupported file: clear error, never stuck 'running'", !st.running && /Can't use this file|No circuit|failed|malformed/i.test(st.err), JSON.stringify(st));
  await p.getByRole("button", { name: "Keep current circuit" }).click().catch(() => {});
  // malformed JPEG
  await p.setInputFiles("#photo", { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00, 1, 2, 3, 4]) });
  await p.waitForTimeout(3500);
  check("malformed JPEG: finishes (error or mock result), never stuck, button usable", (await p.locator(".recpanel:not(.err)").count()) === 0 && await upBtn(p).isEnabled());
  await ctx.close();
  // no createImageBitmap (older WebViews): FileReader fallback still shows the photo
  ({ ctx, p } = await ctxOpen({ viewport: { width: 1366, height: 900 } }, URL, "delete window.createImageBitmap;"));
  await p.setInputFiles("#photo", { name: "a.png", mimeType: "image/png", buffer: png }); await p.waitForSelector(".photonote img", { timeout: 8000 }).catch(() => {});
  check("without createImageBitmap the photo is still shown (FileReader fallback)", await p.locator(".photonote img").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0).catch(() => false));
  await ctx.close();
  // arrayBuffer() fails (file revoked, cloud file not downloaded …)
  ({ ctx, p } = await ctxOpen({ viewport: { width: 1366, height: 900 } }, URL, "File.prototype.arrayBuffer = function () { return Promise.reject(new Error('NotReadableError')); };"));
  await p.setInputFiles("#photo", { name: "a.jpg", mimeType: "image/jpeg", buffer: wide }); await p.waitForTimeout(800);
  check("unreadable file: explained error, running state cleared", /Couldn't read that file from your device/.test(await p.locator(".recpanel.err").textContent().catch(() => "") ?? "") && await upBtn(p).isEnabled());
  await ctx.close();
  // stale decode race: the first photo decodes slowly; the second must win
  ({ ctx, p } = await ctxOpen({ viewport: { width: 1366, height: 900 } }, URL, "const o = window.createImageBitmap; let n = 0; window.createImageBitmap = (...a) => { const first = n++ === 0; return o(...a).then((b) => new Promise((r) => setTimeout(() => r(b), first ? 1500 : 0))); };"));
  await p.setInputFiles("#photo", { name: "first.jpg", mimeType: "image/jpeg", buffer: wide });
  await p.waitForTimeout(150);
  await p.setInputFiles("#photo", { name: "second.jpg", mimeType: "image/jpeg", buffer: tall });
  await p.waitForTimeout(4500);
  const dims = await p.locator(".photonote img").evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]).catch(() => [0, 0]);
  check("a slow decode of an older photo never replaces the newer one", dims[0] === 400 && dims[1] === 900, dims.join("x"));
  await ctx.close();
}

// H2. ChatGPT review on PR #2: request guard on failures, stale decode on reset, bitmaps released
{
  // an older upload that fails late must never overwrite a newer upload's result
  let { ctx, p } = await ctxOpen({ viewport: { width: 1366, height: 900 } }, URL, "const o = File.prototype.arrayBuffer; File.prototype.arrayBuffer = function () { return this.name === 'slow-bad.jpg' ? new Promise((_, rej) => setTimeout(() => rej(new Error('late failure')), 1200)) : o.call(this); };");
  await p.setInputFiles("#photo", { name: "slow-bad.jpg", mimeType: "image/jpeg", buffer: wide }); await p.waitForTimeout(100);
  await p.setInputFiles("#photo", { name: "good.jpg", mimeType: "image/jpeg", buffer: tall });
  await p.waitForTimeout(4000);
  check("an older upload failing late never overwrites the newer upload", (await p.locator(".recpanel.err").count()) === 0 && (await p.locator(".photonote").count()) === 1, await p.locator(".recpanel").textContent().catch(() => "none") ?? "");
  await ctx.close();
  // a slow decode must not bring a photo back after the user loads a sample
  ({ ctx, p } = await ctxOpen({ viewport: { width: 1366, height: 900 } }, URL, "const o = window.createImageBitmap; window.__closed = 0; window.createImageBitmap = (...a) => o(...a).then((b) => { const c = b.close.bind(b); b.close = () => { window.__closed++; c(); }; return new Promise((r) => setTimeout(() => r(b), window.__slow ? 1500 : 0)); });"));
  await p.setInputFiles("#photo", { name: "a.jpg", mimeType: "image/jpeg", buffer: wide }); await p.waitForSelector(".photonote img", { timeout: 8000 }).catch(() => {});
  check("decoded photo bitmaps are released after use", (await p.evaluate(() => (window as unknown as { __closed: number }).__closed)) >= 1);
  await p.evaluate(() => { (window as unknown as { __slow: boolean }).__slow = true; });
  await p.setInputFiles("#photo", { name: "b.jpg", mimeType: "image/jpeg", buffer: tall }); await p.waitForTimeout(150);
  await p.selectOption("#sample", "bridge"); await p.waitForTimeout(3500);
  check("loading a sample cancels a pending photo decode (no photo reappears)", (await p.locator(".photonote").count()) === 0 && /sample sketch/.test(await p.locator(".titleblk").textContent() ?? ""), await p.locator(".titleblk").textContent() ?? "");
  await ctx.close();
}

// I. embedded viewers: (1) a sandboxed iframe like an artifact viewer; (2) a host that ignores file inputs
{
  const dir = mkdtempSync(join(tmpdir(), "spectral-embed-"));
  const wrap = join(dir, "viewer.html");
  writeFileSync(wrap, `<!doctype html><title>viewer</title><style>html,body,iframe{margin:0;border:0;width:100%;height:100%}</style><iframe sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms" src="${URL}"></iframe>`);
  let { ctx, p } = await ctxOpen({ ...devices["Pixel 7"] }, pathToFileURL(wrap).href);
  const fr = p.frameLocator("iframe");
  await p.waitForTimeout(800);
  let n = 0; p.on("filechooser", () => n++);
  await fr.getByRole("button", { name: "Upload a photo" }).tap(); await p.waitForTimeout(1200);
  check("inside a sandboxed iframe (artifact-viewer-like), a tap still opens the chooser", n === 1, String(n));
  const hint = fr.locator(".uploadhint a");
  check("embedded: an 'Open in your browser' way out is offered next to Upload", (await hint.count()) === 1 && /^https:\/\/claude\.ai\/artifact\//.test((await hint.getAttribute("href")) ?? "") && (await hint.getAttribute("target")) === "_blank");
  await ctx.close();
  // host that silently ignores file inputs (what an Android WebView without a file-chooser handler does)
  const ignore = "HTMLInputElement.prototype.click = function () { if (this.type !== 'file') return HTMLElement.prototype.click.call(this); };";
  ({ ctx, p } = await ctxOpen({ ...devices["Pixel 7"] }, pathToFileURL(wrap).href, ignore));
  const f2 = p.frameLocator("iframe"); await p.waitForTimeout(800);
  await f2.getByRole("button", { name: "Upload a photo" }).tap();
  await f2.locator(".pickerissue").waitFor({ timeout: 4000 }).catch(() => {});
  const issue = (await f2.locator(".pickerissue").textContent().catch(() => "")) ?? "";
  check("blocked picker is detected and explained (no more silent nothing)", /No file picker opened/.test(issue) && /may not allow choosing files here/.test(issue), issue.slice(0, 120));
  check("blocked picker: honest about the claude.ai fallback (may need sign-in; copy into Chrome)", /may need to sign in to Claude/.test(issue + ((await f2.locator(".pickerissue").textContent().catch(() => "")) ?? "")) && /copy the link into Chrome/.test((await f2.locator(".pickerissue").textContent()) ?? ""));
  check("blocked picker: offers Open in your browser, the sample, and manual entry", (await f2.getByRole("link", { name: "Open in your browser", exact: true }).count()) === 1 && (await f2.getByRole("button", { name: "Use the sample circuit" }).count()) === 1 && (await f2.getByRole("button", { name: "Enter parts by hand" }).count()) === 1);
  await p.screenshot({ path: join(out, "upload-blocked-picker-android.png"), fullPage: false });
  await f2.getByRole("button", { name: "Enter parts by hand" }).tap(); await p.waitForTimeout(300);
  check("blocked picker: 'Enter parts by hand' opens the parts list", (await f2.getByRole("tab", { name: "Parts list" }).getAttribute("aria-selected")) === "true");
  await ctx.close();
  // top level, not embedded: no "open in browser" hint; a normal pick never shows the warning
  ({ ctx, p } = await ctxOpen({ viewport: { width: 1366, height: 900 } }, URL));
  check("top level: no 'open in browser' hint (already standalone)", (await p.locator(".uploadhint a").count()) === 0);
  const [c3] = await Promise.all([p.waitForEvent("filechooser"), upBtn(p).click()]); await c3.setFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: wide });
  await p.waitForTimeout(2600);
  check("a picker that delivers a file never shows the warning", (await p.locator(".pickerissue").count()) === 0);
  check("static preview: the hint says photos are shown, not read", /No recognizer here: your photo is shown, not read/.test(await p.locator("#uploadhint").textContent() ?? ""));
  await ctx.close();
}

// J. server mode: Live is chosen automatically when the server has recognition; locked → unlock shown
{
  const WIRE = { parts: [{ id: "V1", kind: "V", terminals: ["V1.1", "V1.2"], bbox: [140, 300, 120, 240], confidence: 0.95, value_text: "5V", value_confidence: 0.92, polarity_confidence: 0.95, alternatives: [] }, { id: "R1", kind: "R", terminals: ["R1.1", "R1.2"], bbox: [520, 170, 300, 110], confidence: 0.94, value_text: "1k", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] }, { id: "R2", kind: "R", terminals: ["R2.1", "R2.2"], bbox: [1180, 330, 110, 260], confidence: 0.94, value_text: "2k", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] }], nets: [{ id: "a", terminals: ["V1.1", "R1.1"], confidence: 0.95 }, { id: "b", terminals: ["R1.2", "R2.1"], confidence: 0.9 }, { id: "g", terminals: ["V1.2", "R2.2"], confidence: 0.93 }], junctions: [], ground_net: "g", ground_confidence: 0.9, image_quality_notes: "" };
  const up: Server = createServer((req, res) => { req.resume(); req.on("end", () => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name: "report_circuit", input: WIRE }] })); }); });
  await new Promise<void>((r) => up.listen(0, "127.0.0.1", r));
  const servers: Server[] = [];
  const srv = async (cfg = {}) => { const s2 = makeServer({ apiKey: "sk-fake-not-a-key", baseUrl: `http://127.0.0.1:${(up.address() as { port: number }).port}`, staticFile: join(here, "dist/index.html"), log: () => {}, ngspiceBin: null, ...cfg }); servers.push(s2); await new Promise<void>((r) => s2.listen(0, "127.0.0.1", r)); return `http://127.0.0.1:${(s2.address() as { port: number }).port}/#/workspace`; };
  let { ctx, p } = await ctxOpen({ ...devices["Pixel 7"] }, await srv());
  await p.waitForTimeout(600);
  check("server with recognition: Live is selected automatically", (await p.locator("#provider").inputValue()) === "live" && /read by the Spectral server/.test(await p.locator("#uploadhint").textContent() ?? ""));
  const big = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#f4f1ea" } }).jpeg().toBuffer(); // the fake reading's boxes need a 1600×900 photo
  const [c4] = await Promise.all([p.waitForEvent("filechooser"), upBtn(p).tap()]); await c4.setFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: big });
  await p.waitForFunction(() => /Your circuit/.test(document.querySelector(".app h1")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  check("server mode: the photo is read live (fake vision API), not replaced by a mock", /Your circuit/.test(await p.locator(".app h1").textContent() ?? "") && (await p.locator(".photonote").count()) === 0);
  await ctx.close();
  ({ ctx, p } = await ctxOpen({ ...devices["Pixel 7"] }, await srv({ auth: { passcode: "correct-horse-9", secret: "s".repeat(32) } })));
  await p.waitForTimeout(600);
  check("locked server: Live selected and the passcode form is shown", (await p.locator("#provider").inputValue()) === "live" && (await p.getByLabel("Access passcode").count()) >= 1);
  await ctx.close();
  ({ ctx, p } = await ctxOpen({ viewport: { width: 1366, height: 900 } }, await srv()));
  await p.selectOption("#provider", "crossing"); await p.waitForTimeout(800);
  check("a provider the user picks is never overridden", (await p.locator("#provider").inputValue()) === "crossing");
  await ctx.close();
  servers.forEach((x) => { x.closeAllConnections(); x.close(); }); up.close();
}

check("no page errors", errs.length === 0, errs.join(" | "));
await b.close();
const pass = results.filter((r) => r.ok).length;
writeFileSync(join(out, "e2e-upload-results.json"), JSON.stringify({ pass, total: results.length, results }, null, 2));
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
