// Authored by Claude (V8). The 30-photo kit tooling and the runner's spend/auth gates.
// Images here are SYNTHETIC fixtures that test the TOOLS only. They are never a benchmark, and the
// attestation flag is passed only because these are throwaway test folders.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, statSync, chmodSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer, type Server } from "node:http";
import sharp from "sharp";
import { init, freeze, check } from "../bench/kit.ts";
import { makeServer } from "../server/server.ts";
import { WIRE_RC, apiResponse } from "./fixtures.ts";

const here = dirname(fileURLToPath(import.meta.url));
const photo = (w: number, h: number, shade: string) => sharp({ create: { width: w, height: h, channels: 3, background: shade } }).jpeg().toBuffer();
const DIV = "* divider\nV1 a 0 DC 5\nR1 a b 1k\nR2 b 0 1k\n.op\n.end\n";

async function kit(n = 3, o: { tiny?: boolean; badRef?: boolean; dup?: boolean; noCapture?: string; placeholder?: boolean; orphanRef?: boolean } = {}) {
  const dir = join(mkdtempSync(join(tmpdir(), "kit-")), "photos-kit");
  init(dir);
  const rows = ["id,device,date,conditions"];
  for (let i = 1; i <= n; i++) {
    const id = `photo-0${i}`;
    writeFileSync(join(dir, "photos", `${id}.jpg`), await photo(o.tiny && i === 1 ? 400 : 1600, o.tiny && i === 1 ? 300 : 900, o.dup ? "#eeeeee" : `#${(0x101010 * i).toString(16).padStart(6, "0")}`));
    writeFileSync(join(dir, "references", `${id}.cir`), o.badRef && i === 2 ? "* short\nV1 a 0 DC 5\nV2 a 0 DC 3\n.op\n.end\n" : DIV);
    if (o.noCapture !== id) rows.push(`${id},${o.placeholder && i === 1 ? "<phone model>" : "Pixel 7"},2026-11-26,desk lamp`);
  }
  if (o.orphanRef) writeFileSync(join(dir, "references", "photo-99.cir"), DIV);
  writeFileSync(join(dir, "capture.csv"), rows.join("\n") + "\n");
  return dir;
}

