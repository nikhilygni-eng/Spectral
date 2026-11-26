// Offline readiness check. SYNTHETIC inputs (plain JPEGs and placeholder boxes) test the tool only.
// Dummy key; no network: fetch is trapped and must stay unused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { ORIGINAL_ARCHIVE } from "../bench/v111-preflight.ts";
import { checkV111Readiness, renderReadiness } from "../bench/v111-readiness.ts";
import { readModelSideInputs } from "../bench/v111-model-inputs.ts";
import { readTestConfiguration, recordTestScore } from "../bench/v111-test-registry.ts";

const DUMMY_KEY = "dummy-test-key-not-a-credential";
const MODEL = "claude-test-pinned-2026-01-01";
const frozen = readModelSideInputs();
const bench = (f: string) => fileURLToPath(new URL(`../bench/${f}`, import.meta.url));
const SHA = "0".repeat(63) + "1";

async function inputs() {
  const dir = mkdtempSync(join(tmpdir(), "spectral-v111-ready-"));
  mkdirSync(join(dir, "photos")); mkdirSync(join(dir, "ground_truth"));
  const files = JSON.parse(execFileSync("python3", ["-I", "-c", `
import json, sys, zipfile
print(json.dumps([p["file"] for p in json.loads(zipfile.ZipFile(sys.argv[1]).read("manifest.json"))["photos"]]))`, ORIGINAL_ARCHIVE], { encoding: "utf8" })) as string[];
  for (const [i, f] of files.entries())
    writeFileSync(join(dir, f), await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: i * 8, g: 60, b: 150 } } }).jpeg().toBuffer());
  const t = spawnSync(process.execPath, ["--import", "tsx", bench("v111-preflight.ts"), "label-template"], { encoding: "utf8" });
  assert.equal(t.status, 0, t.stderr);
  const labels = JSON.parse(t.stdout).map((l: object) => ({ ...l, box: [0.1, 0.1, 0.2, 0.2] }));
  writeFileSync(join(dir, "ground_truth", "answer_boxes.json"), JSON.stringify(labels));
  return { dir, labels: labels as Array<{ photo_id: string; question_id: string; box: unknown }> };
}
const env = (dir: string, extra: Record<string, string | undefined> = {}) => ({
  SPECTRAL_VISION_MODEL: MODEL, SPECTRAL_VISION_API_KEY: DUMMY_KEY, SPECTRAL_V111_TEST_REGISTRY: join(dir, "registry"), ...extra,
}) as NodeJS.ProcessEnv;
/** Every path, size, mtime and content under a directory, to prove the check writes nothing. */
const tree = (root: string): string => {
  if (!lstatSync(root, { throwIfNoEntry: false })) return "(absent)";
  const out: string[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d).sort()) { const p = join(d, e), s = statSync(p); out.push(`${p} ${s.mtimeMs} ${s.size}`); if (s.isDirectory()) walk(p); else out.push(readFileSync(p, "utf8")); } };
  walk(root); return out.join("\n");
};
async function noFetch<T>(fn: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch; let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error("network forbidden in this test"); }) as typeof fetch;
  try { const r = await fn(); assert.equal(calls, 0, "zero network calls"); return r; } finally { globalThis.fetch = real; }
}

test("ready inputs: configuration, hashes, limits and an unscored registry; key never shown; nothing written", async (t) => {
  const { dir } = await inputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const r = await noFetch(() => checkV111Readiness(dir, { env: env(dir) }));
  assert.equal(r.ready, true, r.blockers.join("\n"));
  assert.deepEqual([r.intake.test, r.intake.dev, r.intake.answerBoxes], [{ valid: 20, required: 20 }, { valid: 10, required: 10 }, { valid: 54, required: 54 }]);
  assert.deepEqual([r.configuration.model, r.configuration.maxTokens, r.configuration.maxTokensSource], [MODEL, 4096, "default (4096)"]);
  assert.deepEqual([r.configuration.promptSha256, r.configuration.schemaSha256], [frozen.promptSha256, frozen.schemaSha256]);
  assert.deepEqual(r.limits, { testPhotos: 20, maxAttemptsPerPhoto: 2, maxRequests: 40, maxTokensPerRequest: 4096, maxOutputTokens: 40 * 4096 });
  assert.deepEqual([r.registry.configured, r.registry.exists, r.registry.alreadyScored], [true, false, false]);
  assert.match(r.warnings.join(), /does not exist yet/);
  assert.equal(lstatSync(join(dir, "registry"), { throwIfNoEntry: false }), undefined, "the check never creates the registry");
  assert.deepEqual([r.cost.estimated, r.credentials.apiKeyConfigured, r.credentials.liveEndpoint], [false, true, true]);
  const text = renderReadiness(r);
  assert.match(text, /READY FOR APPROVAL/);
  assert.match(text, /at most 40 API requests .* at most 163840 output tokens \(40 x 4096\)/);
  assert.match(text, /Cost: Not estimated: no rates supplied/);
  assert.match(text, /API key: configured \(not shown\)/);
  assert.ok(!text.includes(DUMMY_KEY) && !JSON.stringify(r).includes(DUMMY_KEY), "the key is never printed");
});

