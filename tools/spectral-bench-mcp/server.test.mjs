// Authored by Claude. Uses a SYNTHETIC fixture created in a temp dir — not the real benchmark.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseManifest } from "./server.mjs";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "server.mjs");
const sha = (s) => createHash("sha256").update(s).digest("hex");

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "bench-fixture-"));
  mkdirSync(join(root, "netlists"));
  const files = { "netlists/divider.cir": "* synthetic\nV1 in 0 DC 10\nR1 in out 1k\nR2 out 0 1k\n.op\n.end\n", "answers.json": '{"synthetic":true}\n' };
  for (const [p, c] of Object.entries(files)) writeFileSync(join(root, p), c);
  writeFileSync(join(root, "SHA256SUMS"), Object.entries(files).map(([p, c]) => `${sha(c)}  ${p}`).join("\n") + "\n");
  writeFileSync(join(tmpdir(), "outside-secret.txt"), "secret");
  return root;
}

function session(env) {
  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const waiting = new Map();
  child.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      const m = JSON.parse(line);
      waiting.get(m.id)?.(m); waiting.delete(m.id);
    }
  });
  let n = 0;
  const rpc = (method, params) => new Promise((res) => { const id = ++n; waiting.set(id, res); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  const call = async (name, args = {}) => {
    const r = await rpc("tools/call", { name, arguments: args });
    return { isError: r.result.isError, text: r.result.content[0].text };
  };
  return { rpc, call, close: () => child.kill() };
}

test("parseManifest accepts sha256sum and JSON formats", () => {
  const h = "a".repeat(64);
  assert.deepEqual(parseManifest(`${h}  x.cir\n${h} *y.cir\n`), [{ path: "x.cir", sha256: h }, { path: "y.cir", sha256: h }]);
  assert.deepEqual(parseManifest(JSON.stringify({ files: [{ path: "z", sha256: h.toUpperCase() }] })), [{ path: "z", sha256: h }]);
  assert.throws(() => parseManifest("not a manifest line"));
});

test("MCP handshake, list, verify, read, tamper detection, traversal refusal, missing ngspice", async () => {
  const root = fixture();
  const s = session({ SPECTRAL_BENCH_ROOT: root, NGSPICE_BIN: "/nonexistent/ngspice" });
  try {
    const init = await s.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
    assert.equal(init.result.serverInfo.name, "spectral-bench");
    const tools = (await s.rpc("tools/list", {})).result.tools.map((t) => t.name);
    assert.deepEqual(tools, ["bench_list", "bench_verify", "bench_read", "bench_run_ngspice"]);

    const list = JSON.parse((await s.call("bench_list")).text);
    assert.deepEqual(list.files.sort(), ["answers.json", "netlists/divider.cir"]);

    let v = JSON.parse((await s.call("bench_verify")).text);
    assert.equal(v.ok, 2); assert.equal(v.failed, 0);

    const rd = JSON.parse((await s.call("bench_read", { path: "netlists/divider.cir" })).text);
    assert.match(rd.text, /R2 out 0 1k/);

    writeFileSync(join(root, "answers.json"), '{"synthetic":false}\n');
    v = JSON.parse((await s.call("bench_verify")).text);
    assert.equal(v.failed, 1);
    assert.equal(v.results.find((r) => r.path === "answers.json").status, "mismatch");

    for (const p of ["../outside-secret.txt", "/etc/passwd", "netlists/../../outside-secret.txt", "unlisted.txt"]) {
      const r = await s.call("bench_read", { path: p });
      assert.equal(r.isError, true, p);
    }

    symlinkSync(join(tmpdir(), "outside-secret.txt"), join(root, "link.txt"));
    writeFileSync(join(root, "SHA256SUMS"), `${sha("secret")}  link.txt\n`);
    const esc = await s.call("bench_read", { path: "link.txt" });
    assert.equal(esc.isError, true, "symlink escape must be refused");
    assert.match(esc.text, /escapes/);

    const ng = await s.call("bench_run_ngspice", { netlist: "* t\nR1 a 0 1\n.end\n" });
    assert.equal(ng.isError, true);
    assert.match(ng.text, /ngspice not found/);

    const both = await s.call("bench_run_ngspice", {});
    assert.equal(both.isError, true);

    const unknown = await s.rpc("nope/method", {});
    assert.equal(unknown.error.code, -32601);
  } finally {
    s.close();
  }
});

test("missing SPECTRAL_BENCH_ROOT gives a clear tool error, not a crash", async () => {
  const env = { ...process.env }; delete env.SPECTRAL_BENCH_ROOT;
  const s = session({ SPECTRAL_BENCH_ROOT: "" });
  try {
    await s.rpc("initialize", {});
    const r = await s.call("bench_verify");
    assert.equal(r.isError, true);
    assert.match(r.text, /SPECTRAL_BENCH_ROOT/);
  } finally {
    s.close();
  }
});

// ---------- Archive mode against the REAL frozen v1.1.1 kit, configured exactly as .kiro/settings/mcp.json.
import { readFileSync, copyFileSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OFFICIAL = join(REPO, "bench/incoming/Spectral_benchmark_kit_v1.1.1.zip");
const PIN = "97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a";
function kiroEnv(overrides = {}) {
  const cfg = JSON.parse(readFileSync(join(REPO, ".kiro/settings/mcp.json"), "utf8")).mcpServers["spectral-bench"];
  assert.deepEqual([cfg.command, ...cfg.args], ["node", "tools/spectral-bench-mcp/server.mjs"]);
  const env = Object.fromEntries(Object.entries(cfg.env).map(([k, v]) => [k, v.replaceAll("${workspaceFolder}", REPO)]));
  return { ...env, ...overrides };
}
const zipHashes = (zip) => JSON.parse(spawnSync("python3", ["-I", "-c", `import hashlib,json,sys,zipfile
z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({i.filename: hashlib.sha256(z.read(i)).hexdigest() for i in z.infolist() if not i.is_dir()}))`, zip], { encoding: "utf8" }).stdout);
const ngspiceAvailable = spawnSync(process.env.NGSPICE_BIN || "ngspice", ["--version"], { stdio: "ignore" }).status === 0;

test("archive mode (as configured in .kiro/settings/mcp.json): the official kit verifies, lists and reads", async () => {
  assert.equal(sha(readFileSync(OFFICIAL)), PIN, "official archive unchanged");
  const env = kiroEnv({ SPECTRAL_BENCH_ROOT: join(tmpdir(), "no-extracted-copy-here"), NGSPICE_BIN: process.env.NGSPICE_BIN || "ngspice" });
  assert.equal(env.SPECTRAL_BENCH_ARCHIVE, OFFICIAL);
  assert.equal(env.SPECTRAL_BENCH_ARCHIVE_SHA256, PIN);
  const s = session(env);
  try {
    assert.equal((await s.rpc("initialize", {})).result.serverInfo.version, "0.2.0");
    const v = JSON.parse((await s.call("bench_verify")).text);
    assert.deepEqual([v.source, v.archiveSha256, v.pinned, v.total, v.failed, v.extracted], ["archive", PIN, PIN, 37, 0, null]);
    const files = JSON.parse((await s.call("bench_list")).text).files;
    assert.equal(files.length, 37);
    for (const f of ["manifest.json", "kiro/recognition_prompt_v2.md", "ground_truth/netlists/T05.cir", "print/Spectral_worksheets_15_circuits.pdf"]) assert.ok(files.includes(f), f);
    const prompt = JSON.parse((await s.call("bench_read", { path: "kiro/recognition_prompt_v2.md" })).text);
    assert.equal(sha(prompt.text), zipHashes(OFFICIAL)["kiro/recognition_prompt_v2.md"], "read straight from the verified archive");
    for (const p of ["../README.md", "/etc/passwd", "ground_truth/../../x", "not/in/archive.txt"]) assert.equal((await s.call("bench_read", { path: p })).isError, true, p);
    const ng = await s.call("bench_run_ngspice", { path: "ground_truth/netlists/D01.cir" });
    if (ngspiceAvailable) { assert.equal(ng.isError, false, ng.text); assert.equal(JSON.parse(ng.text).exitCode, 0); }
    else assert.match(ng.text, /ngspice not found/);
  } finally { s.close(); }
});

test("archive mode: an extracted copy is checked file by file; a modified archive copy is refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bench-v111-"));
  try {
    const extracted = join(dir, "v1.1.1");
    assert.equal(spawnSync("python3", ["-I", "-c", "import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", OFFICIAL, extracted]).status, 0);
    let s = session(kiroEnv({ SPECTRAL_BENCH_ROOT: extracted }));
    try {
      let v = JSON.parse((await s.call("bench_verify")).text);
      assert.deepEqual([v.extracted, v.ok, v.failed], [extracted, 37, 0]);
      writeFileSync(join(extracted, "ground_truth/netlists/T05.cir"), "* edited\n.end\n");
      rmSync(join(extracted, "manifest.json"));
      v = JSON.parse((await s.call("bench_verify")).text);
      assert.equal(v.failed, 2);
      assert.equal(v.results.find((r) => r.path === "ground_truth/netlists/T05.cir").status, "mismatch");
      assert.equal(v.results.find((r) => r.path === "manifest.json").status, "missing");
    } finally { s.close(); }

    const copy = join(dir, "modified.zip");
    copyFileSync(OFFICIAL, copy);
    const bytes = readFileSync(copy); bytes[bytes.length >> 1] ^= 0xff; writeFileSync(copy, bytes);
    s = session(kiroEnv({ SPECTRAL_BENCH_ARCHIVE: copy, SPECTRAL_BENCH_ROOT: join(dir, "none") }));
    try {
      for (const [tool, args] of [["bench_verify", {}], ["bench_list", {}], ["bench_read", { path: "manifest.json" }]]) {
        const r = await s.call(tool, args);
        assert.equal(r.isError, true, tool); assert.match(r.text, /SHA-256 mismatch.*Refusing to read it/, tool);
      }
    } finally { s.close(); }
    s = session(kiroEnv({ SPECTRAL_BENCH_ARCHIVE_SHA256: "" }));
    try { assert.match((await s.call("bench_verify")).text, /must be the pinned 64-hex SHA-256/); } finally { s.close(); }
    assert.equal(sha(readFileSync(OFFICIAL)), PIN, "official archive unchanged");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