test("init: scaffolds folders, capture.csv and the capture protocol; never overwrites", async () => {
  const dir = join(mkdtempSync(join(tmpdir(), "kit-")), "k");
  init(dir);
  for (const f of ["photos", "references", "capture.csv", "PROTOCOL.md"]) assert.ok(existsSync(join(dir, f)), f);
  assert.match(readFileSync(join(dir, "PROTOCOL.md"), "utf8"), /Do not use Spectral's output to write a reference/);
  assert.throws(() => init(dir), /not empty; refusing to overwrite/);
});

test("freeze: refuses without the real-photo attestation, with placeholders, gaps, orphans or duplicates", async () => {
  assert.throws(() => freeze("/nonexistent", { attestRealPhotos: false }), /--i-attest-real-photos/);
  await assert.rejects(async () => freeze(await kit(3, { placeholder: true }), { attestRealPhotos: true }), /placeholder/);
  await assert.rejects(async () => freeze(await kit(3, { noCapture: "photo-02" }), { attestRealPhotos: true }), /photo-02: no row in capture.csv/);
  await assert.rejects(async () => freeze(await kit(3, { orphanRef: true }), { attestRealPhotos: true }), /photo-99: reference without a photo/);
  await assert.rejects(async () => freeze(await kit(3, { dup: true }), { attestRealPhotos: true }), /identical to photo-01/);
});

test("freeze: hashes every file into manifest.json, makes the kit read-only, and never refreezes", async () => {
  const dir = await kit(3);
  const r = freeze(dir, { attestRealPhotos: true });
  assert.equal(r.entries, 3); assert.equal(r.partial, true);
  const m = JSON.parse(readFileSync(r.manifestPath, "utf8"));
  assert.equal(m.entries[0].source, "real-photo"); assert.equal(m.entries[0].synthetic, false);
  assert.match(m.entries[0].photoSha256, /^[0-9a-f]{64}$/); assert.equal(m.entries[0].capture.device, "Pixel 7");
  for (const f of ["manifest.json", "capture.csv", "photos/photo-01.jpg", "references/photo-01.cir"]) assert.equal(statSync(join(dir, f)).mode & 0o222, 0, `${f} writable`);
  assert.throws(() => freeze(dir, { attestRealPhotos: true }), /already exists: this kit is frozen/);
});

test("check: a sound kit is ready (PARTIAL below 30) with the exact number of paid calls stated", async () => {
  const dir = await kit(3); freeze(dir, { attestRealPhotos: true });
  const r = await check(dir, { reads: 2 });
  assert.equal(r.ready, true, r.problems.join("; ")); assert.equal(r.partial, true); assert.equal(r.calls, 6);
  assert.ok(r.warnings.some((w) => /PARTIAL: 3 of 30/.test(w)));
  assert.ok(r.warnings.some((w) => /no camera metadata/.test(w)));
});

test("check: tampering, tiny photos and invalid references are problems, found offline", async () => {
  const tampered = await kit(3); freeze(tampered, { attestRealPhotos: true });
  chmodSync(join(tampered, "photos", "photo-02.jpg"), 0o644); writeFileSync(join(tampered, "photos", "photo-02.jpg"), await photo(1600, 900, "#123456"));
  const t = await check(tampered);
  assert.equal(t.ready, false); assert.ok(t.problems.some((p) => /SHA-256 mismatch/.test(p)), t.problems.join("; "));
  const tiny = await kit(3, { tiny: true }); freeze(tiny, { attestRealPhotos: true });
  assert.ok((await check(tiny)).problems.some((p) => /only 400px/.test(p)));
  const bad = await kit(3, { badRef: true }); freeze(bad, { attestRealPhotos: true });
  assert.ok((await check(bad)).problems.some((p) => /photo-02: reference is not a valid circuit/.test(p)));
});

// ---------------- runner CLI: refuses before spending; signs in to a protected server
let upstreamCalls = 0;
const upstream: Server = createServer((req, res) => { req.resume(); req.on("end", () => { upstreamCalls++; res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(apiResponse(WIRE_RC))); }); });
await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
const servers: Server[] = [];
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } upstream.closeAllConnections(); upstream.close(); });
async function server(auth = false) {
  const s = makeServer({ apiKey: "sk-test", baseUrl: `http://127.0.0.1:${(upstream.address() as { port: number }).port}`, log: () => {}, rate: { capacity: 100, refillPerSec: 100 }, ...(auth ? { auth: { passcode: "bench-passcode-123", secret: "s".repeat(40) } } : {}) });
  servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}/api/recognize`;
}
function runCli(args: string[], env: Record<string, string> = {}): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ["--import", "tsx", join(here, "../bench/run.ts"), ...args], { cwd: join(here, ".."), env: { ...process.env, ...env } });
    let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
    c.on("exit", (code) => resolve({ code, out }));
  });
}

test("runner: an invalid manifest is refused before any network call", async () => {
  const dir = await kit(3); freeze(dir, { attestRealPhotos: true });
  upstreamCalls = 0;
  const r = await runCli(["--manifest", join(dir, "manifest.json"), "--out", join(dir, "out"), "--endpoint", await server(), "--confirm-spend"]); // 3 ≠ 30 and no --allow-partial
  assert.equal(r.code, 1, r.out); assert.match(r.out, /needs exactly 30 photos/); assert.equal(upstreamCalls, 0);
});

test("runner: states the paid calls and sends nothing without --confirm-spend", async () => {
  const dir = await kit(3); freeze(dir, { attestRealPhotos: true });
  upstreamCalls = 0;
  const r = await runCli(["--manifest", join(dir, "manifest.json"), "--out", join(dir, "out"), "--endpoint", await server(), "--allow-partial"]);
  assert.equal(r.code, 4, r.out); assert.match(r.out, /makes 3 paid vision call\(s\)/); assert.match(r.out, /Nothing was sent/); assert.equal(upstreamCalls, 0);
});

test("runner: a protected server needs --passcode-env; with it, the run signs in and completes (PARTIAL)", async () => {
  const dir = await kit(3); freeze(dir, { attestRealPhotos: true });
  const ep = await server(true);
  upstreamCalls = 0;
  const no = await runCli(["--manifest", join(dir, "manifest.json"), "--out", join(dir, "out"), "--endpoint", ep, "--allow-partial", "--confirm-spend"]);
  assert.equal(no.code, 5, no.out); assert.match(no.out, /needs the access passcode/); assert.equal(upstreamCalls, 0);
  const yes = await runCli(["--manifest", join(dir, "manifest.json"), "--out", join(dir, "out"), "--endpoint", ep, "--allow-partial", "--confirm-spend", "--passcode-env", "BENCH_PASS"], { BENCH_PASS: "bench-passcode-123" });
  assert.equal(yes.code, 0, yes.out); assert.equal(upstreamCalls, 3);
  const md = readFileSync(join(dir, "out", "report.md"), "utf8");
  assert.match(md, /PARTIAL TRIAL RUN — NOT THE BENCHMARK RESULT/);
  assert.doesNotMatch(yes.out + md, /bench-passcode-123/, "the passcode never appears in output or the report");
});
