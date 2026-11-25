// Authored by Claude. V5: passcode sessions for the paid endpoint, CLI safety, and /api/simulate (native ngspice).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { makeServer, type ServerConfig } from "../server/server.ts";
import { Sessions } from "../server/auth.ts";
import { ngspiceVersion } from "../../sim/src/ngspice.ts";
import { WIRE_RC, apiResponse } from "./vision-claude.test.ts";

const here = dirname(fileURLToPath(import.meta.url));
const JPEG = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#eee"/><path d="M100 100 H1000 V600 H100Z" stroke="#222" stroke-width="6" fill="none"/></svg>`)).jpeg().toBuffer();
let upstreamCalls = 0;
const upstream: Server = createServer((req, res) => { req.resume(); req.on("end", () => { upstreamCalls++; res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(apiResponse(WIRE_RC))); }); });
await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
const upstreamUrl = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
const servers: Server[] = [];
async function start(cfg: Partial<ServerConfig> = {}) {
  const s = makeServer({ apiKey: "sk-test-SECRET", baseUrl: upstreamUrl, log: () => {}, rate: { capacity: 100, refillPerSec: 10 }, ...cfg });
  servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}`;
}
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } upstream.closeAllConnections(); upstream.close(); });
const T = { signal: AbortSignal.timeout(20_000) };
const login = (base: string, passcode: string, extra: object = {}) => fetch(`${base}/api/session`, { method: "POST", body: JSON.stringify({ passcode, ...extra }), headers: { "content-type": "application/json" }, ...T });
const recognize = (base: string, headers: Record<string, string> = {}) => fetch(`${base}/api/recognize`, { method: "POST", body: JPEG as unknown as BodyInit, headers: { "content-type": "image/jpeg", ...headers }, ...T });

// ---------------- session tokens
test("sessions: passcode policy, constant-time check, signed tokens, tamper and expiry", () => {
  assert.throws(() => new Sessions({ passcode: "short" }));
  let t = 1_000_000_000_000;
  const s = new Sessions({ passcode: "volt-ghost-42", secret: "k1", ttlS: 60 }, () => t);
  assert.equal(s.checkPasscode("volt-ghost-42"), true);
  assert.equal(s.checkPasscode("volt-ghost-43"), false);
  assert.equal(s.checkPasscode(undefined), false);
  assert.equal(s.checkPasscode("x".repeat(10_000)), false);
  const { token } = s.issue();
  assert.equal(s.verify(token), true);
  assert.equal(s.verify(token.slice(0, -2) + "AA"), false, "tampered signature");
  assert.equal(s.verify(token.replace(/^v1\.(\d+)/, (_m, e) => `v1.${Number(e) + 999}`)), false, "tampered expiry");
  assert.equal(new Sessions({ passcode: "volt-ghost-42", secret: "k2" }, () => t).verify(token), false, "other secret");
  t += 61_000;
  assert.equal(s.verify(token), false, "expired");
});

// ---------------- server auth
test("paid endpoint requires a session: 401 without, no upstream spend", async () => {
  const base = await start({ auth: { passcode: "volt-ghost-42", secret: "s" } });
  const before = upstreamCalls;
  const r = await recognize(base);
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error.code, "AUTH_REQUIRED");
  assert.equal(upstreamCalls, before);
  const h = await (await fetch(`${base}/api/health`, T)).json();
  assert.equal(h.authRequired, true); assert.equal(h.authenticated, false);
});

test("login: wrong passcode 401; right passcode sets an HttpOnly SameSite=Strict cookie (no token in body)", async () => {
  const base = await start({ auth: { passcode: "volt-ghost-42", secret: "s" } });
  assert.equal((await login(base, "nope-nope-nope")).status, 401);
  const ok = await login(base, "volt-ghost-42");
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.token, undefined, "browser login must not expose the token to JS");
  const cookie = ok.headers.get("set-cookie")!;
  assert.match(cookie, /spectral_session=v1\./); assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/); assert.match(cookie, /Path=\/api/);
  const r = await recognize(base, { cookie: cookie.split(";")[0] });
  assert.equal(r.status, 200);
  const h = await (await fetch(`${base}/api/health`, { headers: { cookie: cookie.split(";")[0] }, ...T })).json();
  assert.equal(h.authenticated, true);
});

test("bearer token for CLI tools (wantToken) works; logout clears the cookie", async () => {
  const base = await start({ auth: { passcode: "volt-ghost-42", secret: "s" } });
  const { token } = await (await login(base, "volt-ghost-42", { wantToken: true })).json();
  assert.ok(token);
  assert.equal((await recognize(base, { authorization: `Bearer ${token}` })).status, 200);
  assert.equal((await recognize(base, { authorization: `Bearer ${token}x` })).status, 401);
  const out = await fetch(`${base}/api/session`, { method: "DELETE", ...T });
  assert.match(out.headers.get("set-cookie")!, /Max-Age=0/);
});

test("login attempts are rate limited (5 then 429)", async () => {
  const base = await start({ auth: { passcode: "volt-ghost-42", secret: "s" } });
  const st = [];
  for (let i = 0; i < 6; i++) st.push((await login(base, `wrong-guess-${i}`)).status);
  assert.deepEqual(st, [401, 401, 401, 401, 401, 429]);
  assert.equal((await login(base, "volt-ghost-42")).status, 429, "even the right passcode waits once locked");
});

test("Secure cookie flag behind HTTPS (x-forwarded-proto or explicit)", async () => {
  const base = await start({ auth: { passcode: "volt-ghost-42", secret: "s", secureCookie: true } });
  assert.match((await login(base, "volt-ghost-42")).headers.get("set-cookie")!, /; Secure/);
});

test("CLI refuses to expose a keyed server publicly without a passcode", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", join(here, "../server/server.ts")], {
    env: { ...process.env, SPECTRAL_VISION_API_KEY: "sk-test", HOST: "0.0.0.0", PORT: "0", SPECTRAL_ACCESS_PASSCODE: "", SPECTRAL_ALLOW_UNAUTHENTICATED: "" }, timeout: 20_000, encoding: "utf8",
  });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /Refusing to start/);
});

// ---------------- /api/simulate
const ng = await ngspiceVersion();
const real = ng ? test : test.skip;
const divider = { title: "d", components: [{ id: "V1", kind: "V", nodes: ["in", "0"], wave: { type: "dc", value: 10 } }, { id: "R1", kind: "R", nodes: ["in", "out"], value: 1000 }, { id: "R2", kind: "R", nodes: ["out", "0"], value: 1000 }] };
const sim = (base: string, body: unknown) => fetch(`${base}/api/simulate`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" }, ...T });

real("simulate: native ngspice agrees with the preview solver and reports its version", async () => {
  const base = await start();
  const r = await sim(base, { circuit: divider, analysis: { type: "op" } });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.engine, "ngspice"); assert.match(b.version, /ngspice/); assert.equal(b.agrees, true);
  assert.ok(Math.abs(b.native.voltages.out - 5) < 1e-9);
  const t = await (await sim(base, { circuit: { ...divider, components: [{ ...divider.components[0], wave: { type: "pulse", v1: 0, v2: 5, td: 0, tr: 1e-6, tf: 1e-6, pw: 1, per: 0 } }, divider.components[1], { id: "C1", kind: "C", nodes: ["out", "0"], value: 1e-6 }] }, analysis: { type: "tran", step: 1e-6, stop: 3e-3 } })).json();
  assert.equal(t.agrees, true, t.note);
});

real("simulate: bad requests are rejected before ngspice runs; invalid circuits return a native error", async () => {
  const base = await start();
  for (const body of [null, { circuit: {}, analysis: { type: "op" } }, { circuit: divider, analysis: { type: "ac" } }, { circuit: divider, analysis: { type: "tran", step: 1e-9, stop: 1 } },
    { circuit: { components: Array.from({ length: 201 }, (_, i) => ({ id: `R${i}`, kind: "R", nodes: ["a", "0"], value: 1 })) }, analysis: { type: "op" } }]) {
    assert.equal((await sim(base, body)).status, 400, JSON.stringify(body)?.slice(0, 80));
  }
  const bad = await (await sim(base, { circuit: { title: "x", components: [{ id: "V1", kind: "V", nodes: ["a", "b"], wave: { type: "dc", value: 1 } }, { id: "R1", kind: "R", nodes: ["a", "b"], value: 1 }] }, analysis: { type: "op" } })).json();
  assert.equal(bad.native.ok, false); assert.equal(bad.native.error.code, "INVALID_CIRCUIT"); assert.equal(bad.agrees, false);
});

test("simulate: without ngspice -> 503 NGSPICE_UNAVAILABLE (preview-only is stated, not hidden)", async () => {
  const base = await start({ ngspiceBin: null });
  const r = await sim(base, { circuit: divider, analysis: { type: "op" } });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error.code, "NGSPICE_UNAVAILABLE");
  const h = await (await fetch(`${base}/api/health`, T)).json();
  assert.equal(h.ngspice, null);
});

real("simulate: rate limited", async () => {
  const base = await start({ simulateRate: { capacity: 2, refillPerSec: 0.001 } });
  const st = [];
  for (let i = 0; i < 3; i++) st.push((await sim(base, { circuit: divider, analysis: { type: "op" } })).status);
  assert.deepEqual(st, [200, 200, 429]);
});
