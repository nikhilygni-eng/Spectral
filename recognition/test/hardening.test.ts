// Authored by Claude (V6). Security hardening of /api/simulate and the core validator:
// auth when a passcode is set, session expiry, rate + concurrency limits, request validation,
// and the waveform-field injection regression (validator used to accept any string field).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeServer, type ServerConfig } from "../server/server.ts";
import { validate, toNetlist, hasErrors, type Circuit } from "../../core/src/index.ts";

const BIN = process.env.NGSPICE_BIN || "ngspice";
const { spawnSync } = await import("node:child_process");
const HAVE = spawnSync(BIN, ["--version"], { encoding: "utf8" }).status === 0;
if (!HAVE && process.env.REQUIRE_NGSPICE === "1") throw new Error(`REQUIRE_NGSPICE=1 but ${BIN} is not runnable`);
const real = HAVE ? test : test.skip;

const servers: Server[] = [];
async function start(cfg: Partial<ServerConfig> = {}) {
  const s = makeServer({ log: () => {}, ngspiceBin: BIN, ...cfg });
  servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}`;
}
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } });
const T = () => ({ signal: AbortSignal.timeout(20_000) });
const divider: Circuit = { title: "div", components: [{ id: "V1", kind: "V", nodes: ["a", "0"], wave: { type: "dc", value: 5 } }, { id: "R1", kind: "R", nodes: ["a", "b"], value: 1e3 }, { id: "R2", kind: "R", nodes: ["b", "0"], value: 1e3 }] };
const sim = (base: string, body: unknown, headers: Record<string, string> = {}) => fetch(`${base}/api/simulate`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json", ...headers }, ...T() });
const AUTH = { passcode: "correct-horse-9", secret: "s".repeat(32) };
async function cookieFor(base: string): Promise<string> {
  const r = await fetch(`${base}/api/session`, { method: "POST", body: JSON.stringify({ passcode: AUTH.passcode }), headers: { "content-type": "application/json" }, ...T() });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

// ---------------- validator: waveform injection regression
const withWave = (wave: unknown): Circuit => ({ title: "t", components: [{ id: "V1", kind: "V", nodes: ["a", "0"], wave: wave as never }, { id: "R1", kind: "R", nodes: ["a", "0"], value: 1 }] });
const INJ = ["1\n.include /etc/passwd", "1\n.control\nshell touch /tmp/x\n.endc", "1 ; rm", "1e3", "NaN", ""];

test("validator rejects non-numeric, unknown or extra waveform fields (V6 injection regression)", () => {
  const bad: unknown[] = [
    ...INJ.map((v) => ({ type: "dc", value: v })),
    ...INJ.map((v) => ({ type: "pulse", v1: 0, v2: 5, td: 0, tr: 0, tf: 0, pw: v, per: 0 })),
    ...INJ.map((v) => ({ type: "sin", vo: 0, va: 1, freq: v, td: 0 })),
    { type: "dc\n.include /etc/passwd", value: 1 }, { type: "exp", value: 1 }, { type: "dc" }, { type: "dc", value: 1, extra: "x\n.include y" },
    { type: "dc", value: Infinity }, { type: "pulse", v1: 0, v2: 5 }, null, "DC 5", { value: 1 }, { type: "__proto__", value: 1 },
  ];
  for (const w of bad) {
    const errs = validate(withWave(w)).filter((i) => i.severity === "error");
    assert.ok(errs.some((e) => e.code === "BAD_VALUE"), `accepted ${JSON.stringify(w)}`);
    assert.throws(() => toNetlist(withWave(w), { type: "op" }), `netlist emitted for ${JSON.stringify(w)}`);
  }
  // the valid forms still pass
  for (const w of [{ type: "dc", value: 5 }, { type: "pulse", v1: 0, v2: 5, td: 0, tr: 0, tf: 0, pw: 1e-3, per: 0 }, { type: "sin", vo: 0, va: 1, freq: 50, td: 0 }])
    assert.ok(!hasErrors(validate(withWave(w))), JSON.stringify(w));
});

test("property: no generated netlist ever contains a line the circuit model didn't intend", () => {
  let seed = 0x1a5e; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const nasty = ["\n", "\r", ".", "*", ";", " ", "(", ")", "=", "$", "{", "}", " ", "\u0000", "a", "1", "_"];
  const junk = () => Array.from({ length: 1 + Math.floor(rnd() * 12) }, () => nasty[Math.floor(rnd() * nasty.length)]).join("");
  let emitted = 0;
  for (let i = 0; i < 2000; i++) {
    const c: Circuit = { title: rnd() < 0.3 ? junk() : "t", components: [
      { id: rnd() < 0.3 ? junk() : "V1", kind: "V", nodes: [rnd() < 0.3 ? junk() : "a", "0"], wave: (rnd() < 0.3 ? { type: "dc", value: junk() } : { type: "dc", value: 1 }) as never },
      { id: rnd() < 0.3 ? junk() : "R1", kind: "R", nodes: ["a", rnd() < 0.3 ? junk() : "0"], value: (rnd() < 0.3 ? junk() : 10) as never },
    ] };
    let net: string;
    try { net = toNetlist(c, { type: "op" }); } catch { continue; }
    emitted++;
    const lines = net.trimEnd().split("\n");
    assert.match(lines[0], /^\* [^\r\n]*$/, `title line: ${JSON.stringify(lines[0])}`);
    for (const l of lines.slice(1, -2)) assert.match(l, /^[VIRCL][A-Za-z0-9_]{0,64} [A-Za-z0-9_]{1,64} [A-Za-z0-9_]{1,64} [-+0-9.eEa-zA-Z ()]+$/, `element line: ${JSON.stringify(l)}`);
    assert.deepEqual(lines.slice(-2), [".op", ".end"]);
    assert.ok(!/\.(control|include|lib|endc)/i.test(lines.slice(1, -2).join("\n")));
  }
  assert.ok(emitted > 100, `only ${emitted} netlists emitted`);
});

test("validator: names are limited to 64 characters", () => {
  const c: Circuit = { title: "t", components: [{ id: "R" + "x".repeat(64), kind: "R", nodes: ["a", "0"], value: 1 }, { id: "V1", kind: "V", nodes: ["a", "0"], wave: { type: "dc", value: 1 } }] };
  assert.ok(validate(c).some((i) => i.code === "BAD_NAME"));
  const n: Circuit = { title: "t", components: [{ id: "R1", kind: "R", nodes: ["n".repeat(65), "0"], value: 1 }, { id: "V1", kind: "V", nodes: ["n".repeat(65), "0"], wave: { type: "dc", value: 1 } }] };
  assert.ok(validate(n).some((i) => i.code === "BAD_NAME"));
});

// ---------------- /api/simulate: auth, expiry, limits, validation
test("simulate requires a session when a passcode is configured (401 before any ngspice work)", async () => {
  // a fake binary that records whether it was ever started
  const dir = mkdtempSync(join(tmpdir(), "spx-")); const marker = join(dir, "ran"); const fake = join(dir, "ngspice");
  writeFileSync(fake, `#!/bin/sh\ntouch ${marker}\necho "ngspice-42 revision 42"\n`); chmodSync(fake, 0o755);
  const base = await start({ auth: AUTH, ngspiceBin: fake });
  const r = await sim(base, { circuit: divider, analysis: { type: "op" } });
  assert.equal(r.status, 401); assert.equal((await r.json()).error.code, "AUTH_REQUIRED");
  const { existsSync } = await import("node:fs");
  assert.equal(existsSync(marker), false, "ngspice must not be started for unauthenticated requests");
  const bogus = await sim(base, { circuit: divider, analysis: { type: "op" } }, { cookie: "spectral_session=v1.9999999999.abc.def" });
  assert.equal(bogus.status, 401);
});

