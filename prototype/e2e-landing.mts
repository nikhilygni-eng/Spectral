// E2E for the V6 landing page (authored by Claude; issue #1). Real browser, both file:// and the
// real Spectral server (with its CSP). Covers routing, keyboard, back/forward, reduced motion,
// responsive widths, labels/honesty, accessibility basics, and "no network from the landing".
// Usage: bun build.mjs && npx tsx e2e-landing.mts [outdir]
import { chromium, type Page } from "playwright";
import type { Server } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url"; import { dirname, join } from "node:path"; import { mkdirSync, writeFileSync } from "node:fs";
import { makeServer } from "../recognition/server/server.ts";
import { parseRoute } from "./src/route.ts";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || join(here, "shots-landing"); mkdirSync(out, { recursive: true });
const FILE = pathToFileURL(join(here, "dist/index.html")).href;
const results: Array<{ name: string; ok: boolean; detail: string }> = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`); };

const servers: Server[] = [];
async function server() {
  const s = makeServer({ staticFile: join(here, "dist/index.html"), log: () => {}, ngspiceBin: process.env.NGSPICE_BIN || "ngspice" });
  servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}/`;
}
const b = await chromium.launch();
async function open(url: string, w = 1440, h = 900, reduced = false): Promise<Page> {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.addInitScript({ content: "window.__name = (f) => f;" }); // helper the TS transpiler injects into evaluate()d functions
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_TUNNEL|net::ERR|status of (4|5)\d\d/.test(m.text())) errs.push(m.text()); });
  await p.goto(url); return p;
}
const txt = async (p: Page, sel: string) => ((await p.locator(sel).first().textContent({ timeout: 3000 }).catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
const activeText = (p: Page) => p.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? `${a.tagName}:${(a.textContent || "").trim().slice(0, 60)}` : ""; });
const onLanding = async (p: Page) => (await p.locator(".landing h1").count()) === 1;
const onWorkspace = async (p: Page) => (await p.locator(".app h1").count()) === 1;

// 0. route parser (pure)
{
  const cases: Array<[string, string]> = [["", "landing"], ["#/", "landing"], ["#/nope", "landing"], ["#how", "landing"], ["#/workspace", "workspace:"], ["#/workspace/", "workspace:"], ["#/workspace/sample/rc", "workspace:rc"], ["#/workspace/sample/bridge", "workspace:bridge"], ["#/workspace/sample/../x", "landing"], ["#/workspaceX", "landing"]];
  const bad = cases.filter(([h, want]) => { const r = parseRoute(h); return (r.view === "landing" ? "landing" : `workspace:${r.sample ?? ""}`) !== want; });
  check("route parser: landing, workspace, sample deep links, unknown → landing", bad.length === 0, JSON.stringify(bad));
}

