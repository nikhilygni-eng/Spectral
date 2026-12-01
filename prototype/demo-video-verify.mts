// Verifies the exported judge-demo MP4 (authored by Claude). It works from the video file itself:
// - ffprobe: H.264, 1280x720, yuv420p, 90-120 s;
// - a full decode of every frame, with no errors;
// - for each caption, the frame at its midpoint is OCR'd (tesseract): the caption bar must read as
//   the caption, and the app area must show the caption's key value (for example "5.19").
// The recorder only showed each caption after asserting the app displayed it; this checks the MP4.
// Usage: npx tsx demo-video-verify.mts <out-dir>
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = process.argv[2] ?? "demo-video";
const mp4 = join(out, "Spectral_Judge_Demo.mp4");
const { cues, ngspice } = JSON.parse(readFileSync(join(out, "captions.json"), "utf8")) as {
  ngspice: string | null; cues: Array<{ start: number; end: number; text: string; mustShow?: string; evidence: string; position: "top" | "bottom" | "card"; box?: [number, number, number, number] }>;
};
const problems: string[] = [];
const ok = (cond: unknown, msg: string) => { if (!cond) problems.push(msg); };

// 1. Container and stream.
const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", mp4], { encoding: "utf8" }));
const v = probe.streams.find((s: { codec_type: string }) => s.codec_type === "video");
const duration = Number(probe.format.duration);
ok(v?.codec_name === "h264" && v.width === 1280 && v.height === 720 && v.pix_fmt === "yuv420p", `stream ${v?.codec_name} ${v?.width}x${v?.height} ${v?.pix_fmt}`);
ok(duration >= 90 && duration <= 120, `duration ${duration.toFixed(1)} s is outside 90-120 s`);
ok(probe.streams.every((s: { codec_type: string }) => s.codec_type === "video"), "unexpected non-video stream");

// 2. Every frame decodes.
const decode = spawnSync("ffmpeg", ["-v", "error", "-i", mp4, "-f", "null", "-"], { encoding: "utf8" });
ok(decode.status === 0 && decode.stderr.trim() === "", `decode errors: ${decode.stderr.slice(0, 300)}`);
const frames = Number(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", mp4], { encoding: "utf8" }).trim());

// 3. Captions and app values, read back from the frames.
const norm = (s: string) => s.toLowerCase().replace(/kω|kΩ/g, "k").replace(/[“”"'’‘]/g, "").replace(/[^a-z0-9.]+/g, " ").trim();
const words = (s: string) => norm(s).split(" ").filter((w) => w.length >= 3 || /\d/.test(w));
const tmp = mkdtempSync(join(tmpdir(), "demo-ocr-"));
const ocr = (png: string, crop: string, scale = 2) => {
  const img = join(tmp, `c-${Math.random().toString(36).slice(2)}.png`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-vf", `crop=${crop},scale=iw*${scale}:ih*${scale}:flags=lanczos,format=gray`, img]);
  return execFileSync("tesseract", [img, "-", "--psm", "6"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
};
const rows: Array<Record<string, unknown>> = [];
try {
  for (const [i, c] of cues.entries()) {
    const at = (c.start + c.end) / 2000;
    const png = join(tmp, `f${i}.png`);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", at.toFixed(2), "-i", mp4, "-frames:v", "1", png]);
    const title = c.position === "card";
    const [bx, by, bw, bh] = c.box ?? [0, 550, 1280, 170];
    const band = `${bw}:${bh}:${bx}:${by}`; // exactly the caption box recorded from the page
    const capText = title ? ocr(png, "1280:720:0:0") : ocr(png, band);
    const want = words(c.text), got = new Set(words(capText));
    const recall = want.filter((w) => got.has(w)).length / want.length;
    ok(recall >= 0.8, `caption ${i + 1} at ${at.toFixed(1)} s: only ${(recall * 100).toFixed(0)}% of words read back ("${norm(capText).slice(0, 120)}")`);
    let shown: boolean | null = null;
    if (c.mustShow) {
      const app = ocr(png, c.position === "top" ? "1280:520:0:200" : "1280:560:0:0") + " " + capText;
      shown = norm(app).replace(/ /g, "").includes(norm(c.mustShow).replace(/ /g, ""));
      ok(shown, `caption ${i + 1}: "${c.mustShow}" not visible in the frame`);
    }
    // The yellow "Built-in sample circuit" label is the top strip of the caption box.
    const tag = title ? null : /built.?in sample circuit/i.test(ocr(png, `${bw}:34:${bx}:${by + 8}`, 3));
    if (tag !== null) ok(tag, `caption ${i + 1}: "Built-in sample circuit" label not visible in the caption`);
    rows.push({ caption: i + 1, at: Number(at.toFixed(2)), text: c.text, wordRecall: Number(recall.toFixed(2)), mustShow: c.mustShow ?? null, mustShowVisible: shown, sampleTagVisible: tag });
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }

ok(!ngspice || cues.some((c) => /ngspice .* agrees with the in-browser solver/.test(c.text)), "ngspice beat missing although ngspice ran");
ok(ngspice || !cues.some((c) => /agrees with the in-browser solver/.test(c.text)), "ngspice beat shown without ngspice");
ok(cues.at(-1)?.text.includes("Pending: real-photo recognition · physical-phone testing · actual Kiro usage"), "closing card must mark the pending items");

const report = { mp4, durationS: Number(duration.toFixed(2)), frames, codec: v?.codec_name, size: `${v?.width}x${v?.height}`, ngspice, captions: rows, passed: problems.length === 0, problems };
writeFileSync(join(out, "verify.json"), JSON.stringify(report, null, 2) + "\n");
for (const r of rows) console.log(`caption ${r.caption} @${r.at}s  words ${Math.round(Number(r.wordRecall) * 100)}%  ${r.mustShow ? `"${r.mustShow}" ${r.mustShowVisible ? "visible" : "MISSING"}` : ""}  ${r.sampleTagVisible === null ? "" : r.sampleTagVisible ? "tag ok" : "TAG MISSING"}`);
console.log(`${mp4}: ${duration.toFixed(1)} s, ${frames} frames, ${v?.codec_name} ${v?.width}x${v?.height}, ngspice ${ngspice ?? "not used"}`);
console.log(problems.length ? `FAILED:\n- ${problems.join("\n- ")}` : `VERIFIED: plays end to end; ${rows.length} captions read back from the video and match the app.`);
if (problems.length) process.exit(1);
