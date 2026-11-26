// Offline input checks for the archived v1.1.1 recognition protocol.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { KIT_V111_ZIP_SHA256 } from "../../bench-integration/src/intake.ts";
import { prepareImage, sniff } from "../server/preprocess.ts";

export const ORIGINAL_ARCHIVE = fileURLToPath(new URL("../../bench/incoming/Spectral_benchmark_kit_v1.1.1.zip", import.meta.url));
const LABELS_FILE = "ground_truth/answer_boxes.json";
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

type Split = "dev" | "test";
interface Photo {
  photo_id: string;
  file: string;
  circuit: string;
  drafter: "A" | "B";
  split: Split;
  answer_count: number;
}
interface ArchivedProtocol {
  photos: Photo[];
  circuits: Record<string, { student_answers: Record<Photo["drafter"], string[]> }>;
}
interface LabelId {
  photo_id: string;
  question_id: string;
}
export type Box = [number, number, number, number];

export function readV111Archive<T>(archive: string, projection: string): T {
  const bytes = readFileSync(archive);
  if (hash(bytes) !== KIT_V111_ZIP_SHA256) throw new Error("Frozen v1.1.1 archive SHA-256 mismatch.");
  return JSON.parse(execFileSync("python3", ["-I", "-c", `
import hashlib, io, json, sys, zipfile
kit = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
${projection}
`], { input: bytes, encoding: "utf8" })) as T;
}

function protocol(archive: string): { photos: Photo[]; labels: LabelId[] } {
  const data = readV111Archive<ArchivedProtocol>(archive, `
manifest = json.loads(kit.read("manifest.json"))
answer_key = json.loads(kit.read("ground_truth/answer_key.json"))
circuits = {
    cid: {"student_answers": {
        drafter: [row["q"] for row in rows or []]
        for drafter, rows in circuit["student_answers"].items()
    }}
    for cid, circuit in answer_key["circuits"].items()
}
print(json.dumps(dict(photos=manifest["photos"], circuits=circuits)))
`);
  const labels = data.photos.filter(p => p.split === "test").flatMap(p => {
    const answers = data.circuits[p.circuit].student_answers[p.drafter];
    if (answers.length !== p.answer_count) throw new Error(`Frozen answer count differs for ${p.photo_id}.`);
    return answers.map(question_id => ({ photo_id: p.photo_id, question_id }));
  });
  return { photos: data.photos, labels };
}

export function readInput(root: string, file: string, maxBytes = Infinity): Buffer {
  const path = realpathSync(join(root, file));
  const rel = relative(root, path);
  if (isAbsolute(rel) || rel.split(/[\\/]/)[0] === "..") throw new Error("path escapes the inputs directory");
  const stat = statSync(path);
  if (!stat.isFile()) throw new Error("expected a regular file");
  if (stat.size > maxBytes) throw new Error(`file exceeds ${maxBytes} bytes`);
  return readFileSync(path);
}

function reason(error: unknown): string {
  const e = error as NodeJS.ErrnoException;
  return e.code === "ENOENT" ? "file missing" : e.message;
}

export function isBox(box: unknown): box is Box {
  return Array.isArray(box) && box.length === 4 &&
    box.every(v => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1) &&
    box[0] < box[2] && box[1] < box[3];
}

function readLabels(root: string, expected: LabelId[], problems: string[]) {
  const required = new Set(expected.map(x => `${x.photo_id}/${x.question_id}`));
  const boxes = new Map<string, Box>();
  let bytes: Buffer | undefined;
  let rows: unknown;
  try {
    bytes = readInput(root, LABELS_FILE, 256 * 1024);
    rows = JSON.parse(bytes.toString("utf8"));
  } catch (e) {
    problems.push(`${LABELS_FILE}: ${reason(e)}`);
    return { summary: { valid: 0, required: required.size }, boxes };
  }
  if (!Array.isArray(rows)) {
    problems.push(`${LABELS_FILE}: expected an array of label objects`);
    return { summary: { valid: 0, required: required.size }, boxes };
  }
  const seen = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const id = row && typeof row.photo_id === "string" && typeof row.question_id === "string"
      ? `${row.photo_id}/${row.question_id}` : "";
    if (!required.has(id)) {
      problems.push(`Label row ${index + 1}: unexpected photo or question ID`);
    } else if (seen.has(id)) {
      boxes.delete(id);
      problems.push(`${id}: duplicate answer box`);
    } else if (isBox(row.box)) {
      boxes.set(id, row.box);
    } else {
      problems.push(`${id}: box must be ordered [x0, y0, x1, y1] coordinates in [0,1]`);
    }
    if (required.has(id)) seen.add(id);
  }
  for (const id of required) if (!seen.has(id)) problems.push(`${id}: missing answer box`);
  return { summary: { valid: boxes.size, required: required.size, sha256: hash(bytes) }, boxes };
}

