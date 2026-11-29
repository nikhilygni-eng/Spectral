// Public repository package (authored by Claude). Builds on the AUDITED judge bundle and adds only what a public
// repo needs to stand alone: the Dockerfile and free Render blueprint (so it deploys itself), .dockerignore, and the
// screenshots. It then audits the result and writes a fresh git tree with NO history from the private repo.
//   node scripts/release/build-public-repo.mjs [--kit <frozen kit zip>]
// Output: dist-release/Spectral_Public_Repo/ (a git repo, one commit) and dist-release/Spectral_Public_Repo.zip
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative } from "node:path";

const repo = execFileSync("git", ["rev-parse", "--show-toplevel"]).toString().trim();
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: repo, stdio: "inherit", ...opts });
const auditIdx = process.argv.indexOf("--audit"); // --audit <dir>: audit an existing tree only (used by the negative test)
const AUDIT_ONLY = auditIdx > 0;
let out = AUDIT_ONLY ? process.argv[auditIdx + 1] : join(repo, "dist-release/Spectral_Public_Repo");
if (!AUDIT_ONLY) {
run("node", ["scripts/release/build-bundle.mjs"]);
run("node", ["scripts/release/verify-bundle.mjs"]);
const bundle = join(repo, "dist-release/Spectral_Judge_Release");
rmSync(out, { recursive: true, force: true }); cpSync(bundle, out, { recursive: true });
for (const f of ["deploy/Dockerfile", "deploy/render-judge.yaml", ".dockerignore"]) { mkdirSync(join(out, f, ".."), { recursive: true }); cpSync(join(repo, f), join(out, f)); }
mkdirSync(join(out, "docs/screenshots"), { recursive: true });
for (const f of readdirSync(join(repo, "docs/screenshots"))) cpSync(join(repo, "docs/screenshots", f), join(out, "docs/screenshots", f));
cpSync(join(repo, "docs/architecture.png"), join(out, "docs/architecture.png")); // the diagram image (images are kept out of the judge bundle)
// Judge docs and the sanitized Kiro evidence (docs/ is outside the judge bundle). The private harness log and the
// mixed-authorship bench-harness-py stay out: they contain frozen-benchmark material. The audit below scans all of it.
for (const f of ["docs/JUDGES.md", "docs/ARCHITECTURE.md"]) cpSync(join(repo, f), join(out, f));
cpSync(join(repo, "docs/kiro-evidence"), join(out, "docs/kiro-evidence"), { recursive: true,
  filter: (src) => !/KIRO_LOG_harness-repo\.md$|__pycache__|\.pyc$/.test(src) });
writeFileSync(join(out, ".gitignore"), "node_modules/\nprototype/dist/\ndist/\n.env\n.env.*\nkiro-session/\n");
// RELEASE_MANIFEST.txt describes the judge bundle, not this tree
rmSync(join(out, "RELEASE_MANIFEST.txt"));
}

