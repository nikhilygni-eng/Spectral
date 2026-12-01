// Run with Bun. Builds bench/mobile-intake/dist/Spectral_Mobile_Intake.zip (and the same files unpacked,
// for the CI artifact). Sources: the frozen v1.1.1 archive (print PDFs and INSTRUCTIONS.md, byte for byte;
// manifest photo list), the existing label-template command, and the existing labeller build.
// Never included: ground_truth/ (answer key, reference netlists, verification), credentials, photos.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ORIGINAL_ARCHIVE, readV111Archive } from "../../recognition/bench/v111-preflight.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
export const NAME = "Spectral_Mobile_Intake";
const dist = join(here, "dist"), stage = join(dist, NAME), zipPath = join(dist, `${NAME}.zip`);
const sha = (b) => createHash("sha256").update(b).digest("hex");

// 1. From the frozen kit: only these three files, and the manifest's photo list.
const kit = readV111Archive(ORIGINAL_ARCHIVE, `
import base64
take = ["print/Spectral_worksheets_15_circuits.pdf", "print/Answer_scripts_drafter_A_and_B.pdf", "INSTRUCTIONS.md"]
manifest = json.loads(kit.read("manifest.json"))
print(json.dumps({
    "files": {n: base64.b64encode(kit.read(n)).decode() for n in take},
    "photos": [{k: p[k] for k in ("photo_id", "file", "split", "circuit", "drafter", "has_written_answers", "answer_count", "lighting")} for p in manifest["photos"]],
}))
`);
// 2. The existing label-template command, byte for byte.
const template = execFileSync("node", ["--import", "tsx", join(repo, "recognition/bench/v111-preflight.ts"), "label-template"], { cwd: join(repo, "recognition") });
// 3. The existing labeller build.
execFileSync(process.execPath, [join(repo, "bench/label-tool/build.mjs")], { stdio: "inherit" });
const labeller = readFileSync(join(repo, "bench/label-tool/dist/Spectral_Answer_Box_Labeller.html"));

// 4. The checklist, from the manifest.
const photos = kit.photos;
const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csv = [["done", "filename", "photo_id", "split", "sheet", "drafter", "lighting", "written_answers", "answer_lines"],
  ...photos.map((p) => ["", p.file.split("/").pop(), p.photo_id, p.split === "dev" ? "development" : "test", p.circuit, p.drafter, p.lighting, p.has_written_answers ? "yes" : "no", p.answer_count])]
  .map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
const block = (split, title) => [title, ...photos.filter((p) => p.split === split).map((p) =>
  `[ ] ${p.file.split("/").pop().padEnd(10)} drafter ${p.drafter}  ${p.has_written_answers ? `${p.answer_count} answer line${p.answer_count === 1 ? "" : "s"}` : "no answers"}\n      light: ${p.lighting}`)];
const dev = photos.filter((p) => p.split === "dev").length, test = photos.filter((p) => p.split === "test").length;
const txt = [`PHOTO CHECKLIST - ${photos.length} JPEGs (${dev} development, ${test} test)`,
  "Rename each photo exactly as shown. Tick when taken.", "",
  ...block("dev", `DEVELOPMENT PHOTOS (${dev}) - not labelled`), "",
  ...block("test", `TEST PHOTOS (${test}) - label these in the labeller`), ""].join("\n");

const files = new Map([
  ["START_HERE.txt", readFileSync(join(here, "START_HERE.txt"))],
  ["print/Spectral_worksheets_15_circuits.pdf", Buffer.from(kit.files["print/Spectral_worksheets_15_circuits.pdf"], "base64")],
  ["print/Answer_scripts_drafter_A_and_B.pdf", Buffer.from(kit.files["print/Answer_scripts_drafter_A_and_B.pdf"], "base64")],
  ["kit/INSTRUCTIONS.md", Buffer.from(kit.files["INSTRUCTIONS.md"], "base64")],
  ["photo_checklist.txt", Buffer.from(txt)],
  ["photo_checklist.csv", Buffer.from(csv)],
  ["answer_boxes.json", template],
  ["Spectral_Answer_Box_Labeller.html", labeller],
]);
const archiveSha = sha(readFileSync(ORIGINAL_ARCHIVE));
files.set("SHA256SUMS.txt", Buffer.from(
  `# ${NAME}: frozen kit v1.1.1 (archive SHA-256 ${archiveSha})\n` +
  [...files].map(([n, b]) => `${sha(b)}  ${n}`).join("\n") + "\n"));

rmSync(stage, { recursive: true, force: true }); rmSync(zipPath, { force: true });
for (const [n, b] of files) { mkdirSync(dirname(join(stage, n)), { recursive: true }); writeFileSync(join(stage, n), b); }
// Deterministic ZIP: fixed order and timestamps, deflate.
execFileSync("python3", ["-I", "-c", `
import os, sys, zipfile
stage, out, names = sys.argv[1], sys.argv[2], sys.argv[3:]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for n in names:
        info = zipfile.ZipInfo(n, date_time=(2026, 11, 14, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        with open(os.path.join(stage, n), "rb") as f:
            z.writestr(info, f.read())
`, stage, zipPath, ...files.keys()]);
console.log(`${zipPath} (${(readFileSync(zipPath).length / 1024).toFixed(1)} KiB, ${files.size} files)`);
