// Authored by Claude. Preprocessing tests on SYNTHETIC images rendered at test time.
// These images test image operations only. They are never stored and never used as benchmark data.
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { prepareImage, sniff, PreprocessError, flatField, measure, THRESHOLDS } from "../server/preprocess.ts";

const SKETCH = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000">
  <rect width="1600" height="1000" fill="#f4f1ea"/>
  <g fill="none" stroke="#333" stroke-width="7" stroke-linecap="round">
    <path d="M200 300 H500 M700 300 H1300 V700 H200 V300"/>
    <path d="M500 300 l25 -40 l50 80 l50 -80 l50 80 l25 -40"/>
    <circle cx="200" cy="500" r="70"/><path d="M1300 450 v100 M1260 470 h80 M1260 530 h80"/>
  </g>
  <g font-family="sans-serif" font-size="60" fill="#333"><text x="560" y="230">1k</text><text x="60" y="520">5V</text><text x="1340" y="520">10u</text></g>
</svg>`;
const base = () => sharp(Buffer.from(SKETCH)).jpeg({ quality: 92 }).toBuffer();

test("sniff uses magic bytes, not names", async () => {
  assert.equal(sniff(await base()), "jpeg");
  assert.equal(sniff(await sharp(Buffer.from(SKETCH)).png().toBuffer()), "png");
  assert.equal(sniff(await sharp(Buffer.from(SKETCH)).webp().toBuffer()), "webp");
  assert.equal(sniff(new TextEncoder().encode("<html>not an image</html>")), null);
  assert.equal(sniff(new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2, 3, 4, 5, 6, 7, 8])), null); // %PDF
});

test("clean sketch: default keeps up to 2576 px (high-res tier), 1568 on request; JPEG, no warnings, not enhanced", async () => {
  const big = await sharp(Buffer.from(SKETCH)).resize(3200).jpeg().toBuffer();
  assert.equal((await prepareImage(big)).width, 2576);
  assert.equal((await prepareImage(big, { longEdge: 1568 })).width, 1568);
  const p = await prepareImage(await base());
  assert.equal(p.width, 1600, "never enlarged");
  assert.equal(p.mediaType, "image/jpeg");
  assert.deepEqual(p.quality.warnings, [], JSON.stringify(p.quality));
  assert.equal(p.quality.enhanced, false);
});

test("blurred photo is detected", async () => {
  const sharpQ = (await prepareImage(await base())).quality.blurScore;
  const blurred = await sharp(await base()).blur(8).jpeg().toBuffer();
  const q = (await prepareImage(blurred)).quality;
  assert.ok(q.blurScore < THRESHOLDS.blur && sharpQ > THRESHOLDS.blur, `sharp ${sharpQ} vs blurred ${q.blurScore}`);
  assert.ok(q.warnings.some((w) => /blurry/.test(w)));
});

test("shadow gradient is detected and flattened", async () => {
  const shadow = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#3a3a3a"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/></svg>`);
  const shadowed = await sharp(await base()).composite([{ input: shadow, blend: "multiply" }]).jpeg().toBuffer();
  const p = await prepareImage(shadowed);
  assert.ok(p.quality.unevenness > THRESHOLDS.uneven, `unevenness ${p.quality.unevenness}`);
  assert.equal(p.quality.enhanced, true);
  // after flat-field, the large-scale background is much more even
  const raw = await sharp(Buffer.from(p.base64, "base64")).greyscale().raw().toBuffer({ resolveWithObject: true });
  const after = measure(new Uint8Array(raw.data), raw.info.width, raw.info.height);
  assert.ok(after.unevenness < p.quality.unevenness / 2, `before ${p.quality.unevenness} after ${after.unevenness}`);
});

test("dark photo is detected", async () => {
  const dark = await sharp(await base()).linear(0.22, 0).jpeg().toBuffer();
  assert.ok((await prepareImage(dark)).quality.warnings.some((w) => /dark/.test(w)));
});

test("EXIF orientation is applied and ALL metadata (incl. GPS) is stripped", async () => {
  const withExif = await sharp(await base()).withMetadata({ orientation: 6 }).withExif({ IFD0: { Make: "TestPhone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "13/1 5/1 0/1" } }).jpeg().toBuffer();
  const metaIn = await sharp(withExif).metadata();
  assert.equal(metaIn.orientation, 6);
  assert.ok(metaIn.exif && metaIn.exif.length > 0);
  const p = await prepareImage(withExif);
  // orientation 6 = rotate 90°: the 1600x1000 landscape becomes portrait
  assert.ok(p.height > p.width, `${p.width}x${p.height}`);
  const metaOut = await sharp(Buffer.from(p.base64, "base64")).metadata();
  assert.equal(metaOut.exif, undefined);
  assert.equal(metaOut.xmp, undefined);
  assert.ok(metaOut.orientation === undefined || metaOut.orientation === 1);
});

test("rejects: non-image, truncated, too small, decompression bomb", async () => {
  const code = async (b: Uint8Array, o = {}) => { try { await prepareImage(b, o); return "ok"; } catch (e) { return (e as PreprocessError).code; } };
  assert.equal(await code(new TextEncoder().encode("not an image at all, sorry")), "UNSUPPORTED_FORMAT");
  const j = await base();
  assert.equal(await code(j.subarray(0, 400)), "DECODE_FAILED");
  assert.equal(await code(await sharp(Buffer.from(SKETCH)).resize(200).jpeg().toBuffer()), "TOO_SMALL");
  assert.equal(await code(j, { maxInputPixels: 1000 * 1000 }), "TOO_MANY_PIXELS");
});

test("flatField maps a gradient background to near-uniform white", () => {
  const W = 200, H = 100, g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = 60 + Math.round((x / W) * 180);
  const out = flatField(g, W, H);
  const left = out[50 * W + 40], right = out[50 * W + 160];
  assert.ok(Math.abs(left - right) < 40, `${left} vs ${right}`);
});

test("REGRESSION: a crisp line drawing on white paper is not reported as faint (contrast = paper - ink)", async () => {
  const q = (await prepareImage(await base())).quality;
  assert.ok(q.contrast > 120, `contrast ${q.contrast}`);
  const faint = await sharp(Buffer.from(SKETCH.replaceAll("#333", "#d8d4cc"))).jpeg().toBuffer();
  const qf = (await prepareImage(faint)).quality;
  assert.ok(qf.contrast < THRESHOLDS.lowContrast && qf.warnings.some((w) => /faint/.test(w)), `faint contrast ${qf.contrast}`);
});
