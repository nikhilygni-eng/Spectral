// Tests for bench/import-photos.mts with SYNTHETIC images in a temp folder (tool test, not benchmark data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { planImport, SHEETS, MAX_JPEG_BYTES } from "../../bench/import-photos.mts";

const jpeg = (i: number) => sharp({ create: { width: 20, height: 20, channels: 3, background: { r: i * 10, g: 0, b: 0 } } }).jpeg().toBuffer();

test("15 photos map in sheet order to manifest names; natural sort by name", async (t) => {
  const d = mkdtempSync(join(tmpdir(), "spectral-import-")); t.after(() => rmSync(d, { recursive: true, force: true }));
  for (let i = 1; i <= 15; i++) writeFileSync(join(d, `IMG_${i}.jpg`), await jpeg(i));
  const { plan, problems } = planImport(d, "B");
  assert.deepEqual(problems, []);
  assert.deepEqual(plan.map((p) => p.name), SHEETS.map((s) => `${s}_B.jpg`));
  assert.ok(plan[1].from.endsWith("IMG_2.jpg") && plan[9].from.endsWith("IMG_10.jpg"), "IMG_10 sorts after IMG_9");
});

test("wrong count, wrong drafter, fake JPEG and oversize are refused", async (t) => {
  const d = mkdtempSync(join(tmpdir(), "spectral-import-")); t.after(() => rmSync(d, { recursive: true, force: true }));
  for (let i = 1; i <= 14; i++) writeFileSync(join(d, `p${String(i).padStart(2, "0")}.jpg`), await jpeg(i));
  writeFileSync(join(d, "x.heic"), "x");
  assert.throws(() => planImport(d, "A"), /Expected exactly 15 JPEG.*found 14.*x\.heic/s);
  assert.throws(() => planImport(d, "C"), /A or B/);
  writeFileSync(join(d, "p15.jpg"), Buffer.from("PNG pretending"));
  assert.match(planImport(d, "A").problems.join(), /p15\.jpg is not a real JPEG/);
  writeFileSync(join(d, "p15.jpg"), Buffer.concat([await jpeg(15), Buffer.alloc(MAX_JPEG_BYTES)]));
  assert.match(planImport(d, "A").problems.join(), /p15\.jpg is .* MiB; the limit/);
});
