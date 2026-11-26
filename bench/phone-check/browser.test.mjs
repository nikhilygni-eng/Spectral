import assert from "node:assert/strict";
import { chromium, devices } from "playwright";

const browser = await chromium.launch();
try {
  for (const [name, device] of [["desktop", {}], ["Pixel 7 profile", devices["Pixel 7"]]]) {
    const ctx = await browser.newContext({ ...device, offline: true });
    try {
      const page = await ctx.newPage();
      const failures = [];
      const requests = [];
      page.on("pageerror", e => failures.push(e.message));
      page.on("request", r => { if (/^https?:/i.test(r.url())) requests.push(r.url()); });
      await page.goto(new URL("./dist/Spectral_Phone_Check.html", import.meta.url).href);
      const run = page.getByRole("button", { name: "Run checks" });
      if (device.hasTouch) await run.tap();
      else await run.click();
      await page.waitForFunction(() => /^PASS|^FAIL|could not finish/.test(document.querySelector("#status")?.textContent ?? ""), undefined, { timeout: 75_000 });
      const report = JSON.parse(await page.getByLabel("Test result").inputValue());
      assert.equal(report.outcome, "PASS", JSON.stringify(report));
      assert.ok(Number.isFinite(report.loadMs) && report.loadMs >= 0);
      assert.deepEqual(report.cases.map(c => [c.id, c.checks.length]), [["D03", 2], ["T05", 3]]);
      assert.ok(report.cases.every(c => Number.isFinite(c.runMs) && c.runMs >= 0));
      assert.ok(report.cases.flatMap(c => c.checks).every(q => q.relativeError <= 0.01));
      assert.equal(await page.locator("#measurements tr").count(), 5);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.deepEqual(requests, [], "page must work without external requests");
      assert.deepEqual(failures, []);
      console.log(`${name}: 5/5 offline measurements within 1%, engine load ${Math.round(report.loadMs)} ms, ${report.cases.map(c => c.id + " " + Math.round(c.runMs) + " ms").join(", ")}`);
    } finally {
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
