// Records a frozen v1.1.1 recognition test run as capture.json + raw/<photo_id>.json, the exact input
// of v111-import-capture.ts. Providers are injected. The CLI wires only the offline fixture provider,
// so it can make no vision call.
//
// Frozen rules followed (kiro/requirements.md, INSTRUCTIONS.md, manifest speed_definition):
// - The provider receives only the photo bytes, the frozen prompt and the frozen schema (input isolation).
//   This module and its imports have no path to the answer key, hand labels or reference circuits.
// - Temperature 0 and a pinned model; a reply from any other model aborts the run.
// - Each reply is validated against the v2 schema. A failed attempt (invalid reply, provider error or
//   timeout) is retried once; a second failure is recorded as a recognition failure, with
//   completed_ms and response_sha256 both null. The photo stays in the 20-photo test set.
// - Timing is one monotonic clock, from the first request to the schema-valid reply, including any retry.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { readModelSideInputs, type ModelSideInputs } from "./v111-model-inputs.ts";
import { fixtureProvider } from "./v111-fixture-provider.ts";
import { checkTestScore, DEFAULT_ATTEMPT_TIMEOUT_MS, FIXTURE_MODEL_PREFIX, MAX_ATTEMPTS, readTestConfiguration } from "./v111-test-registry.ts";

/** Everything a provider is given. Nothing else reaches it. */
export interface V111Request {
  /** The original JPEG bytes, unmodified. */
  readonly photo: Buffer;
  /** The frozen kiro/recognition_prompt_v2.md bytes. */
  readonly prompt: Buffer;
  /** The frozen kiro/recognition_schema.json bytes. */
  readonly schema: Buffer;
}
export interface V111Reply {
  /** The model's reply, exactly as received. Stored byte-for-byte when schema-valid. */
  bytes: Buffer;
  /** Model identifier the provider reports for this reply. */
  model: string;
  usage?: { input_tokens?: number; output_tokens?: number };
}
export interface V111Provider {
  readonly id: string;
  /** The pinned model identifier. */
  readonly model: string;
  readonly temperature: 0;
  /** True only for the offline fixture provider. Its results are synthetic. */
  readonly synthetic: boolean;
  /**
   * The output-token limit this provider puts in every request it sends; null if it sends no request
   * (fixtures). Recorded as parameters.max_tokens and part of the scored test configuration.
   */
  readonly maxTokens: number | null;
  read(request: V111Request, signal: AbortSignal): Promise<V111Reply>;
}

export { MAX_ATTEMPTS } from "./v111-test-registry.ts";
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

interface Attempt {
  attempt: number;
  sent_ms: number;
  received_ms: number;
  outcome: "schema_valid" | "invalid_reply" | "provider_error" | "timeout";
  detail: string | null;
  response_sha256: string | null;
  usage: V111Reply["usage"] | null;
}

export interface CaptureOptions {
  /** Monotonic milliseconds. Default performance.now(). */
  clock?: () => number;
  /** Per-attempt limit; exceeding it is a failed attempt. Default 60 s. */
  attemptTimeoutMs?: number;
  /** Override for tests only. */
  modelInputs?: ModelSideInputs;
  /**
   * Minimum gap between the first requests of consecutive photos, for per-minute rate limits. The wait happens
   * before a photo's first request, so it is outside that photo's measured latency. Retries are never delayed.
   * Default 0.
   */
  minStartGapMs?: number;
}

function readPhoto(inputs: string, file: string): Buffer {
  const root = realpathSync(inputs);
  const path = realpathSync(join(root, file));
  const rel = relative(root, path);
  if (isAbsolute(rel) || rel.split(/[\\/]/)[0] === ".." || rel.split(/[\\/]/)[0] !== "photos") throw new Error(`${file}: path escapes the photos directory.`);
  const st = statSync(path);
  if (!st.isFile() || st.size > MAX_PHOTO_BYTES) throw new Error(`${file}: expected a JPEG file of at most 12 MB.`);
  const bytes = readFileSync(path);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error(`${file}: not a JPEG.`);
  return bytes;
}

