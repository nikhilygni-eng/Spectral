// E2E v5 (authored by Claude): native ngspice cross-check and passcode unlock, in a real browser
// against the real Spectral server. Vision API is a LOCAL FAKE (no key, no spend); images are synthetic.
// This proves plumbing and UI states, not recognition accuracy.
// Usage: bun build.mjs && NGSPICE_BIN=/path/to/ngspice npx tsx e2e-v5.mts [outdir]
import { chromium, type Page } from "playwright";
import { createServer, type Server } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url"; import { dirname, join } from "node:path"; import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { makeServer, type ServerConfig } from "../recognition/server/server.ts";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || join(here, "shots-v5"); mkdirSync(out, { recursive: true });
const BIN = process.env.NGSPICE_BIN || "ngspice";
const results: Array<{ name: string; ok: boolean; detail: string }> = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`); };

const WIRE = {
  parts: [
    { id: "V1", kind: "V", terminals: ["V1.1", "V1.2"], bbox: [140, 300, 120, 240], confidence: 0.95, value_text: "5V", value_confidence: 0.92, polarity_confidence: 0.95, alternatives: [] },
    { id: "R1", kind: "R", terminals: ["R1.1", "R1.2"], bbox: [520, 170, 300, 110], confidence: 0.94, value_text: "1k", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] },
    { id: "R2", kind: "R", terminals: ["R2.1", "R2.2"], bbox: [1180, 330, 110, 260], confidence: 0.94, value_text: "2k", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] },
  ],
  nets: [{ id: "a", terminals: ["V1.1", "R1.1"], confidence: 0.95 }, { id: "b", terminals: ["R1.2", "R2.1"], confidence: 0.9 }, { id: "g", terminals: ["V1.2", "R2.2"], confidence: 0.93 }],
  junctions: [], ground_net: "g", ground_confidence: 0.9, image_quality_notes: "",
};
let upstreamCalls = 0;
const upstream: Server = createServer((req, res) => {
  req.resume(); req.on("end", () => { upstreamCalls++; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name: "report_circuit", input: WIRE }] })); });
});
await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
const upstreamUrl = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
const servers: Server[] = [];
async function server(cfg: Partial<ServerConfig> = {}) {
  const s = makeServer({ apiKey: "sk-fake-not-a-key", baseUrl: upstreamUrl, staticFile: join(here, "dist/index.html"), log: () => {}, rate: { capacity: 50, refillPerSec: 10 }, ngspiceBin: BIN, ...cfg });
  servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}/`;
}
const JPEG = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#f3f0e9"/><path d="M200 230 H1240 V700 H200 Z" fill="none" stroke="#222" stroke-width="7"/></svg>`)).jpeg().toBuffer();

const b = await chromium.launch();
async function open(url: string, w = 1366, h = 900, reduced = false): Promise<Page> {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: reduced ? "reduce" : "no-preference" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_TUNNEL|net::ERR|status of (4|5)\d\d/.test(m.text())) errs.push(m.text()); });
  await p.goto(url + "#/workspace"); /* V6: bare URL is now the landing page */ await p.waitForTimeout(900); return p;
}
const txt = async (p: Page, sel: string) => (await p.locator(sel).first().innerText()).replace(/\s+/g, " ").trim();
const crossBtn = (p: Page) => p.getByRole("button", { name: /Cross-check with ngspice|Run again/ });

