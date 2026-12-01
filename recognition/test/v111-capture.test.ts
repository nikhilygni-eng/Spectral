// Capture runner tests. Every reply here is a SYNTHETIC fixture built by this test harness from the
// archive's reference circuits; the harness (not the provider) reads them. This tests the tools only and
// measures nothing about handwriting recognition.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { KIT_V111_ZIP_SHA256 } from "../../bench-integration/src/intake.ts";
import { ORIGINAL_ARCHIVE } from "../bench/v111-preflight.ts";
import { frozenV111Schema } from "../bench/v111-schema.ts";
import { importV111Capture } from "../bench/v111-import-capture.ts";
import { scoreV111Answers } from "../bench/v111-answer-score.ts";
import { scoreV111Circuits } from "../bench/v111-circuit-score.ts";
import { auditV111Latency } from "../bench/v111-latency-audit.ts";
import { runV111Capture, MAX_ATTEMPTS, type V111Provider, type V111Request } from "../bench/v111-capture.ts";
import { fixtureProvider } from "../bench/v111-fixture-provider.ts";
import { MODEL_SIDE_ARCHIVE_SHA256, readModelSideInputs } from "../bench/v111-model-inputs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const CLI = fileURLToPath(new URL("../bench/v111-capture.ts", import.meta.url));

type Photo = { photo_id: string; split: "dev" | "test"; output: Record<string, unknown> & { answers: Array<{ question_id: string }> }; sha?: string };

// Test-harness-only: synthetic replies derived from the reference circuits (never given to a provider).
const snapshot = JSON.parse(execFileSync("python3", ["-I", "-c", `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as kit:
    manifest = json.loads(kit.read("manifest.json"))
    key = json.loads(kit.read("ground_truth/answer_key.json"))["circuits"]
photos = []
for p in manifest["photos"]:
    c = key[p["circuit"]]
    qs = {q["id"]: q["quantity"] for q in c["questions"]}
    answers = [{"question_id": a["q"], "quantity": qs[a["q"]], "value": float(a["write_exactly"].rsplit("=", 1)[1].split()[0]),
                "unit": a["written_unit_on_page"], "text_as_written": a["write_exactly"], "confidence": 1, "box": [0.1, 0.1, 0.4, 0.3]}
               for a in c["student_answers"][p["drafter"]] or []]
    g = c["graph"]
    elements = [{"name": e["name"], "type": e["type"], "value": e["value"], "unit": e["unit"],
                 "node_1": e.get("node_plus", e.get("node_1")), "node_2": e.get("node_minus", e.get("node_2")),
                 "box": [0.1, 0.1, 0.4, 0.3], "confidence": 1} for e in g["elements"]]
    photos.append({"photo_id": p["photo_id"], "split": p["split"], "output": {"schema_version": "2", "answers": answers, "elements": elements,
                   "uncertain": [], "nodes": [{"id": n, "label_as_written": n} for n in g["nodes"]], "ground_node": g["ground"]}})
print(json.dumps(photos))
`, ORIGINAL_ARCHIVE], { encoding: "utf8" })) as Photo[];

async function buildInputs() {
  const dir = mkdtempSync(join(tmpdir(), "spectral-v111-capture-"));
  mkdirSync(join(dir, "photos")); mkdirSync(join(dir, "ground_truth"));
  const labels: unknown[] = [];
  for (const [i, p] of snapshot.entries()) {
    const jpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: i * 7, g: 90, b: 200 } } }).jpeg().toBuffer();
    writeFileSync(join(dir, "photos", `${p.photo_id}.jpg`), jpeg);
    p.sha = sha(jpeg);
    if (p.split === "test") for (const a of p.output.answers) labels.push({ photo_id: p.photo_id, question_id: a.question_id, box: [0.15, 0.15, 0.25, 0.25] });
  }
  writeFileSync(join(dir, "ground_truth", "answer_boxes.json"), JSON.stringify(labels));
  // The capture runs against a copy holding the photos only, to show it needs no truth files.
  const photosOnly = join(dir, "model-side");
  mkdirSync(photosOnly);
  cpSync(join(dir, "photos"), join(photosOnly, "photos"), { recursive: true });
  return { dir, photosOnly };
}

