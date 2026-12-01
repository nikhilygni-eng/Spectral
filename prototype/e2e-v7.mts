// E2E for the V7 redesign (authored by Claude). Verifies the claims the redesign makes:
// honest playback (every reading = the solver at the displayed instant), the grid only inside
// circuit views, self-hosted fonts (no third-party requests), signal pulses only while the
// simulation plays, reduced motion, semantic colour (coral only for doubt), canvas as the main
// attraction, and demo/real labelling intact.  Usage: bun build.mjs && npx tsx e2e-v7.mts
import { chromium, type Page } from "playwright";
import type { Server } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url"; import { dirname, join } from "node:path"; import { mkdirSync, writeFileSync } from "node:fs";
import { makeServer } from "../recognition/server/server.ts";
import { solve, formatSI, type Circuit } from "../core/src/index.ts";
import { SAMPLES } from "./src/samples.ts";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || join(here, "shots-v7"); mkdirSync(out, { recursive: true });
const FILE = pathToFileURL(join(here, "dist/index.html")).href;
const results: Array<{ name: string; ok: boolean; detail: string }> = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`); };

// reference: the same corrected RC sample, solved here in Node
const rc = SAMPLES.find((s) => s.key === "rc")!;
const fixed = rc.components.map((c) => (c.id === "C1" ? { ...c, kind: "C" as const, value: 1e-6 } : c.id === "R2" ? { ...c, value: 4.7e3 } : c));
const ref = solve({ title: rc.title, components: fixed } as Circuit, rc.analysis);
if (!ref.ok || ref.type !== "tran") throw new Error("reference solve failed");
const at = (ys: number[], t: number) => { const T = ref.time; if (t <= T[0]) return ys[0]; for (let i = 1; i < T.length; i++) if (T[i] >= t) { const f = (t - T[i - 1]) / (T[i] - T[i - 1]); return ys[i - 1] + f * (ys[i] - ys[i - 1]); } return ys[ys.length - 1]; };

const b = await chromium.launch();
async function open(url: string, w = 1440, h = 900, reduced = false): Promise<Page> {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.addInitScript({ content: "window.__name = (f) => f;" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/net::ERR|status of (4|5)\d\d/.test(m.text())) errs.push(m.text()); });
  await p.goto(url); return p;
}

// A. playback honesty: sample frames while the transient replays
{
  const p = await open(FILE);
  await p.waitForFunction(() => document.querySelector(".lp-canvas")?.classList.contains("playing"), null, { timeout: 6000 }).catch(() => {});
  check("playback starts by itself on the probe step", await p.locator(".lp-canvas.playing").count() === 1);
  check("signal pulses run along the wires while it plays", (await p.locator(".lp-canvas .signal").count()) > 0 && (await p.locator(".lp-canvas .signal").first().evaluate((e) => getComputedStyle(e).animationName)) === "lp-flow");
  const frames: Array<{ t: number; vin: string; vout: string }> = [];
  for (let i = 0; i < 12; i++) {
    const f = await p.evaluate(() => { const r = document.querySelector(".lp-read"); if (!r) return null; return { t: r.querySelector(".t")?.textContent ?? "", vin: r.querySelector(".in")?.textContent ?? "", vout: r.querySelector(".out")?.textContent ?? "" }; });
    if (f) { const m = /t = ([\d.]+) ms/.exec(f.t); if (m) frames.push({ t: Number(m[1]) * 1e-3, vin: f.vin, vout: f.vout }); }
    await p.waitForTimeout(150);
  }
  const distinct = new Set(frames.map((f) => f.t)).size;
  const bad = frames.filter((f) => f.vout !== `out ${formatSI(at(ref.voltages.out, f.t), "V")}` || f.vin !== `in ${formatSI(at(ref.voltages.in, f.t), "V")}`);
  check("every replayed reading equals the solver's value at the displayed time", frames.length >= 6 && distinct >= 4 && bad.length === 0, `${frames.length} frames, ${distinct} instants; mismatches: ${JSON.stringify(bad.slice(0, 2))} e.g. ${JSON.stringify(frames.slice(0, 3))}`);
  const tSeq = frames.map((f) => f.t);
  check("simulated time only moves forward during playback", tSeq.every((t, i) => i === 0 || t >= tSeq[i - 1]), tSeq.join(","));
  await p.waitForFunction(() => !document.querySelector(".lp-canvas")?.classList.contains("playing"), null, { timeout: 5000 }).catch(() => {});
  check("playback comes to rest at t = 3 ms with out = 3.92 V", /out 3\.92 V/.test(await p.locator(".lp-read .out").textContent() ?? "") && /t = 3 ms/.test(await p.locator(".lp-read .t").textContent() ?? ""));
  check("signal pulses stop when the simulation rests", (await p.locator(".lp-canvas .signal").count()) === 0);
  const probeColors = await p.locator(".lp-canvas .ghost").evaluateAll((gs) => gs.map((g) => getComputedStyle(g).color));
  check("hero probes use mint and violet (coral stays reserved for doubt)", probeColors.length === 2 && probeColors.includes("rgb(62, 230, 180)") && probeColors.includes("rgb(157, 140, 255)"), probeColors.join(" "));
  // the cinematic transformation: replay → sketch → scan reveal
  await p.getByRole("button", { name: "Replay" }).click(); await p.waitForTimeout(120);
  check("Replay restarts from the sketch", (await p.locator(".lp-stages button[aria-pressed=true]").textContent())?.includes("Sketch"));
  await p.waitForFunction(() => !!document.querySelector(".lp-ink-layer"), null, { timeout: 3000 }).catch(() => {});
  const reveal = await p.evaluate(() => ({ ink: getComputedStyle(document.querySelector(".lp-ink-layer")!).animationName, scan: getComputedStyle(document.querySelector(".lp-scan")!).animationName }));
  check("ink is revealed by a scan over the sketch", reveal.ink === "lp-reveal" && reveal.scan === "lp-scan", JSON.stringify(reveal));
  check("the uncertain readings are marked during the scan (C1, R2)", (await p.locator(".lp-canvas .part.flag").count()) === 2);
  await p.waitForTimeout(300);
  await p.screenshot({ path: join(out, "v7-scan-moment.png"), clip: (await p.locator(".lp-sheet").boundingBox())! });
  await p.waitForTimeout(2600);
  await p.screenshot({ path: join(out, "v7-playback-moment.png"), clip: (await p.locator(".lp-sheet").boundingBox())! });
  await p.close();
}

// B. reduced motion: final state, nothing moves
{
  const p = await open(FILE, 1440, 900, true);
  await p.waitForTimeout(400);
  const st = await p.evaluate(() => ({ playing: document.querySelector(".lp-canvas")?.classList.contains("playing"), signals: document.querySelectorAll(".lp-canvas .signal").length, ink: getComputedStyle(document.querySelector(".lp-ink-layer")!).animationName, scan: getComputedStyle(document.querySelector(".lp-scan")!).animationName, read: document.querySelector(".lp-read .out")?.textContent }));
  check("reduced motion: no playback, no pulses, no scan, final reading shown", !st.playing && st.signals === 0 && st.ink === "none" && st.scan === "none" && st.read === "out 3.92 V", JSON.stringify(st));
  await p.getByRole("button", { name: "Replay" }).click(); await p.waitForTimeout(200);
  check("reduced motion: Replay shows the result without animating", /Step 3 of 3/.test(await p.locator("#lp-cap").textContent() ?? "") && (await p.locator(".lp-canvas.playing").count()) === 0);
  await p.close();
}

// C. visual system: palette, type, grid only inside circuit views
for (const [route, label] of [["", "landing"], ["#/workspace", "workspace"]] as const) {
  const p = await open(FILE + route, 1440, 900, true);
  await p.waitForTimeout(500);
  const v = await p.evaluate(() => {
    const root = document.querySelector(".landing, .app") as HTMLElement;
    const h1 = document.querySelector("h1")!;
    const bgs = [document.body, root, ...root.querySelectorAll<HTMLElement>("header, main, section, footer, .card, .results, .side")].map((e) => getComputedStyle(e).backgroundImage).filter((x) => /linear-gradient/.test(x));
    return { body: getComputedStyle(document.body).backgroundColor, rootBg: getComputedStyle(root).backgroundColor, h1Font: getComputedStyle(h1).fontFamily, color: getComputedStyle(h1).color, sansLoaded: document.fonts.check("700 40px 'Instrument Sans'"), monoLoaded: document.fonts.check("400 14px 'IBM Plex Mono'"), gridOutside: bgs.length };
  });
  check(`${label}: charcoal ground #09090B`, v.body === "rgb(9, 9, 11)" && (v.rootBg === "rgb(9, 9, 11)" || v.rootBg === "rgba(0, 0, 0, 0)"), `${v.body} / ${v.rootBg}`);
  check(`${label}: headings set in self-hosted Instrument Sans, soft white`, /^"Instrument Sans"/.test(v.h1Font) && v.sansLoaded && v.monoLoaded && /^rgb\((23[0-9]|24[0-9]), (23[0-9]|24[0-9]), (23[0-9]|24[0-9])\)$/.test(v.color), `${v.h1Font} ${v.color} loaded=${v.sansLoaded}/${v.monoLoaded}`);
  check(`${label}: no grid outside the circuit visualisation`, v.gridOutside === 0, String(v.gridOutside));
  if (label === "workspace") {
    const areas = await p.evaluate(() => { const a = (s: string) => [...document.querySelectorAll<HTMLElement>(s)].map((e) => e.getBoundingClientRect()).map((r) => r.width * r.height); return { canvas: a(".canvas")[0], others: a(".card, .results") }; });
    check("workspace: the circuit canvas is the largest panel", areas.others.every((x) => areas.canvas > x), JSON.stringify({ canvas: Math.round(areas.canvas), max: Math.round(Math.max(...areas.others)) }));
    check("workspace: grid drawn inside the circuit canvas", (await p.locator(".board .gridline, .board .gridline5").count()) > 0);
    check("workspace: sample/mock provenance still labelled", /sample data/.test(await p.locator(".titleblk").textContent() ?? "") && /mocks/.test(await p.locator(".notice").textContent() ?? ""));
    await p.screenshot({ path: join(out, "v7-workspace-1440.png") });
  } else {
    check("landing: grid drawn inside the hero canvas", /linear-gradient/.test(await p.locator(".lp-canvas").evaluate((e) => getComputedStyle(e).backgroundImage)));
    check("landing: demonstration label intact", (await p.locator(".lp-demo").textContent()) === "Demo · sample sketch");
    await p.screenshot({ path: join(out, "v7-landing-1440.png"), fullPage: true });
  }
  await p.close();
}