real("simulate with a valid session works; without a passcode configured it stays open (localhost dev)", async () => {
  const base = await start({ auth: AUTH });
  const cookie = await cookieFor(base);
  const r = await sim(base, { circuit: divider, analysis: { type: "op" } }, { cookie });
  assert.equal(r.status, 200); assert.equal((await r.json()).agrees, true);
  const open = await start();
  assert.equal((await sim(open, { circuit: divider, analysis: { type: "op" } })).status, 200);
});

real("session expiry: an expired session is refused on both paid and native endpoints", async () => {
  const base = await start({ auth: { ...AUTH, ttlS: 1 } });
  const cookie = await cookieFor(base);
  assert.equal((await sim(base, { circuit: divider, analysis: { type: "op" } }, { cookie })).status, 200);
  await new Promise((r) => setTimeout(r, 2100));
  assert.equal((await sim(base, { circuit: divider, analysis: { type: "op" } }, { cookie })).status, 401);
  const h = await (await fetch(`${base}/api/health`, { headers: { cookie }, ...T() })).json();
  assert.equal(h.authenticated, false);
});

real("simulate concurrency cap: a third simultaneous run gets 503 BUSY with retry-after", async () => {
  const dir = mkdtempSync(join(tmpdir(), "spx-")); const slow = join(dir, "ngspice");
  writeFileSync(slow, `#!/bin/sh\ncase "$1" in --version) exec "${BIN}" "$@";; esac\nsleep 1.5\nexec "${BIN}" "$@"\n`); chmodSync(slow, 0o755);
  const base = await start({ ngspiceBin: slow, simulateRate: { capacity: 50, refillPerSec: 10 } });
  await fetch(`${base}/api/health`, T()); // warm the version cache
  const rs = await Promise.all([0, 1, 2].map((i) => new Promise<Response>((res) => setTimeout(() => res(sim(base, { circuit: divider, analysis: { type: "op" } })), i * 150))));
  const st = rs.map((r) => r.status).sort();
  assert.deepEqual(st, [200, 200, 503]);
  const busy = rs.find((r) => r.status === 503)!;
  assert.equal(busy.headers.get("retry-after"), "2");
  assert.equal((await busy.json()).error.code, "BUSY");
});