// ---- audit the public tree -----------------------------------------------------------------------------------
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? (n === ".git" ? [] : walk(p)) : [p]; });
const files = walk(out).map((p) => relative(out, p));
const fail = [];
const forbidden = /^(bench|bench-integration|tools\/chatgpt[^/]*)(\/|$)|(^|\/)(test-results[^/]*|\.github|kiro-session|\.env(\..*)?)(\/|$)|answer_key|ground_truth|\.zip$|\.pem$|\.key$|demo-video|KIROWEEN_STATUS|HANDOFF_REPORT|TEST_RESULTS|SUBMISSION_READINESS|DOCKER_INVENTORY/i;
for (const f of files) if (forbidden.test(f)) fail.push(`forbidden path: ${f}`);
const textual = files.filter((f) => !/\.(png|woff2?)$/.test(f));
const pats = [/sk-ant-[A-Za-z0-9_-]{20,}/, /gh[pousr]_[A-Za-z0-9]{30,}/, /github_pat_[A-Za-z0-9_]{30,}/, /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /claude\.ai\/(artifact|code|chat)/, /actions\/runs\/\d+\/artifacts/, /nikhilygni@/, /SPECTRAL_ACCESS_PASSCODE\s*=\s*\S{6,}/, /SPECTRAL_SESSION_SECRET\s*=\s*\S{16,}/];
for (const f of textual) { const t = readFileSync(join(out, f), "utf8"); for (const p of pats) if (p.test(t)) fail.push(`${f}: matches ${p.source.slice(0, 24)}… (text not shown)`); }
// frozen-kit content: answer values and netlist lines must not appear anywhere
const kitArg = process.argv.indexOf("--kit"); const kit = kitArg > 0 ? process.argv[kitArg + 1] : join(repo, "bench/incoming/Spectral_benchmark_kit_v1.1.1.zip");
let kitNote = "frozen kit not present here: content scan skipped";
if (existsSync(kit)) {
  const py = `import csv,io,re,sys,zipfile
z=zipfile.ZipFile(sys.argv[1]); vals=set(); lines=set()
for r in list(csv.reader(io.TextIOWrapper(z.open("ground_truth/answer_key.csv"))))[1:]:
  vals.update(c for c in r if re.fullmatch(r"-?\\d+\\.\\d{4,}(e-?\\d+)?",c))
for n in z.namelist():
  if n.startswith("ground_truth/netlists/") and n.endswith(".cir"):
    lines.update(l.strip() for l in z.read(n).decode().splitlines() if len(l.strip())>12 and not l.strip().startswith(("*",".")))
print("\\n".join(["V\\t"+v for v in vals]+["L\\t"+l for l in lines]))`;
  const items = execFileSync("python3", ["-I", "-B", "-c", py, kit]).toString().trim().split("\n").map((l) => l.split("\t"));
  for (const f of textual) { const t = readFileSync(join(out, f), "utf8"); for (const [k, v] of items) if (t.includes(v)) fail.push(`${f}: frozen-kit ${k === "V" ? "answer value" : "netlist line"} (not shown)`); }
  kitNote = `frozen-kit content scan: ${items.filter((x) => x[0] === "V").length} answer values, ${items.filter((x) => x[0] === "L").length} netlist lines, ${files.length} files`;
}
if (!/^MIT License\n\nCopyright \(c\) 2026 Nikhil/.test(readFileSync(join(out, "LICENSE"), "utf8"))) fail.push("LICENSE is not the approved MIT text");
if (JSON.parse(readFileSync(join(out, "package.json"), "utf8")).license !== "MIT") fail.push("package.json license is not MIT");
if (fail.length) { console.error("PUBLIC PACKAGE AUDIT FAILED:\n  " + fail.join("\n  ")); process.exit(1); }
if (AUDIT_ONLY) { console.log(`PUBLIC AUDIT OK: ${files.length} files (${kitNote})`); process.exit(0); }

// ---- fresh git tree, no private history --------------------------------------------------------------------------
const src = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo }).toString().trim();
const g = (...a) => execFileSync("git", a, { cwd: out, stdio: "pipe" }).toString().trim();
g("init", "-q", "-b", "main");
g("-c", "user.name=Spectral release", "-c", "user.email=release@example.invalid", "add", "-A");
g("-c", "user.name=Spectral release", "-c", "user.email=release@example.invalid", "-c", "commit.gpgsign=false", "commit", "-q", "-m",
  `Spectral: Kiroween 2026 public release (from the private development repo at ${src})`);
const zip = join(repo, "dist-release/Spectral_Public_Repo.zip"); rmSync(zip, { force: true });
execFileSync("git", ["archive", "--format=zip", "-o", zip, "HEAD"], { cwd: out });
console.log(`PUBLIC PACKAGE OK: ${files.length + 1} files, audit clean (${kitNote}); git tree ${g("rev-parse", "--short", "HEAD")}; ${zip}`);
