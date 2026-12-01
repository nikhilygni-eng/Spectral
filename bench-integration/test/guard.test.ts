// The Kiro frozen-kit guard (.kiro/hooks/frozen-kit-guard.json) against the REAL v1.1.1 archive.
// Modified copies are throwaway files in a temp dir; the official archive is only read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { KIT_V111_ZIP_SHA256, verifyArchive } from "../src/intake.ts";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const OFFICIAL = join(REPO, "bench/incoming/Spectral_benchmark_kit_v1.1.1.zip");
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const hook = JSON.parse(readFileSync(join(REPO, ".kiro/hooks/frozen-kit-guard.json"), "utf8")).hooks[0];
const shell = (cmd: string) => spawnSync("sh", ["-c", cmd], { cwd: REPO, encoding: "utf8" });

test("the hook's exact command accepts the official archive and writes nothing", () => {
  assert.equal(hook.matcher, "^bench/");
  assert.match(hook.action.command, /^npm run --silent bench:intake -- bench\/incoming\/Spectral_benchmark_kit_v1\.1\.1\.zip --verify$/);
  const frozenBefore = existsSync(join(REPO, "bench/frozen"));
  const r = shell(hook.action.command);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`VERIFIED .*SHA-256 ${KIT_V111_ZIP_SHA256} matches the pin; 37 entries; answer key verified`));
  assert.equal(existsSync(join(REPO, "bench/frozen")), frozenBefore, "nothing extracted");
  assert.equal(sha(readFileSync(OFFICIAL)), KIT_V111_ZIP_SHA256, "official archive unchanged");
});

test("the guard rejects a modified throwaway copy of the archive", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-"));
  try {
    const copy = join(dir, "Spectral_benchmark_kit_v1.1.1.zip");
    copyFileSync(OFFICIAL, copy);
    const b = readFileSync(copy); b[b.length >> 1] ^= 0x01; writeFileSync(copy, b);
    const r = shell(hook.action.command.replace("bench/incoming/Spectral_benchmark_kit_v1.1.1.zip", copy));
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /FROZEN KIT CHECK FAILED: ZIP SHA-256 mismatch/);
    assert.throws(() => verifyArchive(copy, { extracted: null }), /SHA-256 mismatch/);
    assert.throws(() => verifyArchive(join(dir, "absent.zip"), { extracted: null }), /Archive not found/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the guard checks an extracted copy file by file against the archive", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-x-"));
  try {
    const x = join(dir, "v1.1.1");
    assert.equal(spawnSync("python3", ["-I", "-c", "import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", OFFICIAL, x]).status, 0);
    const ok = verifyArchive(OFFICIAL, { extracted: x });
    assert.deepEqual([ok.entries, ok.extractedChecked, ok.answerKey], [37, 37, "verified"]);
    const cli = shell(`npm run --silent bench:intake -- bench/incoming/Spectral_benchmark_kit_v1.1.1.zip --verify --extracted ${x}`);
    assert.equal(cli.status, 0, cli.stderr); assert.match(cli.stdout, /37\/37 files identical/);
    writeFileSync(join(x, "ground_truth/answer_key.json"), readFileSync(join(x, "ground_truth/answer_key.json"), "utf8").replace("0.1", "0.2"));
    rmSync(join(x, "manifest.json"));
    writeFileSync(join(x, "extra.txt"), "added");
    assert.throws(() => verifyArchive(OFFICIAL, { extracted: x }), (e: Error) =>
      /answer_key\.json: differs from the archive/.test(e.message) && /manifest\.json: missing/.test(e.message) && /extra\.txt: not in the archive/.test(e.message));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
