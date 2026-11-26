// E2E v4 (authored by Claude): the LIVE recognition path in a real browser against the real
// Spectral recognition server and a LOCAL FAKE of the vision API. Images are synthetic renders.
// This proves the plumbing, not recognition accuracy. Usage: bun build.mjs && npx tsx e2e-v4.mts [outdir]
import { chromium, type Page } from "playwright";
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url"; import { dirname, join } from "node:path"; import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { makeServer, type ServerConfig } from "../recognition/server/server.ts";

// V6: with ngspice on the server, Check cross-checks first; wait until grading has finished
const graded = (p: Page) => p.waitForFunction(() => !!document.querySelector(".check .verdict") && !/Cross-checking/.test(document.querySelector(".check button.primary")?.textContent || ""), null, { timeout: 30000 }).catch(() => {});


const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || join(here, "shots"); mkdirSync(out, { recursive: true });
const results: Array<{ name: string; ok: boolean; detail: string }> = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`); };

const WIRE = {
  parts: [
    { id: "V1", kind: "V", terminals: ["V1.1", "V1.2"], bbox: [140, 300, 120, 240], confidence: 0.95, value_text: "5V", value_confidence: 0.92, polarity_confidence: 0.95, alternatives: [] },
    { id: "R1", kind: "R", terminals: ["R1.1", "R1.2"], bbox: [520, 170, 300, 110], confidence: 0.94, value_text: "1k", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] },
    { id: "R2", kind: "R", terminals: ["R2.1", "R2.2"], bbox: [1180, 330, 110, 260], confidence: 0.9, value_text: "4.7", value_confidence: 0.5, polarity_confidence: 1, alternatives: [{ kind: "R", value_text: "4.7k", confidence: 0.45 }, { kind: "R", value_text: "47k", confidence: 0.2 }] },
  ],
  nets: [{ id: "a", terminals: ["V1.1", "R1.1"], confidence: 0.95 }, { id: "b", terminals: ["R1.2", "R2.1"], confidence: 0.9 }, { id: "g", terminals: ["V1.2", "R2.2"], confidence: 0.93 }],
  junctions: [], ground_net: "g", ground_confidence: 0.9, image_quality_notes: "",
};
const api = (input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name: "report_circuit", input }] });
let behave: { status?: number; delayMs?: number; perCall?: (n: number) => unknown } = {};
let calls = 0;
const upstream: Server = createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c));
  req.on("end", () => { const n = ++calls; setTimeout(() => { if (res.destroyed) return; res.writeHead(behave.status ?? 200, { "content-type": "application/json" }); res.end(JSON.stringify(behave.status && behave.status !== 200 ? { error: { message: "bad key sk-live-SECRET" } } : behave.perCall ? behave.perCall(n) : api(WIRE))); }, behave.delayMs ?? 300); });
});
await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
const upstreamUrl = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
const servers: Server[] = [];
async function server(cfg: Partial<ServerConfig> = {}) {
  const s = makeServer({ apiKey: "sk-live-SECRET", baseUrl: upstreamUrl, staticFile: join(here, "dist/index.html"), log: () => {}, rate: { capacity: 50, refillPerSec: 10 }, ...cfg });
  servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}/`;
}

const SVG = (stroke: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#f3f0e9"/><g fill="none" stroke="${stroke}" stroke-width="7"><path d="M200 230 H1240 V700 H200 Z"/><path d="M560 230 l25 -40 l50 80 l50 -80 l50 80 l25 -40"/><circle cx="200" cy="420" r="70"/></g><text x="120" y="560" font-size="56" fill="${stroke}">5V</text></svg>`;
const JPEG = await sharp(Buffer.from(SVG("#222"))).jpeg().toBuffer();
const BLURRY = await sharp(Buffer.from(SVG("#222"))).blur(9).jpeg().toBuffer();

const b = await chromium.launch();
async function open(url: string, w = 1366, h = 900) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_TUNNEL|net::ERR|status of (4|5)\d\d/.test(m.text())) errs.push(m.text()); });
  await p.goto(url + "#/workspace"); /* V6: bare URL is now the landing page */ await p.waitForTimeout(900); return p;
}
const txt = async (p: any, sel: string) => (await p.locator(sel).first().innerText()).replace(/\s+/g, " ").trim();
const upload = async (p: any, prov: string, buf = JPEG) => { await p.selectOption("#provider", prov); await p.setInputFiles("#photo", { name: "photo.jpg", mimeType: "image/jpeg", buffer: buf }); };

