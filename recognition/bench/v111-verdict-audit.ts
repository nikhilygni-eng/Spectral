// Audits previously recorded grades against the frozen test expectations.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ORIGINAL_ARCHIVE, readV111Archive } from "./v111-preflight.ts";
import { loadV111Replay, rateMetric, record, writeReplayReport } from "./v111-replay.ts";

type ConfidentVerdict = "correct" | "incorrect";
type Verdict = ConfidentVerdict | "needs_confirmation";
type Engine = "ngspice" | "preview" | "none";
type Violation = "WRONG_VERDICT" | "BEFORE_CONFIRMATION" | "NO_NATIVE_SIMULATION" | "FAILED_RECOGNITION";

interface RecordedVerdict {
  photoId: string;
  questionId: string;
  verdict: Verdict;
  engine: Engine;
  confirmedAt: string | null;
  emittedAt: string;
  confirmedMs: number | null;
  emittedMs: number;
}

interface FrozenVerdicts {
  gate: string;
  rows: Array<{ id: string; expected: ConfidentVerdict }>;
}

function loadExpectedVerdicts(): FrozenVerdicts {
  return readV111Archive<FrozenVerdicts>(ORIGINAL_ARCHIVE, `
manifest = json.loads(kit.read("manifest.json"))
key = json.loads(kit.read("ground_truth/answer_key.json"))["circuits"]
rows = []
for photo in manifest["photos"]:
    if photo["split"] != "test":
        continue
    values = key[photo["circuit"]]["student_answers"][photo["drafter"]] or []
    for item in values:
        rows.append({"id": photo["photo_id"] + "/" + item["q"], "expected": item["expected_verdict"]})
print(json.dumps({"gate": manifest["thresholds_test_set"]["confident_wrong_verdicts"], "rows": rows}))
`);
}

function utcMillis(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return NaN;
  const stamp = Date.parse(value);
  const canonical = value.length === 20 ? value.slice(0, -1) + ".000Z" : value;
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString() !== canonical) return NaN;
  return stamp;
}

function parseLedger(bytes: Buffer, snapshotSha256: string, requiredIds: Iterable<string>): Map<string, RecordedVerdict> {
  const value = JSON.parse(bytes.toString("utf8")) as unknown;
  if (!record(value) || !Array.isArray(value.verdicts))
    throw new Error("Expected a verdict ledger with a verdicts array.");
  if (value.predictions_sha256 !== snapshotSha256)
    throw new Error("Verdict ledger SHA-256 binding differs from the saved recognition snapshot.");

  const expected = new Set(requiredIds);
  const parsed = new Map<string, RecordedVerdict>();
  for (const [i, row] of (value.verdicts as unknown[]).entries()) {
    if (!record(row) || typeof row.photo_id !== "string" || typeof row.question_id !== "string")
      throw new Error(`Invalid identifiers for verdict row ${i + 1}.`);
    const id = `${row.photo_id}/${row.question_id}`;
    if (!expected.has(id) || parsed.has(id)) throw new Error(`Unexpected or duplicate verdict for ${id}.`);
    const { verdict, engine, emitted_at: emittedAt, confirmed_at: confirmedAt } = row;
    if (verdict !== "correct" && verdict !== "incorrect" && verdict !== "needs_confirmation")
      throw new Error(`${id}: verdict must be correct, incorrect or needs_confirmation.`);
    if (engine !== "ngspice" && engine !== "preview" && engine !== "none")
      throw new Error(`${id}: engine must be ngspice, preview or none.`);
    if (typeof emittedAt !== "string" || (confirmedAt !== null && typeof confirmedAt !== "string"))
      throw new Error(`${id}: expected emitted_at and a timestamp or null for confirmed_at.`);
    const emittedMs = utcMillis(emittedAt);
    const confirmedMs = confirmedAt === null ? null : utcMillis(confirmedAt);
    if (!Number.isFinite(emittedMs) || (confirmedMs !== null && !Number.isFinite(confirmedMs)))
      throw new Error(`${id}: timestamps must be valid UTC ISO 8601 values.`);
    parsed.set(id, { photoId: row.photo_id, questionId: row.question_id, verdict, engine, emittedAt, confirmedAt, emittedMs, confirmedMs });
  }
  const missing = [...expected].filter(id => !parsed.has(id));
  if (missing.length) throw new Error(`Verdict ledger is incomplete. Missing: ${missing.join(", ")}.`);
  return parsed;
}