// A. first load (desktop, motion allowed): landing, hero plays once and stops on the probe stage
{
  const p = await open(FILE);
  check("bare URL opens the landing page", await onLanding(p) && !(await onWorkspace(p)));
  check("document title names the landing", (await p.title()) === "Spectral: bring your circuits to life", await p.title());
  check("headline and supporting line as specified", (await txt(p, ".landing h1")) === "Bring your circuits to life." && /Turn a hand-drawn circuit into an editable schematic, explore its signals, and verify your answers with SPICE\./.test(await txt(p, ".lp-lede")), await txt(p, ".landing h1"));
  check("eyebrow reads KIROWEEN 2026 · FRANKENSTEIN", /^kiroween 2026 · frankenstein$/i.test(await txt(p, ".lp-eyebrow")), await txt(p, ".lp-eyebrow"));
  check("hero starts on step 1 (sketch) when motion is allowed", (await p.locator(".lp-stages button[aria-pressed=true]").textContent())?.includes("Sketch"));
  await p.waitForFunction(() => document.querySelector(".lp-stages button[aria-pressed=true]")?.textContent?.includes("Probe"), null, { timeout: 6000 }).catch(() => {});
  check("hero plays once to step 3 (probe) by itself", /Step 3 of 3/.test(await txt(p, ".lp-blueprint figcaption")), await txt(p, ".lp-blueprint figcaption"));
  await p.waitForTimeout(3500);
  check("…and stays there (no loop)", /Step 3 of 3/.test(await txt(p, ".lp-blueprint figcaption")));
  const heroV = /out ([\d.]+) V/.exec(await txt(p, ".lp-read"))?.[1];
  check("probe value comes from the solver (3.92 V at 3 ms) and is shown on probe + scope", heroV === "3.92" && /out 3\.92 V/.test(await txt(p, ".lp-canvas .ghost:last-of-type")), `${heroV} | ${await txt(p, ".lp-canvas")}`);
  check("demonstration label visible on the hero at every step", /^Demo · sample sketch$/.test(await txt(p, ".lp-demo")) && await p.locator(".lp-demo").isVisible());
  await p.screenshot({ path: join(out, "landing-1440.png"), fullPage: true });
  // step controls
  await p.getByRole("button", { name: /Sketch/ }).click();
  check("step 1: pencil layer only, caption says it's a demonstration", (await p.locator(".lp-canvas .alive").count()) === 0 && /Demonstration: this is the built-in sample, not a live photo reading/.test(await txt(p, "#lp-cap")), await txt(p, "#lp-cap"));
  await p.screenshot({ path: join(out, "landing-step1.png"), clip: (await p.locator(".lp-blueprint").boundingBox())! });
  await p.getByRole("button", { name: /Schematic/ }).click(); await p.waitForTimeout(300);
  const halos = await p.locator(".lp-canvas .part.flag").count();
  check("step 2: ink over sketch, the two uncertain readings marked", (await p.locator(".lp-canvas .alive").count()) === 1 && halos >= 2 && /2 readings to confirm/.test(await txt(p, ".lp-flagnote")), `halos=${halos}`);
  await p.screenshot({ path: join(out, "landing-step2.png"), clip: (await p.locator(".lp-blueprint").boundingBox())! });
  check("step buttons expose aria-pressed", (await p.locator(".lp-stages button[aria-pressed=true]").count()) === 1 && (await p.locator(".lp-stages button[aria-pressed=false]").count()) === 2);
  check("hero canvas is inert (no tab stops, no pointer interaction)", await p.locator(".lp-canvas").evaluate((e) => (e as HTMLElement).inert === true));
  // How it works: scroll + focus
  await p.getByRole("button", { name: "How it works" }).click(); await p.waitForTimeout(800);
  const how = await p.evaluate(() => { const s = document.getElementById("how")!; return { focused: document.activeElement === s, top: Math.round(s.getBoundingClientRect().top) }; });
  check("'How it works' scrolls to the section and moves focus there", how.focused && how.top < 200, JSON.stringify(how));
  check("three-step workflow present", (await p.locator(".lp-steps li").allTextContents()).map((t) => t.trim()).join("|").match(/Upload or choose a sample.*Confirm uncertain parts.*Simulate and verify/) !== null);
  await p.close();
}

// B. keyboard-only path: Tab to Launch, Enter → workspace with focus on its heading; Back → landing
{
  const p = await open(FILE);
  const order: string[] = [];
  for (let i = 0; i < 10; i++) { await p.keyboard.press("Tab"); order.push(await activeText(p)); }
  const iLaunch = order.findIndex((x) => x === "A:Launch Spectral"), iSample = order.findIndex((x) => x === "A:Try the sample circuit"), iStep = order.findIndex((x) => /^BUTTON:1?Sketch/.test(x));
  const iJudge = order.findIndex((x) => x === "A:Open the Wheatstone bridge sample");
  check("Tab order: brand → nav → Launch Spectral → Try sample → judge's bridge link → hero steps", order[0] === "A:Spectral" && iLaunch > 0 && iSample === iLaunch + 1 && iJudge === iSample + 1 && iStep === iJudge + 1, order.join(" | "));
  check("no tab stop lands inside the hero drawing", !(await p.evaluate(() => !!document.activeElement?.closest(".lp-canvas"))));
  // V7: measure the ring on the keyboard-focused control itself (a 10th Tab now leaves the page: Replay added a stop)
  for (let i = 0; i < 20 && (await activeText(p)) !== "A:Launch Spectral"; i++) await p.keyboard.press("Shift+Tab");
  const ring = await p.evaluate(() => { const a = document.activeElement as HTMLElement; return `${a.tagName}:${getComputedStyle(a).outlineStyle}`; });
  check("keyboard focus is visible", ring === "A:solid", ring);
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => location.hash === "#/workspace" && !!document.querySelector(".app h1"), null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(150);
  check("Enter on Launch Spectral opens the workspace", await onWorkspace(p) && (await p.evaluate(() => location.hash)) === "#/workspace");
  check("focus moves to the workspace heading", (await activeText(p)).startsWith("H1:RC low-pass"), await activeText(p));
  check("document title updates", (await p.title()) === "Spectral workspace");
  await p.goBack(); await p.waitForTimeout(300);
  check("browser Back returns to the landing", await onLanding(p), await p.evaluate(() => location.hash));
  check("focus moves to the landing heading after Back", (await activeText(p)).startsWith("H1:Bring your circuits"), await activeText(p));
  await p.goForward(); await p.waitForTimeout(300);
  check("Forward returns to the workspace", await onWorkspace(p));
  await p.locator(".app a.brand").click(); await p.waitForTimeout(300);
  check("the workspace logo links home", await onLanding(p));
  await p.close();
}

