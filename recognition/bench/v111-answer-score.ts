// Scores saved test-set answers offline. Acquisition and circuit grading are separate.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isBox, ORIGINAL_ARCHIVE, readV111Archive, type Box } from "./v111-preflight.ts";
import { loadV111Replay, rateMetric, record, renderMetric, writeReplayReport } from "./v111-replay.ts";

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
    "readGate": manifest["thresholds_test_set"]["answers_read_and_matched"],
    "locationGate": manifest["added_metrics_v1_1"]["answer_location"],
}))
`);
}

function savedAnswers(raw: Record<string, unknown> | null, photoId: string): Answer[] | null {
  if (raw === null) return null;
  if (!Array.isArray(raw.answers))
    throw new Error(`${photoId}: expected a v2 output with answers, or null for a failed read.`);
  return raw.answers.map((row: unknown, i): Answer => {
    if (!record(row) || typeof row.quantity !== "string" || !row.quantity.trim() ||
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
  if (!minimum) throw new Error("Invalid percent threshold in frozen kit.");
  return rateMetric(successes, total, Number(minimum[1]) / 100);
}

export async function scoreV111Answers(inputs: string, predictions: Buffer) {
  const { outputs, boxes, provenance } = await loadV111Replay(inputs, predictions);
  const frozen = references();
  const photos = frozen.photos.map(p => scorePhoto(p, savedAnswers(outputs.get(p.photoId)!, p.photoId), boxes));
  const rows = photos.flatMap(p => p.answers);
  return {
    scope: "Frozen v1.1.1 answer-reading and answer-location replay",
    ...provenance,
    answerReading: metric(rows.filter(x => x.read).length, rows.length, frozen.readGate),
    answerLocation: metric(rows.filter(x => x.located).length, rows.length, frozen.locationGate),
    photos,
  };
}

function markdown(report: Awaited<ReturnType<typeof scoreV111Answers>>) {
  const misses = report.photos.flatMap(p => p.answers.filter(a => !a.read || !a.located).map(a =>
    `| ${p.photoId} | ${a.questionId} | ${a.read ? "yes" : "no"} | ${a.located ? "yes" : "no"} | ${a.reason} |`));
  return [
    "# Frozen v1.1.1 answer-reading and answer-location replay", "",
    "Scope includes only the two answer recognition metrics on saved v2 outputs.", "",
    "| Metric | Result | 95% Wilson interval | Frozen threshold | Status |", "|---|---:|---:|---:|---|",
    renderMetric("Answers read and matched", report.answerReading), renderMetric("Answer location", report.answerLocation), "",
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
      const reportDir = writeReplayReport(out, report, markdown(report));
      console.log(`Saved answer score in ${reportDir}`);
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 1;
    }
  }
}
