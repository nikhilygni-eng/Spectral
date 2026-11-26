// Records the judge demo (docs/JUDGE_DEMO.md) from the real app with Playwright, then exports an MP4.
// Authored by Claude. Every caption is shown only after the app is asserted to display exactly what
// the caption says. The numbers are checked against an independent nodal solve (demo-bridge.mts).
// The ngspice beat is recorded only when the real Spectral server runs with native ngspice.
// No photo is read and no vision API is called.
// Usage: bun build.mjs && [NGSPICE_BIN=/usr/bin/ngspice REQUIRE_NGSPICE=1] npx tsx demo-video.mts <out-dir>
import { chromium, type Locator, type Page } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Server } from "node:http";
import { makeServer } from "../recognition/server/server.ts";
import { bars, BALANCED, EDITED, nodeIs, START, v3 } from "./demo-bridge.mts";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || join(here, "demo-video");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const W = 1280, H = 720;
const BIN = process.env.NGSPICE_BIN || "ngspice";
let ngspice: string | null = null;
try { ngspice = execFileSync(BIN, ["--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10_000 }).match(/ngspice[^\n]*?(\d+(\.\d+)?)/i)?.[1] ?? "?"; } catch { /* absent */ }
if (!ngspice && process.env.REQUIRE_NGSPICE === "1") throw new Error(`REQUIRE_NGSPICE=1 but ${BIN} is not installed.`);

type Cue = { start: number; end: number; text: string; evidence: string; mustShow?: string; position: "top" | "bottom" | "card"; box?: [number, number, number, number] };
const cues: Cue[] = [];
let t0 = 0;
const now = () => Date.now() - t0;
const fail = (msg: string): never => { throw new Error(`Demo assertion failed: ${msg}`); };
const expect = (ok: unknown, msg: string) => { if (!ok) fail(msg); };

// ---- overlays drawn into the page (pointer-events: none), so they appear in the recording
async function overlays(p: Page) {
  await p.evaluate(() => {
    const css = document.createElement("style");
    css.textContent = `
      #demo-cap { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); max-width: 1100px; z-index: 2147483646;
        background: rgba(5,7,9,0.92); color: #fff; font: 600 27px/1.3 system-ui, sans-serif; padding: 12px 22px; border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.18); pointer-events: none; text-align: center; transition: opacity 180ms; }
      #demo-cap:empty { opacity: 0; }
      #demo-cap.top { bottom: auto; top: 58px; }
      #demo-cap b { display: block; width: max-content; margin: 0 auto 6px; background: #f2c14e; color: #111;
        font: 700 15px/1 system-ui, sans-serif; padding: 5px 9px; border-radius: 5px; }
      #demo-dot { position: fixed; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; z-index: 2147483647;
        border: 3px solid #ff8a6b; background: rgba(255,138,107,0.25); pointer-events: none; transition: left 450ms ease, top 450ms ease; left: -50px; top: -50px; }
      #demo-card { position: fixed; inset: 0; z-index: 2147483645; background: #09090b; color: #eef4f2; display: flex; flex-direction: column;
        justify-content: center; align-items: center; gap: 18px; font: 600 34px/1.35 system-ui, sans-serif; text-align: center; pointer-events: none; padding: 0 80px; }
      #demo-card[hidden] { display: none; }
      #demo-card small { font-size: 25px; font-weight: 500; color: #b6c5c1; }`;
    document.head.append(css);
    for (const id of ["demo-cap", "demo-dot", "demo-card"]) { const d = document.createElement("div"); d.id = id; document.body.append(d); }
    document.getElementById("demo-card")!.hidden = true;
  });
}
let lastY = 0; // where the pointer last went: captions move to the top when the target is low on screen
async function caption(p: Page, text: string, holdMs: number, evidence: string, mustShow?: string) {
  const top = lastY > H * 0.55;
  await p.evaluate(([t, tp]) => {
    const c = document.getElementById("demo-cap")!;
    if (!t) c.replaceChildren(); // empty: hidden
    else c.replaceChildren(Object.assign(document.createElement("b"), { textContent: "Built-in sample circuit · no photo read" }), document.createTextNode(t as string));
    c.classList.toggle("top", tp as boolean);
  }, [text, top] as const);
  const box = await p.evaluate(() => { const r = document.getElementById("demo-cap")!.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) as [number, number, number, number]; });
  const start = now(); await p.waitForTimeout(holdMs);
  cues.push({ start, end: now(), text, evidence, mustShow, position: top ? "top" : "bottom", box });
}
async function card(p: Page, lines: string[], holdMs: number) {
  await p.evaluate((ls) => {
    const c = document.getElementById("demo-card")!; c.replaceChildren(...ls.map((l, i) => { const e = document.createElement(i ? "small" : "div"); e.textContent = l; return e; }));
    c.hidden = false; document.getElementById("demo-cap")!.replaceChildren();
    const d = document.getElementById("demo-dot")!; d.style.transition = "none"; d.style.left = "-50px"; d.style.top = "-50px"; void d.offsetWidth; d.style.transition = "";
  }, lines);
  const start = now(); await p.waitForTimeout(holdMs);
  cues.push({ start, end: now(), text: lines.join(" / "), evidence: "title card", position: "card" });
  await p.evaluate(() => { document.getElementById("demo-card")!.hidden = true; });
}
async function pointAt(p: Page, l: Locator) {
  await l.evaluate((e) => e.scrollIntoView({ block: "center", inline: "nearest" }));
  await p.waitForTimeout(250);
  const b = (await l.boundingBox()) ?? fail("target not visible");
  lastY = b.y + b.height / 2;
  await p.evaluate(([x, y]) => { const d = document.getElementById("demo-dot")!; d.style.left = `${x}px`; d.style.top = `${y}px`; }, [b.x + b.width / 2, lastY]);
  await p.waitForTimeout(650);
}
async function press(p: Page, l: Locator) { await pointAt(p, l); await l.click(); await p.waitForTimeout(450); }
const main = (p: Page) => p.locator("main").innerText();
const checkText = async (p: Page) => (await p.locator(".check").first().innerText()).replace(/\s+/g, " ").trim();

let server: Server | null = null;
let url = pathToFileURL(join(here, "dist/index.html")).href;
if (ngspice) {
  server = makeServer({ staticFile: join(here, "dist/index.html"), log: () => {}, ngspiceBin: BIN, rate: { capacity: 50, refillPerSec: 10 } });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: out, size: { width: W, height: H } } });