// C. sample CTA + deep links + unknown routes
{
  const p = await open(FILE);
  await p.getByRole("link", { name: "Try the sample circuit" }).click(); await p.waitForTimeout(400);
  check("'Try the sample circuit' opens the RC sample workspace", (await p.evaluate(() => location.hash)) === "#/workspace/sample/rc" && /RC low-pass with load/.test(await txt(p, ".app h1")), await txt(p, ".app h1"));
  // consistency: the hero's 3.92 V is the workspace's answer after the same two corrections
  for (let i = 0; i < 2; i++) { const name = (await txt(p, ".insphead h2")).slice(0, 2); await p.click(name === "R2" ? ".fixchip:has-text('4.7 kΩ')" : ".fixchip:has-text('Capacitor 1 µF')"); }
  await p.fill("#ans", "3.92"); await p.click(".check button.primary"); await p.waitForSelector(".verdict", { timeout: 15000 }).catch(() => {});
  check("hero value agrees with the workspace's own simulation (3.92 V)", /\(3\.92 V\)/.test(await txt(p, ".verdict")), await txt(p, ".verdict"));
  await p.goto(FILE + "#/workspace/sample/bridge"); await p.waitForTimeout(500);
  check("deep link #/workspace/sample/bridge opens that sample", /bridge/i.test(await txt(p, ".app h1")), await txt(p, ".app h1"));
  await p.goto(FILE + "#/not-a-route"); await p.waitForTimeout(300);
  check("unknown route falls back to the landing", await onLanding(p));
  await p.close();
}

// D. reduced motion: static final state, no animations, controls still work
{
  const p = await open(FILE, 1440, 900, true);
  await p.waitForTimeout(200);
  check("reduced motion: hero shows step 3 at once (no autoplay)", /Step 3 of 3/.test(await txt(p, "#lp-cap")));
  const anims = await p.evaluate(() => [".lp-life path", ".lp-scope", ".lp-scope .tout", ".lp-canvas .ghostbody"].map((s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).animationName : "absent"; }));
  check("reduced motion: no landing animations run", anims.every((a) => a === "none" || a === "absent"), anims.join(","));
  await p.getByRole("button", { name: /Sketch/ }).click();
  check("reduced motion: step buttons still switch stages", /Step 1 of 3/.test(await txt(p, "#lp-cap")));
  await p.close();
}

// E. responsive widths: no horizontal scroll, touch targets, screenshots
for (const [w, h] of [[320, 640], [390, 844], [768, 1024], [1440, 900]] as const) {
  const p = await open(FILE, w, h, true);
  await p.waitForTimeout(200);
  const sw = await p.evaluate(() => document.documentElement.scrollWidth);
  check(`${w}px: no horizontal scroll`, sw <= w, `scrollWidth=${sw}`);
  const small = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>(".landing a, .landing button")].filter((e) => e.offsetParent !== null && !e.closest(".lp-canvas")).map((e) => ({ t: (e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24), h: e.getBoundingClientRect().height })).filter((x) => x.h < 44));
  check(`${w}px: every landing control is ≥ 44 px tall`, small.length === 0, JSON.stringify(small));
  const launch = (await p.locator(".lp-nav .lp-small").innerText()).trim();
  check(`${w}px: masthead launch link is readable (${launch})`, w < 400 ? launch === "Open app" : launch === "Launch workspace", launch);
  await p.screenshot({ path: join(out, `landing-${w}.png`), fullPage: true });
  await p.close();
}