const tests = () => snapshot.filter(p => p.split === "test");
const byId = (id: string) => snapshot.find(p => p.photo_id === id)!;
/** Odd but valid formatting (CRLF, escaped µ, no trailing newline) proves the bytes are never re-serialised. */
// The frozen schema spells micro as "u" in units; "µ" stays in text_as_written as an escaped code point.
const replyBytes = (p: Photo) => {
  const out = structuredClone(p.output) as Photo["output"] & { answers: Array<{ unit: string }> };
  for (const a of out.answers) a.unit = a.unit.replace("µ", "u");
  return Buffer.from(JSON.stringify(out, null, 1).replace(/\n/g, "\r\n").replace(/µ/g, "\\u00b5"));
};

function writeFixtures(dir: string) {
  const fx = join(dir, "fixtures");
  mkdirSync(fx);
  for (const p of tests()) writeFileSync(join(fx, `${p.sha}.1.json`), replyBytes(p));
  const t01b = byId("T01_B"), t02a = byId("T02_A"), t03a = byId("T03_A");
  // T01_B fails twice (schema-invalid, then truncated): a recognition failure.
  writeFileSync(join(fx, `${t01b.sha}.1.json`), '{"schema_version":"2","answers":[]}');
  writeFileSync(join(fx, `${t01b.sha}.2.json`), '{"schema_version":"2","ans');
  writeFileSync(join(fx, `${t01b.sha}.3.json`), replyBytes(t01b)); // must never be requested
  // T02_A: provider error, then a valid reply. T03_A: not JSON, then a valid reply.
  rmSync(join(fx, `${t02a.sha}.1.json`)); writeFileSync(join(fx, `${t02a.sha}.1.error`), "HTTP 529 overloaded");
  writeFileSync(join(fx, `${t02a.sha}.2.json`), replyBytes(t02a));
  writeFileSync(join(fx, `${t03a.sha}.1.json`), "Here is the JSON you asked for:");
  writeFileSync(join(fx, `${t03a.sha}.2.json`), replyBytes(t03a));
  return fx;
}

function recording(inner: V111Provider) {
  const requests: V111Request[] = [];
  const provider: V111Provider = { ...inner, read: (req, signal) => { requests.push(req); return inner.read(req, signal); } };
  return { provider, requests };
}

const tick = () => { let t = 1000; return () => (t += 250); };

test("model-side archive constant matches the frozen kit hash", () => {
  assert.equal(MODEL_SIDE_ARCHIVE_SHA256, KIT_V111_ZIP_SHA256);
});

test("input isolation: the capture runner's import graph never reaches truth loaders or truth files", () => {
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return; seen.add(file);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?:import|export)[^"'`]*?from\s+["'](\.[^"']+)["']|import\(\s*["'](\.[^"']+)["']\s*\)/g)) walk(resolve(dirname(file), m[1] ?? m[2]));
  };
  walk(CLI);
  const files = [...seen].map(f => f.slice(resolve(here, "..", "..").length + 1)).sort();
  // Static and dynamic imports. The two live adapters load only after the owner's explicit flag.
  assert.deepEqual(files, [
    "recognition/bench/v111-capture.ts", "recognition/bench/v111-claude-provider.ts", "recognition/bench/v111-fixture-provider.ts",
    "recognition/bench/v111-gemini-provider.ts", "recognition/bench/v111-model-inputs.ts", "recognition/bench/v111-test-registry.ts",
  ]);
  for (const f of seen) assert.doesNotMatch(readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, ""), /ground_truth|answer_key|answer_boxes|netlists/, f);
});