// A. live happy path
{
  const p = await open(await server());
  await p.selectOption("#provider", "live");
  check("privacy notice shown for live provider", /sent to the Spectral server and to the vision provider \(Anthropic\)/.test(await txt(p, ".privacy")));
  await p.waitForSelector(".lstat.ready", { timeout: 5000 }).catch(() => {});
  check("live status: server health check says ready", /Server ready/.test(await txt(p, ".privacy")), await txt(p, ".privacy"));
  await upload(p, "live");
  await p.waitForSelector(".recpanel[aria-busy=true]", { timeout: 3000 });
  await p.waitForSelector(".recpanel", { state: "detached", timeout: 15000 });
  check("live: title block says live reading of your photo", /your photo.*live \(check it\)/.test(await txt(p, ".titleblk")), await txt(p, ".titleblk"));
  check("live: 3 detection boxes drawn on the photo", (await p.locator(".det").count()) === 3);
  check("live: header and notice describe the live reading (not the sample)", /Your circuit/.test(await txt(p, "h1")) && /live vision provider/.test(await txt(p, ".notice")));
  check("live: default question node is not pinned by the source", (await p.$eval("#livenode", (s: any) => s.value)) === "b");
  check("live: flagged R2 box marked", (await p.locator(".det.flag").count()) === 1);
  await p.screenshot({ path: join(out, "v4-live-result.png") });
  await p.fill("#ans", "4.12"); await p.click(".check button.primary"); await graded(p);
  check("live: verdict withheld until R2 is confirmed", /Not judging yet.*R2/.test(await txt(p, ".check")), await txt(p, ".check"));
  await p.click(".inspector .fixchip:has-text('4.7k')");
  await p.click(".check button.primary"); await graded(p);
  check("live: graded after one tap (4.7k): 5·4.7/5.7 = 4.12 V", /Matches the preview simulation \(4\.12 V\)/.test(await txt(p, ".check")), await txt(p, ".check"));
  check("live: page never contains the API key", !(await p.content()).includes("SECRET"));
  await p.close();
}
// B. consensus disagreement -> doubts gate
{
  const alt = structuredClone(WIRE); alt.nets = [{ id: "a", terminals: ["V1.1", "R1.1", "R2.1"], confidence: 0.9 }, { id: "b", terminals: ["R1.2"], confidence: 0.9 }, { id: "g", terminals: ["V1.2", "R2.2"], confidence: 0.9 }];
  behave = { perCall: (n) => api(n % 2 ? WIRE : alt) };
  const p = await open(await server({ reads: 2 }));
  await upload(p, "live");
  await p.waitForSelector(".recpanel", { state: "detached", timeout: 15000 });
  check("consensus: wiring disagreement shown as a doubt", /disagree about how the wires connect/.test(await txt(p, ".card.ask")), await txt(p, ".card.ask"));
  await p.click(".inspector .fixchip:has-text('4.7k')").catch(() => {});
  await p.selectOption("#livenode", "b"); await p.fill("#ans", "4.12"); await p.click(".check button.primary"); await graded(p);
  check("consensus: verdict withheld until doubts acknowledged", /Not judging yet.*Recognition wasn't sure/.test(await txt(p, ".check")), await txt(p, ".check"));
  await p.click(".doubts button.ack"); await p.click(".check button.primary");
  check("consensus: acknowledging doubts alone is not enough while a separate wiring warning stands", /Not judging yet.*warning/.test(await txt(p, ".check")), await txt(p, ".check"));
  if (await p.locator("button.ack:has-text(\"I've checked\")").count()) await p.locator("button.ack").last().click();
  await p.click(".check button.primary"); await graded(p);
  check("consensus: after acknowledging both, grading proceeds", /preview simulation/.test(await txt(p, ".check")), await txt(p, ".check"));
  await p.screenshot({ path: join(out, "v4-consensus-doubts.png") });
  await p.close(); behave = {};
}
// C. quality warnings reach the user
{
  const p = await open(await server());
  await upload(p, "live", BLURRY);
  await p.waitForSelector(".recpanel", { state: "detached", timeout: 15000 });
  check("blurry photo: quality warning shown", /blurry/.test(await txt(p, ".card.ask")), await txt(p, ".card.ask"));
  await p.close();
}
// D. stale response must not overwrite a newer upload
{
  behave = { delayMs: 2500 };
  const p = await open(await server());
  await upload(p, "live");
  await p.waitForSelector(".recpanel[aria-busy=true]");
  await p.waitForTimeout(300);
  await upload(p, "fixture");
  await p.waitForSelector(".recpanel", { state: "detached", timeout: 8000 });
  await p.waitForTimeout(3000); // let the slow live response arrive (or be aborted)
  check("stale live response did not overwrite the newer mock result", /mock provider.*mock data/.test(await txt(p, ".titleblk")) && (await p.locator(".det").count()) === 0, await txt(p, ".titleblk"));
  await p.close(); behave = {};
}
// E. server errors are readable and leak nothing
{
  const p = await open(await server({ apiKey: undefined }));
  await p.selectOption("#provider", "live");
  await p.waitForSelector(".lstat.not-configured", { timeout: 5000 }).catch(() => {});
  check("live status: unconfigured server is announced before upload", /no vision key configured/.test(await txt(p, ".privacy")));
  await upload(p, "live");
  await p.waitForSelector(".recpanel.err", { timeout: 8000 });
  check("not configured: clear error, circuit unchanged", /isn't configured/.test(await txt(p, ".recpanel.err")) && /Nothing was changed/.test(await txt(p, ".recpanel.err")));
  await p.close();
  behave = { status: 401 };
  const q = await open(await server());
  await upload(q, "live");
  await q.waitForSelector(".recpanel.err", { timeout: 8000 });
  const t = await txt(q, ".recpanel.err");
  check("upstream 401: generic message, no key, no upstream text", /not configured correctly/.test(t) && !/SECRET|bad key/.test(t), t);
  await q.close(); behave = {};
  const r = await open(await server({ rate: { capacity: 1, refillPerSec: 1 / 60 } }));
  await upload(r, "live"); await r.waitForSelector(".recpanel", { state: "detached", timeout: 15000 });
  await upload(r, "live"); await r.waitForSelector(".recpanel.err", { timeout: 8000 });
  check("rate limited: tells the user to wait", /Too many photos/.test(await txt(r, ".recpanel.err")), await txt(r, ".recpanel.err"));
  await r.close();
}
// F. the published preview (file://) has no server: live fails honestly, samples still work
{
  const p = await open("file://" + join(here, "dist/index.html"));
  await p.selectOption("#provider", "live");
  check("preview: says there is no server before upload", /No recognition server here/.test(await txt(p, ".privacy")));
  await upload(p, "live");
  await p.waitForSelector(".recpanel.err", { timeout: 8000 });
  check("preview without server: live fails with a clear message", /can't be reached|Recognition service failed/.test(await txt(p, ".recpanel.err")), await txt(p, ".recpanel.err"));
  await p.click(".recpanel.err button:has-text('Keep current circuit')");
  await p.click(".check button.primary"); await graded(p);
  check("preview without server: sample flow still works", /Not judging yet|preview/.test(await txt(p, ".check")));
  await p.close();
}
// G. phone layout in live mode
{
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await p.goto((await server()) + "#/workspace"); /* V6: bare URL is now the landing page */ await p.waitForTimeout(800);
  await upload(p, "live"); await p.waitForSelector(".recpanel", { state: "detached", timeout: 15000 });
  check("phone live: no horizontal scroll", (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await p.screenshot({ path: join(out, "v4-phone-live.png"), fullPage: true });
  await p.close();
}
check("no page errors", errs.length === 0, errs.join(" | "));
await b.close(); for (const s of servers) { s.closeAllConnections(); s.close(); } upstream.closeAllConnections(); upstream.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
writeFileSync(join(out, "e2e-v4-results.json"), JSON.stringify(results, null, 2));
process.exit(failed ? 1 : 0);
