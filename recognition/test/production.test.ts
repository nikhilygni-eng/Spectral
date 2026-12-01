// Authored by Claude (V8). Production configuration rules, the USD cost guard and graceful shutdown.
// The vision API is a LOCAL FAKE (no key, no spend).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { makeServer, configFromEnv, estimateCostUsd, usageCostUsd, type ServerConfig } from "../server/server.ts";
import { WIRE_RC, apiResponse } from "./fixtures.ts";

const here = dirname(fileURLToPath(import.meta.url));
const SERVER = join(here, "../server/server.ts");
const JPEG = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#eeeeee" } }).jpeg().toBuffer();
const PRICES = { inputPerMTok: 5, outputPerMTok: 25 }; // test prices only; real ones come from the provider's price list

// ---------------- configFromEnv
const PROD = { NODE_ENV: "production", HOST: "0.0.0.0", PORT: "8080", SPECTRAL_VISION_API_KEY: "sk-test", SPECTRAL_ACCESS_PASSCODE: "a-long-passcode-123", SPECTRAL_SESSION_SECRET: "s".repeat(40) };

test("production config: a complete, safe environment starts with no errors", () => {
  const r = configFromEnv({ ...PROD, SPECTRAL_DAILY_BUDGET_USD: "2", SPECTRAL_PRICE_INPUT_PER_MTOK: "5", SPECTRAL_PRICE_OUTPUT_PER_MTOK: "25", SPECTRAL_TRUST_PROXY: "1", SPECTRAL_COOKIE_SECURE: "1" });
  assert.deepEqual(r.errors, []);
  assert.equal(r.port, 8080); assert.equal(r.host, "0.0.0.0");
  assert.deepEqual(r.cfg.budget, { dailyUsd: 2, inputPerMTok: 5, outputPerMTok: 25 });
  assert.equal(r.cfg.auth?.secureCookie, true); assert.equal(r.cfg.trustProxy, true);
});

test("production config: every unsafe or incomplete setting refuses startup, with a reason", () => {
  const cases: Array<[string, Record<string, string>, RegExp]> = [
    ["key, public, no passcode", { HOST: "0.0.0.0", SPECTRAL_VISION_API_KEY: "sk" }, /SPECTRAL_ACCESS_PASSCODE is not set/],
    ["a legacy override cannot allow paid access without a passcode", { ...PROD, SPECTRAL_ACCESS_PASSCODE: "", SPECTRAL_ALLOW_UNAUTHENTICATED: "1" }, /SPECTRAL_ACCESS_PASSCODE is not set/],
    ["short passcode", { ...PROD, SPECTRAL_ACCESS_PASSCODE: "short-pass" }, /at least 12 characters/],
    ["no session secret", { ...PROD, SPECTRAL_SESSION_SECRET: "" }, /SPECTRAL_SESSION_SECRET must be set/],
    ["weak session secret", { ...PROD, SPECTRAL_SESSION_SECRET: "too-short" }, /SPECTRAL_SESSION_SECRET must be set/],
    ["budget without prices", { ...PROD, SPECTRAL_DAILY_BUDGET_USD: "2" }, /needs SPECTRAL_PRICE_INPUT_PER_MTOK/],
    ["negative budget", { ...PROD, SPECTRAL_DAILY_BUDGET_USD: "-1", SPECTRAL_PRICE_INPUT_PER_MTOK: "5", SPECTRAL_PRICE_OUTPUT_PER_MTOK: "25" }, /positive number/],
    ["infinite budget", { ...PROD, SPECTRAL_DAILY_BUDGET_USD: "Infinity" }, /finite positive number/],
    ["infinite price", { ...PROD, SPECTRAL_DAILY_BUDGET_USD: "2", SPECTRAL_PRICE_INPUT_PER_MTOK: "Infinity", SPECTRAL_PRICE_OUTPUT_PER_MTOK: "25" }, /needs SPECTRAL_PRICE_INPUT_PER_MTOK/],
    ["bad daily cap", { ...PROD, SPECTRAL_DAILY_CAP: "1e9" }, /SPECTRAL_DAILY_CAP must be a whole number/],
    ["bad output cap", { ...PROD, SPECTRAL_MAX_OUTPUT_TOKENS: "100" }, /SPECTRAL_MAX_OUTPUT_TOKENS/],
    ["bad port", { ...PROD, PORT: "99999" }, /PORT must be/],
    ["non-numeric port", { ...PROD, PORT: "http" }, /PORT must be/],
  ];
  for (const [what, env, re] of cases) {
    const r = configFromEnv(env);
    assert.ok(r.errors.some((e) => re.test(e)), `${what}: ${JSON.stringify(r.errors)}`);
  }
});

test("production config: warnings for no USD budget and insecure cookies behind a proxy", () => {
  const r = configFromEnv({ ...PROD, SPECTRAL_TRUST_PROXY: "1" });
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => /No SPECTRAL_DAILY_BUDGET_USD/.test(w)));
  assert.ok(r.warnings.some((w) => /SPECTRAL_COOKIE_SECURE=1/.test(w)));
});

test("local development stays easy: localhost needs no passcode or secret", () => {
  const r = configFromEnv({ SPECTRAL_VISION_API_KEY: "sk-test" });
  assert.deepEqual(r.errors, []); assert.equal(r.host, "127.0.0.1"); assert.equal(r.cfg.auth, undefined);
});

test("CLI: refuses to start in production without a session secret (exit 2, reason printed)", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", SERVER], { cwd: join(here, ".."), env: { ...process.env, ...PROD, SPECTRAL_SESSION_SECRET: "", PORT: "0" }, timeout: 20_000, encoding: "utf8" });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /Refusing to start/); assert.match(r.stderr, /SPECTRAL_SESSION_SECRET/);
});

