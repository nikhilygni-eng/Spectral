// Authored by Claude. Frozen-kit integration tests on a SYNTHETIC kit created in a temp dir at test time.
// These test the integrity/evaluation plumbing ONLY. They are not the frozen benchmark and produce no results about it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { verifyKit, evaluateKit, jsonAnswerKeyAdapter, KitIntegrityError, readChecksums } from "../src/frozen-kit.ts";
import { ngspiceVersion } from "../../sim/src/ngspice.ts";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
function kit(answers: object[], extraNetlist?: [string, string]) {
  const dir = mkdtempSync(join(tmpdir(), "synthetic-kit-"));
  mkdirSync(join(dir, "netlists"));
  const files: Record<string, string> = {
    "netlists/div.cir": "* divider\nV1 in 0 DC 10\nR1 in out 1k\nR2 out 0 1k\n.op\n.end\n",
    "netlists/rc.cir": "* rc\nV1 in 0 PULSE(0 5 0 1u 1u 1 0)\nR1 in out 1k\nC1 out 0 1u\n.tran 2u 5m\n.end\n",
    "netlists/diode.cir": "* diode\nV1 a 0 DC 5\nR1 a b 1k\nD1 b 0 dmod\n.model dmod D\n.op\n.end\n",
    "answers.json": JSON.stringify({ answers }),
  };
  if (extraNetlist) files[extraNetlist[0]] = extraNetlist[1];
  for (const [p, c] of Object.entries(files)) writeFileSync(join(dir, p), c);
  writeFileSync(join(dir, "SHA256SUMS.json"), JSON.stringify({ files: Object.entries(files).map(([path, c]) => ({ path, sha256: sha(c) })) }));
  return dir;
}
const A = [
  { id: "div-out", netlist: "netlists/div.cir", node: "out", analysis: { type: "op" }, expected: 5, tolerance: 0.001 },
  { id: "rc-1tau", netlist: "netlists/rc.cir", node: "out", analysis: { type: "tran", step: 2e-6, stop: 5e-3 }, at: 1e-3, expected: 3.1606, tolerance: 0.01 },
  { id: "diode-b", netlist: "netlists/diode.cir", node: "b", analysis: { type: "op" }, expected: 0.7, tolerance: 0.2 },
];

test("checksums: both JSON shapes accepted; any change aborts before evaluation", async () => {
  const d = kit(A);
  assert.equal(verifyKit(d).ok, 4);
  writeFileSync(join(d, "SHA256SUMS.alt.json"), JSON.stringify(Object.fromEntries(readChecksums(d).map((f) => [f.path, f.sha256]))));
  assert.equal(verifyKit(d, "SHA256SUMS.alt.json").ok, 4);
  writeFileSync(join(d, "answers.json"), readFileSync(join(d, "answers.json"), "utf8").replace('"expected":5', '"expected":6'));
  await assert.rejects(evaluateKit(d, jsonAnswerKeyAdapter()), (e: Error) => e instanceof KitIntegrityError && /answers\.json: checksum mismatch/.test(e.message));
});

test("paths outside the kit are refused", () => {
  const d = kit(A);
  writeFileSync(join(d, "SHA256SUMS.json"), JSON.stringify({ files: [{ path: "../../etc/passwd", sha256: "0".repeat(64) }] }));
  assert.throws(() => verifyKit(d), /path outside kit/);
});

test("the kit is never written to during evaluation", async () => {
  const d = kit(A);
  const before = statSync(join(d, "answers.json")).mtimeMs;
  await evaluateKit(d, jsonAnswerKeyAdapter());
  assert.equal(statSync(join(d, "answers.json")).mtimeMs, before);
  assert.equal(verifyKit(d).ok, 4);
});

test("an answer key without tolerances is refused (tolerances come from the kit, never invented)", () => {
  const d = kit([{ id: "x", netlist: "netlists/div.cir", node: "out", analysis: { type: "op" }, expected: 5 }]);
  assert.throws(() => jsonAnswerKeyAdapter()(d), /no tolerance/);
});

test("preview engine: matches, unsupported (diode) reported separately from failures", async () => {
  const r = await evaluateKit(kit(A), jsonAnswerKeyAdapter(), { ngspiceBin: "/nonexistent" });
  assert.equal(r.preview.match, 2, JSON.stringify(r.results));
  assert.equal(r.preview.unsupported, 1);
  assert.equal(r.preview.failed, 0);
  assert.equal(r.ngspice.unsupported, 3, "no ngspice -> unsupported, not failed");
});

test("a wrong expected value is reported as a discrepancy, never corrected", async () => {
  const wrong = A.map((x) => (x.id === "div-out" ? { ...x, expected: 4 } : x));
  const r = await evaluateKit(kit(wrong), jsonAnswerKeyAdapter(), { ngspiceBin: "/nonexistent" });
  const d = r.results.find((x) => x.id === "div-out" && x.engine === "preview")!;
  assert.equal(d.outcome, "discrepancy"); assert.equal(d.expected, 4); assert.equal(d.got, 5);
});

const real = (await ngspiceVersion()) ? test : test.skip;
real("native ngspice evaluates all three, including the diode the preview solver can't", async () => {
  const r = await evaluateKit(kit(A), jsonAnswerKeyAdapter());
  assert.equal(r.ngspice.match, 3, JSON.stringify(r.results.filter((x) => x.engine === "ngspice")));
});
