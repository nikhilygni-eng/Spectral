// Model-side inputs for the frozen v1.1.1 recognition capture. Nothing else.
//
// Input isolation (kiro/requirements.md 1-2): code that calls a vision model must have no import path
// to the benchmark's truth loaders. This module therefore does not import the preflight, replay or
// scorer modules, and its archive projection reads exactly three named entries: the manifest's photo
// list, the frozen prompt and the frozen schema. recognition/test/v111-capture.test.ts checks the
// import graph and the archive SHA-256 constant.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const MODEL_SIDE_ARCHIVE = fileURLToPath(new URL("../../bench/incoming/Spectral_benchmark_kit_v1.1.1.zip", import.meta.url));
/** Same value as KIT_V111_ZIP_SHA256 in bench-integration (asserted by a test, not imported). */
export const MODEL_SIDE_ARCHIVE_SHA256 = "97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a";

const PROJECTION = `
import base64, io, json, sys, zipfile
kit = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
photos = [{"photo_id": p["photo_id"], "file": p["file"]} for p in json.loads(kit.read("manifest.json"))["photos"] if p["split"] == "test"]
print(json.dumps({
    "photos": photos,
    "prompt": base64.b64encode(kit.read("kiro/recognition_prompt_v2.md")).decode(),
    "schema": base64.b64encode(kit.read("kiro/recognition_schema.json")).decode(),
}))
`;

export interface ModelSideInputs {
  /** The 20 test photos, in manifest order. */
  photos: Array<{ photo_id: string; file: string }>;
  prompt: Buffer;
  promptSha256: string;
  schema: Buffer;
  schemaSha256: string;
}

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

export function readModelSideInputs(archive = MODEL_SIDE_ARCHIVE): ModelSideInputs {
  const bytes = readFileSync(archive);
  if (sha256(bytes) !== MODEL_SIDE_ARCHIVE_SHA256) throw new Error("Frozen v1.1.1 archive SHA-256 mismatch.");
  const out = JSON.parse(execFileSync("python3", ["-I", "-c", PROJECTION], { input: bytes, encoding: "utf8" })) as
    { photos: ModelSideInputs["photos"]; prompt: string; schema: string };
  const prompt = Buffer.from(out.prompt, "base64"), schema = Buffer.from(out.schema, "base64");
  if (out.photos.length !== 20) throw new Error(`Expected 20 frozen test photos, found ${out.photos.length}.`);
  return { photos: out.photos, prompt, promptSha256: sha256(prompt), schema, schemaSha256: sha256(schema) };
}
