// Authored by Claude. Recognition server tests against a LOCAL FAKE of the Messages API (no live API).
// Images are SYNTHETIC test renders, used only to exercise the HTTP/preprocessing path.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import sharp from "sharp";
import { makeServer, type ServerConfig } from "../server/server.ts";
import { validateRecognition } from "../src/schema.ts";
import { recognizeCircuit } from "../src/adapter.ts";
import { httpProvider } from "../src/http-provider.ts";
import { WIRE_RC, apiResponse } from "./vision-claude.test.ts";

const SKETCH = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#f2efe8"/><g fill="none" stroke="#222" stroke-width="7"><path d="M200 250 H1300 V700 H200 Z"/><path d="M600 250 l20 -40 l40 80 l40 -80 l20 40"/></g></svg>`;
const JPEG = await sharp(Buffer.from(SKETCH)).withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "13/1 5/1 0/1" } }).jpeg().toBuffer();

// ---- fake upstream ----
type Behave = { status?: number; delayMs?: number; body?: unknown; headers?: Record<string, string>; perCall?: (n: number) => unknown };
let behave: Behave = {};
let upstreamCalls: Array<{ headers: Record<string, string | string[] | undefined>; body: any; aborted: boolean }> = [];
const upstream: Server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const rec = { headers: req.headers, body: JSON.parse(raw || "{}"), aborted: false };
    upstreamCalls.push(rec);
    const callNo = upstreamCalls.length; // captured at arrival: parallel calls must get their own index
    res.on("close", () => { if (!res.writableEnded) rec.aborted = true; });
    setTimeout(() => {
      if (res.destroyed) return;
      const body = behave.perCall ? behave.perCall(callNo) : behave.body ?? apiResponse(WIRE_RC);
      res.writeHead(behave.status ?? 200, { "content-type": "application/json", "request-id": `req_${upstreamCalls.length}`, ...(behave.headers ?? {}) });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    }, behave.delayMs ?? 0);
  });
});
await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
const upstreamUrl = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;

