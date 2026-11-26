import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import type { AnySchema } from "ajv";
import { percentile } from "./metrics.ts";
import { ORIGINAL_ARCHIVE, readV111Archive } from "./v111-preflight.ts";
import { loadV111Replay, rateMetric, record, renderMetric, writeReplayReport } from "./v111-replay.ts";

interface FrozenTiming {
  speed: string;
  definition: string;
  photoIds: string[];
  schema: AnySchema;
  schemaSha256: string;
}

function frozenTiming(): FrozenTiming {
  return readV111Archive<FrozenTiming>(ORIGINAL_ARCHIVE, `
manifest = json.loads(kit.read("manifest.json"))
schema = kit.read("kiro/recognition_schema.json")
print(json.dumps({
    "speed": manifest["thresholds_test_set"]["speed"],
    "definition": manifest["speed_definition"],
    "photoIds": [p["photo_id"] for p in manifest["photos"]],
    "schema": json.loads(schema),
    "schemaSha256": hashlib.sha256(schema).hexdigest(),
}))
`);
}

function milliseconds(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function readDurations(input: unknown, ids: Iterable<string>, name: string) {
  if (!Array.isArray(input)) throw new Error(`${name}: expected an array of timing rows.`);
  const allowed = new Set(ids);
  const elapsed = new Map<string, number | null>();
  for (const [i, row] of (input as unknown[]).entries()) {
    if (!record(row) || typeof row.photo_id !== "string")
      throw new Error(`${name}: invalid identifiers for timing row ${i + 1}.`);
    const id = row.photo_id;
    if (!allowed.has(id) || elapsed.has(id)) throw new Error(`${name}: unknown or duplicate photo ${id}.`);
    const { started_ms: start, completed_ms: end } = row;
    if (!milliseconds(start) || (end !== null && (!milliseconds(end) || end < start)))
      throw new Error(`${name}/${id}: timestamps must be nonnegative, finite and in order, or completed_ms can be null.`);
    elapsed.set(id, end === null ? null : end - start);
  }
  return elapsed;
}

function stats(durations: number[]) {
  return durations.length ? {
    p50Ms: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    maxMs: Math.max(...durations),
  } : { p50Ms: null, p95Ms: null, maxMs: null };
}

export async function auditV111Latency(inputs: string, predictions: Buffer, timingEvidence: Buffer) {
  const { outputs, provenance } = await loadV111Replay(inputs, predictions);
  const packet = JSON.parse(timingEvidence.toString("utf8")) as unknown;
  if (!record(packet) || packet.profile !== "laptop_wifi")
    throw new Error("Frozen latency gate requires a laptop_wifi timing packet.");
  if (packet.predictions_sha256 !== provenance.predictionsSha256)
    throw new Error("Timing packet SHA-256 binding differs from the saved recognition snapshot.");

  const frozen = frozenTiming();
  const gate = /^>=\s*(\d+)\/(\d+) ready within (\d+(?:\.\d+)?) s$/.exec(frozen.speed);
  const phoneTarget = /Phone uploads over 4G \((\d+) photos\)/.exec(frozen.definition);
  if (!gate || !phoneTarget || Number(gate[2]) !== outputs.size)
    throw new Error("Frozen latency thresholds differ from the test set.");
  const limitMs = Number(gate[3]) * 1000;

  const desktop = readDurations(packet.measurements, outputs.keys(), "Laptop Wi-Fi");
  const missing = [...outputs.keys()].filter(id => !desktop.has(id));
  if (missing.length) throw new Error(`Timing packet is incomplete. Missing: ${missing.join(", ")}.`);
  const validate = new Ajv2020({ strict: true }).compile(frozen.schema);
  const photos = [...outputs].map(([id, output]) => {
    const elapsedMs = desktop.get(id)!;
    if ((output === null) !== (elapsedMs === null))
      throw new Error(`${id}: completed_ms must agree with whether a recognition output was saved.`);
    if (elapsedMs === null) return { id, elapsedMs, status: "failed" as const };
    if (!validate(output)) {
      const error = validate.errors?.[0];
      const detail = error ? `${error.instancePath || "/"} ${error.message}` : "Schema validation failed.";
      return { id, elapsedMs, status: "invalid-v2" as const, detail };
    }
    return { id, elapsedMs, status: elapsedMs <= limitMs ? "within-limit" as const : "slow" as const };
  });
  const completed = photos.flatMap(p => p.status === "within-limit" || p.status === "slow" ? [p.elapsedMs!] : []);
  const onTime = photos.filter(p => p.status === "within-limit").length;

  let phone4g = null;
  if (packet.phone_4g !== undefined) {
    const rows = readDurations(packet.phone_4g, frozen.photoIds, "Phone 4G");
    const target = Number(phoneTarget[1]);
    if (rows.size > target) throw new Error(`Phone 4G allows at most ${target} distinct photos in the timing packet.`);
    const uploads = [...rows.values()].filter((n): n is number => n !== null);
    phone4g = {
      target, samples: rows.size, completed: uploads.length,
      ...stats(uploads), photos: [...rows].map(([id, elapsedMs]) => ({ id, elapsedMs })),
    };
  }

  return {
    scope: "Frozen v1.1.1 audit of recorded recognition latency",
    ...provenance,
    timingsSha256: createHash("sha256").update(timingEvidence).digest("hex"),
    schemaSha256: frozen.schemaSha256,
    limitMs,
    speed: rateMetric(onTime, photos.length, Number(gate[1]) / photos.length),
    completed: completed.length,
    ...stats(completed),
    photos,
    phone4g,
  };
}

function markdown(report: Awaited<ReturnType<typeof auditV111Latency>>) {
  const ms = (n: number | null) => n === null ? "—" : `${Math.round(n)} ms`;
  const summary = (r: { completed: number; p50Ms: number | null; p95Ms: number | null; maxMs: number | null }) =>
    `${r.completed} complete, p50 ${ms(r.p50Ms)}, p95 ${ms(r.p95Ms)}, max ${ms(r.maxMs)}.`;
  return [
    "# Frozen v1.1.1 recognition latency audit", "",
    "## Laptop Wi-Fi model-call timing", "",
    "| Metric | Result | 95% Wilson interval | Frozen threshold | Status |",
    "|---|---:|---:|---:|---|",
    renderMetric(`Ready within ${report.limitMs / 1000} s`, report.speed), "",
    summary(report), "",
    "| Photo | Recorded elapsed | Status |", "|---|---:|---|",
    ...report.photos.map(p => `| ${p.id} | ${ms(p.elapsedMs)} | ${p.status} |`), "",
    "## Phone 4G upload timing", "",
    ...(report.phone4g ? [
      `${report.phone4g.samples}/${report.phone4g.target} samples. ${summary(report.phone4g)}`, "",
      "| Photo | Recorded elapsed |", "|---|---:|",
      ...report.phone4g.photos.map(p => `| ${p.id} | ${ms(p.elapsedMs)} |`),
    ] : ["No phone timing records supplied."]), "",
  ].join("\n");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [inputs, predictions, timings, out, ...extra] = process.argv.slice(2);
  if (!inputs || !predictions || !timings || !out || extra.length) {
    console.error("Usage: v111-latency-audit.ts <inputs-dir> <saved-run.json> <timings.json> <new-report-dir>");
    process.exitCode = 2;
  } else {
    try {
      const report = await auditV111Latency(inputs, readFileSync(predictions), readFileSync(timings));
      console.log(`Saved latency audit in ${writeReplayReport(out, report, markdown(report))}`);
      if (!report.speed.passed) process.exitCode = 1;
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 1;
    }
  }
}
