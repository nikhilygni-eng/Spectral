// Proves the bundle audit catches what it must exclude (authored by Claude). Each case copies the
// good ZIP, plants one forbidden item, and expects verify-bundle.mjs to fail with the right reason.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const good = join(here, "..", "..", "dist-release", "Spectral_Judge_Release.zip");
const verify = (zip) => spawnSync(process.execPath, [join(here, "verify-bundle.mjs"), zip], { encoding: "utf8" });
assert.equal(verify(good).status, 0, "the real bundle passes");
const kitLine = execFileSync("python3", ["-I", "-c", `import zipfile,sys; k=zipfile.ZipFile(sys.argv[1]); print([l for l in k.read("ground_truth/netlists/T05.cir").decode().splitlines() if l[:1]=="R"][0].strip())`,
  join(here, "..", "..", "bench/incoming/Spectral_benchmark_kit_v1.1.1.zip")], { encoding: "utf8" }).trim();
const cases = [
  ["frozen archive", "bench/incoming/kit.zip", "x", /excluded path present: bench\/incoming\/kit\.zip/],
  ["answer key", "ground_truth/answer_key.json", '{"x":1}', /excluded path present: ground_truth\/answer_key\.json/],
  ["photo", "photos/T01_A.jpg", "x", /excluded path present: photos\/T01_A\.jpg/],
  ["credentials", ".env", "SPECTRAL_VISION_API_KEY=x", /excluded path present: \.env/],
  ["internal report", "HANDOFF_REPORT_V9.md", "x", /excluded path present: HANDOFF_REPORT_V9\.md/],
  ["answer-key fields", "core/src/leak.ts", '{"expected_verdict": "correct"}', /answer-key fields/],
  ["frozen netlist line", "core/src/leak2.ts", `// ${kitLine}`, /frozen benchmark line/],
  // Assembled at run time, so no key-shaped literal sits in the repository (CI greps for them).
  ["key-shaped secret", "core/src/leak3.ts", `const k = '${["sk", "ant", "api03"].join("-")}-${"x".repeat(24)}';`, /credential-like string/],
  ["private preview link", "core/src/leak4.ts", "// https://claude.ai/artifact/abc", /private preview link/],
  // .kiro regressions: a hook that needs unshipped tests, and the kit guard switched on by default.
  ["unshipped-test hook", ".kiro/hooks/recognition-tests.json", JSON.stringify({ version: "v1", hooks: [{ name: "r", trigger: "PostFileSave", action: { type: "command", command: "npm run test:recognition" }, enabled: true }] }), /npm script test:recognition not in package\.json/],
  ["kit guard enabled", ".kiro/hooks/frozen-kit-guard.json", JSON.stringify({ version: "v1", hooks: [{ name: "Frozen benchmark guard (OPTIONAL)", trigger: "PostFileSave", action: { type: "command", command: "npm run --silent check:frozen-kit" }, enabled: true }] }), /frozen-kit guard must be optional and disabled/],
  // IBM Plex Mono has a Reserved Font Name: a modified (e.g. subset) copy must not ship under that name.
  ["modified Plex font", "prototype/fonts/IBMPlexMono-Regular.woff2", "wOF2 subset", /IBMPlexMono-Regular\.woff2 is not IBM's unmodified upstream file/],
  ["old Plex subset", "prototype/fonts/IBMPlexMono-Regular.woff", "wOFF", /old IBM Plex Mono subset/],
];
const dir = mkdtempSync(join(tmpdir(), "bundle-neg-"));
try {
  for (const [name, path, body, expect] of cases) {
    const bad = join(dir, `${name.replace(/\W+/g, "-")}.zip`);
    execFileSync("python3", ["-I", "-W", "ignore", "-c", `
import sys, zipfile
src, out, name, body = sys.argv[1:5]
with zipfile.ZipFile(src) as a, zipfile.ZipFile(out, "w") as b:
    for i in a.infolist(): b.writestr(i, a.read(i))
    b.writestr("Spectral_Judge_Release/" + name, body)
`, good, bad, path, body]);
    const r = verify(bad);
    assert.equal(r.status, 1, `${name}: the audit must fail`);
    assert.match(r.stdout, expect, name);
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`Bundle audit negative tests: ${cases.length}/${cases.length} planted items caught.`);
