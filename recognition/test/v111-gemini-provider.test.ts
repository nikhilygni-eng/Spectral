// Gemini v1.1.1 provider against a LOCAL FAKE generateContent API on 127.0.0.1. Dummy credentials only.
// Every reply here is a SYNTHETIC fixture; nothing measures recognition. Zero live vision calls.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { runV111Capture } from "../bench/v111-capture.ts";
import { geminiV111Provider, geminiV111ProviderFromEnv, buildGeminiBody, recoverGeminiReply, GEMINI_PROVIDER_ID } from "../bench/v111-gemini-provider.ts";
import { readModelSideInputs } from "../bench/v111-model-inputs.ts";
import { MAX_ATTEMPTS } from "../bench/v111-test-registry.ts";

const DUMMY_KEY = "dummy-gemini-key-not-a-credential";
const MODEL = "gemini-test-flash-001";
const frozen = readModelSideInputs();
const here = dirname(fileURLToPath(import.meta.url));

type Handler = (body: any, req: IncomingMessage, res: ServerResponse) => void;
let handler: Handler = () => {};
const seen: Array<{ url: string; headers: IncomingMessage["headers"]; body: any }> = [];
let aborted = 0;
const server = createServer((req, res) => {
  let raw = ""; req.setEncoding("utf8"); req.on("data", (c) => (raw += c));
  req.on("end", () => { const body = JSON.parse(raw); seen.push({ url: req.url ?? "", headers: req.headers, body }); handler(body, req, res); });
  res.on("close", () => { if (!res.writableFinished) aborted++; });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
after(() => { server.closeAllConnections(); server.close(); });

const MODEL_TEXT = '{\r\n\t"schema_version": "2",  \r\n "elements": [], "nodes": [{"id": "n\\u00b5", "label_as_written": "µ\\/2 \\"x\\""}],\n "ground_node": "0", "answers": [], "uncertain": []\n}  ';
const envelope = (text: string, o: { finish?: string; parts?: unknown[]; modelVersion?: string; block?: string } = {}) => JSON.stringify({
  ...(o.block ? { promptFeedback: { blockReason: o.block } } : {}),
  candidates: o.block ? undefined : [{ content: { role: "model", parts: o.parts ?? [{ text }] }, finishReason: o.finish ?? "STOP" }],
  modelVersion: o.modelVersion ?? MODEL, usageMetadata: { promptTokenCount: 1900, candidatesTokenCount: 250, thoughtsTokenCount: 40 },
}).replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const reply = (status: number, body: string): Handler => (_b, _q, res) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body); };
const req = async () => ({ photo: await sharp({ create: { width: 64, height: 48, channels: 3, background: "#888" } }).jpeg().toBuffer(), prompt: frozen.prompt, schema: frozen.schema });
const provider = (o: Partial<Parameters<typeof geminiV111Provider>[0]> = {}) => geminiV111Provider({ apiKey: DUMMY_KEY, model: MODEL, baseUrl: BASE, ...o });

test("request: only the JPEG, the frozen prompt and the frozen schema; temperature 0; key in a header, never the URL", async () => {
  seen.length = 0; handler = reply(200, envelope(MODEL_TEXT));
  const r = await req();
  await provider().read(r, new AbortController().signal);
  const { url, headers, body } = seen[0];
  assert.equal(url, `/v1beta/models/${MODEL}:generateContent`);
  assert.ok(!url.includes(DUMMY_KEY) && !url.includes("key="), "the key is never in the URL");
  assert.equal(headers["x-goog-api-key"], DUMMY_KEY);
  assert.deepEqual(Object.keys(body).sort(), ["contents", "generationConfig"], "no system instruction, tools, safety settings or JSON mode");
  assert.deepEqual(body.generationConfig, { temperature: 0, maxOutputTokens: 4096 });
  const parts = body.contents[0].parts;
  assert.deepEqual([body.contents.length, body.contents[0].role, parts.length], [1, "user", 3]);
  assert.deepEqual(parts[0], { inline_data: { mime_type: "image/jpeg", data: r.photo.toString("base64") } });
  assert.deepEqual([parts[1].text, parts[2].text], [frozen.prompt.toString("utf8"), frozen.schema.toString("utf8")]);
  assert.deepEqual(buildGeminiBody({}, r), body);
});

test("byte preservation, model version and usage (thinking tokens counted as output)", async () => {
  handler = reply(200, envelope(MODEL_TEXT, { parts: [{ text: "internal reasoning", thought: true }, { text: MODEL_TEXT }] }));
  const got = await provider().read(await req(), new AbortController().signal);
  assert.deepEqual(got.bytes, Buffer.from(MODEL_TEXT, "utf8"));
  assert.equal(got.model, MODEL);
  assert.deepEqual(got.usage, { input_tokens: 1900, output_tokens: 290 });
});

