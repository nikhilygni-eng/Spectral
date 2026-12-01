import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { ORIGINAL_ARCHIVE } from "../bench/v111-preflight.ts";
import { scoreV111Answers } from "../bench/v111-answer-score.ts";
import { scoreV111Circuits } from "../bench/v111-circuit-score.ts";
import { auditV111Verdicts } from "../bench/v111-verdict-audit.ts";
import { auditV111Latency } from "../bench/v111-latency-audit.ts";
import { importV111Capture } from "../bench/v111-import-capture.ts";
import { frozenV111Schema } from "../bench/v111-schema.ts";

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
    uncertain: string[];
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
    output = {"schema_version": "2", "answers": answers, "elements": elements, "uncertain": [],
              "nodes": [{"id": n, "label_as_written": n} for n in graph["nodes"]], "ground_node": graph["ground"]}
    photos.append({"photo_id": p["photo_id"], "split": p["split"], "output": output})
print(json.dumps({"prompt_sha256": hashlib.sha256(prompt).hexdigest(), "photos": photos}))
`, ORIGINAL_ARCHIVE], { encoding: "utf8" })) as { prompt_sha256: string; photos: FixturePhoto[] };

  const labels: Array<{ photo_id: string; question_id: string; box: [number, number, number, number] }> = [];
  for (const [i, item] of snapshot.photos.entries()) {
    const jpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: i * 7, g: 100, b: 222 } } })
      .jpeg().toBuffer();
    writeFileSync(join(dir, "photos", `${item.photo_id}.jpg`), jpeg);
    item.photo_sha256 = createHash("sha256").update(jpeg).digest("hex");
    if (item.split === "test") {
      for (const a of item.output!.answers) {
        assert.ok(a.question_id);
        labels.push({ photo_id: item.photo_id, question_id: a.question_id, box: [0.15, 0.15, 0.25, 0.25] });
      }
    }
  }
  writeFileSync(join(dir, "ground_truth", "answer_boxes.json"), JSON.stringify(labels));
  const saved = { split: "test", model: "synthetic-fixture", prompt_sha256: snapshot.prompt_sha256, photos: snapshot.photos.filter(p => p.split === "test") };
  await t.test("verdict audit rejects unsafe grades and validates complete ledger binding", async () => {
    const emitted_at = "2026-11-26T06:00:02.000Z";
    type VerdictFixture = {
      photo_id: string;
      question_id: string;
      verdict: "correct" | "incorrect" | "needs_confirmation";
      engine: "ngspice" | "preview" | "none";
      emitted_at: string;
      confirmed_at: string | null;
    };
    const verdicts: VerdictFixture[] = labels.map(({ photo_id, question_id }) => ({
      photo_id, question_id, verdict: "needs_confirmation", engine: "none", confirmed_at: null, emitted_at,
    }));
    const replay = structuredClone(saved);
    replay.photos.find(p => p.photo_id === "T01_B")!.output = null;
    const predictions = Buffer.from(JSON.stringify(replay));
    const ledger = { predictions_sha256: createHash("sha256").update(predictions).digest("hex"), verdicts };
    const evaluate = () => auditV111Verdicts(dir, predictions, Buffer.from(JSON.stringify(ledger)));
    const withheld = await evaluate();
    assert.deepEqual([withheld.total, withheld.confident, withheld.withheld, withheld.passed], [54, 0, 54, true]);

    const row = (photo: string, question: string) => verdicts.find(v => v.photo_id === photo && v.question_id === question)!;
    const confirmed_at = "2026-11-26T06:00:01Z";
    Object.assign(row("T01_A", "Q2"), { verdict: "correct", engine: "ngspice", confirmed_at });
    const valid = await evaluate();
    assert.deepEqual([valid.total, valid.confident, valid.wrong, valid.passed], [54, 1, 0, true]);
    Object.assign(row("T01_A", "Q1"), { verdict: "correct", engine: "ngspice", confirmed_at });
    Object.assign(row("T01_B", "Q1"), { verdict: "correct", engine: "ngspice", confirmed_at });
    Object.assign(row("T02_A", "Q1"), { verdict: "correct", engine: "preview", confirmed_at: "2026-11-26T06:00:03Z" });
    Object.assign(row("T03_A", "Q1"), { verdict: "correct", engine: "ngspice" });
    const invalid = await evaluate();
    assert.deepEqual(
      [invalid.confident, invalid.wrong, invalid.beforeConfirmation, invalid.withoutNativeSimulation, invalid.onFailedRecognition, invalid.passed],
      [5, 1, 2, 1, 1, false]);
    assert.deepEqual(invalid.rows.find(r => r.photoId === "T02_A" && r.questionId === "Q1")!.violations, ["BEFORE_CONFIRMATION", "NO_NATIVE_SIMULATION"]);
    const savedPath = join(dir, "audit-predictions.json"), ledgerPath = join(dir, "audit-ledger.json"), reportDir = join(dir, "audit-report");
    writeFileSync(savedPath, predictions);
    writeFileSync(ledgerPath, JSON.stringify(ledger));
    const cli = fileURLToPath(new URL("../bench/v111-verdict-audit.ts", import.meta.url));
    const failedRun = spawnSync(process.execPath, ["--import", "tsx", cli, dir, savedPath, ledgerPath, reportDir], { encoding: "utf8" });
    assert.equal(failedRun.status, 1, failedRun.stderr);
    assert.match(readFileSync(join(reportDir, "report.md"), "utf8"), /WRONG_VERDICT/);
    assert.equal(JSON.parse(readFileSync(join(reportDir, "report.json"), "utf8")).passed, false);

    const sha = ledger.predictions_sha256;
    ledger.predictions_sha256 = "stale";
    await assert.rejects(evaluate(), /binding differs/);
    ledger.predictions_sha256 = sha;
    verdicts.push(verdicts[0]);
    await assert.rejects(evaluate(), /duplicate verdict/);
    verdicts.pop();
    Object.assign(row("T03_A", "Q1"), { confirmed_at: "2026-02-31T06:00:02Z" });
    await assert.rejects(evaluate(), /valid UTC ISO 8601/);
    Object.assign(row("T03_A", "Q1"), { confirmed_at: null });
    verdicts.pop();
    await assert.rejects(evaluate(), /ledger is incomplete/);
  });

  await t.test("latency audit applies the exact cutoff, full v2 schema, and fixed denominator", async () => {
    const replay = structuredClone(saved);
    for (const p of replay.photos) {
      for (const a of p.output!.answers) a.unit = a.unit.replace("µ", "u"); // spelling defined by the frozen v2 schema
    }
    const failed = replay.photos.find(p => p.photo_id === "T01_B")!;
    failed.output = null;
    let predictions = Buffer.from(JSON.stringify(replay));
    const packet = {
      profile: "laptop_wifi",
      predictions_sha256: createHash("sha256").update(predictions).digest("hex"),
      measurements: replay.photos.map(({ photo_id, output }) => ({
        photo_id, started_ms: 100,
        completed_ms: output === null ? null : photo_id === "T01_A" ? 20_100 : photo_id === "T02_A" ? 20_101 : 1_100,
      })),
      phone_4g: [{ photo_id: "D01_A", started_ms: 500, completed_ms: 55_500 }],
    };
    const evaluate = () => auditV111Latency(dir, predictions, Buffer.from(JSON.stringify(packet)));
    const result = await evaluate();
    assert.deepEqual(
      [result.speed.successes, result.speed.total, result.speed.passed, result.limitMs, result.completed, result.p50Ms, result.maxMs],
      [18, 20, true, 20_000, 19, 1000, 20_001]);
    assert.deepEqual(result.photos.slice(0, 3).map(p => p.status), ["within-limit", "failed", "slow"]);
    assert.equal(result.phone4g?.maxMs, 55_000);
    assert.equal(result.phone4g?.target, 5);

    const p = replay.photos.find(p => p.photo_id === "T03_A")!;
    Reflect.deleteProperty(p.output!, "uncertain");
    predictions = Buffer.from(JSON.stringify(replay));
    await assert.rejects(evaluate(), /binding differs/);
    packet.predictions_sha256 = createHash("sha256").update(predictions).digest("hex");
    const invalid = await evaluate();
    assert.deepEqual([invalid.speed.successes, invalid.speed.total, invalid.speed.passed], [17, 20, false]);
    assert.equal(invalid.photos.find(p => p.id === "T03_A")!.status, "invalid-v2");
    const savedPath = join(dir, "timing-predictions.json"), timingPath = join(dir, "timing-record.json"), reportDir = join(dir, "timing-report");
    writeFileSync(savedPath, predictions);
    writeFileSync(timingPath, JSON.stringify(packet));
    const cli = fileURLToPath(new URL("../bench/v111-latency-audit.ts", import.meta.url));
    const cliRun = spawnSync(process.execPath, ["--import", "tsx", cli, dir, savedPath, timingPath, reportDir], { encoding: "utf8" });
    assert.equal(cliRun.status, 1, cliRun.stderr);
    assert.match(readFileSync(join(reportDir, "report.md"), "utf8"), /17\/20 .* FAIL/);
    assert.equal(JSON.parse(readFileSync(join(reportDir, "report.json"), "utf8")).speed.passed, false);

    const failedRow = packet.measurements.find(p => p.photo_id === failed.photo_id)!;
    failedRow.completed_ms = 101;
    await assert.rejects(evaluate(), /completed_ms must agree/);
    failedRow.completed_ms = null;
    packet.measurements.pop();
    await assert.rejects(evaluate(), /Timing packet is incomplete/);
  });

  await t.test("offline import preserves bytes and feeds the frozen scorers", async () => {
    const captureDir = join(dir, "captured");
    mkdirSync(join(captureDir, "raw"), { recursive: true });
    const hash = (input: Buffer) => createHash("sha256").update(input).digest("hex");
    const replay = structuredClone(saved);
    const photos = replay.photos.map(({ photo_id, photo_sha256, output }, i) => {
      if (!output || i === 1) return {
        photo_id, photo_sha256, started_ms: 10, completed_ms: null, response_sha256: null,
      };
      for (const a of output.answers) a.unit = a.unit.replace("µ", "u");
      const bytes = Buffer.from(JSON.stringify(output) + "\n");
      writeFileSync(join(captureDir, "raw", `${photo_id}.json`), bytes);
      return { photo_id, photo_sha256, started_ms: 10, completed_ms: 1010, response_sha256: hash(bytes) };
    });
    const capture = {
      split: "test", profile: "laptop_wifi", model: replay.model,
      prompt_sha256: replay.prompt_sha256, schema_sha256: frozenV111Schema().sha256, photos: [...photos].reverse(),
    };
    const index = join(captureDir, "capture.json");
    const save = () => writeFileSync(index, JSON.stringify(capture));
    save();

    const good = join(dir, "imported");
    const cli = fileURLToPath(new URL("../bench/v111-import-capture.ts", import.meta.url));
    const result = spawnSync(process.execPath, ["--import", "tsx", cli, dir, captureDir, good], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Imported 19\/20/);
    assert.equal(readdirSync(join(good, "raw")).length, 19);
    const responses = readFileSync(join(good, "saved-run.json"));
    const timings = readFileSync(join(good, "timings.json"));
    assert.equal(JSON.parse(timings.toString()).predictions_sha256, hash(responses));
    const snapshotPhotos = JSON.parse(responses.toString()).photos;
    assert.equal(snapshotPhotos[0].response_sha256, photos[0].response_sha256);
    assert.equal(snapshotPhotos[1].response_sha256, null);
    assert.deepEqual(
      readFileSync(join(good, "raw", "T01_A.json")),
      readFileSync(join(captureDir, "raw", "T01_A.json")));
    const [answers, circuits, latency] = await Promise.all([
      scoreV111Answers(dir, responses),
      scoreV111Circuits(dir, responses),
      auditV111Latency(dir, responses, timings),
    ]);
    assert.equal(answers.answerReading.total, 54);
    assert.equal(circuits.typedCircuit.successes, 19);
    assert.deepEqual([latency.speed.successes, latency.speed.total], [19, 20]);
    await assert.rejects(importV111Capture(dir, captureDir, good), /Run directory already exists/);
    assert.deepEqual(readFileSync(join(good, "saved-run.json")), responses);

    const bad = join(dir, "invalid-import");
    const first = photos[0];
    const filename = join(captureDir, "raw", `${first.photo_id}.json`);
    const malformed = Buffer.from('{"schema_version":"2","answers":[]}');
    writeFileSync(filename, malformed);
    await assert.rejects(importV111Capture(dir, captureDir, bad), /raw response SHA-256 differs/);
    first.response_sha256 = hash(malformed);
    save();
    await assert.rejects(importV111Capture(dir, captureDir, bad), /completed response failed the frozen v2 schema/);
    assert.equal(existsSync(bad), false);
    const outside = join(dir, "outside-response.json");
    writeFileSync(outside, malformed);
    rmSync(filename);
    symlinkSync(outside, filename);
    await assert.rejects(importV111Capture(dir, captureDir, bad), /escapes the inputs directory/);
    assert.equal(existsSync(bad), false);
  });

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
