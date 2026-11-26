// Spectral recognition server. Authored by Claude (Anthropic), not by Kiro.
//
//   POST /api/recognize   body = raw image bytes (JPEG/PNG/WebP/GIF/HEIF), any image/* content-type
//   GET  /api/health      { ok, configured, model, reads } — never the key
//   GET  /               the built prototype (optional, STATIC_FILE)
//
// Run:  SPECTRAL_VISION_API_KEY=... npx tsx recognition/server/server.ts
// Env:  PORT (8787), SPECTRAL_VISION_API_KEY (or ANTHROPIC_API_KEY), SPECTRAL_VISION_MODEL (claude-opus-5-5),
//       SPECTRAL_VISION_BASE_URL, SPECTRAL_VISION_READS (1|2), SPECTRAL_VISION_LONG_EDGE (2576),
//       SPECTRAL_DAILY_CAP (300), SPECTRAL_ALLOWED_ORIGINS (comma list), SPECTRAL_TRUST_PROXY (1 behind a proxy),
//       SPECTRAL_STATIC_FILE (path to prototype/dist/index.html), HOST (127.0.0.1),
//       SPECTRAL_ACCESS_PASSCODE (8+ chars; required when HOST is public and a key is set),
//       SPECTRAL_SESSION_SECRET (HMAC key; random per start if unset), SPECTRAL_COOKIE_SECURE (1 behind HTTPS),
//       NGSPICE_BIN (native ngspice for /api/simulate)
//
// Privacy: images live only in memory for the duration of one request. They are not written
// to disk or logged. EXIF/GPS metadata is stripped before the image leaves this server.
// The processed image IS sent to the vision provider (Anthropic) — the UI must say so.

import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { prepareImage, PreprocessError } from "./preprocess.ts";
import { callClaude, wireToSchema, UpstreamError, type ClaudeConfig } from "./vision-claude.ts";
import { combineReads } from "./consensus.ts";
import { validateRecognition, type RecognitionResult } from "../src/schema.ts";
import { Sessions, tokenFrom, type AuthConfig } from "./auth.ts";
import { compareEngines } from "../../sim/src/compare.ts";
import { ngspiceVersion } from "../../sim/src/ngspice.ts";
import type { Circuit, Analysis } from "../../core/src/model.ts";

export interface ServerConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  reads?: 1 | 2;
  maxBodyBytes?: number; // 12 MB
  maxInputPixels?: number; // 40 MP
  bodyTimeoutMs?: number; // 20 s to receive the upload
  upstreamTimeoutMs?: number; // 60 s for the vision call(s)
  maxConcurrent?: number; // 3
  longEdge?: number; // 2576 (high-res tier); use 1568 for standard-tier models
  dailyCap?: number; // max vision requests per UTC day, all clients together (cost guard), default 300
  rate?: { capacity: number; refillPerSec: number }; // per client, default 5 burst, 1 per 12 s
  allowedOrigins?: string[];
  staticFile?: string;
  trustProxy?: boolean; // use X-Forwarded-For for rate limiting (only behind a trusted proxy)
  /** V5: passcode sessions protecting the PAID endpoint (/api/recognize). Unset = no auth (localhost dev only). */
  auth?: AuthConfig;
  /** V5: native ngspice for /api/simulate; null disables it */
  ngspiceBin?: string | null;
  simulateRate?: { capacity: number; refillPerSec: number }; // default 30 burst, 1/s
  log?: (line: Record<string, unknown>) => void;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

type ErrBody = { code: string; message: string; retryable: boolean; retryAfterS?: number; issues?: unknown[] };

