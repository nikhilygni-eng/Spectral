// Answer-box labeller in offline Chromium: desktop and an emulated Pixel 7 profile (touch).
// SYNTHETIC JPEGs only, one stored with EXIF orientation 6. These are browser-profile results, not
// physical-phone results. Then the existing preflight must accept the completed export.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright";
import sharp from "sharp";

const html = fileURLToPath(new URL("./dist/Spectral_Answer_Box_Labeller.html", import.meta.url));
const repo = fileURLToPath(new URL("../..", import.meta.url));
const preflight = (...args) => spawnSync(process.execPath, ["--import", "tsx", join(repo, "recognition/bench/v111-preflight.ts"), ...args], { encoding: "utf8", cwd: join(repo, "recognition") });

// ---- synthetic inputs
const dir = mkdtempSync(join(tmpdir(), "spectral-labeller-"));
const template = preflight("label-template");
assert.equal(template.status, 0, template.stderr);
const labels = JSON.parse(template.stdout);
assert.equal(labels.length, 54);
const manifest = JSON.parse(spawnSync("python3", ["-I", "-c", `
import json, sys, zipfile
print(json.dumps([p["file"] for p in json.loads(zipfile.ZipFile(sys.argv[1]).read("manifest.json"))["photos"]]))`,
  join(repo, "bench/incoming/Spectral_benchmark_kit_v1.1.1.zip")], { encoding: "utf8" }).stdout);
mkdirSync(join(dir, "photos")); mkdirSync(join(dir, "ground_truth"));
const templatePath = join(dir, "template.json");
writeFileSync(templatePath, template.stdout);

// Oriented (as displayed) image 300x400 with a red marker; stored rotated 90° counter-clockwise with EXIF 6.
const ROTATED = labels[0].photo_id;
const MARK = { x0: 0.2, y0: 0.6, x1: 0.7, y1: 0.75 }; // fractions of the oriented image
const W = 300, H = 400;
const markerSvg = (w, h, m) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#d9e4f2"/><rect x="${m.x0 * w}" y="${m.y0 * h}" width="${(m.x1 - m.x0) * w}" height="${(m.y1 - m.y0) * h}" fill="#ff0000"/></svg>`);
const oriented = await sharp(markerSvg(W, H, MARK)).png().toBuffer();
const stored = await sharp(oriented).rotate(270).withMetadata({ orientation: 6 }).jpeg({ quality: 95 }).toBuffer();
const autoOriented = sharp(stored).rotate();
const meta = await sharp(stored).metadata();
assert.deepEqual([meta.width, meta.height, meta.orientation], [400, 300, 6], "stored pixels are landscape with EXIF 6");
const { data, info } = await autoOriented.raw().toBuffer({ resolveWithObject: true });
assert.deepEqual([info.width, info.height], [W, H], "EXIF-applied view is portrait");
const px = (x, y) => data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3);
assert.ok(px(Math.round(0.45 * W), Math.round(0.675 * H))[0] > 200 && px(Math.round(0.45 * W), Math.round(0.675 * H))[1] < 60, "marker is where the oriented layout says");
for (const [i, f] of manifest.entries()) {
  const id = f.split("/").pop().replace(".jpg", "");
  writeFileSync(join(dir, f), id === ROTATED ? stored : await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: i * 8, g: 90, b: 170 } } }).jpeg().toBuffer());
}
writeFileSync(join(dir, "IMG_0001.jpg"), await sharp({ create: { width: 64, height: 64, channels: 3, background: "#123" } }).jpeg().toBuffer());
const testPhotoPaths = manifest.filter((f) => f.includes("/T")).map((f) => join(dir, f));
assert.equal(testPhotoPaths.length, 20);