// ---------------- cost arithmetic
test("cost estimate is pessimistic and settles to reported usage", () => {
  const est = estimateCostUsd(PRICES, 2576, 1932, 4096);
  assert.ok(est > 0.1 && est < 0.2, String(est)); // ≈ (6636+4000)·5e-6 + 4096·25e-6
  assert.equal(usageCostUsd(PRICES, { input_tokens: 1_000_000, output_tokens: 0 }), 5);
  assert.equal(usageCostUsd(PRICES, { input_tokens: 0, output_tokens: 1_000_000 }), 25);
  assert.equal(usageCostUsd(PRICES, { input_tokens: 100, output_tokens: 100, cache_creation_input_tokens: 900 }), (1000 * 5 + 100 * 25) / 1e6);
  assert.equal(usageCostUsd(PRICES, undefined), null);
  assert.equal(usageCostUsd(PRICES, { input_tokens: "x" }), null);
});

// ---------------- the guard in the running server (fake vision API)
let upstreamCalls = 0, failNext = 0;
const upstream: Server = createServer((req, res) => {
  req.resume(); req.on("end", () => {
    upstreamCalls++;
    if (failNext > 0) { failNext--; res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "api_error", message: "boom" } })); return; }
    const body = apiResponse(WIRE_RC) as Record<string, unknown>;
    body.usage = { input_tokens: 3000, output_tokens: 800 }; // what the provider reports
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
});
await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
const servers: Server[] = [];
async function start(cfg: Partial<ServerConfig>) {
  const s = makeServer({ apiKey: "sk-test-SECRET", baseUrl: `http://127.0.0.1:${(upstream.address() as { port: number }).port}`, log: () => {}, rate: { capacity: 100, refillPerSec: 100 }, ...cfg });
  servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}`;
}
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } upstream.closeAllConnections(); upstream.close(); });
const recognize = (base: string) => fetch(`${base}/api/recognize`, { method: "POST", body: JPEG as unknown as BodyInit, headers: { "content-type": "image/jpeg" }, signal: AbortSignal.timeout(20_000) });

test("USD budget: refuses before spending once the next call could exceed it; settles to real usage", async () => {
  // real usage per call = (3000·5 + 800·25)/1e6 = $0.035; worst-case estimate ≈ $0.13
  const base = await start({ budget: { dailyUsd: 0.2, ...PRICES } });
  upstreamCalls = 0;
  const st: number[] = [];
  for (let i = 0; i < 4; i++) st.push((await recognize(base)).status);
  // after 2 calls ($0.07 spent), a 3rd worst case (≈0.07+0.13=0.20) may not fit; the guard must refuse before calling
  assert.equal(st[0], 200); assert.equal(st[1], 200);
  const refused = st.findIndex((x) => x === 503);
  assert.ok(refused >= 2, `statuses ${st}`);
  const r = await recognize(base);
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error.code, "DAILY_BUDGET");
  assert.equal(upstreamCalls, refused, "no upstream call is made once the budget would be exceeded");
});

test("USD budget: a failed upstream call is charged at the worst case (never under-counted)", async () => {
  const base = await start({ budget: { dailyUsd: 0.15, ...PRICES } });
  failNext = 2; upstreamCalls = 0; // the client retries a 5xx once: fail both attempts
  assert.notEqual((await recognize(base)).status, 200); // billed at the reservation (~$0.13)
  const before = upstreamCalls;
  const r = await recognize(base); // 0.13 + 0.13 > 0.15 → refused without calling
  assert.equal(r.status, 503); assert.equal((await r.json()).error.code, "DAILY_BUDGET");
  assert.equal(upstreamCalls, before, "refused without another upstream call");
});

test("output tokens are capped as configured (bounds the worst case)", async () => {
  let seen = 0;
  const cap: Server = createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { seen = JSON.parse(b).max_tokens; res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(apiResponse(WIRE_RC))); }); });
  await new Promise<void>((r) => cap.listen(0, "127.0.0.1", r)); servers.push(cap);
  const base = await start({ baseUrl: `http://127.0.0.1:${(cap.address() as { port: number }).port}`, maxOutputTokens: 2048 });
  assert.equal((await recognize(base)).status, 200);
  assert.equal(seen, 2048);
});

// ---------------- graceful shutdown
test("SIGTERM: the server stops accepting, finishes, and exits 0 promptly", async () => {
  const child = spawn(process.execPath, ["--import", "tsx", SERVER], { cwd: join(here, ".."), env: { ...process.env, PORT: "0", HOST: "127.0.0.1", SPECTRAL_VISION_API_KEY: "" }, stdio: ["ignore", "ignore", "pipe"] });
  let err = ""; child.stderr.on("data", (d) => (err += d));
  await new Promise<void>((r, j) => {
    const iv = setInterval(() => { if (/spectral server on/.test(err)) { clearTimeout(t); clearInterval(iv); r(); } }, 50);
    const t = setTimeout(() => { clearInterval(iv); child.kill("SIGKILL"); j(new Error("no start: " + err)); }, 15_000);
  });
  const t0 = Date.now(); child.kill("SIGTERM");
  const code = await new Promise<number | null>((r) => child.on("exit", (c) => r(c)));
  assert.equal(code, 0, err);
  assert.ok(Date.now() - t0 < 5000, `took ${Date.now() - t0} ms`);
  assert.match(err, /SIGTERM: closing/);
});
