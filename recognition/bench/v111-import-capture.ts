// Packages recorded v2 replies and timing data for the offline benchmark scorers.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readInput } from "./v111-preflight.ts";
import { loadV111TestInputs, readV111Timing, record } from "./v111-replay.ts";
import { frozenV111Schema } from "./v111-schema.ts";
import { readTestConfiguration } from "./v111-test-registry.ts";

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const json = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + "\n");

function parseJson(bytes: Buffer, label: string): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Error(`${label}: invalid JSON.`);
  }
}

export async function importV111Capture(inputs: string, captureDir: string, outputDir: string) {
  const root = realpathSync(captureDir);
  const captureBytes = readInput(root, "capture.json");
  const capture = parseJson(captureBytes, "capture.json");
  if (!record(capture) || capture.split !== "test" || capture.profile !== "laptop_wifi" ||
      typeof capture.model !== "string" || !capture.model.trim() || !Array.isArray(capture.photos))
    throw new Error("Expected a laptop_wifi capture.json with split test, a model identifier and a photos array.");

  const { photoHashes, promptSha256 } = await loadV111TestInputs(inputs);
  const schema = frozenV111Schema();
  if (capture.prompt_sha256 !== promptSha256 || capture.schema_sha256 !== schema.sha256)
    throw new Error("Capture prompt or schema SHA-256 differs from the frozen v1.1.1 protocol.");
  const configuration = readTestConfiguration(capture);

  const rows = new Map<string, {
    photo_id: string;
    photo_sha256: string;
    started_ms: number;
    completed_ms: number | null;
    output: unknown;
    response_sha256: string | null;
    raw: Buffer | null;
  }>();
  for (const row of capture.photos as unknown[]) {
    if (!record(row) || typeof row.photo_id !== "string" || !photoHashes.has(row.photo_id) || rows.has(row.photo_id))
      throw new Error("Capture contains an unknown or duplicate test photo ID.");
    const id = row.photo_id;
    const photoSha256 = photoHashes.get(id)!;
    if (row.photo_sha256 !== photoSha256) throw new Error(`${id}: captured photo SHA-256 differs from the frozen JPEG.`);
    const timing = readV111Timing(row, id);
    const responseSha256 = row.response_sha256;
    let raw: Buffer | null = null;
    let verifiedSha256: string | null = null;
    let output: unknown = null;
    if (timing.completed_ms === null) {
      if (responseSha256 !== null) throw new Error(`${id}: failed reads require both completed_ms and response_sha256 to be null.`);
    } else {
      if (typeof responseSha256 !== "string" || !/^[a-f0-9]{64}$/.test(responseSha256))
        throw new Error(`${id}: completed reads require the SHA-256 of the raw response file.`);
      raw = readInput(root, `raw/${id}.json`);
      if (sha256(raw) !== responseSha256) throw new Error(`${id}: raw response SHA-256 differs from capture.json.`);
      verifiedSha256 = responseSha256;
      output = parseJson(raw, `raw/${id}.json`);
      const detail = schema.invalidDetail(output);
      if (detail) throw new Error(`${id}: completed response failed the frozen v2 schema: ${detail}`);
    }
    rows.set(id, { photo_id: id, photo_sha256: photoSha256, ...timing, output, response_sha256: verifiedSha256, raw });
  }

  const missing = [...photoHashes.keys()].filter(id => !rows.has(id));
  if (missing.length) throw new Error(`Capture is incomplete. Missing: ${missing.join(", ")}.`);
  const ordered = [...photoHashes.keys()].map(id => rows.get(id)!);
  const predictions = json({
    split: "test", model: capture.model, prompt_sha256: promptSha256, schema_sha256: schema.sha256,
    capture_sha256: sha256(captureBytes),
    ...(configuration && { parameters: configuration.parameters }),
    photos: ordered.map(({ photo_id, photo_sha256, response_sha256, output }) => ({ photo_id, photo_sha256, response_sha256, output })),
  });
  const predictionsSha256 = sha256(predictions);
  const timings = json({
    profile: "laptop_wifi", predictions_sha256: predictionsSha256,
    measurements: ordered.map(({ photo_id, started_ms, completed_ms }) => ({ photo_id, started_ms, completed_ms })),
  });

  const out = resolve(outputDir);
  const parent = dirname(out);
  mkdirSync(parent, { recursive: true });
  const stage = mkdtempSync(join(parent, ".spectral-capture-"));
  try {
    mkdirSync(join(stage, "raw"));
    for (const { photo_id, raw } of ordered) {
      if (raw) writeFileSync(join(stage, "raw", `${photo_id}.json`), raw, { flag: "wx" });
    }
    writeFileSync(join(stage, "saved-run.json"), predictions, { flag: "wx" });
    writeFileSync(join(stage, "timings.json"), timings, { flag: "wx" });
    const lock = `${out}.import-lock`;
    mkdirSync(lock);
    try {
      if (lstatSync(out, { throwIfNoEntry: false })) throw new Error(`Run directory already exists: ${out}`);
      renameSync(stage, out);
    } finally {
      rmdirSync(lock);
    }
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }

  return {
    directory: out, photos: ordered.length, completed: ordered.filter(r => r.raw !== null).length, predictionsSha256,
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [inputs, capture, out, ...extra] = process.argv.slice(2);
  if (!inputs || !capture || !out || extra.length) {
    console.error("Usage: v111-import-capture.ts <inputs-dir> <capture-dir> <new-run-dir>");
    process.exitCode = 2;
  } else {
    try {
      const result = await importV111Capture(inputs, capture, out);
      console.log(`Imported ${result.completed}/${result.photos} completed v2 responses to ${result.directory}.`);
    } catch (error) {
      console.error((error as Error).message);
      process.exitCode = 1;
    }
  }
}
