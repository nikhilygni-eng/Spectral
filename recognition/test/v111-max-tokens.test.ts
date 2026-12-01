// max_tokens as part of the frozen v1.1.1 test configuration, end to end against a LOCAL FAKE Messages
// API. Dummy credentials; every reply is a SYNTHETIC fixture. Zero live vision calls.
// Path: provider -> capture.json -> importer -> saved-run.json -> scorer provenance -> scored-run registry.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { runV111Capture, type V111Provider } from "../bench/v111-capture.ts";
import { claudeV111Provider } from "../bench/v111-claude-provider.ts";
import { importV111Capture } from "../bench/v111-import-capture.ts";
import { ORIGINAL_ARCHIVE } from "../bench/v111-preflight.ts";
import { checkTestScore, readTestConfiguration, recordTestScore, testConfigurationKey, type V111TestConfiguration } from "../bench/v111-test-registry.ts";

const DUMMY_KEY = "dummy-test-key-not-a-credential";
const MODEL = "claude-test-pinned-2026-01-01";
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const bench = (f: string) => fileURLToPath(new URL(`../bench/${f}`, import.meta.url));
const cli = (file: string, ...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", bench(file), ...args], { encoding: "utf8" });
const MODEL_TEXT = '{"schema_version": "2", "elements": [], "nodes": [], "ground_node": "0", "answers": [], "uncertain": []}\n';

// ---------------- local fake Messages API (records every request body)
const bodies: Array<{ max_tokens: number }> = [];
const server = createServer((req, res) => {
  let raw = ""; req.setEncoding("utf8"); req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw);
    bodies.push(body);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ type: "message", model: body.model, stop_reason: "end_turn", content: [{ type: "text", text: MODEL_TEXT }], usage: { input_tokens: 10, output_tokens: 20 } }));
  });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
after(() => { server.closeAllConnections(); server.close(); });
const claude = (maxTokens: number) => claudeV111Provider({ apiKey: DUMMY_KEY, model: MODEL, baseUrl: BASE, maxTokens });

/** A preflight-valid input folder: 30 synthetic JPEGs and placeholder hand labels (test harness only). */
async function inputs() {
  const dir = mkdtempSync(join(tmpdir(), "spectral-v111-maxtok-"));
  mkdirSync(join(dir, "photos")); mkdirSync(join(dir, "ground_truth"));
  const files = JSON.parse(execFileSync("python3", ["-I", "-c", `
import json, sys, zipfile
print(json.dumps([p["file"] for p in json.loads(zipfile.ZipFile(sys.argv[1]).read("manifest.json"))["photos"]]))`, ORIGINAL_ARCHIVE], { encoding: "utf8" })) as string[];
  for (const [i, f] of files.entries())
    writeFileSync(join(dir, f), await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: i * 8, g: 70, b: 160 } } }).jpeg().toBuffer());
  const template = cli("v111-preflight.ts", "label-template");
  assert.equal(template.status, 0, template.stderr);
  const labels = JSON.parse(template.stdout).map((l: object) => ({ ...l, box: [0.1, 0.1, 0.2, 0.2] }));
  writeFileSync(join(dir, "ground_truth", "answer_boxes.json"), JSON.stringify(labels));
  const photosOnly = join(dir, "model-side");
  mkdirSync(photosOnly); cpSync(join(dir, "photos"), join(photosOnly, "photos"), { recursive: true });
  return { dir, photosOnly };
}

function withRegistry(t: { after(fn: () => void): void }, dir: string) {
  const prev = process.env.SPECTRAL_V111_TEST_REGISTRY;
  const registry = join(dir, "registry");
  process.env.SPECTRAL_V111_TEST_REGISTRY = registry;
  t.after(() => { if (prev === undefined) delete process.env.SPECTRAL_V111_TEST_REGISTRY; else process.env.SPECTRAL_V111_TEST_REGISTRY = prev; });
  return registry;
}

/** The registry key formula used before max_tokens was recorded (commit 1f273dc), restated independently. */
const legacyKeyFormula = (c: V111TestConfiguration) =>
  sha(JSON.stringify(["v1.1.1", "test", c.model, c.prompt_sha256, c.schema_sha256, c.parameters.temperature, c.parameters.max_attempts, c.parameters.attempt_timeout_ms]));

