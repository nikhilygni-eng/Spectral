// Builds the reviewable judge release bundle from an explicit ALLOWLIST (authored by Claude).
// Output: dist-release/Spectral_Judge_Release/ and dist-release/Spectral_Judge_Release.zip (git-ignored).
// Nothing is published. Never included: the frozen benchmark archive or answer key, bench/ and its
// tooling, photos or labels, credentials, internal reports, build outputs and node_modules.
// Usage: node scripts/release/build-bundle.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const NAME = "Spectral_Judge_Release";
const dist = join(repo, "dist-release"), stage = join(dist, NAME), zip = join(dist, `${NAME}.zip`);

/** Exactly what ships. Directories are copied whole; everything else in the repo is left out. */
export const ALLOW = [
  ".kiro",                                   // required by the rules, at the root
  "core/src", "core/test", "core/bench/match-perf.ts", "core/tsconfig.json",
  "sim/src", "sim/test", "sim/tsconfig.json",
  "recognition/src", "recognition/server",   // the server runs ngspice; recognition stays off without a key
  "prototype/src", "prototype/fonts", "prototype/build.mjs", "prototype/tsconfig.json",
  "prototype/e2e-demo.mts", "prototype/e2e-judge.mts", "prototype/e2e-hosted.mts", "prototype/demo-bridge.mts",
  "tools/spectral-bench-mcp/server.mjs",     // referenced by .kiro/settings/mcp.json (no benchmark data)
  // Genuine Kiro evidence and judge docs (added 2026-11-29; scanned by verify-bundle like everything else)
  "prototype/e2e-bridge-regrade.mts",
];
const sha = (b) => createHash("sha256").update(b).digest("hex");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

rmSync(stage, { recursive: true, force: true }); rmSync(zip, { force: true });
mkdirSync(stage, { recursive: true });
for (const a of ALLOW) cpSync(join(repo, a), join(stage, a), { recursive: true });

// The UI build embeds a link to the owner's private preview as its default "open standalone" target.
// The judge bundle carries no private links: the copied build.mjs defaults to none.
{
  const p = join(stage, "prototype/build.mjs"), src = readFileSync(p, "utf8");
  const from = 'const STANDALONE_DEFAULT = "https://claude.ai/artifact/A8GrtxBrb4x68TQTQdX46D";';
  if (!src.includes(from)) throw new Error("prototype/build.mjs changed: update the release packager");
  writeFileSync(p, src.replace(from, 'const STANDALONE_DEFAULT = ""; // judge release: no private preview link'));
}

// Release overlay (scripts/release/overlay/, mirrored into the bundle root): README, notices, the
// server launcher, helper scripts, and the .kiro hooks and MCP settings adapted to what ships here.
// The repository's own .kiro hooks and settings drive the private benchmark workflow, so they're
// replaced (not merged) in the bundle. Steering and specs ship unchanged.
rmSync(join(stage, ".kiro/hooks"), { recursive: true, force: true });
rmSync(join(stage, ".kiro/settings"), { recursive: true, force: true });
cpSync(join(repo, "scripts/release/overlay"), stage, { recursive: true });
cpSync(join(repo, "LICENSE"), join(stage, "LICENSE")); // MIT, approved by the owner 2026-11-27
const pkg = {
  name: "spectral-judge-release",
  version: "0.7.0-judge",
  private: true,
  type: "module",
  license: "MIT",
  description: "Spectral (Kiroween 2026) judge release: the app, its native-ngspice server and the built-in bridge demo. MIT licensed (see LICENSE); fonts and dependencies keep their own licenses (THIRD_PARTY_NOTICES.md).",
  scripts: {
    "build:ui": "cd prototype && SPECTRAL_STANDALONE_URL= bun build.mjs",
    // serve.mjs removes both vision-key variables before starting the server: no paid API, ever.
    server: "node serve.mjs",
    "test:core": "cd core && tsx --test test/*.test.ts",
    "test:sim": "cd sim && tsx --test --test-concurrency=1 test/*.test.ts",
    "test:demo": "cd prototype && tsx e2e-demo.mts",
    "test:judge": "cd prototype && tsx e2e-judge.mts",
    "test:hosted": "cd prototype && tsx e2e-hosted.mts",
    "check:secrets": "node scripts/check-secrets.mjs",
    "check:frozen-kit": "node scripts/frozen-kit-check.mjs",
    "check:kiro": "node scripts/check-kiro-config.mjs",
  },
  dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", sharp: "^0.35.4" },
  devDependencies: { tsx: "^4.19.0", typescript: "^5.6.0", "@types/node": "^22.0.0", "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0", playwright: "^1.48.0" },
};
writeFileSync(join(stage, "package.json"), JSON.stringify(pkg, null, 2) + "\n");

// Manifest: every file with its SHA-256 and the source commit.
const commit = (() => { try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(); } catch { return "unknown"; } })();
const files = walk(stage).map((p) => relative(stage, p).split("\\").join("/")).sort();
writeFileSync(join(stage, "RELEASE_MANIFEST.txt"),
  `# ${NAME}: built from commit ${commit}\n# ${files.length + 1} files (this manifest included). SHA-256 of each file:\n` +
  files.map((f) => `${sha(readFileSync(join(stage, f)))}  ${f}`).join("\n") + "\n");

// Deterministic ZIP (sorted entries, fixed timestamps).
const all = walk(stage).map((p) => relative(stage, p).split("\\").join("/")).sort();
execFileSync("python3", ["-I", "-c", `
import os, sys, zipfile
stage, out, prefix, names = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for n in names:
        info = zipfile.ZipInfo(prefix + "/" + n, date_time=(2026, 11, 26, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        with open(os.path.join(stage, n), "rb") as f: z.writestr(info, f.read())
`, stage, zip, NAME, ...all]);
console.log(`${zip}: ${all.length} files from ${commit.slice(0, 7)} (${(statSync(zip).size / 1024).toFixed(1)} KiB)`);