export function makeServer(cfg: ServerConfig): Server {
  const now = cfg.now ?? (() => Date.now());
  const log = cfg.log ?? ((l) => process.stderr.write(JSON.stringify(l) + "\n"));
  const maxBody = cfg.maxBodyBytes ?? 12 * 1024 * 1024;
  const rate = cfg.rate ?? { capacity: 5, refillPerSec: 1 / 12 };
  const buckets = new Map<string, { tokens: number; at: number }>();
  let inFlight = 0;
  const daily = { day: "", count: 0 };
  const staticHtml = cfg.staticFile ? readFileSync(cfg.staticFile) : null;
  const staticCsp = staticHtml ? contentSecurityPolicy(staticHtml.toString("utf8")) : "";
  const sessions = cfg.auth ? new Sessions(cfg.auth, now) : null;
  const loginRate = { capacity: 5, refillPerSec: 1 / 180 }; // 5 tries, then 1 per 3 min
  const loginBuckets = new Map<string, { tokens: number; at: number }>();
  const simBuckets = new Map<string, { tokens: number; at: number }>();
  let simInFlight = 0;
  let ngVersion: Promise<string | null> | null = null;
  const ngspice = () => (cfg.ngspiceBin === null ? Promise.resolve(null) : (ngVersion ??= ngspiceVersion(cfg.ngspiceBin ?? undefined)));

  const takeFrom = (map: Map<string, { tokens: number; at: number }>, r: { capacity: number; refillPerSec: number }, client: string): number => {
    const t = now() / 1000;
    const b = map.get(client) ?? { tokens: r.capacity, at: t };
    b.tokens = Math.min(r.capacity, b.tokens + (t - b.at) * r.refillPerSec); b.at = t;
    if (map.size > 10_000) map.clear(); // bounded memory
    if (b.tokens >= 1) { b.tokens -= 1; map.set(client, b); return 0; }
    map.set(client, b);
    return Math.ceil((1 - b.tokens) / r.refillPerSec);
  };
  const take = (client: string) => takeFrom(buckets, rate, client);

  return createServer(async (req, res) => {
    const id = randomUUID();
    const t0 = now();
    const ip = (cfg.trustProxy && String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim()) || req.socket.remoteAddress || "?";
    const client = createHash("sha256").update(ip).digest("hex").slice(0, 12); // logs never hold raw IPs
    const logLine: Record<string, unknown> = { id, method: req.method, path: (req.url ?? "").split("?")[0], client };
    const done = (status: number) => { logLine.status = status; logLine.ms = now() - t0; log(logLine); };
    securityHeaders(res, id);
    cors(req, res, cfg.allowedOrigins ?? []);
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return done(204); }
    const url = (req.url ?? "/").split("?")[0];

    const secureCookie = cfg.auth?.secureCookie ?? (String(req.headers["x-forwarded-proto"] ?? "") === "https");
    const authed = () => !sessions || sessions.verify(tokenFrom(req.headers));

    if (url === "/api/health" && req.method === "GET") {
      json(res, 200, { ok: true, configured: !!cfg.apiKey, provider: "claude-vision", model: cfg.model ?? "claude-opus-5-5", reads: cfg.reads ?? 1, authRequired: !!sessions, authenticated: authed(), ngspice: await ngspice() });
      return done(200);
    }
    if (url === "/api/session") {
      if (!sessions) { fail(res, 404, { code: "AUTH_DISABLED", message: "This server does not use passcodes.", retryable: false }); return done(404); }
      if (req.method === "DELETE") { res.setHeader("set-cookie", Sessions.clearCookie(secureCookie)); json(res, 200, { ok: true }); return done(200); }
      if (req.method !== "POST") { res.setHeader("allow", "POST, DELETE"); fail(res, 405, { code: "METHOD_NOT_ALLOWED", message: "Use POST.", retryable: false }); return done(405); }
      const wait = takeFrom(loginBuckets, loginRate, client);
      if (wait > 0) { res.setHeader("retry-after", String(wait)); fail(res, 429, { code: "TOO_MANY_ATTEMPTS", message: `Too many passcode attempts. Try again in ${Math.ceil(wait / 60)} min.`, retryable: true, retryAfterS: wait }); return done(429); }
      let body: unknown;
      try { body = JSON.parse((await readBody(req, 4096, 10_000)).toString("utf8")); } catch { fail(res, 400, { code: "BAD_REQUEST", message: "Send JSON {\"passcode\": \"…\"}.", retryable: false }); return done(400); }
      if (!sessions.checkPasscode((body as { passcode?: unknown })?.passcode)) { logLine.code = "BAD_PASSCODE"; fail(res, 401, { code: "BAD_PASSCODE", message: "That passcode isn't right.", retryable: true }); return done(401); }
      const s = sessions.issue();
      res.setHeader("set-cookie", sessions.cookie(s.token, secureCookie));
      // the token is only put in the body for CLI tools that ask; browsers get the HttpOnly cookie only
      json(res, 200, { ok: true, expiresAt: s.expiresAt, ...((body as { wantToken?: unknown }).wantToken === true ? { token: s.token } : {}) });
      return done(200);
    }
    if (url === "/api/simulate") {
      if (req.method !== "POST") { res.setHeader("allow", "POST"); fail(res, 405, { code: "METHOD_NOT_ALLOWED", message: "Use POST.", retryable: false }); return done(405); }
      // V6: native simulation costs CPU; when the server has a passcode, it needs a session too.
      if (!authed()) { req.resume(); fail(res, 401, { code: "AUTH_REQUIRED", message: "Enter the access passcode to use the native simulator.", retryable: false }); return done(401); }
      const version = await ngspice();
      if (!version) { fail(res, 503, { code: "NGSPICE_UNAVAILABLE", message: "Native ngspice isn't installed on this server; results come from the preview solver only.", retryable: false }); return done(503); }
      const wait = takeFrom(simBuckets, cfg.simulateRate ?? { capacity: 30, refillPerSec: 1 }, client);
      if (wait > 0) { res.setHeader("retry-after", String(wait)); fail(res, 429, { code: "RATE_LIMITED", message: "Too many simulations; slow down.", retryable: true, retryAfterS: wait }); return done(429); }
      if (simInFlight >= 2) { res.setHeader("retry-after", "2"); fail(res, 503, { code: "BUSY", message: "The simulator is busy.", retryable: true, retryAfterS: 2 }); return done(503); }
      simInFlight++;
      try {
        let body: { circuit?: Circuit; analysis?: Analysis };
        try { body = JSON.parse((await readBody(req, 200_000, 10_000)).toString("utf8")); } catch { fail(res, 400, { code: "BAD_REQUEST", message: "Send JSON {circuit, analysis} (max 200 kB).", retryable: false }); return done(400); }
        const problem = checkSimRequest(body);
        if (problem) { fail(res, 400, { code: "BAD_REQUEST", message: problem, retryable: false }); return done(400); }
        const cmp = await compareEngines(body.circuit!, body.analysis!, { bin: cfg.ngspiceBin ?? undefined, timeoutMs: 8000 });
        const n = cmp.native;
        logLine.engine = "ngspice"; logLine.agrees = cmp.agrees;
        json(res, 200, {
          engine: "ngspice", version, agrees: cmp.agrees, maxRelDiff: Number.isFinite(cmp.maxRelDiff) ? cmp.maxRelDiff : null, tolerance: cmp.tolerance, note: cmp.note,
          native: n.ok ? { ok: true, durationMs: n.durationMs, warnings: n.warnings.slice(0, 20).map((w) => w.slice(0, 300)), ...(n.type === "op" ? { voltages: n.voltages, branchCurrents: n.branchCurrents } : { points: n.time!.length }) } : { ok: false, error: { code: n.error.code, message: n.error.message.slice(0, 300) } },
        });
        return done(200);
      } finally { simInFlight--; }
    }
    if ((url === "/" || url === "/index.html") && req.method === "GET" && staticHtml) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", "content-security-policy": staticCsp }).end(staticHtml);
      return done(200);
    }
    if (url !== "/api/recognize") { fail(res, 404, { code: "NOT_FOUND", message: "Not found.", retryable: false }); return done(404); }
    if (req.method !== "POST") { res.setHeader("allow", "POST, OPTIONS"); fail(res, 405, { code: "METHOD_NOT_ALLOWED", message: "Use POST.", retryable: false }); return done(405); }
    if (!cfg.apiKey) { fail(res, 503, { code: "NOT_CONFIGURED", message: "Live recognition isn't configured on this server (no vision API key). Use a sample or enter the circuit by hand.", retryable: false }); return done(503); }
    if (!authed()) { req.resume(); fail(res, 401, { code: "AUTH_REQUIRED", message: "Enter the access passcode to use live recognition.", retryable: false }); return done(401); }

    const wait = take(client);
    if (wait > 0) { res.setHeader("retry-after", String(wait)); fail(res, 429, { code: "RATE_LIMITED", message: `Too many photos in a short time. Try again in ${wait} s.`, retryable: true, retryAfterS: wait }); return done(429); }
    if (inFlight >= (cfg.maxConcurrent ?? 3)) { res.setHeader("retry-after", "5"); fail(res, 503, { code: "BUSY", message: "The recognizer is busy. Try again in a few seconds.", retryable: true, retryAfterS: 5 }); return done(503); }

    const today = new Date(now()).toISOString().slice(0, 10);
    if (daily.day !== today) { daily.day = today; daily.count = 0; }
    const reads = cfg.reads ?? 1;
    if (daily.count + reads > (cfg.dailyCap ?? 300)) { fail(res, 503, { code: "DAILY_LIMIT", message: "Today's recognition limit has been reached. Use a sample or enter the circuit by hand.", retryable: false }); return done(503); }
    inFlight++;
    const ac = new AbortController();
    // NOTE: req.destroyed is true once the body has been fully read, so it cannot tell us the
    // client left. Track it explicitly: the response closing before we finished = client gone.
    let clientGone = false;
    const onClose = () => { if (!res.writableEnded) { clientGone = true; ac.abort(new Error("CLIENT_GONE")); } };
    res.on("close", onClose);
    try {
      const ct = String(req.headers["content-type"] ?? "");
      if (!/^(image\/|application\/octet-stream)/.test(ct)) { fail(res, 415, { code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the photo as raw image bytes.", retryable: false }); return done(415); }
      const declared = Number(req.headers["content-length"] ?? "0");
      if (declared > maxBody) { req.resume(); fail(res, 413, { code: "TOO_LARGE", message: `The photo is over ${Math.round(maxBody / 1048576)} MB.`, retryable: false }); return done(413); }
      let body: Buffer;
      try { body = await readBody(req, maxBody, cfg.bodyTimeoutMs ?? 20_000); }
      catch (e) {
        const code = (e as Error).message;
        if (code === "TOO_LARGE") { fail(res, 413, { code, message: `The photo is over ${Math.round(maxBody / 1048576)} MB.`, retryable: false }); return done(413); }
        fail(res, 408, { code: "UPLOAD_TIMEOUT", message: "The upload was too slow.", retryable: true }); return done(408);
      }
      logLine.bytes = body.length;
      if (body.length === 0) { fail(res, 400, { code: "EMPTY", message: "No image was sent.", retryable: false }); return done(400); }

      let prep;
      try { prep = await prepareImage(body, { maxInputPixels: cfg.maxInputPixels ?? 40_000_000, longEdge: cfg.longEdge ?? 2576 }); }
      catch (e) {
        if (e instanceof PreprocessError) {
          const st = e.code === "UNSUPPORTED_FORMAT" ? 415 : e.code === "TOO_MANY_PIXELS" ? 413 : 422;
          fail(res, st, { code: e.code, message: e.message, retryable: false }); return done(st);
        }
        throw e;
      }
      body = Buffer.alloc(0); // drop the original as soon as possible

      const timer = setTimeout(() => ac.abort(new Error("UPSTREAM_TIMEOUT")), cfg.upstreamTimeoutMs ?? 60_000);
      const claude: ClaudeConfig = { apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, model: cfg.model, fetchImpl: cfg.fetchImpl };
      daily.count += reads; // counted when we actually call the provider
      let results: Array<{ result: RecognitionResult; notes: string[] }>;
      try {
        const calls = await Promise.all(Array.from({ length: reads }, () => callClaude(claude, prep, ac.signal)));
        logLine.upstreamRequestIds = calls.map((c) => c.requestId).filter(Boolean);
        results = calls.map((c) => wireToSchema(c.wire, { width: prep.width, height: prep.height }));
      } catch (e) {
        if (ac.signal.aborted) {
          if (clientGone) { logLine.code = "CLIENT_GONE"; return done(499); }
          fail(res, 504, { code: "TIMEOUT", message: "The vision service took too long. Try again.", retryable: true }); return done(504);
        }
        if (e instanceof UpstreamError) {
          const st = e.code === "UPSTREAM_RATE_LIMITED" ? 503 : 502;
          if (e.retryAfterS) res.setHeader("retry-after", String(e.retryAfterS));
          logLine.code = e.code; logLine.upstreamRequestId = e.requestId;
          fail(res, st, { code: e.code, message: e.message, retryable: e.retryable, retryAfterS: e.retryAfterS }); return done(st);
        }
        throw e;
      } finally { clearTimeout(timer); }

      for (const r of results) {
        const v = validateRecognition(r.result);
        if (!v.ok) { logLine.code = "SCHEMA_INVALID"; fail(res, 502, { code: "SCHEMA_INVALID", message: "The vision model returned an inconsistent reading. Try again, or enter the circuit by hand.", retryable: true, issues: v.issues.slice(0, 20) }); return done(502); }
      }
      let final = results[0].result;
      const notes = [...results[0].notes];
      if (reads === 2) final = combineReads(results[0].result, results[1].result).result;
      final.meta = {
        ...(final.meta ?? {}), provider: "claude-vision", model: cfg.model ?? "claude-opus-5-5", reads,
        notes: [...(final.meta?.notes ?? []), ...notes].slice(0, 50),
        quality: { warnings: prep.quality.warnings, enhanced: prep.quality.enhanced, blurScore: prep.quality.blurScore },
      };
      const v = validateRecognition(final);
      if (!v.ok) { fail(res, 502, { code: "SCHEMA_INVALID", message: "Internal consistency check failed.", retryable: true, issues: v.issues.slice(0, 20) }); return done(502); }
      logLine.parts = final.parts.length; logLine.doubts = final.meta.doubts?.length ?? 0;
      json(res, 200, final);
      return done(200);
    } catch (e) {
      logLine.code = "INTERNAL"; logLine.err = String((e as Error)?.message ?? e).slice(0, 120);
      if (!res.headersSent) fail(res, 500, { code: "INTERNAL", message: "Something went wrong on the recognition server.", retryable: true });
      return done(500);
    } finally {
      inFlight--;
      res.off("close", onClose);
    }
  });
}

/** Shape and size checks for /api/simulate before anything reaches ngspice (the validator runs after). */
export function checkSimRequest(b: { circuit?: Circuit; analysis?: Analysis } | null): string | null {
  if (!b || typeof b !== "object") return "Body must be an object.";
  const c = b.circuit, a = b.analysis;
  if (!c || !Array.isArray(c.components)) return "circuit.components must be an array.";
  if (c.components.length === 0 || c.components.length > 200) return "A circuit needs 1–200 components.";
  for (const k of c.components) {
    if (!k || typeof k.id !== "string" || !["R", "C", "L", "V", "I"].includes(k.kind) || !Array.isArray(k.nodes) || k.nodes.length !== 2 || !k.nodes.every((n) => typeof n === "string")) return "Each component needs id, kind (R/C/L/V/I) and two node names.";
  }
  if (c.title !== undefined && (typeof c.title !== "string" || c.title.length > 200)) return "circuit.title must be a string of at most 200 characters.";
  if (!a || (a.type !== "op" && a.type !== "tran")) return "analysis.type must be op or tran.";
  if (a.type === "tran") {
    if (typeof a.step !== "number" || typeof a.stop !== "number") return "Transient step and stop must be numbers.";
    if (!(a.step > 0 && a.stop > 0 && a.step <= a.stop) || !Number.isFinite(a.stop)) return "Invalid transient settings.";
    if (a.stop / a.step > 200_000) return "Transient would need more than 200 000 points.";
  }
  return null;
}

function readBody(req: IncomingMessage, max: number, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let n = 0;
    const timer = setTimeout(() => { req.destroy(); reject(new Error("UPLOAD_TIMEOUT")); }, timeoutMs);
    req.on("data", (c: Buffer) => { n += c.length; if (n > max) { clearTimeout(timer); req.removeAllListeners("data"); req.resume(); reject(new Error("TOO_LARGE")); } else chunks.push(c); });
    req.on("end", () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); });
    req.on("error", (e) => { clearTimeout(timer); reject(e); });
  });
}

