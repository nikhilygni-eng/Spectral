// Progress stepper e2e (Kiro-generated, updated for R5 mobile coverage and R3 aria fixes).
// Verifies all five steps (Upload, Recognize, Correct, Simulate, Check) display the correct state
// and marks under every workflow condition. Covers R1–R5.
// Usage: bun build.mjs && npx tsx e2e-stepper.mts [outdir]
import { chromium, devices, type Page } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));
const FILE = pathToFileURL(join(here, "dist/index.html")).href;
const out = process.argv[2] || join(here, "shots-stepper");
mkdirSync(out, { recursive: true });

const results: Array<{ name: string; ok: boolean; detail: string }> = [];
const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`);
};

const txt = (p: Page, sel: string) => p.locator(sel).first().innerText().catch(() => "");

/**
 * Reads the accessible name of each step <li> as an AT would compute it.
 * Uses aria-label when present (skipped/checked steps); otherwise the visible text content.
 */
async function liAccessibleNames(p: Page): Promise<string[]> {
  return p.locator(".steps li").evaluateAll((lis) =>
    lis.map((li) => {
      const explicit = li.getAttribute("aria-label");
      if (explicit) return explicit;
      return (li.textContent ?? "").replace(/\s+/g, " ").trim();
    })
  );
}

/** Reads step aria-current attribute for all 5 steps. */
async function currents(p: Page): Promise<Array<string | null>> {
  return p.locator(".steps li").evaluateAll((lis) => lis.map((li) => li.getAttribute("aria-current")));
}

/** Reads visible badge text (inside .n) for all 5 steps. */
async function visibleBadges(p: Page): Promise<string[]> {
  return p.locator(".steps .n").evaluateAll((ns) => ns.map((n) => n.textContent?.trim() ?? ""));
}

/**
 * Checks whether the current step's label text is visually rendered (font-size > 0).
 * Returns { label, fontSize } of the first step whose font-size > 0 and whose text matches the
 * expected current-step label pattern.
 */
async function currentLabelVisible(p: Page): Promise<{ label: string; fontSize: string } | null> {
  const items = await p.locator(".steps li").evaluateAll((lis) =>
    lis.map((li) => {
      const cs = getComputedStyle(li);
      return { text: (li.textContent ?? "").replace(/\s+/g, " ").trim(), fontSize: cs.fontSize };
    })
  );
  const found = items.find((it) => parseFloat(it.fontSize) > 0 && /Correct|Simulate|Check/.test(it.text));
  return found ?? null;
}

async function grade(p: Page, answer: string) {
  await p.locator("#ans").fill(answer);
  await p.locator(".check button.primary").click();
  await p.waitForFunction(
    () => !/Cross-checking…|Checking/.test(document.querySelector(".check")?.textContent ?? ""),
    undefined,
    { timeout: 10_000 }
  );
  await p.waitForTimeout(300);
}

async function confirmR4(p: Page, tap = false) {
  if (!(await p.getByRole("button", { name: /^10 kΩ/ }).isVisible())) {
    tap ? await p.getByRole("button", { name: /^R4,/ }).tap() : await p.getByRole("button", { name: /^R4,/ }).click();
  }
  tap ? await p.getByRole("button", { name: /^10 kΩ/ }).tap() : await p.getByRole("button", { name: /^10 kΩ/ }).click();
  await p.waitForTimeout(400);
}

const b = await chromium.launch();

// ---- A: Wheatstone bridge workflow (sample source) — desktop 1366px ----
{
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" && !/fonts\.g|ERR_TUNNEL|net::ERR|status of (4|5)\d\d/.test(m.text())) errs.push(m.text());
  });
  await p.goto(FILE + "#/workspace/sample/bridge");
  await p.waitForTimeout(800);

  // R3: sample source → steps 1–2 show "skipped, built-in sample" accessible names and "–" badges
  let names = await liAccessibleNames(p);
  let visible = await visibleBadges(p);
  check(
    "[desktop] R3: steps 1–2 accessible names say skipped, built-in sample",
    names[0] === "Upload: skipped, built-in sample" && names[1] === "Recognize: skipped, built-in sample",
    `names: ${names.slice(0, 2).join(" | ")}`
  );
  check(
    "[desktop] R3: steps 1–2 show – badge (not ✓)",
    visible[0] === "–" && visible[1] === "–",
    `visible: ${visible.slice(0, 2).join(", ")}`
  );

  // Before confirming: flags remain → step 3 current
  let curr = await currents(p);
  check("[desktop] step 3 (Correct) is current when flags remain", curr[2] === "step", `currents: ${curr.join(", ")}`);

  // R1: Confirm R4 as 10 kΩ → no flags → step 4 current
  await confirmR4(p);
  curr = await currents(p);
  check("[desktop] R1: after resolving flags, step 4 (Simulate) is current", curr[3] === "step", `currents: ${curr.join(", ")}`);

  // R1 + R2: correct verdict → step 5 current, aria-current=step, ✓ badge, accessible name
  await grade(p, "6.67");
  curr = await currents(p);
  names = await liAccessibleNames(p);
  visible = await visibleBadges(p);
  check("[desktop] R1: correct verdict → step 5 aria-current=step", curr[4] === "step", `currents: ${curr.join(", ")}`);
  check("[desktop] R2: correct verdict → ✓ badge", visible[4] === "✓", `visible: ${visible[4]}`);
  check("[desktop] R2: correct verdict → accessible name 'Check: correct'", names[4] === "Check: correct", `name: ${names[4]}`);

  // R2: incorrect verdict → ✗ badge
  await grade(p, "3.14");
  names = await liAccessibleNames(p);
  visible = await visibleBadges(p);
  check("[desktop] R2: incorrect verdict → ✗ badge", visible[4] === "✗", `visible: ${visible[4]}`);
  check("[desktop] R2: incorrect verdict → accessible name 'Check: incorrect'", names[4] === "Check: incorrect", `name: ${names[4]}`);

  // Reset to fresh bridge (with one flag) and trigger a withheld verdict
  await p.locator("#sample").selectOption("rc");
  await p.waitForTimeout(400);
  await p.locator("#sample").selectOption("bridge");
  await p.waitForTimeout(500);
  curr = await currents(p);
  check("[desktop] R4: flags reappear after reset → step 3 current", curr[2] === "step", `currents: ${curr.join(", ")}`);
  check("[desktop] R4: step 5 not current after reset", curr[4] === null && (await visibleBadges(p))[4] === "5");

  // Withheld: grade with R4 unconfirmed → step 5 checked with !
  await grade(p, "6.67");
  names = await liAccessibleNames(p);
  visible = await visibleBadges(p);
  const verdictText = await txt(p, ".verdict");
  check(
    "[desktop] R2: withheld verdict → ! badge",
    /Not judging yet/.test(verdictText) && visible[4] === "!",
    `verdict: ${verdictText.slice(0, 60)}, visible: ${visible[4]}`
  );
  check("[desktop] R2: withheld verdict → accessible name 'Check: verdict withheld'", names[4] === "Check: verdict withheld", `name: ${names[4]}`);

  // R4: edit after check → returns to step 3 (flags still present)
  const r2 = p.getByLabel(/R2 value in/);
  await p.getByRole("tab", { name: "Parts list" }).click();
  await r2.fill("1k");
  await r2.press("Enter");
  await p.waitForTimeout(300);
  curr = await currents(p);
  check("[desktop] R4: edit after check (flags present) → step 3 current", curr[2] === "step" && curr[4] === null);

  // R4: confirm R4, grade, then edit → returns to step 4 (no flags)
  await confirmR4(p);
  await p.getByRole("tab", { name: "Node voltages" }).click();
  await grade(p, "5.19");
  curr = await currents(p);
  check("[desktop] step 5 current after all confirmed and graded", curr[4] === "step");
  await p.getByRole("tab", { name: "Parts list" }).click();
  await r2.fill("2k");
  await r2.press("Enter");
  await p.waitForTimeout(300);
  curr = await currents(p);
  check("[desktop] R4: edit after check (no flags) → step 4 current", curr[3] === "step" && curr[4] === null);

  await p.screenshot({ path: join(out, "stepper-desktop-1366.png"), fullPage: true });
  await ctx.close();
}

// ---- B: Explicit mobile viewport widths: 360, 390, 412 px ----
// For each width, test: no horizontal overflow, current label visible, and after grading correct /
// incorrect / withheld the step-5 label (Check) stays visible and the badge shows the right mark.
for (const W of [360, 390, 412]) {
  const ctx = await b.newContext({ viewport: { width: W, height: 844 }, hasTouch: true });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(FILE + "#/workspace/sample/bridge");
  await p.waitForTimeout(800);

  // No horizontal overflow
  const sw = await p.evaluate(() => document.documentElement.scrollWidth);
  const vw = await p.evaluate(() => document.documentElement.clientWidth);
  check(`[${W}px] R5: no horizontal overflow`, sw <= vw, `scrollWidth=${sw}, viewport=${vw}`);

  // Current label visible before grading (step 3 — Correct)
  let found = await currentLabelVisible(p);
  check(`[${W}px] R5: step 3 label visible before grading`, !!found && /Correct/.test(found.text), `found: ${JSON.stringify(found)}`);

  // Confirm R4 → step 4 Simulate
  await confirmR4(p, true);
  found = await currentLabelVisible(p);
  check(`[${W}px] R5: step 4 label visible after confirmation`, !!found && /Simulate/.test(found.text), `found: ${JSON.stringify(found)}`);

  // Correct verdict — step 5 Check label must remain visible
  await grade(p, "6.67");
  found = await currentLabelVisible(p);
  let visible = await visibleBadges(p);
  let curr = await currents(p);
  check(`[${W}px] R5: Check label visible after correct verdict`, !!found && /Check/.test(found.text), `found: ${JSON.stringify(found)}`);
  check(`[${W}px] R2: correct → ✓ badge at ${W}px`, visible[4] === "✓" && curr[4] === "step");
  const sw2 = await p.evaluate(() => document.documentElement.scrollWidth);
  check(`[${W}px] R5: no overflow after correct verdict`, sw2 <= W, `scrollWidth=${sw2}`);

  // Incorrect verdict — Check label must remain visible
  await grade(p, "1.23");
  found = await currentLabelVisible(p);
  visible = await visibleBadges(p);
  check(`[${W}px] R5: Check label visible after incorrect verdict`, !!found && /Check/.test(found.text), `found: ${JSON.stringify(found)}`);
  check(`[${W}px] R2: incorrect → ✗ badge at ${W}px`, visible[4] === "✗");
  const sw3 = await p.evaluate(() => document.documentElement.scrollWidth);
  check(`[${W}px] R5: no overflow after incorrect verdict`, sw3 <= W, `scrollWidth=${sw3}`);

  // Withheld verdict — reset and grade with unconfirmed R4
  await p.locator("#sample").selectOption("rc");
  await p.waitForTimeout(300);
  await p.locator("#sample").selectOption("bridge");
  await p.waitForTimeout(400);
  await grade(p, "6.67");
  found = await currentLabelVisible(p);
  visible = await visibleBadges(p);
  check(`[${W}px] R5: Check label visible after withheld verdict`, !!found && /Check/.test(found.text), `found: ${JSON.stringify(found)}`);
  check(`[${W}px] R2: withheld → ! badge at ${W}px`, visible[4] === "!");
  const sw4 = await p.evaluate(() => document.documentElement.scrollWidth);
  check(`[${W}px] R5: no overflow after withheld verdict`, sw4 <= W, `scrollWidth=${sw4}`);

  await p.screenshot({ path: join(out, `stepper-mobile-${W}.png`), fullPage: true });
  await ctx.close();
}

// ---- C: Accessibility semantics — AT-visible names for all step states ----
{
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(FILE + "#/workspace/sample/bridge");
  await p.waitForTimeout(800);

  // Skipped steps: AT computes aria-label on <li>
  const namesBeforeGrade = await liAccessibleNames(p);
  check("[aria] step 1 (skipped): AT name is 'Upload: skipped, built-in sample'", namesBeforeGrade[0] === "Upload: skipped, built-in sample", `name: ${namesBeforeGrade[0]}`);
  check("[aria] step 2 (skipped): AT name is 'Recognize: skipped, built-in sample'", namesBeforeGrade[1] === "Recognize: skipped, built-in sample", `name: ${namesBeforeGrade[1]}`);

  // Badges are aria-hidden; the AT name comes only from <li> aria-label or text content
  const badgesHidden = await p.locator(".steps .n").evaluateAll((ns) => ns.map((n) => n.getAttribute("aria-hidden")));
  check("[aria] all badges are aria-hidden (name comes from <li> not the glyph)", badgesHidden.every((v) => v === "true"), `hidden: ${badgesHidden.join(", ")}`);

  // Confirm R4 and grade correct
  await confirmR4(p);
  await grade(p, "6.67");

  // aria-current on step 5
  const ariaCurrent = await p.locator(".steps li").nth(4).getAttribute("aria-current");
  check("[aria] step 5 has aria-current=step when checked", ariaCurrent === "step");

  // AT names for checked step and done steps
  const namesAfterGrade = await liAccessibleNames(p);
  check("[aria] step 5 (correct): AT name is 'Check: correct'", namesAfterGrade[4] === "Check: correct", `name: ${namesAfterGrade[4]}`);
  // Steps 3+4 are done; their ✓ badge is aria-hidden, so the status is in the name (Claude review fix, 2026-12-01)
  check("[aria] step 3 (done): AT name is 'Correct: done'", namesAfterGrade[2] === "Correct: done", `name: ${namesAfterGrade[2]}`);
  check("[aria] step 4 (done): AT name is 'Simulate: done'", namesAfterGrade[3] === "Simulate: done", `name: ${namesAfterGrade[3]}`);

  await ctx.close();
}

// ---- D: Page errors ----
check("no page errors during stepper tests", errs.length === 0, errs.slice(0, 3).join(" | "));

await b.close();

const pass = results.filter((r) => r.ok).length;
writeFileSync(join(out, "e2e-stepper-results.json"), JSON.stringify({ pass, total: results.length, results }, null, 2));
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