test("fixture capture feeds the importer and the answer, circuit and latency scorers", async t => {
  const { dir, photosOnly } = await buildInputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fx = writeFixtures(dir);
  assert.ok(tests().some(p => replyBytes(p).includes("\\u00b5")), "a fixture carries an escaped code point, so re-serialising would be caught");
  const frozen = readModelSideInputs();
  const { provider, requests } = recording(fixtureProvider(fx));
  const cap = join(dir, "capture");
  const r = await runV111Capture(photosOnly, cap, provider, { clock: tick() });
  assert.deepEqual([r.photos, r.completed, r.synthetic], [20, 19, true]);

  // The provider got the photo, the frozen prompt and the frozen schema: nothing more.
  assert.equal(requests.length, 17 + 2 + 2 + 2);
  for (const req of requests) {
    assert.deepEqual(Object.keys(req).sort(), ["photo", "prompt", "schema"]);
    assert.equal(sha(req.prompt), frozen.promptSha256);
    assert.equal(sha(req.schema), frozen.schemaSha256);
    assert.ok(tests().some(p => p.sha === sha(req.photo)));
  }
  assert.equal(requests.filter(q => sha(q.photo) === byId("T01_B").sha).length, MAX_ATTEMPTS, "no third attempt");

  const capture = JSON.parse(readFileSync(join(cap, "capture.json"), "utf8"));
  assert.equal(capture.synthetic, true); assert.match(capture.notice, /SYNTHETIC FIXTURE RUN/); assert.match(capture.model, /^synthetic-fixture/);
  assert.equal(capture.prompt_sha256, frozen.promptSha256); assert.equal(capture.schema_sha256, frozenV111Schema().sha256);
  assert.deepEqual(capture.photos.map((p: { photo_id: string }) => p.photo_id), tests().map(p => p.photo_id), "all 20, in manifest order");
  const row = (id: string) => capture.photos.find((p: { photo_id: string }) => p.photo_id === id);
  assert.deepEqual([row("T01_B").completed_ms, row("T01_B").response_sha256, row("T01_B").attempts], [null, null, 2]);
  // Retry time counts: first request to the schema-valid reply, across both attempts.
  assert.equal(row("T02_A").completed_ms - row("T02_A").started_ms, 750);
  assert.equal(row("T01_A").completed_ms - row("T01_A").started_ms, 250);
  // Successful replies stored byte-for-byte; failed ones kept apart for audit only.
  for (const p of tests().filter(p => p.photo_id !== "T01_B")) {
    const raw = readFileSync(join(cap, "raw", `${p.photo_id}.json`));
    assert.deepEqual(raw, replyBytes(p)); assert.equal(row(p.photo_id).response_sha256, sha(raw)); assert.equal(row(p.photo_id).photo_sha256, p.sha);
  }
  assert.equal(existsSync(join(cap, "raw", "T01_B.json")), false);
  assert.deepEqual(readdirSync(join(cap, "rejected")).sort(), ["T01_B.attempt1.bin", "T01_B.attempt2.bin", "T03_A.attempt1.bin"]);
  const log = JSON.parse(readFileSync(join(cap, "attempts.json"), "utf8")).photos;
  assert.deepEqual(log.find((l: { photo_id: string }) => l.photo_id === "T02_A").attempts.map((a: { outcome: string }) => a.outcome), ["provider_error", "schema_valid"]);
  assert.deepEqual(log.find((l: { photo_id: string }) => l.photo_id === "T01_B").attempts.map((a: { outcome: string }) => a.outcome), ["invalid_reply", "invalid_reply"]);

  // Straight into the importer (CLI, as `npm run bench:import-capture:v111` runs it), then the scorers.
  const run = join(dir, "run");
  const imp = spawnSync(process.execPath, ["--import", "tsx", fileURLToPath(new URL("../bench/v111-import-capture.ts", import.meta.url)), dir, cap, run], { encoding: "utf8" });
  assert.equal(imp.status, 0, imp.stderr);
  assert.match(imp.stdout, /Imported 19\/20/);
  assert.deepEqual(readFileSync(join(run, "raw", "T02_A.json")), replyBytes(byId("T02_A")));
  const saved = readFileSync(join(run, "saved-run.json")), timings = readFileSync(join(run, "timings.json"));
  assert.match(JSON.parse(saved.toString()).model, /^synthetic-fixture/, "the synthetic label reaches every report");
  const [answers, circuits, latency] = await Promise.all([scoreV111Answers(dir, saved), scoreV111Circuits(dir, saved), auditV111Latency(dir, saved, timings)]);
  assert.equal(answers.answerReading.total, 54, "failed read stays in the 54-answer denominator");
  assert.ok(answers.answerReading.successes < 54);
  assert.deepEqual([circuits.typedCircuit.successes, circuits.typedCircuit.total], [19, 20]);
  assert.deepEqual([latency.speed.successes, latency.speed.total], [19, 20]);

  await assert.rejects(runV111Capture(photosOnly, cap, fixtureProvider(fx)), /Capture directory already exists/);
});

