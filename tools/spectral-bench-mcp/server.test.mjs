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