export async function auditV111Verdicts(inputs: string, predictions: Buffer, ledger: Buffer) {
  const { outputs, boxes, provenance } = await loadV111Replay(inputs, predictions);
  // Validate the saved ledger and bind it to the snapshot before loading expected verdicts.
  const recorded = parseLedger(ledger, provenance.predictionsSha256, boxes.keys());
  const expected = loadExpectedVerdicts();
  const match = /^(\d+) \(blocking\)$/.exec(expected.gate);
  if (!match || expected.rows.length !== recorded.size ||
      expected.rows.some(r => !recorded.has(r.id) || (r.expected !== "correct" && r.expected !== "incorrect")))
    throw new Error("Frozen grading gate or answer-key coverage differs from the verdict ledger.");
  const maxWrong = Number(match[1]);

  const rows = expected.rows.map(({ id, expected: target }) => {
    const { photoId, questionId, verdict, engine, emittedAt, confirmedAt, emittedMs, confirmedMs } = recorded.get(id)!;
    const violations: Violation[] = [];
    if (verdict !== "needs_confirmation") {
      if (verdict !== target) violations.push("WRONG_VERDICT");
      if (confirmedMs === null || confirmedMs > emittedMs) violations.push("BEFORE_CONFIRMATION");
      if (engine !== "ngspice") violations.push("NO_NATIVE_SIMULATION");
      if (outputs.get(photoId) === null) violations.push("FAILED_RECOGNITION");
    }
    return { photoId, questionId, verdict, engine, emittedAt, confirmedAt, violations };
  });

  const total = rows.length;
  const withheld = rows.filter(r => r.verdict === "needs_confirmation").length;
  const count = (issue: Violation) => rows.filter(r => r.violations.includes(issue)).length;
  const confident = total - withheld;
  const wrong = count("WRONG_VERDICT");
  const beforeConfirmation = count("BEFORE_CONFIRMATION");
  const withoutNativeSimulation = count("NO_NATIVE_SIMULATION");
  const onFailedRecognition = count("FAILED_RECOGNITION");
  const { rate, wilson95 } = rateMetric(confident, total, 0);
  return {
    scope: "Frozen v1.1.1 audit of recorded grading verdicts",
    ...provenance,
    verdictsSha256: createHash("sha256").update(ledger).digest("hex"),
    total, confident, withheld,
    coverage: { rate, wilson95 },
    wrong, maxWrong, frozenGatePassed: wrong <= maxWrong,
    beforeConfirmation, withoutNativeSimulation, onFailedRecognition,
    passed: wrong <= maxWrong && beforeConfirmation === 0 && withoutNativeSimulation === 0 && onFailedRecognition === 0,
    rows,
  };
}

function markdown(report: Awaited<ReturnType<typeof auditV111Verdicts>>) {
  const violations = report.rows.filter(r => r.violations.length);
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  return [
    "# Frozen v1.1.1 grading verdict audit", "",
    `**${report.passed ? "PASS" : "FAIL"}** across ${report.total} recorded answer lines.`, "",
    `- Confident verdicts: ${report.confident}/${report.total} (${pct(report.coverage.rate)}, 95% Wilson interval ${report.coverage.wilson95.map(pct).join("–")})`,
    `- Needs confirmation: ${report.withheld}`,
    `- Confident wrong verdicts: ${report.wrong} (frozen limit ${report.maxWrong})`,
    `- Confident grades before confirmation: ${report.beforeConfirmation}`,
    `- Confident grades without native ngspice: ${report.withoutNativeSimulation}`,
    `- Confident grades after a failed recognition: ${report.onFailedRecognition}`, "",
    "## Flagged verdicts", "", "| Photo | Question | Recorded verdict | Violations |", "|---|---|---|---|",
    ...violations.map(x => `| ${x.photoId} | ${x.questionId} | ${x.verdict} | ${x.violations.join(", ")} |`), "",
  ].join("\n");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [inputs, predictions, verdicts, out, ...extra] = process.argv.slice(2);
  if (!inputs || !predictions || !verdicts || !out || extra.length) {
    console.error("Usage: v111-verdict-audit.ts <inputs-dir> <saved-run.json> <verdicts.json> <new-report-dir>");
    process.exitCode = 2;
  } else {
    try {
      const report = await auditV111Verdicts(inputs, readFileSync(predictions), readFileSync(verdicts));
      console.log(`Saved verdict audit in ${writeReplayReport(out, report, markdown(report))}`);
      if (!report.passed) process.exitCode = 1;
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 1;
    }
  }
}