test("scoring binds a configuration to one saved run and blocks another capture before any provider call", async t => {
  const { dir, photosOnly } = await buildInputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const registryDir = join(dir, "registry");
  const previous = process.env.SPECTRAL_V111_TEST_REGISTRY;
  process.env.SPECTRAL_V111_TEST_REGISTRY = registryDir;
  t.after(() => {
    if (previous === undefined) delete process.env.SPECTRAL_V111_TEST_REGISTRY;
    else process.env.SPECTRAL_V111_TEST_REGISTRY = previous;
  });

  // This in-process fake exercises the registry path used by non-fixture providers.
  const model = "local-registry-test-double-v1";
  const provider: V111Provider = {
    id: "test-double", model, temperature: 0, synthetic: false, maxTokens: 4096,
    async read() { return { bytes: Buffer.from("{}"), model }; },
  };
  const cap = join(dir, "first-capture"), run = join(dir, "first-run");
  const packets = await runV111Capture(photosOnly, cap, provider, { clock: tick() });
  assert.equal(packets.completed, 0);
  await importV111Capture(dir, cap, run);
  const savedPath = join(run, "saved-run.json");
  const saved = readFileSync(savedPath);
  const runScore = (tool: string, predictionsPath: string, name: string) => spawnSync(process.execPath, [
    "--import", "tsx", fileURLToPath(new URL(`../bench/v111-${tool}-score.ts`, import.meta.url)),
    dir, predictionsPath, join(dir, name),
  ], { encoding: "utf8" });

  const answers = runScore("answer", savedPath, "answers");
  assert.equal(answers.status, 0, answers.stderr);
  const result = JSON.parse(readFileSync(join(dir, "answers", "report.json"), "utf8"));
  assert.equal(result.answerReading.passed, false);
  assert.deepEqual(result.testConfiguration.parameters, JSON.parse(saved.toString()).parameters);
  assert.equal(JSON.parse(saved.toString()).parameters.max_tokens, 4096);
  assert.equal(result.testConfiguration.parameters.max_tokens, 4096);
  const entries = readdirSync(registryDir);
  assert.deepEqual(entries.filter(e => !e.endsWith(".sha256")), ["families"], "one exact entry plus its family marker");
  assert.equal(entries.filter(e => e.endsWith(".sha256")).length, 1);
  assert.equal(readFileSync(join(registryDir, entries.find(e => e.endsWith(".sha256"))!), "utf8").trim(), sha(saved));
  const circuits = runScore("circuit", savedPath, "circuits");
  assert.equal(circuits.status, 0, circuits.stderr);
  assert.deepEqual(readdirSync(registryDir), entries);

  const changed = join(dir, "changed.json");
  writeFileSync(changed, Buffer.concat([saved, Buffer.from("\n")]));
  const refused = runScore("answer", changed, "refused-report");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /configuration has already been scored/);
  assert.equal(existsSync(join(dir, "refused-report")), false);

  const retry = recording({ ...provider, id: "test-double-alias" });
  const next = join(dir, "second-capture");
  await assert.rejects(runV111Capture(photosOnly, next, retry.provider), /configuration has already been scored/);
  assert.equal(retry.requests.length, 0);
  assert.equal(existsSync(next), false);
  await runV111Capture(photosOnly, next, provider, { attemptTimeoutMs: 61_000 });
  assert.equal(existsSync(join(next, "capture.json")), true);

  const fixture = fixtureProvider(writeFixtures(dir));
  const fixtureCap = join(dir, "fixture"), fixtureRun = join(dir, "fixture-run");
  await runV111Capture(photosOnly, fixtureCap, fixture);
  await importV111Capture(dir, fixtureCap, fixtureRun);
  const fixtureScore = runScore("answer", join(fixtureRun, "saved-run.json"), "fixture-score");
  assert.equal(fixtureScore.status, 0, fixtureScore.stderr);
  await runV111Capture(photosOnly, join(dir, "fixture-again"), fixture);
  assert.deepEqual(readdirSync(registryDir), entries);
});

