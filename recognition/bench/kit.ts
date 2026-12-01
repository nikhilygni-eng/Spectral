// Spectral 30-photo recognition benchmark: kit tooling (authored by Claude, V8). No network, no spend.
//
//   npx tsx recognition/bench/kit.ts init   bench/photos            scaffold folders, capture.csv, protocol
//   npx tsx recognition/bench/kit.ts freeze bench/photos --i-attest-real-photos
//                                                                    hash every file → manifest.json (read-only)
//   npx tsx recognition/bench/kit.ts check  bench/photos             validate everything a run needs, offline
//
// Rules: photos are the owner's real photographs (the tool cannot tell, so freezing requires an explicit
// attestation flag and every entry carries capture details); a frozen kit is never rewritten; references
// must parse, validate and simulate; fewer than 30 entries is PARTIAL and can never be quoted as the result.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, chmodSync, statSync } from "node:fs";
import { join, extname, basename, resolve } from "node:path";
import sharp from "sharp";
import { parseNetlist } from "./netlist.ts";
import { loadManifest, REQUIRED_COUNT, ManifestError, type Manifest, type ManifestEntry } from "./run.ts";
import { validate, hasErrors, solve, type Circuit } from "../../core/src/index.ts";

const PHOTO_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"]);
const REF_EXT = new Set([".cir", ".sp", ".net", ".json"]);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const idOf = (f: string) => basename(f, extname(f));

export const PROTOCOL = `# Capturing the 30 benchmark photos

1. Draw 30 different circuits by hand on paper: a mix of RC/RL transients, dividers, bridges and multi-source
   DC networks, using only R, C, L, V and I. Vary handwriting, paper, pencil or pen, and value notation (4k7, 4.7k, 4700).
2. Photograph each one with a phone, as a student would: normal room light, slight angles allowed, no scanning app.
   Do not edit, crop or filter the photos.
3. Name them photos/photo-01.jpg … photos/photo-30.jpg (png/webp/heic are fine too).
4. For each photo, write the reference by hand: references/photo-01.cir (a SPICE netlist of what is DRAWN, values as
   written; ground node 0 only if a ground is drawn). Do not use Spectral's output to write a reference.
5. Fill capture.csv: one row per photo with device, date (YYYY-MM-DD) and conditions.
6. Freeze: npx tsx recognition/bench/kit.ts freeze <dir> --i-attest-real-photos
7. Check offline: npx tsx recognition/bench/kit.ts check <dir>
8. Only then, with the owner's approval of the cost, run the benchmark (see docs/BENCHMARK_HARNESS.md).
`;

export function init(dir: string): void {
  if (existsSync(dir) && readdirSync(dir).length) throw new ManifestError(`${dir} already exists and is not empty; refusing to overwrite.`);
  mkdirSync(join(dir, "photos"), { recursive: true }); mkdirSync(join(dir, "references"), { recursive: true });
  writeFileSync(join(dir, "capture.csv"), "id,device,date,conditions\nphoto-01,<phone model>,2026-11-26,desk lamp; pencil on ruled paper\n");
  writeFileSync(join(dir, "PROTOCOL.md"), PROTOCOL);
}

