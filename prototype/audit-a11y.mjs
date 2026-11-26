// Scripted accessibility audit (authored by Claude). Not a substitute for axe-core or a screen-reader
// test (neither available offline). Usage: bun build.mjs && node audit-a11y.mjs [outdir]
import { chromium } from "playwright";
import { fileURLToPath } from "node:url"; import { dirname, join } from "node:path"; import { mkdirSync, writeFileSync } from "node:fs";
const here = dirname(fileURLToPath(import.meta.url));
const url = "file://" + join(here, "dist/index.html");
const out = process.argv[2] || join(here, "shots"); mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const report = { names: [], unreachable: [], noFocusRing: [], targetsUnder24: [], touchUnder44: [], targetsUnder44: [], contrast: [], reflow: {}, structure: {} };

async function page(w, h, touch = false) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage(); await p.goto(url + "#/workspace"); /* V6: bare URL is now the landing page */ await p.waitForTimeout(1000); return p;
}
const INTERACTIVE = "button, input, select, textarea, a[href], [role=button], [role=slider], [role=tab], [role=radio], [tabindex='0']";

for (const [label, w, h, touch] of [["desktop", 1366, 900, false], ["phone", 390, 844, true]]) {
  const p = await page(w, h, touch);
  // open the parts tab too so its controls are audited
  for (const tab of ["Waveforms", "Parts list"]) {
    await p.click(`role=tab[name='${tab}']`).catch(() => {});
    await p.waitForTimeout(150);
    const data = await p.evaluate((SEL) => {
      const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
      const nameOf = (e) => {
        const al = e.getAttribute("aria-label"); if (al) return al.trim();
        const lb = e.getAttribute("aria-labelledby"); if (lb) return lb.split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
        if (e.id) { const l = document.querySelector(`label[for="${e.id}"]`); if (l?.textContent.trim()) return l.textContent.trim(); }
        const wrap = e.closest("label"); if (wrap && wrap !== e && wrap.textContent.trim()) return wrap.textContent.trim();
        if (e.tagName === "INPUT" && e.type === "file") return wrap?.textContent.trim() ?? "";
        return (e.textContent ?? "").trim() || e.getAttribute("title") || "";
      };
      const els = [...document.querySelectorAll(SEL)].filter((e) => vis(e) && !e.disabled);
      return els.map((e, i) => {
        e.dataset.auditId = String(i);
        const r = e.getBoundingClientRect();
        const inText = e.classList.contains("link");
        return { id: i, tag: e.tagName.toLowerCase(), cls: (e.className?.baseVal ?? e.className ?? "").toString().slice(0, 40), name: nameOf(e).slice(0, 60), w: Math.round(r.width), h: Math.round(r.height), inText, file: e.type === "file" };
      });
    }, INTERACTIVE);
    for (const d of data) {
      if (!d.name) report.names.push({ view: `${label}/${tab}`, ...d });
      if (d.file) continue; // visually hidden native input; its label is the target
      const small = Math.min(d.w, d.h);
      // svg hit lines report their stroke-less bbox (0 height); their stroke is 22px+ wide
      if (d.cls.includes("wirehit")) continue;
      if (small < 24 && !d.inText) report.targetsUnder24.push({ view: `${label}/${tab}`, ...d });
      else if (small < 44 && !d.inText) (touch ? report.touchUnder44 : report.targetsUnder44).push({ view: `${label}/${tab}`, ...d });
    }
    // keyboard reachability: tab through the page
    if (!touch) {
      await p.evaluate(() => document.activeElement?.blur());
      await p.focus("body");
      const seen = new Set();
      for (let i = 0; i < data.length * 2 + 20; i++) {
        await p.keyboard.press("Tab");
        const info = await p.evaluate(() => {
          const e = document.activeElement; if (!e || e === document.body) return null;
          const cs = getComputedStyle(e);
          const ring = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 || (e instanceof SVGElement && (cs.fill !== "rgba(0, 0, 0, 0)" || cs.stroke !== "rgba(0, 0, 0, 0)" ));
          return { id: e.dataset?.auditId ?? e.getAttribute("data-audit-id"), ring, name: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40) };
        });
        if (!info) continue;
        if (info.id !== undefined && info.id !== null) seen.add(String(info.id));
        if (!info.ring) report.noFocusRing.push({ view: `${label}/${tab}`, name: info.name });
      }
      for (const d of data) if (!seen.has(String(d.id)) && !d.file) report.unreachable.push({ view: `${label}/${tab}`, tag: d.tag, name: d.name, cls: d.cls });
    }
  }
  // contrast of visible HTML text against its effective background
  const contrast = await p.evaluate(() => {
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(",").map(Number); return { r, g, b, a }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
    const bgOf = (e) => { const stack = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } }
      let bg = { r: 12, g: 42, b: 74, a: 1 }; for (let i = stack.length - 1; i >= 0; i--) bg = blend(stack[i], bg); return bg; };
    const out = [];
    const els = [...document.querySelectorAll("p, span, b, small, label, button, td, th, h1, h2, li, dt, dd, summary, select, input, option")].filter((e) => {
      const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    });
    for (const e of els) {
      if (e.closest(".sr")) continue;
      const cs = getComputedStyle(e); const fg = parse(cs.color); if (!fg) continue;
      const bg = bgOf(e); const f = blend(fg, bg);
      const L1 = lum(f), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      const need = large ? 3 : 4.5;
      if (ratio < need) out.push({ text: e.textContent.trim().slice(0, 40), ratio: +ratio.toFixed(2), need, color: cs.color, size });
    }
    return out;
  });
  report.contrast.push(...contrast.map((c) => ({ view: label, ...c })));
  report.structure[label] = await p.evaluate(() => ({ h1: document.querySelectorAll("h1").length, main: !!document.querySelector("main"), header: !!document.querySelector("header"), lang: document.documentElement.lang,
    liveRegions: document.querySelectorAll("[aria-live], [role=status], [role=alert]").length }));
  await p.close();
}
// reflow at 320 CSS px (WCAG 1.4.10)
{ const p = await page(320, 640, true); report.reflow.scrollWidthAt320 = await p.evaluate(() => document.documentElement.scrollWidth); await p.screenshot({ path: join(out, "a11y-320px.png"), fullPage: true }); await p.close(); }