export async function checkV111Inputs(inputs: string, archive = ORIGINAL_ARCHIVE) {
  const { photos, labels } = protocol(archive);
  const root = realpathSync(inputs);
  const problems: string[] = [];
  const seen = new Map<string, string>();
  const checked: Array<{ id: string; split: Split; sha256: string; width: number; height: number }> = [];
  const invalidPhotos: string[] = [];
  for (const p of photos) {
    try {
      const bytes = readInput(root, p.file, MAX_PHOTO_BYTES);
      if (sniff(bytes) !== "jpeg") throw new Error("expected JPEG bytes");
      const digest = hash(bytes);
      const duplicate = seen.get(digest);
      if (duplicate) throw new Error(`duplicates ${duplicate} byte-for-byte`);
      seen.set(digest, p.photo_id);
      const { quality } = await prepareImage(bytes, { longEdge: 512, enhance: "off" });
      checked.push({ id: p.photo_id, split: p.split, sha256: digest, width: quality.width, height: quality.height });
    } catch (e) {
      problems.push(`${p.photo_id} (${p.file}): ${reason(e)}`);
      invalidPhotos.push(p.photo_id);
    }
  }
  const { summary: answerBoxes, boxes } = readLabels(root, labels, problems);
  const counts = (split: Split) => ({
    valid: checked.filter(p => p.split === split).length,
    required: photos.filter(p => p.split === split).length,
  });
  const report = {
    inputsValid: problems.length === 0,
    archiveSha256: KIT_V111_ZIP_SHA256,
    dev: counts("dev"),
    test: counts("test"),
    answerBoxes,
    photos: checked,
    problems,
    /** Photo IDs that are missing or unusable. */
    invalidPhotos,
    /** photo_id/question_id answer lines with no usable box (missing, invalid or duplicated). */
    missingAnswerBoxes: labels.map(l => `${l.photo_id}/${l.question_id}`).filter(id => !boxes.has(id)),
  };
  return { report, boxes };
}

export async function preflightV111(inputs: string, archive = ORIGINAL_ARCHIVE) {
  return (await checkV111Inputs(inputs, archive)).report;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [cmd, arg, ...rest] = process.argv.slice(2);
  try {
    if (cmd === "label-template" && !arg) {
      console.log(JSON.stringify(protocol(ORIGINAL_ARCHIVE).labels.map(id => ({ ...id, box: null })), null, 2));
    } else if (cmd === "check" && arg && (rest.length === 0 || (rest.length === 1 && rest[0] === "--json"))) {
      const report = await preflightV111(arg);
      if (rest[0] === "--json") {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(`Dev JPEGs ${report.dev.valid}/${report.dev.required}, test JPEGs ${report.test.valid}/${report.test.required}, test answer boxes ${report.answerBoxes.valid}/${report.answerBoxes.required}.`);
        for (const problem of report.problems) console.log(`- ${problem}`);
        console.log(report.inputsValid ? "Input checks passed. No recognition was run." : "Inputs incomplete. No recognition was run.");
      }
      if (!report.inputsValid) process.exitCode = 1;
    } else {
      console.error("Usage: v111-preflight.ts check <inputs-dir> [--json] | label-template");
      process.exitCode = 2;
    }
  } catch (e) {
    console.error(reason(e));
    process.exitCode = 1;
  }
}