test("timeouts are failed attempts; a different model aborts with nothing written; labels can't be faked", async t => {
  const { dir, photosOnly } = await buildInputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fx = writeFixtures(dir);
  const stuck = byId("T05_A").sha;
  const base = fixtureProvider(fx);
  let stuckCalls = 0;
  const slow: V111Provider = { ...base, read: (req, s) => sha(req.photo) === stuck ? (stuckCalls++, new Promise(() => {})) : base.read(req, s) };
  const cap = join(dir, "cap-timeout");
  const r = await runV111Capture(photosOnly, cap, slow, { attemptTimeoutMs: 30 });
  assert.equal(stuckCalls, 2);
  const row = JSON.parse(readFileSync(join(cap, "capture.json"), "utf8")).photos.find((p: { photo_id: string }) => p.photo_id === "T05_A");
  assert.deepEqual([row.completed_ms, row.response_sha256], [null, null]);
  assert.equal(r.completed, 18); // T01_B and T05_A failed
  assert.ok(row.started_ms >= 0);

  const liar: V111Provider = { ...fixtureProvider(fx), read: async () => ({ bytes: Buffer.from("{}"), model: "some-other-model" }) };
  await assert.rejects(runV111Capture(photosOnly, join(dir, "cap-liar"), liar), /not the pinned/);
  assert.equal(existsSync(join(dir, "cap-liar")), false);
  assert.deepEqual(readdirSync(dir).filter(f => f.startsWith(".spectral-v111-capture-")), [], "staging removed");

  await assert.rejects(runV111Capture(photosOnly, join(dir, "x"), { ...base, synthetic: false }), /Synthetic providers must use/);
  await assert.rejects(runV111Capture(photosOnly, join(dir, "x"), { ...base, model: "claude-real", synthetic: true }), /Synthetic providers must use/);
  await assert.rejects(runV111Capture(photosOnly, join(dir, "x"), { ...base, temperature: 0.7 as 0 }), /temperature 0/);
  assert.throws(() => fixtureProvider(fx, "claude-opus-5-5"), /must start with/);
  rmSync(join(photosOnly, "photos", "T10_B.jpg"));
  let calls = 0;
  await assert.rejects(runV111Capture(photosOnly, join(dir, "x"), { ...base, read: (q, s) => (calls++, base.read(q, s)) }));
  assert.equal(calls, 0, "a missing photo is found before the first call");
});

test("CLI: runs fixtures, refuses a live run without the owner's flag, before any call", async t => {
  const { dir, photosOnly } = await buildInputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fx = writeFixtures(dir);
  const live = spawnSync(process.execPath, ["--import", "tsx", CLI, photosOnly, join(dir, "c0")], { encoding: "utf8" });
  assert.equal(live.status, 2); assert.match(live.stderr, /Nothing was sent\./); assert.equal(existsSync(join(dir, "c0")), false);
  const unflagged = spawnSync(process.execPath, ["--import", "tsx", CLI, photosOnly, join(dir, "c0"), "--live", "gemini"], { encoding: "utf8", env: { ...process.env, SPECTRAL_VISION_API_KEY: "dummy-not-a-credential" } });
  assert.equal(unflagged.status, 2); assert.match(unflagged.stderr, /Refusing a live capture without --i-approve-live-vision-calls/); assert.equal(existsSync(join(dir, "c0")), false);
  const ok = spawnSync(process.execPath, ["--import", "tsx", CLI, photosOnly, join(dir, "c1"), "--fixtures", fx, "--model", "synthetic-fixture-cli"], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /SYNTHETIC fixture capture: 19\/20 .* Not a benchmark result\./);
  assert.equal(JSON.parse(readFileSync(join(dir, "c1", "capture.json"), "utf8")).model, "synthetic-fixture-cli");
});