function parseUtf8Json(bytes: Buffer): unknown {
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

const short = (s: string) => s.replace(/\s+/g, " ").slice(0, 300);

export async function runV111Capture(inputs: string, captureDir: string, provider: V111Provider, opts: CaptureOptions = {}) {
  const clock = opts.clock ?? (() => performance.now());
  const timeoutMs = opts.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
  if (provider.temperature !== 0) throw new Error("The frozen protocol requires temperature 0.");
  if (!provider.model.trim()) throw new Error("A pinned model identifier is required.");
  if (provider.synthetic !== provider.model.startsWith(FIXTURE_MODEL_PREFIX))
    throw new Error(`Synthetic providers must use a model ID starting with "${FIXTURE_MODEL_PREFIX}", and real ones must not.`);
  const maxTokens = provider.maxTokens;
  if (maxTokens === undefined || (maxTokens === null ? !provider.synthetic : !Number.isInteger(maxTokens) || maxTokens < 1))
    throw new Error("The provider must declare the max_tokens it sends (a positive integer); only fixture providers may declare null.");

  const frozen = opts.modelInputs ?? readModelSideInputs();
  const metadata = {
    model: provider.model,
    prompt_sha256: frozen.promptSha256,
    schema_sha256: frozen.schemaSha256,
    synthetic: provider.synthetic,
    parameters: { temperature: 0, max_attempts: MAX_ATTEMPTS, attempt_timeout_ms: timeoutMs, max_tokens: maxTokens },
  };
  const validate = new Ajv2020({ strict: true }).compile(parseUtf8Json(frozen.schema) as object);
  // Read every photo before the first call, so a missing file costs nothing.
  const photos = frozen.photos.map(p => ({ ...p, bytes: readPhoto(inputs, p.file) }));

  const out = resolve(captureDir);
  if (lstatSync(out, { throwIfNoEntry: false })) throw new Error(`Capture directory already exists: ${out}`);
  checkTestScore(readTestConfiguration(metadata));
  mkdirSync(dirname(out), { recursive: true });
  const stage = mkdtempSync(join(dirname(out), ".spectral-v111-capture-"));
  try {
    mkdirSync(join(stage, "raw"));
    mkdirSync(join(stage, "rejected"));
    const rows: Array<Record<string, unknown>> = [];
    const log: Array<{ photo_id: string; attempts: Attempt[] }> = [];
    let lastStart: number | null = null;
    for (const p of photos) {
      const gap = opts.minStartGapMs ?? 0;
      if (gap > 0 && lastStart !== null) { const wait = lastStart + gap - performance.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); }
      lastStart = performance.now();
      const attempts: Attempt[] = [];
      let started: number | null = null, completed: number | null = null, accepted: Buffer | null = null;
      for (let n = 1; n <= MAX_ATTEMPTS && accepted === null; n++) {
        const request: V111Request = Object.freeze({ photo: Buffer.from(p.bytes), prompt: Buffer.from(frozen.prompt), schema: Buffer.from(frozen.schema) });
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), timeoutMs);
        const sent = clock();
        if (started === null) started = sent;
        let reply: V111Reply | null = null, outcome: Attempt["outcome"] = "provider_error", detail: string | null = null;
        try {
          reply = await Promise.race([
            provider.read(request, ctl.signal),
            new Promise<never>((_, reject) => ctl.signal.addEventListener("abort", () => reject(new Error("TIMEOUT")), { once: true })),
          ]);
        } catch (e) {
          // A provider rate or quota limit is not a recognition failure: stop the run and write nothing.
          if (!ctl.signal.aborted && (e as { abortRun?: unknown })?.abortRun === true)
            throw new Error(`${p.photo_id}: ${(e as Error).message} Run aborted; nothing written.`);
          outcome = ctl.signal.aborted ? "timeout" : "provider_error";
          detail = short(ctl.signal.aborted ? `no reply within ${timeoutMs} ms` : (e as Error)?.message ?? String(e));
        } finally {
          clearTimeout(timer);
        }
        const received = clock();
        let responseSha: string | null = null;
        if (reply) {
          if (reply.model !== provider.model) throw new Error(`${p.photo_id}: reply came from model "${reply.model}", not the pinned "${provider.model}". Run aborted; nothing written.`);
          const bytes = Buffer.from(reply.bytes);
          responseSha = sha256(bytes);
          let value: unknown, parseError: string | null = null;
          try { value = parseUtf8Json(bytes); } catch { parseError = "reply is not UTF-8 JSON"; }
          if (parseError === null && validate(value)) {
            outcome = "schema_valid"; accepted = bytes; completed = received;
          } else {
            outcome = "invalid_reply";
            const first = validate.errors?.[0];
            detail = parseError ?? short(first ? `${first.instancePath || "/"} ${first.message}` : "schema validation failed");
            writeFileSync(join(stage, "rejected", `${p.photo_id}.attempt${n}.bin`), bytes, { flag: "wx" });
          }
        }
        attempts.push({ attempt: n, sent_ms: sent, received_ms: received, outcome, detail, response_sha256: responseSha, usage: reply?.usage ?? null });
      }
      if (accepted) writeFileSync(join(stage, "raw", `${p.photo_id}.json`), accepted, { flag: "wx" });
      rows.push({
        photo_id: p.photo_id, photo_sha256: sha256(p.bytes), started_ms: started, completed_ms: completed,
        response_sha256: accepted ? sha256(accepted) : null, attempts: attempts.length,
      });
      log.push({ photo_id: p.photo_id, attempts });
    }
    const capture = {
      split: "test", profile: "laptop_wifi", ...metadata,
      ...(provider.synthetic ? { notice: "SYNTHETIC FIXTURE RUN: replies came from files, not a vision model. Not a benchmark result." } : {}),
      provider: provider.id,
      clock: opts.clock ? "injected monotonic clock (ms)" : "performance.now() (monotonic, ms)",
      photos: rows,
    };
    writeFileSync(join(stage, "attempts.json"), JSON.stringify({ synthetic: provider.synthetic, photos: log }, null, 2) + "\n", { flag: "wx" });
    writeFileSync(join(stage, "capture.json"), JSON.stringify(capture, null, 2) + "\n", { flag: "wx" });
    if (lstatSync(out, { throwIfNoEntry: false })) throw new Error(`Capture directory already exists: ${out}`);
    renameSync(stage, out);
    return { directory: out, photos: rows.length, completed: rows.filter(r => r.completed_ms !== null).length, synthetic: provider.synthetic };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const fixtures = flag("--fixtures"), model = flag("--model"), live = flag("--live");
  const approved = args.includes("--i-approve-live-vision-calls"); if (approved) args.splice(args.indexOf("--i-approve-live-vision-calls"), 1);
  const [inputs, capture, ...extra] = args;
  if (!inputs || !capture || extra.length || (live && fixtures)) {
    console.error("Usage: v111-capture.ts <inputs-dir> <new-capture-dir> --fixtures <dir> [--model synthetic-fixture-<name>]\n" +
      "   or: v111-capture.ts <inputs-dir> <new-capture-dir> --live gemini|claude --i-approve-live-vision-calls   (owner only; key from SPECTRAL_VISION_API_KEY)");
    process.exitCode = 2;
  } else if (live) {
    // Live capture: only with the owner's explicit flag. The key and model come from the environment, never argv.
    if (live !== "gemini" && live !== "claude") { console.error(`Unknown --live provider "${live}" (gemini or claude).`); process.exitCode = 2; }
    else if (!approved) { console.error("Refusing a live capture without --i-approve-live-vision-calls. Nothing was sent."); process.exitCode = 2; }
    else {
      try {
        const { geminiV111ProviderFromEnv } = await import("./v111-gemini-provider.ts");
        const { claudeV111ProviderFromEnv } = await import("./v111-claude-provider.ts");
        const provider = (live === "gemini" ? geminiV111ProviderFromEnv : claudeV111ProviderFromEnv)(process.env, { liveApproved: true });
        // Pace photo starts at half the per-minute limit, leaving room for one retry per photo.
        const rpm = Number(process.env.SPECTRAL_VISION_RPM ?? (live === "gemini" ? 10 : 0));
        if (!Number.isFinite(rpm) || rpm < 0) throw new Error("SPECTRAL_VISION_RPM must be a non-negative number.");
        const r = await runV111Capture(inputs, capture, provider, { minStartGapMs: rpm > 0 ? Math.ceil(120_000 / rpm) : 0 });
        console.log(`LIVE capture (${provider.id}, ${provider.model}): ${r.completed}/${r.photos} schema-valid replies written to ${r.directory}. Import and score it with the v111 commands.`);
      } catch (e) {
        console.error((e as Error).message);
        process.exitCode = 1;
      }
    }
  } else if (!fixtures) {
    console.error("Pass --fixtures <dir> for an offline synthetic run, or --live gemini|claude --i-approve-live-vision-calls for the owner's live run. Nothing was sent.");
    process.exitCode = 2;
  } else {
    try {
      const r = await runV111Capture(inputs, capture, fixtureProvider(fixtures, model));
      console.log(`SYNTHETIC fixture capture: ${r.completed}/${r.photos} schema-valid replies written to ${r.directory}. Not a benchmark result.`);
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 1;
    }
  }
}