const browser = await chromium.launch();
const results = [];
try {
  for (const [name, device] of [["desktop Chromium", { viewport: { width: 1280, height: 900 } }], ["Pixel 7 browser profile (emulated, touch)", devices["Pixel 7"]]]) {
    const ctx = await browser.newContext({ ...device, offline: true, acceptDownloads: true });
    const requests = [], errors = [];
    ctx.on("request", (r) => { if (!/^(file|blob|data):/i.test(r.url())) requests.push(r.url()); });
    const touch = !!device.hasTouch;
    try {
      let page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`file://${html}`);
      const dragOn = async (p, from, to, steps = 8) => {
        if (touch) {
          const s = await ctx.newCDPSession(p);
          await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from[0], y: from[1] }] });
          for (let k = 1; k <= steps; k++) await s.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from[0] + ((to[0] - from[0]) * k) / steps, y: from[1] + ((to[1] - from[1]) * k) / steps }] });
          await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await s.detach();
        } else {
          await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(...to, { steps }); await p.mouse.up();
        }
      };

      // Invalid label JSON is refused with a reason.
      const bad = join(dir, `bad-${touch}.json`);
      writeFileSync(bad, JSON.stringify([{ ...labels[0], box: [0.5, 0.5, 0.1, 0.1] }]));
      await page.setInputFiles("#labels", bad);
      await page.getByText(/box must be \[x0, y0, x1, y1\]/).waitFor();

      await page.setInputFiles("#labels", templatePath);
      await page.getByText("Loaded 54 answer lines").waitFor();
      await page.setInputFiles("#photos", [...testPhotoPaths, join(dir, "IMG_0001.jpg")]);
      await page.getByText("IMG_0001.jpg: not a test-photo filename in the manifest; skipped.").waitFor();
      assert.equal(await page.locator("#progress").textContent(), "0 / 54 boxes");
      assert.match(await page.locator("#current").textContent(), new RegExp(`^${ROTATED} · ${labels[0].question_id} \\(1 of 54\\)`));

      // EXIF: the page shows the oriented portrait image.
      await page.waitForFunction(() => document.querySelector("#photo").complete && document.querySelector("#photo").naturalWidth > 0);
      assert.match(await page.locator("#dims").textContent(), /300 × 400 px/);

      // Draw around the marker as displayed, by touch on the phone profile.
      await page.evaluate(() => { window.__types = new Set(); document.querySelector("#overlay").addEventListener("pointerdown", (e) => window.__types.add(e.pointerType)); });
      await page.locator("#scroller").scrollIntoViewIfNeeded();
      const rect = await page.locator("#photo").boundingBox();
      const at = (fx, fy) => [rect.x + fx * rect.width, rect.y + fy * rect.height];
      await dragOn(page, at(MARK.x0, MARK.y0), at(MARK.x1, MARK.y1));
      assert.equal(await page.locator("#progress").textContent(), "1 / 54 boxes");
      assert.deepEqual(await page.evaluate(() => [...window.__types]), [touch ? "touch" : "mouse"], "real pointer type reached the page");
      let box = JSON.parse(await page.locator("#out").inputValue())[0].box;
      const near = (a, b, tol = 0.01) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
      assert.ok(near(box, [MARK.x0, MARK.y0, MARK.x1, MARK.y1]), `drawn box ${box} matches the oriented marker`);
      // Independent check: the screen under the drawn box is the red marker (pixels the browser rendered).
      const shot = await page.screenshot({ clip: { x: at((box[0] + box[2]) / 2, 0)[0] - 2, y: at(0, (box[1] + box[3]) / 2)[1] - 2, width: 4, height: 4 } });
      const centre = await sharp(shot).raw().toBuffer();
      assert.ok(centre[0] > 180 && centre[1] < 110 && centre[2] < 110, `centre pixel is red (${[...centre.subarray(0, 3)]})`);

      // Adjust: drag the bottom-right handle out, then move the whole box.
      await dragOn(page, at(MARK.x1, MARK.y1), at(MARK.x1 + 0.1, MARK.y1 + 0.05));
      box = JSON.parse(await page.locator("#out").inputValue())[0].box;
      assert.ok(near(box, [MARK.x0, MARK.y0, MARK.x1 + 0.1, MARK.y1 + 0.05], 0.015), `resized ${box}`);
      const before = box;
      await dragOn(page, at(0.4, 0.68), at(0.4, 0.58));
      box = JSON.parse(await page.locator("#out").inputValue())[0].box;
      assert.ok(near(box, [before[0], before[1] - 0.1, before[2], before[3] - 0.1], 0.015), `moved ${box}`);
      // A tap is not a box.
      if (touch) await page.touchscreen.tap(...at(0.1, 0.1)); else await page.mouse.click(...at(0.1, 0.1));
      assert.deepEqual(JSON.parse(await page.locator("#out").inputValue())[0].box, box);

      // Second line by the coordinate fields; then save partial work.
      await page.getByRole("button", { name: "Next unlabelled" }).click();
      for (const [k, v] of Object.entries({ x0: "0.1", y0: "0.2", x1: "0.6", y1: "0.3" })) { await page.locator(`#${k}`).fill(v); await page.locator(`#${k}`).dispatchEvent("change"); }
      assert.equal(await page.locator("#progress").textContent(), "2 / 54 boxes");
      const partialDl = page.waitForEvent("download");
      await page.getByRole("button", { name: "Save answer_boxes.json" }).click();
      const partialPath = join(dir, `partial-${touch}.json`);
      await (await partialDl).saveAs(partialPath);
      const partial = JSON.parse(readFileSync(partialPath, "utf8"));
      assert.deepEqual(partial.map((r) => `${r.photo_id}/${r.question_id}`), labels.map((r) => `${r.photo_id}/${r.question_id}`), "same rows, same order");
      assert.equal(partial.filter((r) => r.box).length, 2);
      assert.ok(partial.slice(2).every((r) => r.box === null));
      assert.deepEqual(Object.keys(partial[0]), ["photo_id", "question_id", "box"]);

      // Resume in a fresh page from the exported file.
      await page.close();
      page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`file://${html}`);
      await page.setInputFiles("#labels", partialPath);
      await page.getByText("Loaded 54 answer lines").waitFor();
      await page.getByText("2 already have boxes").waitFor();
      await page.setInputFiles("#photos", testPhotoPaths);
      assert.equal(await page.locator("#progress").textContent(), "2 / 54 boxes");
      assert.match(await page.locator("#current").textContent(), /\(3 of 54\)/, "resumes at the first unlabelled line");

      // Finish the rest with the coordinate fields.
      for (let i = 2; i < 54; i++) {
        await page.locator("#item").selectOption(String(i));
        const y = 0.05 + (i % 9) * 0.1;
        for (const [k, v] of Object.entries({ x0: 0.05, y0: y, x1: 0.9, y1: y + 0.06 })) { await page.locator(`#${k}`).fill(String(v)); await page.locator(`#${k}`).dispatchEvent("change"); }
      }
      assert.equal(await page.locator("#progress").textContent(), "54 / 54 boxes");
      const finalDl = page.waitForEvent("download");
      await page.getByRole("button", { name: "Save answer_boxes.json" }).click();
      const finalPath = join(dir, "ground_truth", "answer_boxes.json");
      await (await finalDl).saveAs(finalPath);

      // The existing preflight accepts the completed export.
      const check = preflight("check", dir, "--json");
      const report = JSON.parse(check.stdout);
      assert.equal(check.status, 0, check.stdout + check.stderr);
      assert.deepEqual([report.inputsValid, report.answerBoxes.valid, report.answerBoxes.required, report.missingAnswerBoxes.length], [true, 54, 54, 0]);
      const rotated = report.photos.find((p) => p.id === ROTATED);
      assert.deepEqual([rotated.width, rotated.height], [W, H], "preflight applies the same EXIF orientation as the page");
      rmSync(finalPath);

      // Phone layout: no sideways scroll, 44 px targets.
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no horizontal scroll");
      const small = await page.evaluate(() => [...document.querySelectorAll("button, select, label.file, input[type=number]")].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44).map((e) => e.id || e.textContent));
      assert.deepEqual(small, [], "touch targets at least 44 px tall");

      if (process.env.LABELLER_SHOTS) { await page.locator("#item").selectOption("0"); await page.waitForTimeout(200); await page.screenshot({ path: join(process.env.LABELLER_SHOTS, `labeller-${touch ? "pixel7" : "desktop"}.png`) }); }
      assert.deepEqual(requests, [], "zero external requests");
      assert.deepEqual(errors, []);
      results.push(`${name}: PASS (EXIF-6 photo shown 300×400, touch=${touch}, box drawn/resized/moved, partial save + resume, 54/54 export accepted by preflight, 0 external requests)`);
    } finally {
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
for (const r of results) console.log(r);
console.log("These are browser-profile results. Physical-phone results are not measured here.");
