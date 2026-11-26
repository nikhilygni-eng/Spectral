// Scores saved test-set answers offline. Acquisition and circuit grading are separate.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkV111Inputs, isBox, ORIGINAL_ARCHIVE, readV111Archive, type Box } from "./v111-preflight.ts";

interface ReferenceAnswer {
  id: string;
  quantity: string;
  value: number;
  unit: string;
}
interface ReferencePhoto {
  photoId: string;
  answers: ReferenceAnswer[];
}
interface FrozenReferences {
  photos: ReferencePhoto[];
  promptSha256: string;
  readGate: string;
  locationGate: string;
}
interface Answer {
  question_id?: string | null;
  quantity: string;
  value: number;
  unit: string;
  box: Box;
}

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const object = (input: unknown): input is Record<string, unknown> =>
  typeof input === "object" && input !== null && !Array.isArray(input);

function references(): FrozenReferences {
  return readV111Archive<FrozenReferences>(ORIGINAL_ARCHIVE, `
manifest = json.loads(kit.read("manifest.json"))
key = json.loads(kit.read("ground_truth/answer_key.json"))
photos = []
for photo in manifest["photos"]:
    if photo["split"] != "test":
        continue
    circuit = key["circuits"][photo["circuit"]]
    questions = {row["id"]: row["quantity"] for row in circuit["questions"]}
    answers = []
    for row in circuit["student_answers"][photo["drafter"]] or []:
        # The worksheet text gives the actual digits and unit. The numeric
        # key field can be rounded differently or expressed in the question's unit.
        value, unit = row["write_exactly"].rsplit("=", 1)[1].split()
        if unit != row["written_unit_on_page"]:
            raise ValueError(f"Unit mismatch in {photo['photo_id']}/{row['q']}")
        answers.append({
            "id": row["q"], "quantity": questions[row["q"]],
            "value": float(value.replace("−", "-")), "unit": unit,
        })
    photos.append({"photoId": photo["photo_id"], "answers": answers})
print(json.dumps({
    "photos": photos,
    "promptSha256": hashlib.sha256(kit.read("kiro/recognition_prompt_v2.md")).hexdigest(),
    "readGate": manifest["thresholds_test_set"]["answers_read_and_matched"],
    "locationGate": manifest["added_metrics_v1_1"]["answer_location"],
}))
`);
}

function savedAnswers(raw: unknown, photoId: string): Answer[] | null {
  if (raw === null) return null;
  if (!object(raw) || raw.schema_version !== "2" || !Array.isArray(raw.answers))
    throw new Error(`${photoId}: expected a v2 output with answers, or null for a failed read.`);
  return raw.answers.map((row: unknown, i): Answer => {
    if (!object(row) || typeof row.quantity !== "string" || !row.quantity.trim() ||
        typeof row.text_as_written !== "string" || typeof row.value !== "number" || !Number.isFinite(row.value) ||
        typeof row.unit !== "string" || !["V", "mV", "A", "mA", "uA", "s", "ms", "us", "none"].includes(unit(row.unit)) ||
        typeof row.confidence !== "number" || !(row.confidence >= 0 && row.confidence <= 1) ||
        !isBox(row.box) || (row.question_id != null && typeof row.question_id !== "string"))
      throw new Error(`${photoId}: invalid v2 answer ${i + 1}.`);
    return { question_id: row.question_id as string | null | undefined, quantity: row.quantity, value: row.value, unit: row.unit, box: row.box };
  });
}

const quantity = (x: string) => x.replace(/\s/g, "").replace(/[µμ]/g, "u").replace(/τ/g, "tau").toLowerCase();
const unit = (x: string) => x.trim().replace(/[µμ]/g, "u");

function matchesValue(read: number, written: number): boolean {
  if (written === 0) return read === 0;
  const error = Math.abs((read - written) / written);
  return error <= 0.005 + Number.EPSILON;
}

function containsCentre(predicted: Box, hand: Box): boolean {
  const x = (hand[0] + hand[2]) / 2, y = (hand[1] + hand[3]) / 2;
  return predicted[0] <= x && x <= predicted[2] && predicted[1] <= y && y <= predicted[3];
}

function scorePhoto(ref: ReferencePhoto, output: Answer[] | null, boxes: Map<string, Box>) {
  const matched = new Map<string, Answer[]>();
  let unmatched = 0;
  for (const read of output ?? []) {
    const id = read.question_id?.trim().toUpperCase();
    const candidates = ref.answers.filter(q => id ? q.id === id : quantity(q.quantity) === quantity(read.quantity));
    if (candidates.length !== 1) {
      unmatched++;
      continue;
    }
    const q = candidates[0].id;
    const group = matched.get(q) ?? [];
    group.push(read);
    matched.set(q, group);
  }
  const answers = ref.answers.map(q => {
    const hand = boxes.get(`${ref.photoId}/${q.id}`);
    if (!hand) throw new Error(`${ref.photoId}/${q.id}: no preflight-verified label.`);
    const group = matched.get(q.id) ?? [];
    if (group.length !== 1) {
      return { questionId: q.id, read: false, located: false, reason: output === null ? "recognition failed" : group.length ? "ambiguous readings" : "answer missing" };
    }
    const prediction = group[0];
    const read = quantity(prediction.quantity) === quantity(q.quantity) &&
      unit(prediction.unit) === unit(q.unit) && matchesValue(prediction.value, q.value);
    const located = containsCentre(prediction.box, hand);
    const reason = !read ? "quantity, written value or unit differs" : !located ? "box misses the labelled centre" : null;
    return { questionId: q.id, read, located, reason };
  });
  return { photoId: ref.photoId, recognitionFailed: output === null, unmatchedPredictions: unmatched, answers };
}

