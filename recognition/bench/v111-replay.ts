import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkV111Inputs, ORIGINAL_ARCHIVE, readV111Archive } from "./v111-preflight.ts";
import { checkTestScore, readTestConfiguration, recordTestScore, type V111TestConfiguration } from "./v111-test-registry.ts";

export const record = (input: unknown): input is Record<string, unknown> =>
  typeof input === "object" && input !== null && !Array.isArray(input);

export async function loadV111TestInputs(inputs: string) {
  const { report, boxes } = await checkV111Inputs(inputs);
  if (!report.inputsValid) throw new Error(`Frozen inputs did not pass preflight:\n${report.problems.join("\n")}`);

  const { promptSha256, schemaSha256 } = readV111Archive<{ promptSha256: string; schemaSha256: string }>(ORIGINAL_ARCHIVE, `
print(json.dumps({
    "promptSha256": hashlib.sha256(kit.read("kiro/recognition_prompt_v2.md")).hexdigest(),
    "schemaSha256": hashlib.sha256(kit.read("kiro/recognition_schema.json")).hexdigest(),
}))
`);
  const photoHashes = new Map(report.photos.filter(p => p.split === "test").map(p => [p.id, p.sha256]));
  return {
    photoHashes, boxes, promptSha256, schemaSha256,
    archiveSha256: report.archiveSha256, labelsSha256: report.answerBoxes.sha256,
  };
}

function milliseconds(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function readV111Timing(row: Record<string, unknown>, label: string) {
  const { started_ms: start, completed_ms: end } = row;
  if (!milliseconds(start) || (end !== null && (!milliseconds(end) || end < start)))
    throw new Error(`${label}: timestamps must be nonnegative, finite and in order, or completed_ms can be null.`);
  return { started_ms: start, completed_ms: end };
}

export async function loadV111Replay(inputs: string, predictions: Buffer) {
  const saved = JSON.parse(predictions.toString("utf8")) as unknown;
  if (!record(saved) || saved.split !== "test" || typeof saved.model !== "string" || !saved.model.trim() || !Array.isArray(saved.photos))
    throw new Error("Expected a saved test run with a model identifier and photos array.");
  const { photoHashes, boxes, promptSha256, schemaSha256, archiveSha256, labelsSha256 } = await loadV111TestInputs(inputs);
  if (saved.prompt_sha256 !== promptSha256)
    throw new Error("Saved prompt SHA-256 differs from the frozen v1.1.1 recognition prompt.");
  const testConfiguration = readTestConfiguration(saved);
  if (testConfiguration && testConfiguration.schema_sha256 !== schemaSha256)
    throw new Error("Saved schema SHA-256 differs from the frozen v1.1.1 recognition schema.");
  const predictionsSha256 = createHash("sha256").update(predictions).digest("hex");
  checkTestScore(testConfiguration, predictionsSha256);

  const outputs = new Map<string, Record<string, unknown> | null>();
  for (const row of saved.photos as unknown[]) {
    if (!record(row) || typeof row.photo_id !== "string" || !photoHashes.has(row.photo_id) || outputs.has(row.photo_id))
      throw new Error("Saved test run contains an unknown or duplicate photo ID.");
    if (row.photo_sha256 !== photoHashes.get(row.photo_id))
      throw new Error(`${row.photo_id}: saved photo SHA-256 differs from the preflight-verified JPEG.`);
    const out = row.output;
    if (out !== null && (!record(out) || out.schema_version !== "2"))
      throw new Error(`${row.photo_id}: expected a v2 output, or null for a failed read.`);
    outputs.set(row.photo_id, out);
  }
  const missing = [...photoHashes.keys()].filter(id => !outputs.has(id));
  if (missing.length) throw new Error(`Saved test run is missing: ${missing.join(", ")}. Record failed reads as output: null.`);
  return {
    outputs, boxes,
    provenance: {
      model: saved.model, promptSha256, predictionsSha256, testConfiguration,
      archiveSha256, labelsSha256,
    },
  };
}

export function rateMetric(successes: number, total: number, minimumRate: number) {
  if (total <= 0 || minimumRate < 0 || minimumRate > 1) throw new Error("Invalid gate or empty metric.");
  const rate = successes / total;
  const z = 1.959963984540054;
  const denom = 1 + z * z / total;
  const centre = (rate + z * z / (2 * total)) / denom;
  const radius = z * Math.sqrt(rate * (1 - rate) / total + z * z / (4 * total * total)) / denom;
  return {
    successes, total, rate, minimumRate, passed: rate >= minimumRate,
    wilson95: [Math.max(0, centre - radius), Math.min(1, centre + radius)],
  };
}

export function renderMetric(name: string, m: ReturnType<typeof rateMetric>): string {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  return `| ${name} | ${m.successes}/${m.total} (${pct(m.rate)}) | ${m.wilson95.map(pct).join("–")} | ≥ ${pct(m.minimumRate)} | ${m.passed ? "PASS" : "FAIL"} |`;
}

export function writeReplayReport<T extends { testConfiguration?: V111TestConfiguration; predictionsSha256: string }>(
  path: string, json: T, markdown: string,
): string {
  const out = resolve(path);
  mkdirSync(dirname(out), { recursive: true });
  const stage = mkdtempSync(join(dirname(out), ".spectral-report-"));
  try {
    writeFileSync(join(stage, "report.json"), JSON.stringify(json, null, 2) + "\n", { flag: "wx" });
    writeFileSync(join(stage, "report.md"), markdown, { flag: "wx" });
    mkdirSync(out);
    try {
      recordTestScore(json.testConfiguration, json.predictionsSha256);
      renameSync(stage, out);
    } catch (error) {
      rmdirSync(out);
      throw error;
    }
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  return out;
}
