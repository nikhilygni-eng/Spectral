// Audits dist-release/Spectral_Judge_Release.zip (authored by Claude). Run from the repository.
// - It opens (Python CRC test) and every file matches RELEASE_MANIFEST.txt.
// - Required pieces are present: .kiro at the root, app, server, demo test, and fonts with their OFL texts.
// - Nothing excluded is present, checked by path and by content:
//   - the frozen archive, answer-key fields, frozen netlist lines and answer lines;
//   - photos and images, credentials, internal reports, private preview links.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NAME = "Spectral_Judge_Release";
const zipPath = process.argv[2] ?? join(repo, "dist-release", `${NAME}.zip`);
const problems = [];
const ok = (c, m) => { if (!c) problems.push(m); };
const sha = (b) => createHash("sha256").update(b).digest("hex");
const py = (code, ...a) => execFileSync("python3", ["-I", "-c", code, ...a], { maxBuffer: 128 << 20, encoding: "utf8" });

const z = JSON.parse(py(`
import base64, json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    print(json.dumps({"bad": z.testzip(), "files": {i.filename: base64.b64encode(z.read(i)).decode() for i in z.infolist() if not i.is_dir()}}))
`, zipPath));
ok(z.bad === null, `CRC failure in ${z.bad}`);
const files = new Map();
for (const [n, b] of Object.entries(z.files)) {
  ok(n.startsWith(`${NAME}/`), `entry outside ${NAME}/: ${n}`);
  files.set(n.slice(NAME.length + 1), Buffer.from(b, "base64"));
}

// Manifest integrity.
const manifest = files.get("RELEASE_MANIFEST.txt")?.toString() ?? "";
const listed = manifest.split("\n").filter((l) => /^[0-9a-f]{64}  /.test(l));
ok(listed.length === files.size - 1, `manifest lists ${listed.length} files, ZIP has ${files.size - 1} besides it`);
for (const l of listed) { const [h, n] = [l.slice(0, 64), l.slice(66)]; ok(files.has(n) && sha(files.get(n)) === h, `manifest mismatch: ${n}`); }

// Required content.
for (const r of ["README.md", "THIRD_PARTY_NOTICES.md", "package.json", "prototype/src/main.tsx", "prototype/build.mjs", "recognition/server/server.ts",
  "sim/src/ngspice.ts", "core/src/grade.ts", "prototype/e2e-demo.mts", "prototype/e2e-judge.mts", "prototype/e2e-hosted.mts", "prototype/demo-bridge.mts", ".kiro/settings/mcp.json", "tools/spectral-bench-mcp/server.mjs"])
  ok(files.has(r), `missing ${r}`);
for (const d of [".kiro/steering/", ".kiro/specs/", ".kiro/hooks/"]) ok([...files.keys()].some((n) => n.startsWith(d)), `missing ${d}`);
for (const w of [...files.keys()].filter((n) => /\.woff2?$/.test(n))) {
  const family = w.split("/").pop().split("-")[0];
  ok(files.has(`prototype/fonts/${family}-OFL.txt`), `font ${w} has no OFL text`);
}
// IBM Plex Mono declares the Reserved Font Name "Plex": only IBM's unmodified upstream files may ship (fonts/SOURCES.md)
const PLEX = { "prototype/fonts/IBMPlexMono-Regular.woff2": "ba204497f16b6d334cee9d1e963a831b73e3a56e1d6300a8489d18df7214b350",
  "prototype/fonts/IBMPlexMono-Bold.woff2": "ea576f38d05cc44cca48c45314984beb8cc1d2b886f58e1dce99f15dc344eb1d",
  "prototype/fonts/IBMPlexMono-OFL.txt": "7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da" };
for (const [f, h] of Object.entries(PLEX)) ok(files.has(f) && createHash("sha256").update(files.get(f)).digest("hex") === h, `${f} is not IBM's unmodified upstream file`);
ok(![...files.keys()].some((n) => /IBMPlexMono-.*\.woff$/.test(n)), "an old IBM Plex Mono subset (.woff) is still in the bundle");
ok(files.has("prototype/fonts/SOURCES.md"), "missing prototype/fonts/SOURCES.md");
const pkg = JSON.parse(files.get("package.json"));
ok(pkg.license === "MIT", `package.json license is ${pkg.license}; the owner approved MIT`);
ok(files.has("LICENSE") && /^MIT License\n/.test(files.get("LICENSE").toString()) && /Copyright \(c\) 2026 Nikhil/.test(files.get("LICENSE").toString()), "missing or wrong LICENSE (MIT, approved 2026-11-27)");
const serve = files.get("serve.mjs")?.toString() ?? "";
ok(pkg.scripts.server === "node serve.mjs" && /delete env\.SPECTRAL_VISION_API_KEY;/.test(serve) && /delete env\.ANTHROPIC_API_KEY;/.test(serve), "the server launcher must remove both vision-key variables");

