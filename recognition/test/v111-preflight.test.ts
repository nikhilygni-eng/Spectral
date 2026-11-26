import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { ORIGINAL_ARCHIVE, preflightV111 } from "../bench/v111-preflight.ts";

const devIds = Array.from({ length: 5 }, (_, i) => `D0${i + 1}`).flatMap(id => [`${id}_A`, `${id}_B`]);
const testIds = Array.from({ length: 10 }, (_, i) => `T${String(i + 1).padStart(2, "0")}`).flatMap(id => [`${id}_A`, `${id}_B`]);

test("empty frozen-v1.1.1 input tree reports the three missing counts", async t => {
  const dir = mkdtempSync(join(tmpdir(), "spectral-empty-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const report = await preflightV111(dir);
  assert.equal(report.inputsValid, false);
  assert.deepEqual(report.dev, { valid: 0, required: 10 });
  assert.deepEqual(report.test, { valid: 0, required: 20 });
  assert.deepEqual(report.answerBoxes, { valid: 0, required: 54 });
  assert.equal(report.problems.length, 31);
});

test("the canonical input check verifies JPEGs and catches duplicate files and bad labels", async t => {
  const dir = mkdtempSync(join(tmpdir(), "spectral-synthetic-fixture-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "photos"));
  mkdirSync(join(dir, "ground_truth"));
  const labelsPath = join(dir, "ground_truth", "answer_boxes.json");
  // Temporary synthetic files exercise the format. They are never benchmark data.
  for (const [n, id] of [...devIds, ...testIds].entries()) {
    const jpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: n * 7, g: 60, b: 120 } } })
      .jpeg().toBuffer();
    writeFileSync(join(dir, "photos", `${id}.jpg`), jpeg);
  }
  const required = testIds.filter(id => id !== "T09_B" && id !== "T10_B");
  const labels = required.flatMap(photo_id => ["Q1", "Q2", "Q3"].map((question_id, i) => ({
    photo_id, question_id, box: [0.05, 0.5 + 0.1 * i, 0.90, 0.58 + 0.1 * i],
  })));
  writeFileSync(labelsPath, JSON.stringify(labels));
  const good = await preflightV111(dir);
  assert.equal(good.inputsValid, true);
  assert.equal(good.dev.valid, 10);
  assert.equal(good.test.valid, 20);
  assert.equal(good.answerBoxes.valid, 54);
  assert.match(good.answerBoxes.sha256 ?? "", /^[0-9a-f]{64}$/);
  assert.equal(new Set(good.photos.map(x => x.sha256)).size, 30);

  writeFileSync(join(dir, "photos", "D01_B.jpg"), readFileSync(join(dir, "photos", "D01_A.jpg")));
  writeFileSync(join(dir, "photos", "T10_B.jpg"), "not a photo");
  labels[0].box = [0.6, 0.2, 0.2, 0.4];
  const missing = labels.pop()!;
  writeFileSync(labelsPath, JSON.stringify([...labels, labels[2], { ...missing, photo_id: "T10_B" }]));
  const bad = await preflightV111(dir);
  assert.equal(bad.inputsValid, false);
  assert.equal(bad.dev.valid, 9);
  assert.equal(bad.test.valid, 19);
  assert.equal(bad.answerBoxes.valid, 51);
  assert.match(bad.problems.join("\n"), /D01_B.*duplicates D01_A/);
  assert.match(bad.problems.join("\n"), /T10_B.*expected JPEG/);
  assert.match(bad.problems.join("\n"), /T01_A\/Q1.*coordinates/);
  assert.match(bad.problems.join("\n"), /T01_A\/Q3.*duplicate/);
  assert.match(bad.problems.join("\n"), /unexpected photo or question ID/);
  assert.match(bad.problems.join("\n"), /T10_A\/Q3.*missing/);
});

test("a changed archive is refused before processing inputs", async t => {
  const dir = mkdtempSync(join(tmpdir(), "spectral-wrong-archive-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const archive = join(dir, "changed.zip");
  writeFileSync(archive, Buffer.concat([readFileSync(ORIGINAL_ARCHIVE), Buffer.from("changed")]));
  await assert.rejects(preflightV111(dir, archive), /archive SHA-256 mismatch/);
});