test("unrecoverable, truncated, blocked or malformed replies are refused", () => {
  const r = (b: string) => () => recoverGeminiReply(Buffer.from(b), MODEL);
  assert.throws(r(envelope(MODEL_TEXT, { finish: "MAX_TOKENS" })), /cut off/);
  assert.throws(r(envelope(MODEL_TEXT, { finish: "SAFETY" })), /stopped \(SAFETY\)/);
  assert.throws(r(envelope("", { block: "OTHER" })), /blocked/);
  assert.throws(r(envelope("", { parts: [{ text: "{" }, { text: "}" }] })), /exactly one text part/);
  assert.throws(r(envelope("", { parts: [{ functionCall: { name: "x" } }] })), /exactly one text part/);
  assert.throws(r(envelope("", { parts: [{ text: "x", inlineData: {} }] })), /exactly one text part/);
  assert.throws(r(envelope(MODEL_TEXT, { finish: "OTHER" })), /Unexpected finishReason/);
  assert.throws(r("not json"), /not JSON/);
  assert.throws(r(JSON.stringify({ candidates: [] })), /exactly one candidate/);
});

test("HTTP errors carry the status and a 429 hint, never the key", async () => {
  handler = reply(429, JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: `quota for ${DUMMY_KEY}` } }));
  await assert.rejects(provider().read(await req(), new AbortController().signal), (e: any) => {
    assert.match(e.message, /HTTP 429 \(RESOURCE_EXHAUSTED\)/); assert.match(e.message, /Nothing is charged/);
    assert.ok(!e.message.includes(DUMMY_KEY)); return true;
  });
});

test("a 429 aborts the whole run and writes nothing; photo starts are paced, retries are not", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "spectral-v111-gemini-429-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "photos"));
  for (const [i, p] of frozen.photos.entries())
    writeFileSync(join(dir, p.file), await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: i * 9, g: 1, b: 2 } } }).jpeg().toBuffer());
  let n = 0; seen.length = 0;
  handler = (b, q, res) => (++n === 3 ? reply(429, JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } })) : reply(200, envelope(MODEL_TEXT)))(b, q, res);
  await assert.rejects(runV111Capture(dir, join(dir, "cap"), provider(), { attemptTimeoutMs: 300, minStartGapMs: 120 }), /HTTP 429.*Run aborted; nothing written\./s);
  assert.equal(seen.length, 3, "no retry was spent on the 429");
  assert.equal(readdirSync(dir).filter((f) => f !== "photos").length, 0, "no capture directory or staging left behind");
  const times: number[] = []; n = 0; seen.length = 0;
  handler = (b, q, res) => { times.push(performance.now()); reply(200, envelope(MODEL_TEXT))(b, q, res); };
  await runV111Capture(dir, join(dir, "cap2"), provider(), { attemptTimeoutMs: 300, minStartGapMs: 60 });
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 55, `gap ${i}`);
});

test("the runner's abort signal reaches the HTTP request", async () => {
  aborted = 0; handler = () => {}; const ac = new AbortController();
  const p = provider().read(await req(), ac.signal); setTimeout(() => ac.abort(), 50);
  await assert.rejects(p); await new Promise((r) => setTimeout(r, 50));
  assert.equal(aborted, 1);
});

test("construction: pinned plain model ID, key required, live endpoint refused without approval", () => {
  assert.throws(() => geminiV111Provider({ apiKey: "", model: MODEL }), /API key is required/);
  assert.throws(() => geminiV111Provider({ apiKey: DUMMY_KEY, model: "gemini-flash-latest", baseUrl: BASE }), /alias/);
  assert.throws(() => geminiV111Provider({ apiKey: DUMMY_KEY, model: "../x", baseUrl: BASE }), /not a plain Gemini model ID/);
  assert.throws(() => geminiV111Provider({ apiKey: DUMMY_KEY, model: MODEL }), /Refusing https:\/\/generativelanguage\.googleapis\.com/);
  assert.throws(() => geminiV111ProviderFromEnv({ SPECTRAL_VISION_API_KEY: DUMMY_KEY, SPECTRAL_VISION_MODEL: MODEL }), /Refusing/);
  const p = geminiV111ProviderFromEnv({ SPECTRAL_VISION_API_KEY: DUMMY_KEY, SPECTRAL_VISION_MODEL: MODEL, SPECTRAL_VISION_BASE_URL: BASE, SPECTRAL_MAX_OUTPUT_TOKENS: "2048" });
  assert.deepEqual([p.id, p.model, p.temperature, p.synthetic, p.maxTokens], [GEMINI_PROVIDER_ID, MODEL, 0, false, 2048]);
});

