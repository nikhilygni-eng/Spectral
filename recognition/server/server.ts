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
//       SPECTRAL_STATIC_FILE (path to prototype/dist/index.html)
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

  const take = (client: string): number => {
    const t = now() / 1000;
    const b = buckets.get(client) ?? { tokens: rate.capacity, at: t };
    b.tokens = Math.min(rate.capacity, b.tokens + (t - b.at) * rate.refillPerSec); b.at = t;
    if (buckets.size > 10_000) buckets.clear(); // bounded memory
    if (b.tokens >= 1) { b.tokens -= 1; buckets.set(client, b); return 0; }
    buckets.set(client, b);
    return Math.ceil((1 - b.tokens) / rate.refillPerSec);
  };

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

    if (url === "/api/health" && req.method === "GET") {
      json(res, 200, { ok: true, configured: !!cfg.apiKey, provider: "claude-vision", model: cfg.model ?? "claude-opus-5-5", reads: cfg.reads ?? 1 });
      return done(200);
    }
    if ((url === "/" || url === "/index.html") && req.method === "GET" && staticHtml) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" }).end(staticHtml);
      return done(200);
    }
    if (url !== "/api/recognize") { fail(res, 404, { code: "NOT_FOUND", message: "Not found.", retryable: false }); return done(404); }
    if (req.method !== "POST") { res.setHeader("allow", "POST, OPTIONS"); fail(res, 405, { code: "METHOD_NOT_ALLOWED", message: "Use POST.", retryable: false }); return done(405); }
    if (!cfg.apiKey) { fail(res, 503, { code: "NOT_CONFIGURED", message: "Live recognition isn't configured on this server (no vision API key). Use a sample or enter the circuit by hand.", retryable: false }); return done(503); }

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

function readBody(req: IncomingMessage, max: number, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let n = 0;
    const timer = setTimeout(() => { req.destroy(); reject(new Error("UPLOAD_TIMEOUT")); }, timeoutMs);
    req.on("data", (c: Buffer) => { n += c.length; if (n > max) { clearTimeout(timer); req.removeAllListeners("data"); req.resume(); reject(new Error("TOO_LARGE")); } else chunks.push(c); });
    req.on("end", () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); });
    req.on("error", (e) => { clearTimeout(timer); reject(e); });
  });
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
  };
  const port = Number(e.PORT ?? 8787);
  makeServer(cfg).listen(port, () => process.stderr.write(`spectral recognition server on :${port} (vision ${cfg.apiKey ? "configured" : "NOT configured"}, model ${cfg.model ?? "claude-opus-5-5"}, reads ${cfg.reads})\n`));
}
