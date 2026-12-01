// Photo importer for the v1.1.1 recognition benchmark (authored by Claude, 2026-11-29).
// Copies ONE drafter's 15 phone photos, shot in sheet order D01..D05 then T01..T10, into
// bench/frozen-photos/photos/ with the manifest names (D01_A.jpg … T10_A.jpg). Bytes are copied exactly: no resizing,
// re-encoding, rotation or EXIF changes. The originals are never modified. Existing targets are never overwritten.
// It writes bench/frozen-photos/review-<drafter>.html: thumbnails with their new names, so you can check that the
// sheet ID in each photo's top-right corner matches. Reads no answer key and makes no network request.
//   npx tsx bench/import-photos.mts <folder-with-15-jpegs> --drafter A|B [--order name|mtime] [--dry-run]
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SHEETS = ["D01", "D02", "D03", "D04", "D05", "T01", "T02", "T03", "T04", "T05", "T06", "T07", "T08", "T09", "T10"];
/** The live adapters refuse images over 10 MiB of base64, i.e. about 7.5 MiB of JPEG. */
export const MAX_JPEG_BYTES = Math.floor((10 * 1024 * 1024 * 3) / 4);
const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function planImport(src: string, drafter: string, order: "name" | "mtime" = "name") {
  if (drafter !== "A" && drafter !== "B") throw new Error("--drafter must be A or B");
  const files = readdirSync(src).filter((f) => /\.jpe?g$/i.test(f)).map((f) => join(src, f));
  const others = readdirSync(src).filter((f) => !/\.jpe?g$/i.test(f) && !f.startsWith("."));
  if (files.length !== 15)
    throw new Error(`Expected exactly 15 JPEG photos for drafter ${drafter} in ${src}; found ${files.length}.` +
      (others.length ? ` Other files there (HEIC? set the camera to JPEG / "Most compatible"): ${others.slice(0, 5).join(", ")}` : ""));
  files.sort(order === "mtime" ? (a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs || a.localeCompare(b) : (a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const problems: string[] = [];
  const plan = files.map((from, i) => {
    const bytes = readFileSync(from);
    if (!isJpeg(bytes)) problems.push(`${basename(from)} is not a real JPEG (renamed HEIC/PNG?).`);
    if (bytes.length > MAX_JPEG_BYTES) problems.push(`${basename(from)} is ${(bytes.length / 2 ** 20).toFixed(1)} MiB; the limit is ${(MAX_JPEG_BYTES / 2 ** 20).toFixed(1)} MiB. Retake at the camera's standard 12 MP setting (don't resize).`);
    return { from, name: `${SHEETS[i]}_${drafter}.jpg`, bytes: bytes.length };
  });
  return { plan, problems };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const opt = (n: string) => { const i = args.indexOf(n); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const dry = args.includes("--dry-run"); if (dry) args.splice(args.indexOf("--dry-run"), 1);
  const drafter = opt("--drafter") ?? "", order = (opt("--order") ?? "name") as "name" | "mtime";
  const src = args[0];
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "frozen-photos");
  try {
    if (!src || args.length !== 1 || (order !== "name" && order !== "mtime")) throw new Error("Usage: npx tsx bench/import-photos.mts <folder> --drafter A|B [--order name|mtime] [--dry-run]");
    const { plan, problems } = planImport(resolve(src), drafter, order);
    if (problems.length) throw new Error("Nothing copied:\n- " + problems.join("\n- "));
    const out = join(root, "photos"); mkdirSync(out, { recursive: true });
    const clash = plan.filter((p) => existsSync(join(out, p.name))).map((p) => p.name);
    if (clash.length) throw new Error(`Nothing copied: these already exist in ${out}: ${clash.join(", ")}. Move them away first if you are replacing them.`);
    for (const p of plan) console.log(`${basename(p.from)}  →  photos/${p.name}  (${(p.bytes / 2 ** 20).toFixed(1)} MiB)`);
    if (dry) { console.log("Dry run: nothing copied."); process.exit(0); }
    for (const p of plan) copyFileSync(p.from, join(out, p.name), 1 /* COPYFILE_EXCL */);
    const cards = plan.map((p) => `<figure><img src="photos/${p.name}" loading="lazy" alt="${p.name}"><figcaption><b>${p.name.replace(".jpg", "").replace("_", "-")}</b> ← ${esc(basename(p.from))}</figcaption></figure>`).join("\n");
    writeFileSync(join(root, `review-${drafter}.html`), `<!doctype html><meta charset="utf-8"><title>Check drafter ${drafter}</title>
<style>body{font:15px system-ui;margin:16px}figure{display:inline-block;width:230px;margin:6px;vertical-align:top}img{width:100%;image-orientation:from-image;border:1px solid #999}</style>
<h1>Drafter ${drafter}: does each sheet ID (top-right of the page) match the bold name?</h1>
<p>If any is wrong, delete this drafter's 15 files from <code>photos/</code>, fix the order, and import again.</p>
${cards}\n`);
    console.log(`Copied 15 photos for drafter ${drafter}. Now open ${join(root, `review-${drafter}.html`)} and check each sheet ID.`);
  } catch (e) { console.error((e as Error).message); process.exit(1); }
}