function readCapture(dir: string): Map<string, ManifestEntry["capture"]> {
  const p = join(dir, "capture.csv");
  if (!existsSync(p)) throw new ManifestError("capture.csv is missing (one row per photo: id,device,date,conditions).");
  const rows = readFileSync(p, "utf8").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const head = rows.shift()?.split(",").map((x) => x.trim()) ?? [];
  if (head.join(",") !== "id,device,date,conditions") throw new ManifestError("capture.csv header must be: id,device,date,conditions");
  const m = new Map<string, ManifestEntry["capture"]>();
  for (const r of rows) {
    const [id, device, date, ...rest] = r.split(",");
    if (!id || !device || !date || /^</.test(device)) throw new ManifestError(`capture.csv row incomplete or still a placeholder: ${r}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) throw new ManifestError(`capture.csv: date must be YYYY-MM-DD (${id})`);
    m.set(id.trim(), { device: device.trim(), date: date.trim(), conditions: rest.join(",").trim() || undefined });
  }
  return m;
}

/** Hash every photo/reference pair into manifest.json and make the kit read-only. Never rewrites a frozen kit. */
export function freeze(dir: string, opts: { attestRealPhotos: boolean; benchmark?: string; version?: string; tolerance?: number }): { manifestPath: string; entries: number; partial: boolean } {
  if (!opts.attestRealPhotos) throw new ManifestError("Freezing requires --i-attest-real-photos: every photo must be a real, unedited phone photo of a hand drawing. Synthetic or rendered images are not allowed.");
  const manifestPath = join(dir, "manifest.json");
  if (existsSync(manifestPath)) throw new ManifestError(`${manifestPath} already exists: this kit is frozen. Start a new kit version instead of rewriting it.`);
  const photos = readdirSync(join(dir, "photos")).filter((f) => PHOTO_EXT.has(extname(f).toLowerCase())).sort();
  const refs = new Map(readdirSync(join(dir, "references")).filter((f) => REF_EXT.has(extname(f).toLowerCase())).map((f) => [idOf(f), f]));
  const capture = readCapture(dir);
  const problems: string[] = [];
  const seen = new Map<string, string>();
  const entries: ManifestEntry[] = [];
  for (const f of photos) {
    const id = idOf(f);
    const ref = refs.get(id);
    if (!ref) { problems.push(`${id}: no reference in references/`); continue; }
    const cap = capture.get(id);
    if (!cap) { problems.push(`${id}: no row in capture.csv`); continue; }
    const pb = readFileSync(join(dir, "photos", f)), rb = readFileSync(join(dir, "references", ref));
    const ph = sha(pb);
    if (seen.has(ph)) { problems.push(`${id}: identical to ${seen.get(ph)} (each photo must be different)`); continue; }
    seen.set(ph, id);
    entries.push({ id, photo: `photos/${f}`, photoSha256: ph, reference: `references/${ref}`, referenceSha256: sha(rb), source: "real-photo", synthetic: false, capture: cap });
  }
  for (const id of refs.keys()) if (!photos.some((f) => idOf(f) === id)) problems.push(`${id}: reference without a photo`);
  if (problems.length) throw new ManifestError(`Not frozen:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  if (!entries.length) throw new ManifestError("No photo/reference pairs found.");
  const manifest: Manifest = { benchmark: opts.benchmark ?? "spectral-recognition-30", version: opts.version ?? "1.0.0", tolerance: opts.tolerance ?? 0.05, entries };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  for (const e of entries) { chmodSync(join(dir, e.photo), 0o444); chmodSync(join(dir, e.reference), 0o444); }
  chmodSync(manifestPath, 0o444); chmodSync(join(dir, "capture.csv"), 0o444);
  return { manifestPath, entries: entries.length, partial: entries.length !== REQUIRED_COUNT };
}

export interface CheckReport { ready: boolean; partial: boolean; entries: number; problems: string[]; warnings: string[]; calls: number }

/** Everything a run needs, verified offline: manifest rules + checksums, decodable photos, sane references. */
export async function check(dir: string, opts: { reads?: number } = {}): Promise<CheckReport> {
  const problems: string[] = [], warnings: string[] = [];
  let manifest: Manifest | undefined, partial = false;
  try { ({ manifest, partial } = loadManifest(join(dir, "manifest.json"), { allowPartial: true })); }
  catch (e) { return { ready: false, partial: true, entries: 0, problems: [(e as Error).message], warnings, calls: 0 }; }
  for (const e of manifest.entries) {
    try {
      const meta = await sharp(readFileSync(join(dir, e.photo)), { failOn: "error" }).metadata();
      const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0);
      if (longEdge < 800) problems.push(`${e.id}: photo is only ${longEdge}px on its long edge (need ≥ 800 to be a fair test)`);
      if (!meta.exif) warnings.push(`${e.id}: no camera metadata (EXIF); fine if your phone strips it, but confirm it is an unedited photo`);
    } catch (err) { problems.push(`${e.id}: photo can't be decoded (${(err as Error).message.slice(0, 80)})`); }
    try {
      const text = readFileSync(join(dir, e.reference), "utf8");
      const c: Circuit = e.reference.endsWith(".json") ? JSON.parse(text) : parseNetlist(text).circuit;
      if (!e.reference.endsWith(".json")) { const u = parseNetlist(text).unsupported; if (u.length) warnings.push(`${e.id}: reference contains parts recognition doesn't support (${u.join(", ")}); this entry will count as a miss`); }
      const issues = validate(c);
      if (hasErrors(issues)) problems.push(`${e.id}: reference is not a valid circuit (${issues.filter((i) => i.severity === "error").map((i) => i.code).join(", ")})`);
      else if (!solve(c, { type: "op" }).ok) problems.push(`${e.id}: reference doesn't simulate (DC operating point failed)`);
    } catch (err) { problems.push(`${e.id}: reference can't be read (${(err as Error).message.slice(0, 80)})`); }
  }
  if (partial) warnings.push(`PARTIAL: ${manifest.entries.length} of ${REQUIRED_COUNT} photos. A run is a trial only and can never be quoted as the benchmark result.`);
  return { ready: problems.length === 0, partial, entries: manifest.entries.length, problems, warnings, calls: manifest.entries.length * (opts.reads ?? 1) };
}

if (process.argv[1] && resolve(process.argv[1]).endsWith("kit.ts")) {
  const [cmd, dir] = process.argv.slice(2);
  const flags = process.argv.slice(4);
  (async () => {
    if (!dir || !["init", "freeze", "check"].includes(cmd)) { console.error("usage: kit.ts init|freeze|check <dir> [--i-attest-real-photos]"); process.exit(2); }
    if (cmd === "init") { init(dir); console.log(`Kit scaffolded in ${dir}. Read ${join(dir, "PROTOCOL.md")} before taking photos.`); return; }
    if (cmd === "freeze") { const r = freeze(dir, { attestRealPhotos: flags.includes("--i-attest-real-photos") }); console.log(`Frozen: ${r.entries} entries → ${r.manifestPath}${r.partial ? ` (PARTIAL: need ${REQUIRED_COUNT})` : ""}`); return; }
    const ri = flags.indexOf("--reads"); const reads = ri >= 0 ? Number(flags[ri + 1]) : 1;
    if (!(reads === 1 || reads === 2)) { console.error("--reads must be 1 or 2"); process.exit(2); }
    const r = await check(dir, { reads });
    for (const p of r.problems) console.log(`PROBLEM  ${p}`);
    for (const w of r.warnings) console.log(`warning  ${w}`);
    console.log(r.ready ? `Ready: ${r.entries} entries, ${r.calls} paid call(s) per run at ${reads} read(s)${r.partial ? " (PARTIAL)" : ""}.` : `Not ready: ${r.problems.length} problem(s).`);
    process.exit(r.ready ? 0 : 1);
  })().catch((e) => { console.error(e instanceof ManifestError ? e.message : e); process.exit(1); });
}
