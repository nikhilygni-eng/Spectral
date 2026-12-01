// Verifies dist/Spectral_Mobile_Intake.zip independently of build.mjs:
// - opens cleanly (Python zipfile CRC test and `unzip -t`);
// - kit files are byte-identical to the frozen archive;
// - the template and checklist match the existing tools;
// - nothing excluded is present (answer key, netlists, credentials, photos);
// - the unpacked copy (the CI artifact) matches the ZIP, and the build is reproducible.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const dist = join(repo, "bench/mobile-intake/dist");
const zipPath = join(dist, "Spectral_Mobile_Intake.zip"), stage = join(dist, "Spectral_Mobile_Intake");
const KIT = join(repo, "bench/incoming/Spectral_benchmark_kit_v1.1.1.zip");
const KIT_SHA = "97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const py = (code, ...args) => execFileSync("python3", ["-I", "-c", code, ...args], { maxBuffer: 64 << 20 });
const bun = process.env.BUN ?? "bun";

assert.equal(sha(readFileSync(KIT)), KIT_SHA, "frozen archive unchanged");

// 1. The ZIP opens correctly.
const zip = JSON.parse(py(`
import base64, json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    bad = z.testzip()
    print(json.dumps({"bad": bad, "entries": {i.filename: base64.b64encode(z.read(i)).decode() for i in z.infolist()}}))
`, zipPath).toString());
assert.equal(zip.bad, null, "every entry passes its CRC check");
const entries = new Map(Object.entries(zip.entries).map(([n, b]) => [n, Buffer.from(b, "base64")]));
const unzipT = spawnSync("unzip", ["-t", zipPath], { encoding: "utf8" });
assert.equal(unzipT.status, 0, unzipT.stdout + unzipT.stderr);
assert.match(unzipT.stdout, /No errors detected/);
const expected = ["START_HERE.txt", "print/Spectral_worksheets_15_circuits.pdf", "print/Answer_scripts_drafter_A_and_B.pdf", "kit/INSTRUCTIONS.md",
  "photo_checklist.txt", "photo_checklist.csv", "answer_boxes.json", "Spectral_Answer_Box_Labeller.html", "SHA256SUMS.txt"];
assert.deepEqual([...entries.keys()], expected, "exactly the intended files");

// 2. Kit files byte-identical to the frozen archive (read directly, not through build.mjs).
const kitFiles = JSON.parse(py(`
import base64, json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as k:
    names = ["print/Spectral_worksheets_15_circuits.pdf", "print/Answer_scripts_drafter_A_and_B.pdf", "INSTRUCTIONS.md"]
    print(json.dumps({n: base64.b64encode(k.read(n)).decode() for n in names} | {"manifest": json.loads(k.read("manifest.json"))["photos"]}))
`, KIT).toString());
for (const [inZip, inKit] of [["print/Spectral_worksheets_15_circuits.pdf", "print/Spectral_worksheets_15_circuits.pdf"], ["print/Answer_scripts_drafter_A_and_B.pdf", "print/Answer_scripts_drafter_A_and_B.pdf"], ["kit/INSTRUCTIONS.md", "INSTRUCTIONS.md"]])
  assert.equal(sha(entries.get(inZip)), sha(Buffer.from(kitFiles[inKit], "base64")), `${inZip} is byte-identical to the kit`);
const sums = entries.get("SHA256SUMS.txt").toString().trim().split("\n");
assert.match(sums[0], new RegExp(KIT_SHA));
for (const line of sums.slice(1)) { const [h, n] = line.split(/\s+/); assert.equal(sha(entries.get(n)), h, `SHA256SUMS: ${n}`); }
assert.equal(sums.length - 1, expected.length - 1);

// 3. Template = the existing label-template command, byte for byte; all 54 boxes null.
const template = execFileSync("node", ["--import", "tsx", join(repo, "recognition/bench/v111-preflight.ts"), "label-template"], { cwd: join(repo, "recognition") });
assert.ok(entries.get("answer_boxes.json").equals(template), "answer_boxes.json is the label-template output");
const rows = JSON.parse(template.toString());
assert.equal(rows.length, 54);
assert.ok(rows.every((r) => r.box === null && Object.keys(r).join() === "photo_id,question_id,box"));
assert.equal(new Set(rows.map((r) => `${r.photo_id}/${r.question_id}`)).size, 54);