// A. cross-check on both samples (transient RC, DC bridge)
{
  const p = await open(await server());
  await crossBtn(p).waitFor({ timeout: 5000 }).catch(() => {});
  check("engine card offers a native cross-check, naming the version", /Cross-check with ngspice \d+/.test(await txt(p, ".engine")), await txt(p, ".engine"));
  await crossBtn(p).click();
  await p.waitForSelector(".stamp", { timeout: 15000 });
  const rc = await txt(p, ".stamp");
  check("RC transient: preview and ngspice agree", /Engines agree/.test(rc), rc);
  check("title block shows ngspice ✓ after agreement", /ngspice ✓/.test(await txt(p, ".titleblk")));
  check("grading note says the reference was cross-checked", /cross-checked against native ngspice/.test(await txt(p, ".check")));
  await p.screenshot({ path: join(out, "v5-desktop-crosscheck.png"), fullPage: true });
  // editing the circuit invalidates the stamp
  await p.getByRole("tab", { name: "Parts list" }).click();
  const firstVal = p.getByLabel(/R1 value in/);
  if (await firstVal.count()) { await firstVal.fill("2.2k"); await firstVal.press("Enter"); await p.waitForTimeout(300); }
  check("an edit clears the earlier cross-check", (await firstVal.count()) === 1 && (await p.locator(".stamp").count()) === 0 && !/ngspice ✓/.test(await txt(p, ".titleblk")), String(await firstVal.count()));
  await p.selectOption("#sample", "bridge"); await p.waitForTimeout(400);
  await crossBtn(p).click(); await p.waitForSelector(".stamp", { timeout: 15000 });
  check("bridge DC op: preview and ngspice agree", /Engines agree/.test(await txt(p, ".stamp")), await txt(p, ".stamp"));
  await p.close();
}
// B. server without ngspice
{
  const p = await open(await server({ ngspiceBin: "/nonexistent/ngspice" }));
  await p.waitForTimeout(600);
  check("no native engine: says so, offers no button", /has no native ngspice/.test(await txt(p, ".engine")) && (await crossBtn(p).count()) === 0, await txt(p, ".engine"));
  await p.close();
}
// C. passcode-protected live recognition
{
  const url = await server({ auth: { passcode: "correct-horse-9", secret: "test-secret-32-bytes-long-xxxxxxx" } });
  const p = await open(url);
  await p.selectOption("#provider", "live");
  await p.waitForSelector(".lstat.locked", { timeout: 5000 }).catch(() => {});
  check("locked server: status asks for passcode", /needs the access passcode/.test(await txt(p, ".privacy")), await txt(p, ".privacy"));
  check("unlock form shown with a labelled password field", (await p.getByLabel("Access passcode").count()) === 1);
  await p.screenshot({ path: join(out, "v5-unlock.png") });
  // upload before unlocking: refused by the server, no upstream spend
  await p.setInputFiles("#photo", { name: "photo.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await p.waitForSelector(".recpanel.err", { timeout: 10000 });
  check("upload while locked fails with the passcode message and costs nothing", /passcode/i.test(await txt(p, ".recpanel.err")) && upstreamCalls === 0, `${await txt(p, ".recpanel.err")} upstream=${upstreamCalls}`);
  await p.getByRole("button", { name: "Keep current circuit" }).click();
  await p.getByLabel("Access passcode").fill("wrong-passcode");
  await p.getByRole("button", { name: "Unlock" }).click();
  await p.waitForSelector(".unlock .err", { timeout: 5000 });
  check("wrong passcode rejected with a message", /isn't right/.test(await txt(p, ".unlock .err")));
  await p.getByLabel("Access passcode").fill("correct-horse-9");
  await p.getByRole("button", { name: "Unlock" }).click();
  await p.waitForSelector(".lstat.ready", { timeout: 5000 }).catch(() => {});
  check("correct passcode unlocks (server ready, form gone)", /Server ready/.test(await txt(p, ".privacy")) && (await p.locator(".unlock").count()) === 0, await txt(p, ".privacy"));
  const cookies = await p.context().cookies();
  const sc = cookies.find((c) => c.name === "spectral_session");
  check("session cookie is HttpOnly + SameSite=Strict, path /api", !!sc && sc.httpOnly && sc.sameSite === "Strict" && sc.path === "/api", JSON.stringify(sc && { httpOnly: sc.httpOnly, sameSite: sc.sameSite, path: sc.path }));
  check("page JS cannot read the session token", !(await p.evaluate(() => document.cookie)).includes("spectral_session"));
  await p.setInputFiles("#photo", { name: "photo.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await p.waitForFunction(() => /Your circuit/.test(document.querySelector("h1")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  check("after unlocking, live recognition runs (fake vision API)", /Your circuit/.test(await txt(p, "h1")) && upstreamCalls === 1, `h1=${await txt(p, "h1")} upstream=${upstreamCalls}`);
  await crossBtn(p).click(); await p.waitForSelector(".stamp", { timeout: 15000 });
  check("live reading cross-checks with ngspice too", /Engines agree/.test(await txt(p, ".stamp")), await txt(p, ".stamp"));
  await p.close();
}
// D. static / file:// preview
{
  const p = await open(pathToFileURL(join(here, "dist/index.html")).href);
  check("file:// preview: explains the cross-check needs the server", /needs the Spectral server/.test(await txt(p, ".engine")), await txt(p, ".engine"));
  await p.close();
}
// E. mobile + reduced motion
{
  const url = await server();
  for (const w of [320, 390]) {
    const p = await open(url, w, 844);
    await crossBtn(p).click(); await p.waitForSelector(".stamp", { timeout: 15000 });
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    check(`mobile ${w}px: no horizontal scroll after cross-check`, sw <= w, `scrollWidth=${sw}`);
    const bh = await crossBtn(p).evaluate((e) => e.getBoundingClientRect().height);
    check(`mobile ${w}px: cross-check button ≥ 44px tall`, bh >= 44, `${bh}px`);
    await p.locator(".engine").scrollIntoViewIfNeeded();
    await p.screenshot({ path: join(out, `v5-mobile-${w}.png`), fullPage: true });
    await p.close();
  }
  const p = await open(url, 1366, 900, true);
  await crossBtn(p).click(); await p.waitForSelector(".stamp", { timeout: 15000 });
  const anim = await p.locator(".stamp").evaluate((e) => getComputedStyle(e).animationName);
  check("reduced motion: verdict stamp does not animate", anim === "none", anim);
  await p.close();
}

check("no page errors", errs.length === 0, errs.join(" | "));
await b.close(); upstream.close(); servers.forEach((s) => s.close());
const pass = results.filter((r) => r.ok).length;
writeFileSync(join(out, "e2e-v5-results.json"), JSON.stringify({ pass, total: results.length, results }, null, 2));
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
