// Run with Bun. Packages the answer-box labeller as one offline HTML file.
// It embeds only the frozen manifest's test-photo IDs and filenames (no answer key, no labels).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readModelSideInputs } from "../../recognition/bench/v111-model-inputs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const { photos } = readModelSideInputs();
const js = readFileSync(join(here, "page.js"), "utf8");
const script = `const MANIFEST_TEST_PHOTOS = ${JSON.stringify(photos)};\n${js}`;
const html = readFileSync(join(here, "template.html"), "utf8").replace("/* PAGE_SCRIPT */", () => script.replace(/<\/script/gi, "<\\/script"));
const path = join(here, "dist", "Spectral_Answer_Box_Labeller.html");
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, html);
console.log(`${path} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KiB)`);