test("the token limit sent to Claude flows into capture, saved run, every report and the registry", async (t) => {
  const { dir, photosOnly } = await inputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const registry = withRegistry(t, dir);

  bodies.length = 0;
  const cap = join(dir, "capture-2048");
  const r = await runV111Capture(photosOnly, cap, claude(2048));
  assert.equal(r.completed, 20);
  assert.equal(bodies.length, 20);
  assert.ok(bodies.every((b) => b.max_tokens === 2048), "every request on the wire carried max_tokens 2048");
  const capture = JSON.parse(readFileSync(join(cap, "capture.json"), "utf8"));
  assert.equal(capture.parameters.max_tokens, 2048, "capture.json records the value sent");

  const run = join(dir, "run-2048");
  await importV111Capture(dir, cap, run);
  const savedPath = join(run, "saved-run.json"), saved = readFileSync(savedPath);
  assert.deepEqual(JSON.parse(saved.toString()).parameters, capture.parameters, "the importer keeps it");

  // One saved run feeds several reports; each carries the limit in its provenance.
  const reports = [
    cli("v111-answer-score.ts", dir, savedPath, join(dir, "answers")),
    cli("v111-circuit-score.ts", dir, savedPath, join(dir, "circuits")),
    cli("v111-latency-audit.ts", dir, savedPath, join(run, "timings.json"), join(dir, "latency")),
  ];
  for (const [i, rep] of reports.entries()) assert.equal(rep.status, 0, `report ${i}: ${rep.stderr}`);
  for (const name of ["answers", "circuits", "latency"])
    assert.equal(JSON.parse(readFileSync(join(dir, name, "report.json"), "utf8")).testConfiguration.parameters.max_tokens, 2048, name);

  const config = readTestConfiguration(capture)!;
  const key = testConfigurationKey(config);
  assert.equal(readFileSync(join(registry, `${key}.sha256`), "utf8").trim(), sha(saved));
  assert.notEqual(key, legacyKeyFormula(config), "a recorded limit gets its own key");
  assert.equal(readFileSync(join(registry, "families", legacyKeyFormula(config), `${key}.sha256`), "utf8").trim(), sha(saved));

  // Same token limit: blocked before any HTTP request, even with a new capture directory.
  bodies.length = 0;
  await assert.rejects(runV111Capture(photosOnly, join(dir, "again-2048"), claude(2048)), /already been scored/);
  assert.equal(bodies.length, 0, "zero HTTP requests");
  assert.equal(existsSync(join(dir, "again-2048")), false);
  assert.throws(() => checkTestScore(config, sha("another saved run")), /already been scored/);

  // A different token limit is a distinct configuration and may run.
  const other = { ...config, parameters: { ...config.parameters, max_tokens: 3072 } };
  assert.notEqual(testConfigurationKey(other), key);
  await runV111Capture(photosOnly, join(dir, "capture-3072"), claude(3072));
  assert.equal(bodies.length, 20);
  assert.ok(bodies.every((b) => b.max_tokens === 3072));
  assert.equal(JSON.parse(readFileSync(join(dir, "capture-3072", "capture.json"), "utf8")).parameters.max_tokens, 3072);

  // A legacy copy of the scored capture (no recorded limit) is imported as-is, never given a guessed
  // limit, and can't be scored past the newer score in its family.
  const legacyCap = join(dir, "legacy-capture");
  cpSync(cap, legacyCap, { recursive: true });
  const legacyIndex = { ...capture, parameters: { ...capture.parameters } };
  delete legacyIndex.parameters.max_tokens;
  writeFileSync(join(legacyCap, "capture.json"), JSON.stringify(legacyIndex));
  const legacyRun = join(dir, "legacy-run");
  await importV111Capture(dir, legacyCap, legacyRun);
  const legacySaved = JSON.parse(readFileSync(join(legacyRun, "saved-run.json"), "utf8"));
  assert.deepEqual(Object.keys(legacySaved.parameters).sort(), ["attempt_timeout_ms", "max_attempts", "temperature"]);
  const legacyScore = cli("v111-answer-score.ts", dir, join(legacyRun, "saved-run.json"), join(dir, "legacy-answers"));
  assert.equal(legacyScore.status, 1);
  assert.match(legacyScore.stderr, /legacy saved run has no recorded max_tokens/);
  assert.equal(existsSync(join(dir, "legacy-answers")), false);
});