// D. served by the real server (CSP): no third-party font or script requests at all
{
  const s: Server = makeServer({ staticFile: join(here, "dist/index.html"), log: () => {}, ngspiceBin: null });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(s.address() as { port: number }).port}/`;
  const p = await open(url);
  const reqs: string[] = []; p.on("request", (r) => reqs.push(r.url()));
  await p.reload(); await p.waitForTimeout(1500);
  await p.goto(url + "#/workspace"); await p.waitForTimeout(1200);
  const third = reqs.filter((u) => !u.startsWith(url) && !u.startsWith("data:") && !u.startsWith("blob:"));
  check("no third-party requests (fonts are embedded; works offline and under CSP)", third.length === 0, third.join(", "));
  check("fonts render under the server's CSP", await p.evaluate(() => document.fonts.check("700 40px 'Instrument Sans'")));
  await p.close(); s.closeAllConnections(); s.close();
}

// E. phone widths: workspace and landing hold their layout
for (const w of [320, 390]) {
  for (const route of ["", "#/workspace"]) {
    const p = await open(FILE + route, w, 844, true); await p.waitForTimeout(500);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    check(`${w}px ${route || "landing"}: no horizontal scroll`, sw <= w, `scrollWidth=${sw}`);
    await p.screenshot({ path: join(out, `v7-${route ? "workspace" : "landing"}-${w}.png`), fullPage: !route });
    await p.close();
  }
}

// F. ChatGPT review (issue #1): navigation keeps work, copy is qualified, closing CTA
{
  const sharp = (await import("sharp")).default;
  const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#f4f1ea" } }).jpeg().toBuffer();
  const p = await open(FILE + "#/workspace", 1440, 900, true);
  await p.waitForTimeout(500);
  await p.getByRole("tab", { name: "Parts list" }).click();
  const r1 = p.getByLabel(/R1 value in/); await r1.fill("2.2k"); await r1.press("Enter"); await p.waitForTimeout(200);
  await p.locator(".app a.brand").click(); await p.waitForTimeout(300);
  const tabbedIntoHidden = await p.evaluate(async () => !!document.querySelector(".app")?.closest("[hidden]"));
  check("Home shows the landing while the workspace is kept, hidden", (await p.locator(".landing h1").isVisible()) && tabbedIntoHidden);
  let leaked = false;
  for (let i = 0; i < 16; i++) { await p.keyboard.press("Tab"); if (await p.evaluate(() => !!document.activeElement?.closest(".app"))) leaked = true; }
  check("keyboard focus never enters the hidden workspace", !leaked);
  await p.getByRole("link", { name: "Launch Spectral" }).click(); await p.waitForTimeout(300);
  check("returning to the workspace keeps the user's edit (R1 = 2.2 kΩ)", /^2\.2\s?k/.test(await p.getByLabel(/R1 value in/).inputValue()), await p.getByLabel(/R1 value in/).inputValue());
  await p.goto(FILE + "#/"); await p.waitForTimeout(200);
  await p.getByRole("link", { name: "Try the sample circuit" }).click(); await p.waitForTimeout(300);
  check("'Try the sample circuit' on the same sample keeps the edit too", /^2\.2\s?k/.test(await p.getByLabel(/R1 value in/).inputValue()));
  await p.setInputFiles("#photo", { name: "c.jpg", mimeType: "image/jpeg", buffer: photo }); await p.waitForSelector(".photonote", { timeout: 8000 }).catch(() => {});
  await p.goBack(); await p.waitForTimeout(200); await p.goForward(); await p.waitForTimeout(300);
  check("an uploaded photo survives Back/Forward (kept in memory)", (await p.locator(".photonote img").count()) === 1);
  const stored = await p.evaluate(() => { const all = (s: Storage) => { try { return Object.keys(s).map((k) => s.getItem(k) || "").join(""); } catch { return ""; } }; return (all(localStorage) + all(sessionStorage)); });
  check("nothing is written to browser storage (no photo, no draft)", !/data:image|base64/.test(stored) && stored.length < 200, `${stored.length} chars`);
  await p.goto(FILE + "#/workspace/sample/bridge"); await p.waitForTimeout(400);
  check("a link to a different sample opens that sample", /bridge/i.test(await p.locator(".app h1").textContent() ?? ""));
  await p.goto(FILE + "#/workspace"); await p.reload(); await p.waitForTimeout(500);
  await p.getByRole("tab", { name: "Parts list" }).click();
  check("a reload starts clean (nothing persisted)", /^1\s?k/.test(await p.getByLabel(/R1 value in/).inputValue()) && (await p.locator(".photonote").count()) === 0, await p.getByLabel(/R1 value in/).inputValue());
  await p.close();
  const q = await open(FILE, 390, 844, true); await q.waitForTimeout(300);
  const body = ((await q.locator(".landing").textContent()) ?? "").replace(/\s+/g, " ");
  check("trust copy: verified grade needs agreement; offline grades are unverified", /A verified grade needs both to agree/.test(body) && /labelled “not cross-checked”: useful, but unverified/.test(body) && /They agree, no open doubts: graded/.test(body));
  check("recognition copy is qualified, no absolutes", /hasn't been tested live yet/.test(body) && /Review flagged uncertainties before simulating/.test(body) && !/Nothing is guessed silently|Spectral reads parts/.test(body));
  check("footer credits Kiro and Claude and points to the evidence", /Built with Kiro .* and Claude \(Anthropic\); who wrote what is recorded in docs\/kiro-evidence/.test(body) && !/Kiro hasn't been used/.test(body));
  const end = q.locator(".lp-end");
  const hs = await end.locator("a").evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().height)));
  check("closing call to action: two links, ≥ 44 px on a phone", hs.length === 2 && hs.every((h) => h >= 44), hs.join(","));
  await end.getByRole("link", { name: "Start with the sample circuit" }).focus(); await q.keyboard.press("Enter"); await q.waitForTimeout(300);
  check("closing CTA works from the keyboard", (await q.evaluate(() => location.hash)) === "#/workspace/sample/rc");
  await q.close();
}

check("no page errors", errs.length === 0, errs.join(" | "));
await b.close();
const pass = results.filter((r) => r.ok).length;
writeFileSync(join(out, "e2e-v7-results.json"), JSON.stringify({ pass, total: results.length, results }, null, 2));
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