const p = await ctx.newPage();
t0 = Date.now();
const errors: string[] = []; p.on("pageerror", (e) => errors.push(e.message));
try {
  await p.goto(url + "#/workspace"); await p.waitForTimeout(900);
  await overlays(p);
  await card(p, ["Spectral: judge demo", "Built-in Wheatstone bridge sample. No photo is read and no vision API is called.",
    ngspice ? `Recorded from the real app with the Spectral server and native ngspice ${ngspice}.` : "Recorded from the real app (offline file; no ngspice cross-check)."], 6000);

  // 1. Pick the built-in sample.
  await pointAt(p, p.locator("#sample"));
  await p.locator("#sample").selectOption("bridge"); await p.waitForTimeout(700);
  expect((await p.locator("h1").first().innerText()) === "Wheatstone bridge", "bridge title");
  expect(/6 parts · 1 to confirm/.test(await main(p)), "6 parts · 1 to confirm");
  await caption(p, "Built-in sample: a Wheatstone bridge. 6 parts, 1 to confirm.", 6000, "h1 'Wheatstone bridge'; '6 parts · 1 to confirm'", "1 to confirm");
  let s = await bars(p);
  expect(nodeIs(s, "a", START.a) && nodeIs(s, "b", START.b), `start values ${s}`);
  await caption(p, `As read: node a = ${v3(START.a)}, node b = ${v3(START.b)}.`, 6000, s, v3(START.a));

  // 2. Resolve the unclear R4.
  const ten = p.getByRole("button", { name: /^10 kΩ/ });
  if (!(await ten.isVisible())) await press(p, p.getByRole("button", { name: /^R4,/ }));
  expect(/58% sure · read as “1k or 10k \(smudged\)”/.test(await main(p)), "R4 inspector text");
  await pointAt(p, p.getByRole("button", { name: /^R4,/ }));
  await caption(p, "R4 is smudged: 1 kΩ or 10 kΩ? The app asks instead of guessing.", 5600, "inspector: 58% sure · read as “1k or 10k (smudged)”", "1k or 10k");
  expect((await ten.count()) === 1 && (await p.getByRole("button", { name: /^1 kΩ\s*answer 4\.97 V/ }).count()) === 1 && /answer 6\.67 V/.test((await ten.innerText()).replace(/\s+/g, " ")), "choice previews");
  await pointAt(p, ten);
  await caption(p, "Each choice previews the answer: 10 kΩ → 6.67 V, 1 kΩ → 4.97 V.", 5600, "choices '10 kΩ answer 6.67 V', '1 kΩ answer 4.97 V'", "6.67");
  await press(p, ten);
  s = await bars(p);
  expect(nodeIs(s, "a", BALANCED.a) && nodeIs(s, "b", BALANCED.b) && /all confirmed/.test(await main(p)), `balanced ${s}`);
  await pointAt(p, p.locator("button.bar").first());
  await caption(p, `10 kΩ balances the bridge: a = b = ${v3(BALANCED.a)}, no current in R5.`, 6000, s, v3(BALANCED.a));

  // 3. Edit R2.
  await press(p, p.getByRole("tab", { name: "Parts list" }));
  const r2 = p.getByLabel(/R2 value in/);
  await pointAt(p, r2);
  await caption(p, "Now edit a value by hand: R2 from 2 kΩ to 1 kΩ.", 5000, `R2 field '${await r2.inputValue()}'`, "R2");
  await r2.fill(""); await r2.pressSequentially("1k", { delay: 260 }); await r2.press("Enter"); await p.waitForTimeout(500);
  expect(/^1\s?k/.test(await r2.inputValue()), "R2 = 1k");
  await press(p, p.getByRole("tab", { name: "Node voltages" }));
  s = await bars(p);
  expect(nodeIs(s, "a", EDITED.a) && nodeIs(s, "b", EDITED.b), `edited ${s}`);
  await pointAt(p, p.locator("button.bar").first());
  await caption(p, `Re-simulated instantly: a = ${v3(EDITED.a)}, b = ${v3(EDITED.b)}.`, 6000, s, v3(EDITED.a));

  // 4. Native cross-check (only with the real server).
  if (ngspice) {
    const cross = p.getByRole("button", { name: /Cross-check with ngspice|Run again/ });
    await press(p, cross);
    await p.waitForSelector(".stamp", { timeout: 20_000 });
    const stamp = (await p.locator(".stamp").first().innerText()).replace(/\s+/g, " ");
    expect(/✓ Engines agree/.test(stamp) && /ngspice ✓/.test(await p.locator(".titleblk").innerText()), `stamp ${stamp}`);
    await pointAt(p, p.locator(".stamp").first());
    await caption(p, `Real server: ngspice ${ngspice} agrees with the in-browser solver.`, 6000, stamp, "Engines agree");
  }

  // 5. Grade two answers.
  const ans = p.locator("#ans");
  await pointAt(p, ans);
  await caption(p, "Question: voltage at node a. Try the old answer, 6.67 V.", 5200, "question 'Voltage at node a'", "node a");
  await ans.fill(""); await ans.pressSequentially("6.67", { delay: 200 });
  await press(p, p.locator(".check button.primary"));
  await p.waitForFunction(() => !/Cross-checking…/.test(document.querySelector(".check")?.textContent ?? ""), undefined, { timeout: 20_000 });
  let c = await checkText(p);
  expect(new RegExp(`Doesn.t match\\. The preview simulation gives ${v3(EDITED.a)}`).test(c), `reject ${c}`);
  await caption(p, `Rejected: "Doesn't match. The preview simulation gives ${v3(EDITED.a)}."`, 6200, c, "preview simulation gives");
  await ans.fill(""); await ans.pressSequentially("5.19", { delay: 200 });
  await press(p, p.locator(".check button.primary"));
  await p.waitForFunction(() => !/Cross-checking…/.test(document.querySelector(".check")?.textContent ?? ""), undefined, { timeout: 20_000 });
  c = await checkText(p);
  expect(new RegExp(`Matches the preview simulation \\(${v3(EDITED.a).replace(".", "\\.")}\\)`).test(c), `accept ${c}`);
  if (ngspice) {
    expect(new RegExp(`Cross-checked: ngspice ${ngspice.replace(".", "\\.")} agrees`).test(c), `cross-checked grade ${c}`);
    await caption(p, `Accepted: 5.19 V matches, cross-checked by ngspice ${ngspice}.`, 6200, c, "Matches the preview simulation");
  } else {
    expect(/no second engine here, so it is not cross-checked/.test(c), `offline note ${c}`);
    await caption(p, "Accepted: 5.19 V matches (preview solver only; not cross-checked).", 7000, c, "Matches the preview simulation");
  }

  await card(p, ["Covered here: read → confirm → edit → re-simulate → grade.", "Frozen kit v1.1.1: 42/42 reference values match (kit validator, ngspice runner, preview solver).",
    "Pending: real-photo recognition · physical-phone testing · actual Kiro usage."], 9000);
  await caption(p, "", 300, "end");
  expect(errors.length === 0, `page errors: ${errors.join("; ")}`);
} finally {
  await ctx.close(); await browser.close();
  if (server) { server.closeAllConnections?.(); server.close(); }
}

// ---- export
const webm = await p.video()!.path();
renameSync(webm, join(out, "raw.webm"));
const mp4 = join(out, "Spectral_Judge_Demo.mp4");
execFileSync("ffmpeg", ["-v", "error", "-y", "-i", join(out, "raw.webm"), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "25", "-movflags", "+faststart", "-an", mp4]);
rmSync(join(out, "raw.webm"));
const ts = (ms: number) => { const z = (n: number, w = 2) => String(Math.floor(n)).padStart(w, "0"); return `${z(ms / 3.6e6)}:${z((ms / 6e4) % 60)}:${z((ms / 1e3) % 60)},${z(ms % 1000, 3)}`; };
const shown = cues.filter((q) => q.text);
writeFileSync(join(out, "Spectral_Judge_Demo.srt"), shown.map((q, i) => `${i + 1}\n${ts(q.start)} --> ${ts(q.end)}\n${q.text}\n`).join("\n"));
writeFileSync(join(out, "captions.json"), JSON.stringify({ ngspice, cues: shown }, null, 2) + "\n");
console.log(`Recorded ${mp4}: ${shown.length} captions, ${(now() / 1000).toFixed(1)} s wall clock, ngspice ${ngspice ?? "not used"}.`);