test("legacy registry entries keep their keys and block every token limit in their family", async (t) => {
  const { dir, photosOnly } = await inputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const registry = withRegistry(t, dir);

  // What a 1f273dc capture recorded for this provider: three parameters, no token limit.
  bodies.length = 0;
  const probe = join(dir, "probe");
  await runV111Capture(photosOnly, probe, claude(4096));
  const recorded = JSON.parse(readFileSync(join(probe, "capture.json"), "utf8"));
  const legacyParams = { ...recorded.parameters }; delete legacyParams.max_tokens;
  const legacy = readTestConfiguration({ ...recorded, parameters: legacyParams })!;
  assert.equal(legacy.parameters.max_tokens, undefined, "a missing historical limit is not guessed");
  assert.equal(testConfigurationKey(legacy), legacyKeyFormula(legacy), "legacy entries keep their original file names");

  // An entry exactly as 1f273dc wrote it.
  mkdirSync(registry, { recursive: true });
  writeFileSync(join(registry, `${legacyKeyFormula(legacy)}.sha256`), `${sha("legacy saved run")}\n`);
  bodies.length = 0;
  for (const limit of [4096, 2048]) {
    await assert.rejects(runV111Capture(photosOnly, join(dir, `new-${limit}`), claude(limit)), /legacy run with no recorded max_tokens/);
    assert.equal(existsSync(join(dir, `new-${limit}`)), false);
  }
  assert.equal(bodies.length, 0, "blocked before any HTTP request");
  // The legacy saved run itself can still feed more reports.
  assert.doesNotThrow(() => checkTestScore(legacy, sha("legacy saved run")));
  assert.throws(() => checkTestScore(legacy, sha("a different legacy run")), /already been scored/);
  // A different model is a different family and is unaffected.
  const otherModel = await runV111Capture(photosOnly, join(dir, "other-model"), claudeV111Provider({ apiKey: DUMMY_KEY, model: "claude-test-pinned-2026-02-02", baseUrl: BASE, maxTokens: 4096 }));
  assert.equal(otherModel.completed, 20);
  // Recording the same score twice is idempotent.
  recordTestScore(legacy, sha("legacy saved run"));
});

test("max_tokens must be declared by real providers and valid when recorded", async (t) => {
  const { dir, photosOnly } = await inputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  withRegistry(t, dir);
  const base = claude(4096);
  bodies.length = 0;
  for (const maxTokens of [undefined, null, 0, 1.5]) {
    const p = { ...base, maxTokens } as unknown as V111Provider;
    await assert.rejects(runV111Capture(photosOnly, join(dir, `bad-${maxTokens}`), p), /must declare the max_tokens/);
  }
  assert.equal(bodies.length, 0);
  const good = { model: MODEL, prompt_sha256: "a".repeat(64), schema_sha256: "b".repeat(64) };
  const params = { temperature: 0, max_attempts: 2, attempt_timeout_ms: 60_000 };
  assert.throws(() => readTestConfiguration({ ...good, parameters: { ...params, max_tokens: null } }), /only fixtures may record null/);
  assert.throws(() => readTestConfiguration({ ...good, parameters: { ...params, max_tokens: "4096" } }), /Invalid v1.1.1 max_tokens/);
  assert.throws(() => readTestConfiguration({ ...good, parameters: { ...params, max_tokens: 4096, extra: 1 } }), /Invalid v1.1.1 test parameters/);
  assert.equal(readTestConfiguration({ ...good, model: "synthetic-fixture", parameters: { ...params, max_tokens: null } })!.parameters.max_tokens, null);
  assert.equal(readTestConfiguration({ ...good, parameters: { ...params, max_tokens: 4096 } })!.parameters.max_tokens, 4096);
});
