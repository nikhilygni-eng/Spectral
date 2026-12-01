// Claude v1.1.1 provider against a LOCAL FAKE Messages API on 127.0.0.1. Dummy credentials only.
// Every reply here is a SYNTHETIC fixture; nothing measures recognition. Zero live vision calls.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { runV111Capture } from "../bench/v111-capture.ts";
import { claudeV111Provider, claudeV111ProviderFromEnv, buildV111Body, recoverReplyBytes, MAX_IMAGE_BASE64_BYTES, PROVIDER_ID } from "../bench/v111-claude-provider.ts";
import { readModelSideInputs } from "../bench/v111-model-inputs.ts";
import { MAX_ATTEMPTS, readTestConfiguration, recordTestScore } from "../bench/v111-test-registry.ts";

const DUMMY_KEY = "dummy-test-key-not-a-credential";
const MODEL = "claude-test-pinned-2026-01-01";
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const frozen = readModelSideInputs();
const here = dirname(fileURLToPath(import.meta.url));

// ---------------- local fake Messages API
type Handler = (body: any, req: IncomingMessage, res: ServerResponse) => void;
let handler: Handler = () => {};
const seen: Array<{ headers: IncomingMessage["headers"]; body: any; raw: string }> = [];
let aborted = 0;
const server = createServer((req, res) => {
  let raw = "";
  req.setEncoding("utf8"); req.on("data", (c) => (raw += c));
  req.on("end", () => { const body = JSON.parse(raw); seen.push({ headers: req.headers, body, raw }); handler(body, req, res); });
  res.on("close", () => { if (!res.writableFinished) aborted++; });
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
after(() => { server.closeAllConnections(); server.close(); });

/** A Messages API body whose single text block carries `text`; non-ASCII escaped like a real JSON encoder may. */
const envelope = (text: string, o: { model?: string; stop?: string; content?: unknown[] } = {}) =>
  JSON.stringify({
    id: "msg_fake", type: "message", role: "assistant", model: o.model ?? MODEL, stop_reason: o.stop ?? "end_turn",
    content: o.content ?? [{ type: "text", text }], usage: { input_tokens: 1800, output_tokens: 240 },
  }).replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const reply = (status: number, body: string, headers: Record<string, string> = {}): Handler => (_b, _q, res) =>
  { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(body); };

// The model's own text: CRLF, tab, trailing spaces, an escaped µ, a literal µ, an escaped slash and an
// escaped quote. A schema-valid v2 object (synthetic).
const MODEL_TEXT = '{\r\n\t"schema_version": "2",  \r\n "elements": [], "nodes": [{"id": "n\\u00b5", "label_as_written": "µ\\/2 \\"x\\""}],\n "ground_node": "0", "answers": [], "uncertain": []\n}  ';
const req = async () => ({ photo: await sharp({ create: { width: 64, height: 48, channels: 3, background: "#888" } }).jpeg().toBuffer(), prompt: frozen.prompt, schema: frozen.schema });
const provider = (o: Partial<Parameters<typeof claudeV111Provider>[0]> = {}) => claudeV111Provider({ apiKey: DUMMY_KEY, model: MODEL, baseUrl: BASE, ...o });

test("request: only the original JPEG, the frozen prompt and the frozen schema; pinned model; temperature 0", async () => {
  seen.length = 0; handler = reply(200, envelope(MODEL_TEXT));
  const r = await req();
  await provider().read(r, new AbortController().signal);
  const { headers, body } = seen[0];
  assert.equal(headers["x-api-key"], DUMMY_KEY); assert.equal(headers["anthropic-version"], "2023-06-01");
  assert.deepEqual(Object.keys(body).sort(), ["max_tokens", "messages", "model", "temperature"], "no system prompt, no tools");
  assert.deepEqual([body.model, body.temperature, body.messages.length, body.messages[0].role], [MODEL, 0, 1, "user"]);
  const [img, prompt, schema, ...more] = body.messages[0].content;
  assert.equal(more.length, 0);
  assert.deepEqual(img.source.media_type, "image/jpeg");
  assert.deepEqual(Buffer.from(img.source.data, "base64"), r.photo, "the original JPEG bytes, unmodified");
  assert.equal(sha(Buffer.from(prompt.text, "utf8")), frozen.promptSha256);
  assert.equal(sha(Buffer.from(schema.text, "utf8")), frozen.schemaSha256);
  assert.deepEqual(buildV111Body({ model: MODEL }, r), body);
});

test("byte preservation: the model's emitted JSON comes back exactly, whitespace and escapes included", async () => {
  handler = reply(200, envelope(MODEL_TEXT));
  const out = await provider().read(await req(), new AbortController().signal);
  assert.deepEqual(out.bytes, Buffer.from(MODEL_TEXT, "utf8"));
  assert.ok(out.bytes.includes("\\u00b5") && out.bytes.includes("µ") && out.bytes.includes("\r\n\t") && out.bytes.includes("\\/"));
  assert.deepEqual([out.model, out.usage], [MODEL, { input_tokens: 1800, output_tokens: 240 }]);
});

test("unrecoverable or malformed replies are refused", async () => {
  const cases: Array<[string, string, RegExp]> = [
    ["tool_use input (bytes lost)", envelope("", { content: [{ type: "tool_use", name: "x", input: { schema_version: "2" } }] }), /exactly one text block; got tool_use/],
    ["two text blocks", envelope("", { content: [{ type: "text", text: "{" }, { type: "text", text: "}" }] }), /exactly one text block/],
    ["no content", envelope("", { content: [] }), /got none/],
    ["unpaired surrogate", envelope("", { content: [{ type: "text", text: "{\"a\":\"\ud800\"}" }] }), /unpaired surrogate/],
    ["envelope not JSON", "{not json", /not JSON/],
    ["envelope not UTF-8", "\xff", /not JSON|not valid UTF-8/],
    ["not a message", JSON.stringify({ type: "error" }), /not a message/],
    ["no model", JSON.stringify({ type: "message", content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" }), /does not name its model/],
    ["truncated", envelope("{\"schema_ver", { stop: "max_tokens" }), /cut off/],
    ["refusal", envelope("", { stop: "refusal" }), /declined/],
  ];
  for (const [name, body, msg] of cases) {
    handler = (_b, _q, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(name === "envelope not UTF-8" ? Buffer.from([0xff, 0xfe]) : body); };
    await assert.rejects(provider().read(await req(), new AbortController().signal), msg, name);
  }
  // Lone surrogate written as a JSON escape in the envelope, as a real encoder would.
  assert.throws(() => recoverReplyBytes(Buffer.from('{"type":"message","model":"m","stop_reason":"end_turn","content":[{"type":"text","text":"\\udc00"}]}')), /unpaired surrogate/);
  // A code-fenced reply IS the model's exact bytes: returned as-is, for the runner's schema check to reject.
  handler = reply(200, envelope("```json\n{}\n```"));
  assert.deepEqual((await provider().read(await req(), new AbortController().signal)).bytes, Buffer.from("```json\n{}\n```"));
});

test("provider errors carry the status, never the key, and are not retried by the adapter", async () => {
  for (const [status, type] of [[401, "authentication_error"], [429, "rate_limit_error"], [500, "api_error"], [529, "overloaded_error"]] as const) {
    seen.length = 0;
    handler = reply(status, JSON.stringify({ type: "error", error: { type, message: `echo ${DUMMY_KEY}` } }), { "request-id": "req_fake" });
    const err = await provider().read(await req(), new AbortController().signal).catch((e) => e);
    assert.match(err.message, new RegExp(`HTTP ${status} \\(${type}\\), request req_fake`));
    assert.ok(!err.message.includes(DUMMY_KEY));
    assert.equal(seen.length, 1, "one request per attempt; retries belong to the runner");
  }
  const refused = claudeV111Provider({ apiKey: DUMMY_KEY, model: MODEL, baseUrl: "http://127.0.0.1:9" });
  await assert.rejects(refused.read(await req(), new AbortController().signal), /Could not reach/);
  const big = { photo: Buffer.alloc(Math.ceil(MAX_IMAGE_BASE64_BYTES * 0.75) + 3), prompt: frozen.prompt, schema: frozen.schema };
  seen.length = 0;
  await assert.rejects(provider().read(big, new AbortController().signal), /limit is/);
  assert.equal(seen.length, 0, "an oversized photo is refused before any request");
});

test("the runner's abort signal reaches the HTTP request", async () => {
  aborted = 0; handler = () => { /* never answers */ };
  const ctl = new AbortController();
  const p = provider().read(await req(), ctl.signal);
  await new Promise((r) => setTimeout(r, 100));
  ctl.abort();
  await assert.rejects(p, (e: Error) => e.name === "AbortError");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(aborted, 1, "the fake API saw the connection closed before a reply");
});

test("construction: pinned model, dummy-only credentials from the environment, live use refused without approval", () => {
  assert.throws(() => claudeV111Provider({ apiKey: DUMMY_KEY, model: "", baseUrl: BASE }), /pinned model/);
  assert.throws(() => claudeV111Provider({ apiKey: DUMMY_KEY, model: "claude-opus-latest", baseUrl: BASE }), /alias/);
  assert.throws(() => claudeV111Provider({ apiKey: DUMMY_KEY, model: "synthetic-fixture-x", baseUrl: BASE }), /fixture provider/);
  assert.throws(() => claudeV111Provider({ apiKey: "", model: MODEL, baseUrl: BASE }), /API key/);
  assert.throws(() => claudeV111Provider({ apiKey: DUMMY_KEY, model: MODEL, baseUrl: BASE, maxTokens: 99 }), /maxTokens/);
  assert.throws(() => claudeV111ProviderFromEnv({ SPECTRAL_VISION_API_KEY: DUMMY_KEY, SPECTRAL_VISION_MODEL: MODEL }), /live vision calls need the owner's approval/);
  const p = claudeV111ProviderFromEnv({ SPECTRAL_VISION_API_KEY: DUMMY_KEY, SPECTRAL_VISION_MODEL: MODEL, SPECTRAL_VISION_BASE_URL: BASE });
  assert.deepEqual([p.model, p.temperature, p.synthetic, p.id, p.maxTokens], [MODEL, 0, false, PROVIDER_ID, 4096]);
  assert.equal(claudeV111ProviderFromEnv({ SPECTRAL_VISION_API_KEY: DUMMY_KEY, SPECTRAL_VISION_MODEL: MODEL, SPECTRAL_VISION_BASE_URL: BASE, SPECTRAL_MAX_OUTPUT_TOKENS: "2048" }).maxTokens, 2048);
});

test("adapter's import graph has no path to truth loaders", () => {
  const seenFiles = new Set<string>();
  const walk = (file: string) => {
    if (seenFiles.has(file)) return; seenFiles.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(/(?:import|export)[^"'`]*?from\s+["'](\.[^"']+)["']/g)) walk(resolve(dirname(file), m[1]));
  };
  walk(fileURLToPath(new URL("../bench/v111-claude-provider.ts", import.meta.url)));
  const allowed = ["v111-capture.ts", "v111-claude-provider.ts", "v111-fixture-provider.ts", "v111-model-inputs.ts", "v111-test-registry.ts"];
  for (const f of seenFiles) {
    assert.ok(allowed.some((a) => f.endsWith(`/recognition/bench/${a}`)), f);
    assert.doesNotMatch(readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, ""), /ground_truth|answer_key|answer_boxes|netlists/, f);
  }
});

// ---------------- through the capture runner
async function photosDir() {
  const dir = mkdtempSync(join(tmpdir(), "spectral-v111-claude-"));
  mkdirSync(join(dir, "photos"));
  for (const [i, p] of frozen.photos.entries())
    writeFileSync(join(dir, p.file), await sharp({ create: { width: 80, height: 60, channels: 3, background: { r: i * 9, g: 50, b: 120 } } }).jpeg().toBuffer());
  return dir;
}

test("runner + adapter (synthetic replies): exact bytes saved; retries, timeouts and mismatches follow the runner's policy", async (t) => {
  const dir = await photosDir();
  const prevRegistry = process.env.SPECTRAL_V111_TEST_REGISTRY;
  process.env.SPECTRAL_V111_TEST_REGISTRY = join(dir, "registry");
  t.after(() => { rmSync(dir, { recursive: true, force: true }); if (prevRegistry === undefined) delete process.env.SPECTRAL_V111_TEST_REGISTRY; else process.env.SPECTRAL_V111_TEST_REGISTRY = prevRegistry; });
  const first = sha(readFileSync(join(dir, frozen.photos[0].file))), second = sha(readFileSync(join(dir, frozen.photos[1].file)));
  const calls = new Map<string, number>();
  seen.length = 0; aborted = 0;
  handler = (body, _q, res) => {
    const id = sha(Buffer.from(body.messages[0].content[0].source.data, "base64"));
    const n = (calls.get(id) ?? 0) + 1; calls.set(id, n);
    if (id === first && n === 1) return reply(529, JSON.stringify({ type: "error", error: { type: "overloaded_error" } }))(body, _q, res);
    if (id === second) return; // never answers: both attempts time out
    reply(200, envelope(MODEL_TEXT))(body, _q, res);
  };
  const cap = join(dir, "capture");
  const r = await runV111Capture(dir, cap, provider(), { attemptTimeoutMs: 300 });
  assert.deepEqual([r.photos, r.completed, r.synthetic], [20, 19, false]);
  assert.equal(seen.length, 18 + 2 + 2, "photo 1 retried once after the 529; photo 2 timed out twice; no third attempt");
  assert.equal(aborted, 2, "both timed-out requests were aborted on the wire");
  const capture = JSON.parse(readFileSync(join(cap, "capture.json"), "utf8"));
  assert.deepEqual([capture.model, capture.provider, capture.parameters], [MODEL, PROVIDER_ID, { temperature: 0, max_attempts: MAX_ATTEMPTS, attempt_timeout_ms: 300, max_tokens: 4096 }]);
  assert.ok(seen.every((s) => s.body.max_tokens === capture.parameters.max_tokens), "the recorded limit is the one on the wire");
  const rows = new Map(capture.photos.map((p: any) => [p.photo_id, p]));
  const timedOut: any = rows.get(frozen.photos[1].photo_id);
  assert.deepEqual([timedOut.completed_ms, timedOut.response_sha256, timedOut.attempts], [null, null, 2]);
  assert.equal((rows.get(frozen.photos[0].photo_id) as any).attempts, 2);
  for (const p of frozen.photos.filter((_, i) => i !== 1)) assert.deepEqual(readFileSync(join(cap, "raw", `${p.photo_id}.json`)), Buffer.from(MODEL_TEXT, "utf8"), p.photo_id);
  const log = JSON.parse(readFileSync(join(cap, "attempts.json"), "utf8")).photos;
  assert.deepEqual(log[1].attempts.map((a: any) => a.outcome), ["timeout", "timeout"]);
  assert.match(log[0].attempts[0].detail, /HTTP 529/);
  const written = readFileSync(join(cap, "attempts.json"), "utf8") + readFileSync(join(cap, "capture.json"), "utf8");
  assert.ok(!written.includes(DUMMY_KEY), "the key never reaches the capture files");

  // A reply from another model aborts the whole run; nothing is written.
  handler = reply(200, envelope(MODEL_TEXT, { model: "claude-some-other-model" }));
  await assert.rejects(runV111Capture(dir, join(dir, "mismatch"), provider()), /not the pinned/);
  assert.equal(existsSync(join(dir, "mismatch")), false);
  assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith(".spectral-v111-capture-")), []);

  // Once the configuration is scored, a repeat capture is blocked before any HTTP request.
  const config = readTestConfiguration(capture);
  recordTestScore(config, sha(Buffer.from("synthetic saved run")));
  seen.length = 0;
  await assert.rejects(runV111Capture(dir, join(dir, "repeat"), provider(), { attemptTimeoutMs: 300 }), /already been scored/);
  assert.equal(seen.length, 0, "zero HTTP requests");
  assert.equal(existsSync(join(dir, "repeat")), false);
});

test("the benchmark CLI loads a live adapter only behind the owner's explicit flag", () => {
  // Updated 2026-11-29 at the owner's request: the CLI may run a live capture, but only with
  // --i-approve-live-vision-calls, and it never imports an adapter at module load.
  const cli = readFileSync(join(here, "..", "bench", "v111-capture.ts"), "utf8");
  assert.doesNotMatch(cli, /^import[^\n]*v111-claude-provider/m);
  assert.match(cli, /Refusing a live capture without --i-approve-live-vision-calls\. Nothing was sent\./);
  assert.match(cli, /liveApproved: true/);
});