test("missing photos and labels are reported by ID", async (t) => {
  const { dir, labels } = await inputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  rmSync(join(dir, "photos", "T05_B.jpg")); rmSync(join(dir, "photos", "D02_A.jpg"));
  const dropped = [labels[0], labels[7]].map((l) => `${l.photo_id}/${l.question_id}`);
  const kept = labels.filter((_, i) => i !== 0 && i !== 7);
  kept[3].box = [0.5, 0.5, 0.1, 0.1]; // inverted box
  const invalid = `${kept[3].photo_id}/${kept[3].question_id}`;
  writeFileSync(join(dir, "ground_truth", "answer_boxes.json"), JSON.stringify(kept));
  const r = await noFetch(() => checkV111Readiness(dir, { env: env(dir) }));
  assert.equal(r.ready, false);
  assert.deepEqual(r.intake.invalidPhotos.sort(), ["D02_A", "T05_B"]);
  assert.deepEqual(r.intake.missingAnswerBoxes.sort(), [...dropped, invalid].sort());
  assert.match(r.blockers.join("\n"), /Photos missing or unusable: (D02_A, T05_B|T05_B, D02_A)/);
  assert.match(renderReadiness(r), new RegExp(`Answer boxes missing or invalid: .*${dropped[0].replace("/", "\\/")}`));

  rmSync(join(dir, "ground_truth", "answer_boxes.json"));
  const none = await checkV111Readiness(dir, { env: env(dir) });
  assert.equal(none.intake.missingAnswerBoxes.length, 54, "every answer line is listed when the label file is missing");
  const nowhere = await checkV111Readiness(join(dir, "no-such-dir"), { env: env(dir) });
  assert.equal(nowhere.ready, false); assert.match(nowhere.blockers.join(), /Input preflight failed/);
});

test("registry: unset or relative paths block; a scored configuration blocks; a new max_tokens does not", async (t) => {
  const { dir } = await inputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const unset = await checkV111Readiness(dir, { env: env(dir, { SPECTRAL_V111_TEST_REGISTRY: undefined }) });
  assert.deepEqual([unset.ready, unset.registry.configured, unset.registry.alreadyScored], [false, false, null]);
  assert.match(unset.blockers.join(), /Set SPECTRAL_V111_TEST_REGISTRY/);
  const relative = await checkV111Readiness(dir, { env: env(dir, { SPECTRAL_V111_TEST_REGISTRY: "bench/results/registry" }) });
  assert.match(relative.blockers.join(), /absolute path/);
  writeFileSync(join(dir, "not-a-dir"), "x");
  assert.match((await checkV111Readiness(dir, { env: env(dir, { SPECTRAL_V111_TEST_REGISTRY: join(dir, "not-a-dir") }) })).blockers.join(), /not a directory/);

  // Score the exact configuration readiness would use (max_tokens 2048), through the real registry code.
  const registry = join(dir, "registry");
  const parameters = { temperature: 0, max_attempts: 2, attempt_timeout_ms: 60_000, max_tokens: 2048 };
  const prev = process.env.SPECTRAL_V111_TEST_REGISTRY;
  process.env.SPECTRAL_V111_TEST_REGISTRY = registry;
  try { recordTestScore(readTestConfiguration({ model: MODEL, prompt_sha256: frozen.promptSha256, schema_sha256: frozen.schemaSha256, parameters }), SHA); }
  finally { if (prev === undefined) delete process.env.SPECTRAL_V111_TEST_REGISTRY; else process.env.SPECTRAL_V111_TEST_REGISTRY = prev; }
  const before = tree(registry);
  const scored = await noFetch(() => checkV111Readiness(dir, { env: env(dir, { SPECTRAL_MAX_OUTPUT_TOKENS: "2048" }) }));
  assert.deepEqual([scored.ready, scored.registry.alreadyScored], [false, true]);
  assert.match(scored.blockers.join(), new RegExp(`Already scored: .*${SHA}`));
  assert.equal(tree(registry), before, "registry entries are neither created nor modified");
  const fresh = await checkV111Readiness(dir, { env: env(dir, { SPECTRAL_MAX_OUTPUT_TOKENS: "3072" }) });
  assert.deepEqual([fresh.ready, fresh.registry.alreadyScored, fresh.limits.maxOutputTokens], [true, false, 40 * 3072]);
  assert.equal(tree(registry), before);

  // A legacy entry (no recorded max_tokens) blocks every limit in its family.
  const legacyRoot = join(dir, "legacy-registry");
  mkdirSync(legacyRoot);
  process.env.SPECTRAL_V111_TEST_REGISTRY = legacyRoot;
  try { recordTestScore(readTestConfiguration({ model: MODEL, prompt_sha256: frozen.promptSha256, schema_sha256: frozen.schemaSha256, parameters: { temperature: 0, max_attempts: 2, attempt_timeout_ms: 60_000 } }), SHA); }
  finally { if (prev === undefined) delete process.env.SPECTRAL_V111_TEST_REGISTRY; else process.env.SPECTRAL_V111_TEST_REGISTRY = prev; }
  const legacy = await checkV111Readiness(dir, { env: env(dir, { SPECTRAL_V111_TEST_REGISTRY: legacyRoot, SPECTRAL_MAX_OUTPUT_TOKENS: "3072" }) });
  assert.match(legacy.blockers.join(), /legacy run with no recorded max_tokens/);
});

