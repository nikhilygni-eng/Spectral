import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { ORIGINAL_ARCHIVE } from "../bench/v111-preflight.ts";
import { scoreV111Answers } from "../bench/v111-answer-score.ts";
import { scoreV111Circuits } from "../bench/v111-circuit-score.ts";

interface FixtureAnswer {
  question_id: string | null;
  quantity: string;
  text_as_written: string;
  value: number;
  unit: string;
  box: number[];
  confidence: number;
}
interface FixturePhoto {
  photo_id: string;
  split: "dev" | "test";
  photo_sha256: string;
  output: {
    schema_version: "2";
    answers: FixtureAnswer[];
    elements: Array<{ name: string; node_1: string; node_2: string; value: number }>;
  } | null;
}

test("frozen replay reports independent answer and circuit rates with fixed denominators", async t => {
  const dir = mkdtempSync(join(tmpdir(), "spectral-answer-score-fixture-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "photos"));
  mkdirSync(join(dir, "ground_truth"));
  // Synthetic JPEGs and reference-derived outputs exercise the scorer only.
  // These files do not measure handwriting recognition.
  const snapshot = JSON.parse(execFileSync("python3", ["-I", "-c", `
import hashlib, json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as kit:
    prompt = kit.read("kiro/recognition_prompt_v2.md")
    manifest = json.loads(kit.read("manifest.json"))
    key = json.loads(kit.read("ground_truth/answer_key.json"))["circuits"]
photos = []
for p in manifest["photos"]:
    circuit = key[p["circuit"]]
    qs = {q["id"]: q["quantity"] for q in circuit["questions"]}
    answers = [{
        "question_id": a["q"], "quantity": qs[a["q"]], "value": float(a["write_exactly"].rsplit("=", 1)[1].split()[0]),
        "unit": a["written_unit_on_page"], "text_as_written": a["write_exactly"],
        "confidence": 1, "box": [0.1, 0.1, 0.4, 0.3],
    } for a in circuit["student_answers"][p["drafter"]] or []]
    graph = circuit["graph"]
    elements = [{
        "name": e["name"], "type": e["type"], "value": e["value"], "unit": e["unit"],
        "node_1": e.get("node_plus", e.get("node_1")), "node_2": e.get("node_minus", e.get("node_2")),
        "box": [0.1, 0.1, 0.4, 0.3], "confidence": 1,
    } for e in graph["elements"]]
    output = {"schema_version": "2", "answers": answers, "elements": elements,
              "nodes": [{"id": n, "label_as_written": n} for n in graph["nodes"]], "ground_node": graph["ground"]}
    photos.append({"photo_id": p["photo_id"], "split": p["split"], "output": output})
print(json.dumps({"prompt_sha256": hashlib.sha256(prompt).hexdigest(), "photos": photos}))
`, ORIGINAL_ARCHIVE], { encoding: "utf8" })) as { prompt_sha256: string; photos: FixturePhoto[] };

  const labels = [];
  for (const [i, item] of snapshot.photos.entries()) {
    const jpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: i * 7, g: 100, b: 222 } } })
      .jpeg().toBuffer();
    writeFileSync(join(dir, "photos", `${item.photo_id}.jpg`), jpeg);
    item.photo_sha256 = createHash("sha256").update(jpeg).digest("hex");
    if (item.split === "test") {
      for (const a of item.output!.answers) labels.push({ photo_id: item.photo_id, question_id: a.question_id, box: [0.15, 0.15, 0.25, 0.25] });
    }
  }
  writeFileSync(join(dir, "ground_truth", "answer_boxes.json"), JSON.stringify(labels));
  const saved = { split: "test", model: "synthetic-fixture", prompt_sha256: snapshot.prompt_sha256, photos: snapshot.photos.filter(p => p.split === "test") };
  const evaluate = () => scoreV111Answers(dir, Buffer.from(JSON.stringify(saved)));
  const perfect = await evaluate();
  assert.equal(perfect.photos.length, 20);
  assert.deepEqual([perfect.answerReading.successes, perfect.answerReading.total, perfect.answerReading.minimumRate], [54, 54, 0.85]);
  assert.deepEqual([perfect.answerLocation.successes, perfect.answerLocation.total, perfect.answerLocation.minimumRate], [54, 54, 0.90]);
  assert.ok(perfect.answerReading.wilson95[0] < 1);
  assert.equal(perfect.answerReading.wilson95[1], 1);

  const circuit = await scoreV111Circuits(dir, Buffer.from(JSON.stringify(saved)));
  assert.deepEqual(
    [circuit.typedCircuit, circuit.valuesAndUnits, circuit.correctionEffort].map(m => [m.successes, m.total, m.minimumRate, m.passed]),
    [[20, 20, 12 / 20, true], [20, 20, 17 / 20, true], [20, 20, 18 / 20, true]]);
  const photo = (id: string) => saved.photos.find(p => p.photo_id === id)!;
  const a = (id: string, q: string) => photo(id).output!.answers.find(a => a.question_id === q)!;
  a("T04_B", "Q2").unit = "mA"; // `µA` in the frozen handwriting
  a("T01_A", "Q1").box = [0.3, 0.3, 0.5, 0.5];
  a("T02_A", "Q2").quantity = "V(nonexistent)";
  a("T02_A", "Q3").question_id = null; // unique quantity supplies the ID
  photo("T03_A").output!.answers.push({ ...a("T03_A", "Q3") });
  photo("T01_B").output = null;
  photo("T09_B").output!.answers.push({ ...a("T02_A", "Q1") });
  photo("T02_A").output!.elements.find(e => e.name === "R4")!.value *= 2;
  const reversed = photo("T03_A").output!.elements.find(e => e.name === "V2")!;
  [reversed.node_1, reversed.node_2] = [reversed.node_2, reversed.node_1];
  photo("T08_B").output!.elements.splice(0, 4);
  const edited = await scoreV111Circuits(dir, Buffer.from(JSON.stringify(saved)));
  assert.deepEqual([edited.typedCircuit.successes, edited.valuesAndUnits.successes, edited.correctionEffort.successes], [17, 17, 18]);
  const imperfect = await evaluate();
  assert.deepEqual([imperfect.answerReading.successes, imperfect.answerReading.passed], [48, true]);
  assert.deepEqual([imperfect.answerLocation.successes, imperfect.answerLocation.passed], [49, true]);
  const score = (id: string, q: string) => imperfect.photos.find(p => p.photoId === id)!.answers.find(r => r.questionId === q)!;
  assert.deepEqual([score("T04_B", "Q2").read, score("T04_B", "Q2").located], [false, true]);
  assert.deepEqual([score("T01_A", "Q1").read, score("T01_A", "Q1").located], [true, false]);
  assert.equal(score("T03_A", "Q3").reason, "ambiguous readings");
  assert.equal(a("T04_A", "Q2").value, 5);
  assert.equal(score("T04_A", "Q2").read, true); // OCR should reproduce the written 5 mA, even though the circuit answer is wrong.
  assert.equal(score("T02_A", "Q3").read, true);
  assert.equal(imperfect.photos.find(p => p.photoId === "T09_B")!.unmatchedPredictions, 1);

  a("T04_A", "Q1").box = [0.3, 0.3, 0.5, 0.5];
  a("T04_A", "Q2").value = 5000;
  const rejected = await evaluate();
  assert.equal(rejected.answerLocation.passed, false); // 48/54 falls below 90%
  assert.equal(rejected.photos.find(p => p.photoId === "T04_A")!.answers.find(r => r.questionId === "Q2")!.read, false);
  const original = photo("T04_A").photo_sha256;
  photo("T04_A").photo_sha256 = "changed";
  await assert.rejects(evaluate(), /photo SHA-256 differs/);
  photo("T04_A").photo_sha256 = original;
  saved.photos.pop();
  await assert.rejects(evaluate(), /missing: T10_B/);
});