const servers: Server[] = [];
const logs: Array<Record<string, unknown>> = [];
async function start(cfg: Partial<ServerConfig> = {}) {
  const s = makeServer({ apiKey: "sk-test-SECRET-KEY", baseUrl: upstreamUrl, log: (l) => logs.push(l), ...cfg });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}`;
}
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } upstream.closeAllConnections(); upstream.close(); });
// every request has its own deadline so a server bug fails the test instead of hanging the suite
const post = (base: string, body: Uint8Array | string, ct = "image/jpeg", extra: RequestInit = {}) =>
  fetch(`${base}/api/recognize`, { method: "POST", body: body as BodyInit, headers: { "content-type": ct }, signal: AbortSignal.timeout(15_000), ...extra });

test("not configured: health says so; recognize returns 503 NOT_CONFIGURED without calling upstream", async () => {
  const base = await start({ apiKey: undefined });
  const h = await (await fetch(`${base}/api/health`)).json();
  assert.equal(h.configured, false);
  const n = upstreamCalls.length;
  const r = await post(base, JPEG);
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error.code, "NOT_CONFIGURED");
  assert.equal(upstreamCalls.length, n);
});

test("happy path: 200, schema-valid, metadata stripped and image resized before upstream, key only in header", async () => {
  behave = {}; upstreamCalls = [];
  const base = await start();
  const r = await post(base, JPEG);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  const body = await r.json();
  assert.ok(validateRecognition(body).ok);
  assert.equal(body.meta.provider, "claude-vision");
  assert.equal(body.meta.reads, 1);
  assert.ok(Array.isArray(body.meta.quality.warnings));
  const call = upstreamCalls[0];
  assert.equal(call.headers["x-api-key"], "sk-test-SECRET-KEY");
  const img = call.body.messages[0].content[0].source;
  assert.equal(img.media_type, "image/jpeg");
  const meta = await sharp(Buffer.from(img.data, "base64")).metadata();
  assert.ok(Math.max(meta.width!, meta.height!) <= 2576);
  assert.equal(meta.exif, undefined, "EXIF/GPS must not reach the provider");
  assert.ok(!JSON.stringify(body).includes("SECRET"));
});

test("logs contain no image data, no key and no raw IP", async () => {
  const joined = JSON.stringify(logs);
  assert.ok(!joined.includes("SECRET"));
  assert.ok(!joined.includes(JPEG.subarray(100, 140).toString("base64")));
  assert.ok(!joined.includes("127.0.0.1"));
  assert.ok(logs.some((l) => l.status === 200 && typeof l.bytes === "number"));
});

test("input rejections: empty 400, non-image 415 (sniffed, not trusted), wrong content-type 415, too small 422, too large 413", async () => {
  const base = await start({ maxBodyBytes: 200_000, rate: { capacity: 100, refillPerSec: 10 } });
  const code = async (r: Response) => [r.status, (await r.json()).error.code];
  assert.deepEqual(await code(await post(base, new Uint8Array())), [400, "EMPTY"]);
  assert.deepEqual(await code(await post(base, "<?php system($_GET[c]); ?>", "image/jpeg")), [415, "UNSUPPORTED_FORMAT"]);
  assert.deepEqual(await code(await post(base, JPEG, "text/plain")), [415, "UNSUPPORTED_MEDIA_TYPE"]);
  assert.deepEqual(await code(await post(base, await sharp(Buffer.from(SKETCH)).resize(200).jpeg().toBuffer())), [422, "TOO_SMALL"]);
  assert.deepEqual(await code(await post(base, new Uint8Array(300_000))), [413, "TOO_LARGE"]);
});

test("decompression bomb is refused by pixel limit", async () => {
  const base = await start({ maxInputPixels: 500_000, rate: { capacity: 100, refillPerSec: 10 } });
  const r = await post(base, JPEG);
  assert.equal(r.status, 413);
  assert.equal((await r.json()).error.code, "TOO_MANY_PIXELS");
});

test("rate limit: burst of 5 then 429 with Retry-After", async () => {
  behave = {};
  let t = 1_000_000;
  const base = await start({ rate: { capacity: 5, refillPerSec: 1 / 12 }, now: () => t });
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await post(base, JPEG)).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
  const r = await post(base, JPEG);
  assert.equal(r.headers.get("retry-after"), "12");
  t += 12_000;
  assert.equal((await post(base, JPEG)).status, 200, "token refilled");
});

test("concurrency cap: 4th simultaneous request gets 503 BUSY", async () => {
  behave = { delayMs: 400 };
  const base = await start({ maxConcurrent: 3, rate: { capacity: 100, refillPerSec: 10 } });
  const rs = await Promise.all([0, 1, 2, 3].map((i) => new Promise((r) => setTimeout(r, i * 30)).then(() => post(base, JPEG))));
  const st = rs.map((r) => r.status).sort();
  assert.deepEqual(st, [200, 200, 200, 503]);
  behave = {};
});

test("REGRESSION: upstream timeout -> 504 TIMEOUT (retryable); server must always answer", async () => {
  behave = { delayMs: 1500 };
  const base = await start({ upstreamTimeoutMs: 300, rate: { capacity: 100, refillPerSec: 10 } });
  const r = await post(base, JPEG);
  const e = (await r.json()).error;
  assert.equal(r.status, 504, JSON.stringify(e));
  assert.equal(e.code, "TIMEOUT"); assert.equal(e.retryable, true);
  behave = {};
});

test("upstream errors are mapped and never leak the key or upstream text", async () => {
  const base = await start({ rate: { capacity: 100, refillPerSec: 10 } });
  for (const [status, want, http] of [[401, "UPSTREAM_AUTH", 502], [429, "UPSTREAM_RATE_LIMITED", 503], [400, "UPSTREAM_BAD_REQUEST", 502]] as const) {
    behave = { status, body: { type: "error", error: { message: "invalid x-api-key: sk-test-SECRET-KEY" } }, headers: { "retry-after": "9" } };
    const r = await post(base, JPEG);
    const text = await r.text();
    assert.equal(r.status, http, String(status));
    assert.equal(JSON.parse(text).error.code, want);
    assert.ok(!text.includes("SECRET") && !text.includes("invalid x-api-key"), text);
    if (status === 429) assert.equal(r.headers.get("retry-after"), "9");
  }
  behave = {};
});

test("model returned prose instead of the tool call -> 502 NO_STRUCTURED_OUTPUT", async () => {
  behave = { body: { stop_reason: "end_turn", content: [{ type: "text", text: "There is a resistor and a battery." }] } };
  const base = await start({ rate: { capacity: 100, refillPerSec: 10 } });
  const r = await post(base, JPEG);
  assert.equal(r.status, 502);
  assert.equal((await r.json()).error.code, "NO_STRUCTURED_OUTPUT");
  behave = {};
});

test("model returned an inconsistent reading -> 502 SCHEMA_INVALID with paths (never repaired)", async () => {
  const bad = structuredClone(WIRE_RC); bad.nets[0].terminals.push("Q7.1");
  behave = { body: apiResponse(bad) };
  const base = await start({ rate: { capacity: 100, refillPerSec: 10 } });
  const r = await post(base, JPEG);
  assert.equal(r.status, 502);
  const e = (await r.json()).error;
  assert.equal(e.code, "SCHEMA_INVALID");
  assert.ok(e.issues.some((i: { path: string }) => i.path.startsWith("$.nets")));
  behave = {};
});

test("two-read consensus: disagreement surfaces as doubts in meta", async () => {
  const b = structuredClone(WIRE_RC); b.parts[1].value_text = "10k";
  behave = { perCall: (n) => apiResponse(n % 2 === 1 ? WIRE_RC : b) };
  upstreamCalls = [];
  const base = await start({ reads: 2, rate: { capacity: 100, refillPerSec: 10 } });
  const body = await (await post(base, JPEG)).json();
  assert.equal(upstreamCalls.length, 2);
  assert.equal(body.meta.reads, 2);
  const r1 = body.parts.find((p: { id: string }) => p.id === "R1");
  assert.ok(r1.alternatives?.some((a: { valueText?: string }) => a.valueText === "10k" || a.valueText === "1k"), JSON.stringify(r1));
  assert.ok(r1.value.confidence <= 0.45, "disagreeing value must be downgraded");
  behave = {};
});

test("client disconnect aborts the upstream call", async () => {
  behave = { delayMs: 800 }; upstreamCalls = [];
  const base = await start({ rate: { capacity: 100, refillPerSec: 10 } });
  const ac = new AbortController();
  const p = post(base, JPEG, "image/jpeg", { signal: ac.signal }).catch(() => null);
  await new Promise((r) => setTimeout(r, 300));
  ac.abort(); await p;
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(upstreamCalls.length, 1);
  assert.equal(upstreamCalls[0].aborted, true);
  behave = {};
});

test("CORS: only allow-listed origins get headers; other methods/paths refused", async () => {
  const base = await start({ allowedOrigins: ["https://spectral.example"] });
  const ok = await fetch(`${base}/api/health`, { headers: { origin: "https://spectral.example" } });
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://spectral.example");
  const no = await fetch(`${base}/api/health`, { headers: { origin: "https://evil.example" } });
  assert.equal(no.headers.get("access-control-allow-origin"), null);
  assert.equal((await fetch(`${base}/api/recognize`)).status, 405);
  assert.equal((await fetch(`${base}/etc/passwd`)).status, 404);
});

test("end to end: browser httpProvider -> server -> fake upstream -> adapter candidate", async () => {
  behave = {};
  const base = await start({ rate: { capacity: 100, refillPerSec: 10 } });
  const out = await recognizeCircuit(httpProvider(`${base}/api/recognize`), { bytes: new Uint8Array(JPEG), mime: "image/jpeg" }, { timeoutMs: 10_000 });
  assert.ok(out.ok, JSON.stringify(!out.ok && out.error));
  if (out.ok) {
    assert.equal(out.candidate.circuit.components.length, 3);
    assert.deepEqual(out.candidate.readings.filter((r) => r.flagged).map((r) => r.id), ["R2"]);
  }
  // server errors reach the user as readable PROVIDER_ERRORs
  const nc = await start({ apiKey: undefined });
  const out2 = await recognizeCircuit(httpProvider(`${nc}/api/recognize`), { bytes: new Uint8Array(JPEG), mime: "image/jpeg" });
  assert.ok(!out2.ok && out2.error.code === "PROVIDER_ERROR" && /isn't configured/.test(out2.error.message));
  const dead = await recognizeCircuit(httpProvider("http://127.0.0.1:1/api/recognize"), { bytes: new Uint8Array(JPEG), mime: "image/jpeg" });
  assert.ok(!dead.ok && /can't be reached/.test(dead.error.message));
});

test("daily cap: the cost guard stops vision calls once the day's budget is used", async () => {
  behave = {}; upstreamCalls = [];
  const base = await start({ dailyCap: 2, rate: { capacity: 100, refillPerSec: 10 } });
  const st = [];
  for (let i = 0; i < 3; i++) st.push((await post(base, JPEG)).status);
  assert.deepEqual(st, [200, 200, 503]);
  assert.equal(upstreamCalls.length, 2);
  const r = await post(base, JPEG);
  assert.equal((await r.json()).error.code, "DAILY_LIMIT");
  const two = await start({ dailyCap: 3, reads: 2, rate: { capacity: 100, refillPerSec: 10 } });
  assert.equal((await post(two, JPEG)).status, 200);
  assert.equal((await post(two, JPEG)).status, 503, "a 2-read request needs 2 units");
});