// .kiro hooks and MCP: every enabled command uses what ships here; kit-dependent ones are optional and off.
const hooks = [...files].filter(([n]) => /^\.kiro\/hooks\/.+\.json$/.test(n)).flatMap(([n, b]) => JSON.parse(b).hooks.map((h) => ({ file: n, ...h })));
ok(hooks.length >= 4, "too few hooks");
for (const h of hooks.filter((x) => x.action.type === "command")) {
  for (const m of h.action.command.matchAll(/npm run (?:--silent )?([\w:.-]+)/g)) ok(m[1] in pkg.scripts, `${h.file}: npm script ${m[1]} not in package.json`);
  ok(!/(^|\s)git\s|e2e-v3|audit-a11y|test:recognition|bench:intake/.test(h.action.command), `${h.file}: command needs files that don't ship`);
}
const guard = hooks.find((h) => h.file.endsWith("frozen-kit-guard.json"));
ok(guard && guard.enabled === false && /optional/i.test(guard.name), "frozen-kit guard must be optional and disabled");
ok(!files.has(".kiro/hooks/recognition-tests.json"), "recognition-tests hook needs tests that don't ship");
const mcpCfg = JSON.parse(files.get(".kiro/settings/mcp.json")).mcpServers["spectral-bench"];
ok(mcpCfg.disabled === true, "spectral-bench MCP must be disabled by default (needs the private kit)");
for (const s of ["check-secrets.mjs", "frozen-kit-check.mjs", "check-kiro-config.mjs"]) ok(files.has(`scripts/${s}`), `missing scripts/${s}`);

// Excluded paths.
const FORBIDDEN = [/^bench\//, /^bench-integration\//, /ground_truth/i, /answer_key/i, /netlists?\//i, /\.zip$/i, /\.(jpe?g|png|heic|webp|gif|mp4|webm|pdf)$/i,
  /(^|\/)\.env/, /HANDOFF_REPORT|TEST_RESULTS|test-results|KIROWEEN_STATUS|KIRO_LOG|DEVPOST|JUDGE_QA/i, /^docs\//, /^kiro-drafts\//, /node_modules/, /(^|\/)dist\//,
  /^recognition\/(bench|test)\//, /shots/, /^deploy\//, /\.github\//];
for (const n of files.keys()) for (const f of FORBIDDEN) ok(!f.test(n), `excluded path present: ${n} (${f})`);

// Excluded content (text files).
const text = [...files].filter(([n]) => !/\.woff2?$/.test(n)).map(([n, b]) => [n, b.toString("utf8")]);
const KIT = join(repo, "bench/incoming/Spectral_benchmark_kit_v1.1.1.zip");
let kitLines = [];
if (existsSync(KIT)) {
  kitLines = JSON.parse(py(`
import json, sys, zipfile
k = zipfile.ZipFile(sys.argv[1]); out = []
for n in k.namelist():
    if n.endswith(".cir"):
        out += [l.strip() for l in k.read(n).decode().splitlines() if l[:1] in "RCVLI" and len(l.split()) >= 4]
key = json.loads(k.read("ground_truth/answer_key.json"))
for c in key["circuits"].values():
    for rows in (c.get("student_answers") or {}).values():
        out += [r["write_exactly"] for r in rows or []]
print(json.dumps(sorted(set(out))))
`, KIT));
  ok(kitLines.length > 50, "could not read the frozen kit for the content check");
} else problems.push("frozen kit not found in this checkout: the content check needs it (run from the repository)");
for (const [n, t] of text) {
  ok(!/"(expected_verdict|closed_form_si|write_exactly|student_answers|netlist_file)"\s*:/.test(t), `${n}: answer-key fields`);
  ok(!/sk-ant-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/.test(t), `${n}: credential-like string`);
  ok(!/claude\.ai\/artifact\//.test(t), `${n}: private preview link`);
  // The archive's pinned SHA-256 is public-safe and is what the optional checks compare against.
  // The answer key's own hash has no use in the bundle.
  ok(!/df50ad10047e30e70a00132fbaa2790ee94305817f7fcffbbf6939dc64a20ff0/.test(t), `${n}: answer-key hash`);
  ok(!/97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a/.test(t) || [".kiro/settings/mcp.json", "scripts/frozen-kit-check.mjs"].includes(n), `${n}: archive pin outside the optional checks`);
  for (const l of kitLines) ok(!t.includes(l), `${n}: frozen benchmark line "${l}"`);
}

console.log(`${zipPath}: ${files.size} files, ${text.length} scanned as text, ${kitLines.length} frozen-kit lines checked.`);
console.log(problems.length ? `FAILED:\n- ${problems.join("\n- ")}` : "VERIFIED: opens; manifest matches; required pieces present; no excluded paths or content.");
if (problems.length) process.exit(1);
