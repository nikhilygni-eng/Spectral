// Authored by Claude (V6). Intake of a frozen-kit ZIP. ALL fixtures here are SYNTHETIC kits built
// in a temp dir — they test the plumbing only and are not, and must never be reported as, the
// real Spectral benchmark kit v1.1.1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, statSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { intake, reportMarkdown, sha256File, KIT_V111_ZIP_SHA256 } from "../src/intake.ts";
import { KitIntegrityError } from "../src/frozen-kit.ts";

const BIN = process.env.NGSPICE_BIN || "ngspice";
const HAVE = spawnSync(BIN, ["--version"], { encoding: "utf8" }).status === 0;
if (!HAVE && process.env.REQUIRE_NGSPICE === "1") throw new Error(`REQUIRE_NGSPICE=1 but ${BIN} is not runnable`);
const real = HAVE ? test : test.skip;
const h = (s: string) => createHash("sha256").update(s).digest("hex");

/** Build a synthetic kit folder (inside a top-level dir, as real ZIPs often are) and zip it. */
function makeZip(o: { keyShape?: "json" | "csv"; tamper?: boolean; manifest?: "json" | "text"; extra?: (dir: string) => void } = {}) {
  const work = mkdtempSync(join(tmpdir(), "synthkit-"));
  const top = join(work, "SYNTHETIC_kit"); mkdirSync(join(top, "netlists"), { recursive: true });
  const files: Record<string, string> = {
    "netlists/div.cir": "* SYNTHETIC divider\nV1 in 0 DC 10\nR1 in out 1k\nR2 out 0 1k\n.op\n.end\n",
    "netlists/rc.cir": "* SYNTHETIC rc\nV1 in 0 PULSE(0 5 0 1u 1u 10m 0)\nR1 in out 1k\nC1 out 0 1u\n.tran 10u 5m\n.end\n",
    "netlists/diode.cir": "* SYNTHETIC diode\nV1 a 0 DC 5\nR1 a b 1k\nD1 b 0 DMOD\n.model DMOD D\n.op\n.end\n",
  };
  files[o.keyShape === "csv" ? "answer_key.csv" : "answers.json"] = o.keyShape === "csv"
    ? "circuit,quantity,value,tol\ndiv,V(out),5,0.001\n"
    : JSON.stringify({ answers: [
      { id: "div-out", netlist: "netlists/div.cir", node: "out", analysis: { type: "op" }, expected: 5, tolerance: 0.001 },
      { id: "rc-3ms", netlist: "netlists/rc.cir", node: "out", analysis: { type: "tran", step: 1e-5, stop: 5e-3 }, at: 3e-3, expected: 5 * (1 - Math.exp(-3)), tolerance: 0.01 },
      { id: "div-wrong", netlist: "netlists/div.cir", node: "out", analysis: { type: "op" }, expected: 4, tolerance: 0.001 },
      { id: "diode-b", netlist: "netlists/diode.cir", node: "b", analysis: { type: "op" }, expected: 0.7, tolerance: 0.2 },
    ] });
  for (const [p, c] of Object.entries(files)) writeFileSync(join(top, p), c);
  const sums = Object.entries(files).map(([p, c]) => ({ path: p, sha256: h(c) }));
  if (o.manifest === "text") writeFileSync(join(top, "SHA256SUMS"), sums.map((s) => `${s.sha256}  ${s.path}`).join("\n") + "\n");
  else writeFileSync(join(top, "SHA256SUMS.json"), JSON.stringify({ files: sums }));
  if (o.tamper) writeFileSync(join(top, "netlists/div.cir"), files["netlists/div.cir"].replace("1k", "2k"));
  o.extra?.(top);
  const zip = join(work, "kit.zip");
  const r = spawnSync("zip", ["-qry", zip, "SYNTHETIC_kit"], { cwd: work });
  if (r.status !== 0) { // no zip binary: use python
    spawnSync("python3", ["-I", "-c", "import shutil,sys;shutil.make_archive(sys.argv[1][:-4],'zip',sys.argv[2],'SYNTHETIC_kit')", zip, work]);
  }
  return { zip, work, out: join(work, "frozen", "kit"), results: join(work, "results") };
}

test("intake constant is the owner-provided v1.1.1 ZIP SHA-256", () => {
  assert.equal(KIT_V111_ZIP_SHA256, "97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a");
});