// 4. Checklist = the manifest, and the same 30 IDs the existing preflight expects.
const manifest = kitFiles.manifest;
const csv = entries.get("photo_checklist.csv").toString().trim().split("\n").map((l) => l.split(","));
assert.deepEqual(csv[0], ["done", "filename", "photo_id", "split", "sheet", "drafter", "lighting", "written_answers", "answer_lines"]);
const body = csv.slice(1);
assert.equal(body.length, 30);
assert.deepEqual(body.map((r) => r[1]), manifest.map((p) => p.file.split("/").pop()), "filenames in manifest order");
assert.deepEqual(body.map((r) => [r[2], r[3]]), manifest.map((p) => [p.photo_id, p.split === "dev" ? "development" : "test"]));
assert.deepEqual([body.filter((r) => r[3] === "development").length, body.filter((r) => r[3] === "test").length], [10, 20]);
assert.equal(body.reduce((n, r) => n + (r[3] === "test" ? Number(r[8]) : 0), 0), 54, "test answer lines = 54 boxes");
assert.deepEqual([...new Set(rows.map((r) => r.photo_id))].sort(), body.filter((r) => r[3] === "test" && r[7] === "yes").map((r) => r[2]).sort(), "template photos = test photos with answers");
const txt = entries.get("photo_checklist.txt").toString();
for (const p of manifest) assert.equal(txt.split(`[ ] ${p.file.split("/").pop()} `).length - 1, 1, `${p.file} listed once`);
assert.match(txt, /30 JPEGs \(10 development, 20 test\)/);
const empty = mkdtempSync(join(tmpdir(), "intake-empty-"));
try {
  const pf = spawnSync("node", ["--import", "tsx", join(repo, "recognition/bench/v111-preflight.ts"), "check", empty, "--json"], { cwd: join(repo, "recognition"), encoding: "utf8" });
  const report = JSON.parse(pf.stdout);
  assert.deepEqual([...report.invalidPhotos].sort(), body.map((r) => r[2]).sort(), "preflight expects exactly these 30 photos");
  assert.deepEqual([...report.missingAnswerBoxes].sort(), rows.map((r) => `${r.photo_id}/${r.question_id}`).sort());
} finally { rmSync(empty, { recursive: true, force: true }); }

// 5. Labeller = a fresh build of the existing tool.
execFileSync(bun, [join(repo, "bench/label-tool/build.mjs")]);
assert.ok(entries.get("Spectral_Answer_Box_Labeller.html").equals(readFileSync(join(repo, "bench/label-tool/dist/Spectral_Answer_Box_Labeller.html"))));

// 6. Exclusions.
for (const n of entries.keys()) assert.doesNotMatch(n, /ground_truth|answer_key|netlist|\.cir$|\.env|credential|secret|\.jpe?g$|\.png$|\.heic$|verify|VERIFICATION|\.py$/i, n);
for (const [n, b] of entries) {
  if (n.endsWith(".pdf")) continue; // byte-identical to the kit's drafter printouts (checked above)
  const t = b.toString("utf8");
  assert.doesNotMatch(t, /"(expected_verdict|closed_form_si|write_exactly|student_answers|netlist_file|questions|graph)"\s*:/, `${n}: no answer-key data`);
  assert.doesNotMatch(t, /^\s*\.(tran|control|endc|end|op)\b/im, `${n}: no netlist`);
  assert.doesNotMatch(t, /sk-ant-|SPECTRAL_VISION_API_KEY\s*=\s*\S|x-api-key|BEGIN [A-Z ]*PRIVATE KEY/i, `${n}: no credentials`);
}
const netlists = JSON.parse(py(`
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as k:
    print(json.dumps([k.read(n).decode() for n in k.namelist() if n.endswith(".cir")]))
`, KIT).toString());
const textBlob = [...entries].filter(([n]) => !n.endsWith(".pdf")).map(([, b]) => b.toString()).join("\n");
for (const net of netlists) for (const line of net.split("\n").filter((l) => /^[RCVLI]\w*\s+\S+\s+\S+/.test(l)))
  assert.ok(!textBlob.includes(line.trim()), `netlist line leaked: ${line}`);

// 7. Unpacked copy (CI artifact) = ZIP; reproducible build.
const listing = [];
const walk = (d) => { for (const e of readdirSync(d).sort()) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else listing.push(relative(stage, p).split("\\").join("/")); } };
walk(stage);
assert.deepEqual(listing.sort(), [...expected].sort());
for (const n of expected) assert.ok(readFileSync(join(stage, n)).equals(entries.get(n)), `unpacked ${n} = ZIP entry`);
const first = sha(readFileSync(zipPath));
execFileSync(bun, [join(repo, "bench/mobile-intake/build.mjs")]);
assert.equal(sha(readFileSync(zipPath)), first, "rebuild gives the identical ZIP");

console.log(`Spectral_Mobile_Intake.zip OK: ${entries.size} files, SHA-256 ${first}`);
console.log("  opens: Python CRC test + unzip -t; kit PDFs and INSTRUCTIONS byte-identical; template = label-template (54 null);");
console.log("  checklist = manifest (10 dev + 20 test) = preflight's 30 IDs; labeller = fresh build; no answer key, netlists, credentials or photos; reproducible.");