test("adapter's import graph has no path to truth loaders", () => {
  const files = new Set<string>();
  const walk = (f: string) => { if (files.has(f)) return; files.add(f);
    for (const m of readFileSync(f, "utf8").matchAll(/(?:import|export)[^"'`]*?from\s+["'](\.[^"']+)["']/g)) walk(resolve(dirname(f), m[1])); };
  walk(fileURLToPath(new URL("../bench/v111-gemini-provider.ts", import.meta.url)));
  const allowed = ["v111-capture.ts", "v111-gemini-provider.ts", "v111-claude-provider.ts", "v111-fixture-provider.ts", "v111-model-inputs.ts", "v111-test-registry.ts"];
  for (const f of files) {
    assert.ok(allowed.some((a) => f.endsWith(`/recognition/bench/${a}`)), f);
    assert.doesNotMatch(readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, ""), /ground_truth|answer_key|answer_boxes|netlists/, f);
  }
});

test("runner + Gemini adapter (synthetic): 20 photos, exact bytes, retry on 503, timeouts, recorded max_tokens", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "spectral-v111-gemini-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "photos"));
  for (const [i, p] of frozen.photos.entries())
    writeFileSync(join(dir, p.file), await sharp({ create: { width: 80, height: 60, channels: 3, background: { r: i * 9, g: 60, b: 110 } } }).jpeg().toBuffer());
  const first = frozen.photos[0].photo_id, second = frozen.photos[1].photo_id;
  const b64 = new Map(frozen.photos.map((p) => [readFileSync(join(dir, p.file)).toString("base64"), p.photo_id]));
  const calls = new Map<string, number>();
  seen.length = 0; aborted = 0;
  handler = (body, q, res) => {
    const id = b64.get(body.contents[0].parts[0].inline_data.data)!; const n = (calls.get(id) ?? 0) + 1; calls.set(id, n);
    if (id === first && n === 1) return reply(503, JSON.stringify({ error: { status: "UNAVAILABLE" } }))(body, q, res);
    if (id === second) return;
    reply(200, envelope(MODEL_TEXT))(body, q, res);
  };
  const cap = join(dir, "capture");
  const r = await runV111Capture(dir, cap, provider(), { attemptTimeoutMs: 300 });
  assert.deepEqual([r.photos, r.completed, r.synthetic], [20, 19, false]);
  assert.equal(seen.length, 22, "18 single attempts, one retry after the 503, two timeouts; never a third attempt");
  assert.equal(aborted, 2);
  const capture = JSON.parse(readFileSync(join(cap, "capture.json"), "utf8"));
  assert.deepEqual([capture.model, capture.provider, capture.parameters], [MODEL, GEMINI_PROVIDER_ID, { temperature: 0, max_attempts: MAX_ATTEMPTS, attempt_timeout_ms: 300, max_tokens: 4096 }]);
  for (const p of frozen.photos.filter((_, i) => i !== 1)) assert.deepEqual(readFileSync(join(cap, "raw", `${p.photo_id}.json`)), Buffer.from(MODEL_TEXT, "utf8"));
  const written = readFileSync(join(cap, "attempts.json"), "utf8") + readFileSync(join(cap, "capture.json"), "utf8");
  assert.ok(!written.includes(DUMMY_KEY));
  handler = reply(200, envelope(MODEL_TEXT, { modelVersion: "gemini-some-other-model" }));
  await assert.rejects(runV111Capture(dir, join(dir, "other"), provider(), { attemptTimeoutMs: 300 }), /model/i);
});

test("CLI: a live run is refused without the owner's flag, and sends nothing", () => {
  const cli = fileURLToPath(new URL("../bench/v111-capture.ts", import.meta.url));
  const src = readFileSync(cli, "utf8");
  assert.doesNotMatch(src, /^import[^\n]*v111-(claude|gemini)-provider/m, "providers are loaded only inside the approved branch");
  const dir = mkdtempSync(join(tmpdir(), "spectral-v111-cli-"));
  try {
    seen.length = 0;
    const out = spawnSync(process.execPath, ["--import", "tsx", cli, dir, join(dir, "cap"), "--live", "gemini"], {
      env: { ...process.env, SPECTRAL_VISION_API_KEY: DUMMY_KEY, SPECTRAL_VISION_MODEL: MODEL, SPECTRAL_VISION_BASE_URL: BASE }, encoding: "utf8" });
    assert.equal(out.status, 2); assert.match(out.stderr, /Refusing a live capture without --i-approve-live-vision-calls\. Nothing was sent\./);
    assert.equal(seen.length, 0, "zero HTTP requests");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