/**
 * V6: CSP for the single-file app. Inline scripts are allowed by hash only (computed from the
 * file actually served), so injected script can't run; connections go to this server only.
 * Styles stay 'unsafe-inline' (React style attributes); fonts are embedded as data: URIs.
 */
export function contentSecurityPolicy(html: string): string {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((m) => `'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
  return [
    "default-src 'none'",
    `script-src ${hashes.length ? hashes.join(" ") : "'none'"}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src data:", // V7: fonts are embedded in the page; no third-party font hosts
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'", "object-src 'none'",
  ].join("; ");
}

function securityHeaders(res: ServerResponse, id: string) {
  res.setHeader("x-request-id", id);
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
}

function cors(req: IncomingMessage, res: ServerResponse, allowed: string[]) {
  const origin = String(req.headers.origin ?? "");
  if (origin && allowed.includes(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-methods", "POST, GET, OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type");
    res.setHeader("access-control-max-age", "600");
  }
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
}
function fail(res: ServerResponse, status: number, err: ErrBody) { json(res, status, { error: err }); }

// ---------------------------------------------------------------- CLI
if (process.argv[1]?.endsWith("server.ts") || process.argv[1]?.endsWith("server.js")) {
  const e = process.env;
  const cfg: ServerConfig = {
    apiKey: e.SPECTRAL_VISION_API_KEY || e.ANTHROPIC_API_KEY || undefined,
    baseUrl: e.SPECTRAL_VISION_BASE_URL || undefined,
    model: e.SPECTRAL_VISION_MODEL || undefined,
    reads: e.SPECTRAL_VISION_READS === "2" ? 2 : 1,
    longEdge: e.SPECTRAL_VISION_LONG_EDGE ? Number(e.SPECTRAL_VISION_LONG_EDGE) : undefined,
    dailyCap: e.SPECTRAL_DAILY_CAP ? Number(e.SPECTRAL_DAILY_CAP) : undefined,
    allowedOrigins: (e.SPECTRAL_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    staticFile: e.SPECTRAL_STATIC_FILE || undefined,
    trustProxy: e.SPECTRAL_TRUST_PROXY === "1",
    auth: e.SPECTRAL_ACCESS_PASSCODE ? { passcode: e.SPECTRAL_ACCESS_PASSCODE, secret: e.SPECTRAL_SESSION_SECRET || undefined, secureCookie: e.SPECTRAL_COOKIE_SECURE === "1" ? true : undefined } : undefined,
    ngspiceBin: e.NGSPICE_BIN || undefined,
  };
  const port = Number(e.PORT ?? 8787);
  const host = e.HOST ?? "127.0.0.1"; // localhost unless deliberately exposed
  const local = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (cfg.apiKey && !cfg.auth && !local && e.SPECTRAL_ALLOW_UNAUTHENTICATED !== "1") {
    process.stderr.write("Refusing to start: a vision key is set and HOST is not localhost, but SPECTRAL_ACCESS_PASSCODE is not set.\nAnyone reaching this server could spend your API credits. Set a passcode (8+ chars), or bind to 127.0.0.1.\n");
    process.exit(2);
  }
  makeServer(cfg).listen(port, host, () => process.stderr.write(`spectral server on ${host}:${port} (vision ${cfg.apiKey ? "configured" : "NOT configured"}, model ${cfg.model ?? "claude-opus-5-5"}, reads ${cfg.reads}, auth ${cfg.auth ? "passcode" : "none"}, ngspice ${e.NGSPICE_BIN ?? "PATH"})\n`));
}