const dedupe = (xs) => { const s = new Set(); return xs.filter((x) => { const k = JSON.stringify({ ...x, view: undefined, id: undefined }); if (s.has(k)) return false; s.add(k); return true; }); };
for (const k of ["names", "unreachable", "noFocusRing", "targetsUnder24", "touchUnder44", "targetsUnder44", "contrast"]) report[k] = dedupe(report[k]);
writeFileSync(join(out, "a11y-report.json"), JSON.stringify(report, null, 2));
const line = (k) => `${k}: ${report[k].length}`;
console.log([line("names"), line("unreachable"), line("noFocusRing"), line("targetsUnder24"), line("touchUnder44"), line("targetsUnder44") + " (mouse view, 24–43 px: AA-compliant, informational)", line("contrast")].join("\n"));
console.log("reflow@320:", report.reflow.scrollWidthAt320, "structure:", JSON.stringify(report.structure));
for (const k of ["names", "unreachable", "noFocusRing", "targetsUnder24", "touchUnder44", "contrast"]) for (const x of report[k].slice(0, 12)) console.log(k, JSON.stringify(x));
console.log("targetsUnder44 (24-43px):", report.targetsUnder44.map((x) => `${x.cls || x.tag}:${x.name}:${x.w}x${x.h}`).slice(0, 30).join(" | "));
await b.close();
const blocking = report.names.length + report.unreachable.length + report.noFocusRing.length + report.targetsUnder24.length + report.touchUnder44.length + report.contrast.length + (report.reflow.scrollWidthAt320 > 320 ? 1 : 0);
console.log(`\nblocking findings: ${blocking}`);
process.exit(blocking ? 1 : 0);