function metric(successes: number, total: number, gate: string) {
  const minimum = /^>=\s*(\d+(?:\.\d+)?)%/.exec(gate);
  if (!minimum || total <= 0) throw new Error("Invalid threshold or empty denominator in frozen kit.");
  const minimumRate = Number(minimum[1]) / 100;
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

export async function scoreV111Answers(inputs: string, predictions: Buffer) {
  // Parse and preserve the supplied snapshot before comparing it with the frozen references.
  const saved = JSON.parse(predictions.toString("utf8")) as unknown;
  if (!object(saved) || saved.split !== "test" || typeof saved.model !== "string" || !saved.model.trim() || !Array.isArray(saved.photos))
    throw new Error("Expected a saved test run with a model identifier and photos array.");
  const { report, boxes } = await checkV111Inputs(inputs);
  if (!report.inputsValid) throw new Error(`Frozen inputs did not pass preflight:\n${report.problems.join("\n")}`);

  const frozen = references();
  if (saved.prompt_sha256 !== frozen.promptSha256)
    throw new Error("Saved prompt SHA-256 differs from the frozen v1.1.1 recognition prompt.");

  const photoHashes = new Map(report.photos.filter(p => p.split === "test").map(p => [p.id, p.sha256]));
  const outputs = new Map<string, Answer[] | null>();
  for (const row of saved.photos as unknown[]) {
    if (!object(row) || typeof row.photo_id !== "string" || !photoHashes.has(row.photo_id) || outputs.has(row.photo_id))
      throw new Error("Saved test run contains an unknown or duplicate photo ID.");
    if (row.photo_sha256 !== photoHashes.get(row.photo_id))
      throw new Error(`${row.photo_id}: saved photo SHA-256 differs from the preflight-verified JPEG.`);
    outputs.set(row.photo_id, savedAnswers(row.output, row.photo_id));
  }
  const missing = frozen.photos.filter(p => !outputs.has(p.photoId)).map(p => p.photoId);
  if (missing.length) throw new Error(`Saved test run is missing: ${missing.join(", ")}. Record failed reads as output: null.`);

  const photos = frozen.photos.map(p => scorePhoto(p, outputs.get(p.photoId)!, boxes));
  const rows = photos.flatMap(p => p.answers);
  return {
    scope: "Frozen v1.1.1 answer-reading and answer-location replay",
    model: saved.model,
    promptSha256: frozen.promptSha256,
    predictionsSha256: digest(predictions),
    archiveSha256: report.archiveSha256,
    labelsSha256: report.answerBoxes.sha256,
    answerReading: metric(rows.filter(x => x.read).length, rows.length, frozen.readGate),
    answerLocation: metric(rows.filter(x => x.located).length, rows.length, frozen.locationGate),
    photos,
  };
}

function markdown(report: Awaited<ReturnType<typeof scoreV111Answers>>) {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const tableRow = (name: string, m: ReturnType<typeof metric>) =>
    `| ${name} | ${m.successes}/${m.total} (${pct(m.rate)}) | ${m.wilson95.map(pct).join("–")} | ≥ ${pct(m.minimumRate)} | ${m.passed ? "PASS" : "FAIL"} |`;
  const misses = report.photos.flatMap(p => p.answers.filter(a => !a.read || !a.located).map(a =>
    `| ${p.photoId} | ${a.questionId} | ${a.read ? "yes" : "no"} | ${a.located ? "yes" : "no"} | ${a.reason} |`));
  return [
    "# Frozen v1.1.1 answer-reading and answer-location replay", "",
    "Scope includes only the two answer recognition metrics on saved v2 outputs.", "",
    "| Metric | Result | 95% Wilson interval | Frozen threshold | Status |", "|---|---:|---:|---:|---|",
    tableRow("Answers read and matched", report.answerReading), tableRow("Answer location", report.answerLocation), "",
    "## Misses", "", "| Photo | Question | Read | Located | Reason |", "|---|---|---|---|---|",
    ...misses, "",
  ].join("\n");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [inputs, predictionsPath, out, ...extra] = process.argv.slice(2);
  if (!inputs || !predictionsPath || !out || extra.length) {
    console.error("Usage: v111-answer-score.ts <inputs-dir> <saved-run.json> <new-report-dir>");
    process.exitCode = 2;
  } else {
    try {
      const report = await scoreV111Answers(inputs, readFileSync(predictionsPath));
      const reportDir = resolve(out);
      mkdirSync(dirname(reportDir), { recursive: true });
      mkdirSync(reportDir);
      writeFileSync(join(reportDir, "report.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
      writeFileSync(join(reportDir, "report.md"), markdown(report), { flag: "wx" });
      console.log(`Saved answer score in ${reportDir}`);
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 1;
    }
  }
}