test("model, max_tokens and key problems block; rates give ceilings only when supplied", async (t) => {
  const { dir } = await inputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [extra, msg] of [
    [{ SPECTRAL_VISION_MODEL: undefined }, /pinned model ID is required/],
    [{ SPECTRAL_VISION_MODEL: "claude-opus-latest" }, /alias/],
    [{ SPECTRAL_VISION_MODEL: "synthetic-fixture" }, /fixture provider/],
    [{ SPECTRAL_MAX_OUTPUT_TOKENS: "100" }, /maxTokens must be/],
    [{ SPECTRAL_MAX_OUTPUT_TOKENS: "lots" }, /maxTokens must be/],
    [{ SPECTRAL_VISION_API_KEY: undefined }, /SPECTRAL_VISION_API_KEY is not set/],
  ] as const) {
    const r = await checkV111Readiness(dir, { env: env(dir, extra) });
    assert.equal(r.ready, false, JSON.stringify(extra)); assert.match(r.blockers.join("\n"), msg);
  }
  const noKey = await checkV111Readiness(dir, { env: env(dir, { SPECTRAL_VISION_API_KEY: undefined }) });
  assert.match(renderReadiness(noKey), /API key: not configured/);
  const local = await checkV111Readiness(dir, { env: env(dir, { SPECTRAL_VISION_BASE_URL: "http://127.0.0.1:9000/x" }) });
  assert.deepEqual([local.credentials.endpoint, local.credentials.liveEndpoint], ["http://127.0.0.1:9000", false]);

  const priced = await checkV111Readiness(dir, { env: env(dir), outputUsdPerMTok: 25, inputUsdPerMTok: 5 });
  assert.ok(priced.cost.estimated);
  assert.equal(priced.cost.outputUsdCeiling, (40 * 4096 * 25) / 1e6);
  assert.equal(priced.cost.inputUsdEstimate, null, "no input estimate without measured input tokens");
  const measured = await checkV111Readiness(dir, { env: env(dir), inputUsdPerMTok: 5, inputTokensPerRequest: 3000 });
  assert.ok(measured.cost.estimated);
  assert.deepEqual([measured.cost.inputUsdEstimate, measured.cost.outputUsdCeiling], [(40 * 3000 * 5) / 1e6, null]);
});

test("CLI: exit 0 when ready, 1 when not, JSON on request; the key never reaches the output", async (t) => {
  const { dir } = await inputs();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (e: NodeJS.ProcessEnv, ...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", bench("v111-readiness.ts"), dir, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, ...e } });
  const ok = run(env(dir));
  assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /READY FOR APPROVAL/);
  const json = run(env(dir), "--json", "--output-usd-per-mtok", "25");
  assert.equal(json.status, 0); assert.equal(JSON.parse(json.stdout).limits.maxRequests, 40);
  const missing = run(env(dir, { SPECTRAL_V111_TEST_REGISTRY: undefined }));
  assert.equal(missing.status, 1); assert.match(missing.stdout, /NOT READY/);
  for (const out of [ok, json, missing]) assert.ok(!(out.stdout + out.stderr).includes(DUMMY_KEY));
  assert.equal(run(env(dir), "--output-usd-per-mtok", "-1").status, 2);
});