test("wrong ZIP checksum: stops before extracting anything", async () => {
  const k = makeZip();
  await assert.rejects(intake(k.zip, { out: k.out }), (e: Error) => e instanceof KitIntegrityError && /SHA-256 mismatch/.test(e.message) && /Nothing was extracted/.test(e.message));
  assert.equal(existsSync(k.out), false);
});

test("tampered file inside a correctly-hashed ZIP: internal verification stops the intake", async () => {
  const k = makeZip({ tamper: true });
  await assert.rejects(intake(k.zip, { out: k.out, expectedSha256: sha256File(k.zip) }), /checksum mismatch/);
});

test("zip-slip and symlink entries are refused before extraction", async () => {
  const work = mkdtempSync(join(tmpdir(), "slip-"));
  const zip = join(work, "evil.zip");
  spawnSync("python3", ["-I", "-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],'w');z.writestr('../escape.txt','x');z.close()", zip]);
  await assert.rejects(intake(zip, { out: join(work, "o"), expectedSha256: sha256File(zip) }), /unsafe entries/);
  assert.equal(existsSync(join(work, "escape.txt")), false);
  const k = makeZip({ extra: (top) => symlinkSync("/etc/hostname", join(top, "link")) });
  await assert.rejects(intake(k.zip, { out: k.out, expectedSha256: sha256File(k.zip) }), /unsafe entries/);
});

test("refuses to overwrite an existing frozen kit directory", async () => {
  const k = makeZip(); mkdirSync(k.out, { recursive: true });
  await assert.rejects(intake(k.zip, { out: k.out, expectedSha256: sha256File(k.zip) }), /refusing to overwrite/);
});

test("unknown answer-key format: verified and frozen, but ADAPTER_NEEDED and nothing evaluated", async () => {
  const k = makeZip({ keyShape: "csv", manifest: "text" });
  const r = await intake(k.zip, { out: k.out, expectedSha256: sha256File(k.zip), ngspiceBin: BIN });
  assert.equal(r.status, "ADAPTER_NEEDED");
  assert.equal(r.evaluation, undefined);
  assert.deepEqual(r.integrity, { ok: 4, total: 4 });
  assert.equal(r.manifest, "SYNTHETIC_kit/SHA256SUMS");
  assert.ok(r.answerKeys.some((x) => x.path === "answer_key.csv" && /circuit,quantity/.test(x.head)));
  const md = reportMarkdown(r);
  assert.match(md, /ADAPTER_NEEDED/); assert.match(md, /4\/4 verified/); assert.doesNotMatch(md, /\| ngspice \| \d/);
  // frozen: every file read-only
  for (const f of ["SYNTHETIC_kit/answer_key.csv", "SYNTHETIC_kit/netlists/div.cir"]) assert.equal(statSync(join(k.out, f)).mode & 0o222, 0, f);
});

real("known key shape: both engines evaluated; exact counts; discrepancy and unsupported kept separate; kit unchanged", async () => {
  const k = makeZip();
  const zipSha = sha256File(k.zip);
  const r = await intake(k.zip, { out: k.out, expectedSha256: zipSha, ngspiceBin: BIN });
  assert.equal(r.status, "EVALUATED");
  const e = r.evaluation!;
  assert.equal(e.answers, 4);
  assert.deepEqual(e.ngspice, { match: 3, discrepancy: 1, unsupported: 0, failed: 0 }); // div-wrong is a discrepancy, never "fixed"
  assert.deepEqual(e.preview, { match: 2, discrepancy: 1, unsupported: 1, failed: 0 }); // the diode is unsupported in preview
  const wrong = e.results.find((x) => x.id === "div-wrong" && x.engine === "ngspice")!;
  assert.equal(wrong.expected, 4); assert.ok(Math.abs(wrong.got! - 5) < 1e-6);
  assert.equal(sha256File(k.zip), zipSha);
  const key = JSON.parse(readFileSync(join(k.out, "SYNTHETIC_kit/answers.json"), "utf8"));
  assert.equal(key.answers[2].expected, 4, "answer key untouched");
  const md = reportMarkdown(r);
  assert.match(md, /\| ngspice \| 3 \| 1 \| 0 \| 0 \|/); assert.match(md, /div-wrong/); assert.match(md, /photo recognition/);
});