real("simulate request validation: every malformed request is a 400 and never reaches ngspice", async () => {
  const base = await start({ simulateRate: { capacity: 100, refillPerSec: 50 } });
  const cases: Array<[string, unknown]> = [
    ["not json", "{nope"],
    ["array body", []],
    ["no components", { circuit: { title: "x", components: [] }, analysis: { type: "op" } }],
    ["201 components", { circuit: { title: "x", components: Array.from({ length: 201 }, (_, i) => ({ id: `R${i}`, kind: "R", nodes: ["a", "0"], value: 1 })) }, analysis: { type: "op" } }],
    ["bad kind", { circuit: { title: "x", components: [{ id: "D1", kind: "D", nodes: ["a", "0"] }] }, analysis: { type: "op" } }],
    ["3 nodes", { circuit: { title: "x", components: [{ id: "R1", kind: "R", nodes: ["a", "b", "c"], value: 1 }] }, analysis: { type: "op" } }],
    ["bad analysis", { circuit: divider, analysis: { type: "ac" } }],
    ["string step", { circuit: divider, analysis: { type: "tran", step: "1e-6", stop: 1e-3 } }],
    ["step > stop", { circuit: divider, analysis: { type: "tran", step: 1, stop: 1e-3 } }],
    ["too many points", { circuit: divider, analysis: { type: "tran", step: 1e-9, stop: 1 } }],
    ["long title", { circuit: { ...divider, title: "x".repeat(201) }, analysis: { type: "op" } }],
  ];
  for (const [what, body] of cases) {
    const r = await sim(base, body);
    assert.equal(r.status, 400, what); assert.equal((await r.json()).error.code, "BAD_REQUEST", what);
  }
  // > 200 kB body
  const big = await sim(base, JSON.stringify({ circuit: divider, analysis: { type: "op" }, pad: "x".repeat(210_000) }));
  assert.equal(big.status, 400);
  // shape OK but electrically invalid / injection attempt: 200 with native INVALID_CIRCUIT, no SPICE run
  const inj = await (await sim(base, { circuit: withWave({ type: "dc", value: "1\n.control\nshell touch /tmp/spectral-pwn\n.endc" }), analysis: { type: "op" } })).json();
  assert.equal(inj.native.ok, false); assert.equal(inj.native.error.code, "INVALID_CIRCUIT");
  const { existsSync } = await import("node:fs");
  assert.equal(existsSync("/tmp/spectral-pwn"), false);
  // GET is not allowed
  assert.equal((await fetch(`${base}/api/simulate`, T())).status, 405);
});

real("simulate error text is truncated (no unbounded echo of request content)", async () => {
  const base = await start();
  const r = await (await sim(base, { circuit: { title: "x", components: [{ id: "V1", kind: "V", nodes: ["a", "0"], wave: { type: "dc", value: 1 } }, { id: "R1", kind: "R", nodes: ["a", "b"], value: 1 }, { id: "L1", kind: "L", nodes: ["b", "0"], value: 1e-3 }, { id: "V2", kind: "V", nodes: ["b", "0"], wave: { type: "dc", value: 2 } }] }, analysis: { type: "op" } })).json();
  if (!r.native.ok) assert.ok(r.native.error.message.length <= 300);
  for (const w of r.native.warnings ?? []) assert.ok(w.length <= 300);
});

test("CSP: inline scripts allowed only by the hash of the file actually served", async () => {
  const { createHash } = await import("node:crypto");
  const { contentSecurityPolicy } = await import("../server/server.ts");
  const body = "console.log('app')";
  const html = `<!doctype html><html><head><script>${body}</script><script src="/x.js"></script></head><body></body></html>`;
  const csp = contentSecurityPolicy(html);
  const want = `'sha256-${createHash("sha256").update(body).digest("base64")}'`;
  assert.ok(csp.includes(`script-src ${want}`), csp);
  assert.ok(!/unsafe-inline[^;]*;?\s*$/.test(csp.split(";").find((d) => d.trim().startsWith("script-src"))!), "no unsafe-inline for scripts");
  for (const d of ["default-src 'none'", "connect-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'"]) assert.ok(csp.includes(d), d);
  // served with the page
  const dir = mkdtempSync(join(tmpdir(), "csp-")); const f = join(dir, "index.html"); writeFileSync(f, html);
  const base = await start({ staticFile: f });
  const r = await fetch(`${base}/`, T());
  assert.equal(r.headers.get("content-security-policy"), csp);
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
});