// F. accessibility basics + honesty of copy
{
  const p = await open(FILE, 1440, 900, true);
  const st = await p.evaluate(() => ({ lang: document.documentElement.lang, h1: document.querySelectorAll("h1").length, header: !!document.querySelector(".landing header"), main: !!document.querySelector(".landing main"), footer: !!document.querySelector(".landing footer"), nav: !!document.querySelector(".landing nav[aria-label]"), unnamed: [...document.querySelectorAll<HTMLElement>(".landing a, .landing button")].filter((e) => !(e.textContent || "").trim() && !e.getAttribute("aria-label")).length, live: !!document.querySelector("#lp-cap[aria-live]"), scopeAlt: document.querySelector(".lp-scope svg")?.getAttribute("aria-label") ?? "" }));
  check("structure: lang, one h1, header/nav/main/footer landmarks, live caption", st.lang === "en" && st.h1 === 1 && st.header && st.nav && st.main && st.footer && st.live, JSON.stringify(st));
  check("every landing control has an accessible name", st.unnamed === 0);
  check("scope has a text alternative with the computed value", /3\.92 V at 3 ms/.test(st.scopeAlt), st.scopeAlt);
  // contrast of text against its (composited) background
  const low = await p.evaluate(() => {
    const parse = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
    const lum = (c: { r: number; g: number; b: number }) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const bgOf = (e: Element | null): { r: number; g: number; b: number } => {
      const stack: Array<ReturnType<typeof parse>> = [];
      for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) stack.push(c); if (c.a >= 1) break; }
      let base = { r: 12, g: 42, b: 74 }; // --bg
      for (const c of stack.reverse()) base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a) };
      return base;
    };
    const out: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(".landing p, .landing h1, .landing h2, .landing h3, .landing dd, .landing dt, .landing li, .landing a, .landing button, .landing figcaption")) {
      if (e.closest(".lp-canvas") || !e.offsetParent || !(e.textContent || "").trim()) continue;
      const fg = parse(getComputedStyle(e).color), bg = bgOf(e);
      const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const big = parseFloat(getComputedStyle(e).fontSize) >= 24;
      if (ratio < (big ? 3 : 4.5)) out.push(`${(e.textContent || "").trim().slice(0, 30)}=${ratio.toFixed(2)}`);
    }
    return out;
  });
  check("text contrast ≥ 4.5:1 (≥ 3:1 for large text) across the landing", low.length === 0, low.join(" | "));
  const body = await txt(p, ".landing");
  check("honest status: mock recognition, live untested, no accuracy figures", /labelled mocks/.test(body) && /hasn't read a real photo with the real model yet/.test(body) && /No accuracy figures/.test(body));
  check("no invented metrics or endorsements (no % claims, no 'trusted by', no testimonials)", !/\d+\s?%|trusted by|testimonial|★/i.test(body), (body.match(/\d+\s?%|trusted by|testimonial/gi) || []).join(","));
  // Kiro is credited in exactly one verified sentence that points to the evidence; any other Kiro claim fails.
  const KIRO_LINE = "Built with Kiro (spec-driven design and code for the benchmark harness) and Claude (Anthropic); who wrote what is recorded in docs/kiro-evidence.";
  check("Kiro credited only by the verified footer sentence, pointing to the evidence", body.includes(KIRO_LINE) && !/built (with|using) kiro|kiro (generated|wrote|built)|kiro hasn't been used/i.test(body.replace(KIRO_LINE, "")));
  check("no external links or trackers on the landing", await p.evaluate(() => [...document.querySelectorAll<HTMLAnchorElement>(".landing a[href]")].every((a) => a.getAttribute("href")!.startsWith("#")) && !document.querySelector("script[src], img[src^=http], iframe")));
  await p.close();
}

// G. served by the real Spectral server (with its CSP): landing makes no network calls; workspace does
{
  const url = await server();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript({ content: "window.__name = (f) => f;" });
  const p = await ctx.newPage();
  const reqs: string[] = [];
  p.on("request", (r) => reqs.push(r.url()));
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_TUNNEL|net::ERR/.test(m.text())) errs.push(m.text()); });
  await p.goto(url); await p.waitForTimeout(4000);
  const own = reqs.filter((u) => u.startsWith(url));
  check("landing (served, under CSP) makes no requests to the server beyond the page itself", own.length === 1 && !own.some((u) => u.includes("/api/")), own.join(", "));
  check("landing renders under the server's CSP", await onLanding(p) && /Step 3 of 3/.test(await txt(p, "#lp-cap")));
  await p.getByRole("link", { name: "Launch Spectral" }).click(); await p.waitForTimeout(1200);
  check("workspace (served) then checks the server as before", reqs.some((u) => u.endsWith("/api/health")));
  await ctx.close();
}

check("no page errors", errs.length === 0, errs.join(" | "));
await b.close(); servers.forEach((s) => { s.closeAllConnections(); s.close(); });
const pass = results.filter((r) => r.ok).length;
writeFileSync(join(out, "e2e-landing-results.json"), JSON.stringify({ pass, total: results.length, results }, null, 2));
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
