// Offline readiness check for the real frozen v1.1.1 recognition benchmark. Run it before approving
// any live API call. It makes no network or vision call, writes nothing, and never prints the key.
//
// It reuses the existing checks rather than restating them:
// - the photo and hand-label preflight (v111-preflight.ts) for the 30-photo intake;
// - the Claude provider's model and max_tokens rules (v111-claude-provider.ts);
// - the model-side archive read for the frozen prompt and schema hashes (v111-model-inputs.ts);
// - the scored-run registry's read-only check (v111-test-registry.ts).
// This module is the only one here that touches label code. The capture runner and the provider
// don't import it (their import-graph tests would fail).
import { lstatSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkV111Inputs } from "./v111-preflight.ts";
import { DEFAULT_MAX_TOKENS, v111ProviderSettingProblems } from "./v111-claude-provider.ts";
import { readModelSideInputs } from "./v111-model-inputs.ts";
import { checkTestScore, DEFAULT_ATTEMPT_TIMEOUT_MS, MAX_ATTEMPTS, readTestConfiguration } from "./v111-test-registry.ts";

export interface ReadinessOptions {
  env?: NodeJS.ProcessEnv;
  /** USD per million tokens. Pricing is left unestimated unless rates are supplied. */
  inputUsdPerMTok?: number;
  outputUsdPerMTok?: number;
  /** Measured input tokens per request (e.g. from the smoke test's usage.input_tokens). */
  inputTokensPerRequest?: number;
}

export async function checkV111Readiness(inputs: string, opts: ReadinessOptions = {}) {
  const env = opts.env ?? process.env;
  const blockers: string[] = [];
  const warnings: string[] = [];

  // 1. The 30-photo intake and hand labels (existing preflight).
  let intake: {
    valid: boolean; dev: { valid: number; required: number }; test: { valid: number; required: number };
    answerBoxes: { valid: number; required: number }; invalidPhotos: string[]; missingAnswerBoxes: string[]; problems: string[];
  };
  try {
    const { report } = await checkV111Inputs(inputs);
    intake = {
      valid: report.inputsValid, dev: report.dev, test: report.test, answerBoxes: { valid: report.answerBoxes.valid, required: report.answerBoxes.required },
      invalidPhotos: report.invalidPhotos, missingAnswerBoxes: report.missingAnswerBoxes, problems: report.problems,
    };
  } catch (e) {
    intake = { valid: false, dev: { valid: 0, required: 10 }, test: { valid: 0, required: 20 }, answerBoxes: { valid: 0, required: 54 }, invalidPhotos: [], missingAnswerBoxes: [], problems: [`${inputs}: ${(e as Error).message}`] };
  }
  if (intake.invalidPhotos.length) blockers.push(`Photos missing or unusable: ${intake.invalidPhotos.join(", ")}.`);
  if (intake.missingAnswerBoxes.length) blockers.push(`Answer boxes missing or invalid (${intake.missingAnswerBoxes.length}): ${intake.missingAnswerBoxes.join(", ")}.`);
  if (!intake.valid && !intake.invalidPhotos.length && !intake.missingAnswerBoxes.length) blockers.push(`Input preflight failed: ${intake.problems.join("; ")}`);

  // 2. The configuration that would be sent and recorded.
  const frozen = readModelSideInputs();
  const model = env.SPECTRAL_VISION_MODEL;
  const maxTokensRaw = env.SPECTRAL_MAX_OUTPUT_TOKENS;
  const maxTokens = maxTokensRaw === undefined || maxTokensRaw === "" ? DEFAULT_MAX_TOKENS : Number(maxTokensRaw);
  const settingProblems = v111ProviderSettingProblems(model, maxTokens);
  blockers.push(...settingProblems.map(p => `${p} (SPECTRAL_VISION_MODEL / SPECTRAL_MAX_OUTPUT_TOKENS)`));
  const parameters = { temperature: 0 as const, max_attempts: MAX_ATTEMPTS, attempt_timeout_ms: DEFAULT_ATTEMPT_TIMEOUT_MS, max_tokens: maxTokens };
  const configuration = {
    model: model ?? null, modelSource: model ? "SPECTRAL_VISION_MODEL" : "not set",
    maxTokens: Number.isFinite(maxTokens) ? maxTokens : null, maxTokensSource: maxTokensRaw ? "SPECTRAL_MAX_OUTPUT_TOKENS" : `default (${DEFAULT_MAX_TOKENS})`,
    parameters, promptSha256: frozen.promptSha256, schemaSha256: frozen.schemaSha256, valid: settingProblems.length === 0,
  };

  // 3. The scored-run registry (read-only).
  const registryPath = env.SPECTRAL_V111_TEST_REGISTRY;
  const registry: { configured: boolean; path: string | null; exists: boolean | null; alreadyScored: boolean | null; detail: string } =
    { configured: false, path: registryPath ?? null, exists: null, alreadyScored: null, detail: "" };
  if (!registryPath) {
    registry.detail = "SPECTRAL_V111_TEST_REGISTRY is not set; the scored-configuration check was not run.";
    blockers.push("Set SPECTRAL_V111_TEST_REGISTRY to one persistent, private directory used by every capture and scoring command.");
  } else if (!isAbsolute(registryPath)) {
    registry.detail = "SPECTRAL_V111_TEST_REGISTRY must be an absolute path.";
    blockers.push(registry.detail);
  } else {
    registry.configured = true;
    const st = lstatSync(registryPath, { throwIfNoEntry: false });
    registry.exists = !!st;
    if (st && !st.isDirectory()) {
      registry.detail = "The registry path exists but is not a directory.";
      blockers.push(registry.detail);
    } else {
      if (!st) warnings.push(`Registry directory ${registryPath} does not exist yet. The first score creates it. If earlier scores are stored elsewhere, point SPECTRAL_V111_TEST_REGISTRY there instead.`);
      if (configuration.valid) {
        try {
          checkTestScore(readTestConfiguration({ model, prompt_sha256: frozen.promptSha256, schema_sha256: frozen.schemaSha256, parameters }), undefined, registryPath);
          registry.alreadyScored = false;
          registry.detail = "This configuration has not been scored.";
        } catch (e) {
          registry.alreadyScored = true;
          registry.detail = (e as Error).message;
          blockers.push(`Already scored: ${registry.detail} Change the pinned model or max_tokens only as a new, deliberate configuration.`);
        }
      } else {
        registry.detail = "Not checked: the model or max_tokens setting is invalid.";
      }
    }
  }

  // 4. Credentials (presence only) and endpoint.
  const apiKeyConfigured = !!env.SPECTRAL_VISION_API_KEY;
  if (!apiKeyConfigured) blockers.push("SPECTRAL_VISION_API_KEY is not set on this machine.");
  // SPECTRAL_VISION_PROVIDER=gemini selects the Gemini adapter's endpoint (v111-gemini-provider.ts).
  let endpoint = env.SPECTRAL_VISION_PROVIDER === "gemini" ? "https://generativelanguage.googleapis.com" : "https://api.anthropic.com";
  try { if (env.SPECTRAL_VISION_BASE_URL) endpoint = new URL(env.SPECTRAL_VISION_BASE_URL).origin; }
  catch { blockers.push("SPECTRAL_VISION_BASE_URL is not a valid URL."); }

  // 5. Run limits under the frozen retry rule, and cost only from supplied rates.
  const testPhotos = frozen.photos.length;
  const maxRequests = testPhotos * MAX_ATTEMPTS;
  const maxOutputTokens = Number.isFinite(maxTokens) ? maxRequests * maxTokens : null;
  const { inputUsdPerMTok: inRate, outputUsdPerMTok: outRate, inputTokensPerRequest: inTok } = opts;
  const cost = outRate === undefined && inRate === undefined
    ? { estimated: false as const, detail: "Not estimated: no rates supplied." }
    : {
        estimated: true as const,
        outputUsdCeiling: outRate !== undefined && maxOutputTokens !== null ? (maxOutputTokens * outRate) / 1e6 : null,
        inputUsdEstimate: inRate !== undefined && inTok !== undefined ? (maxRequests * inTok * inRate) / 1e6 : null,
        detail: inRate !== undefined && inTok === undefined
          ? "Input cost not estimated: supply the measured input tokens per request (from the smoke test's usage)."
          : "Ceilings use the frozen maximum of two attempts per photo and the supplied rates.",
      };

  return {
    ready: blockers.length === 0,
    notice: "Offline readiness check. No API call was made and nothing was written. A live capture runs only with the owner's explicit --i-approve-live-vision-calls flag.",
    intake, configuration, registry,
    credentials: { apiKeyConfigured, endpoint, liveEndpoint: !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(endpoint) },
    limits: { testPhotos, maxAttemptsPerPhoto: MAX_ATTEMPTS, maxRequests, maxTokensPerRequest: configuration.maxTokens, maxOutputTokens },
    cost, blockers, warnings,
  };
}

export type V111Readiness = Awaited<ReturnType<typeof checkV111Readiness>>;

export function renderReadiness(r: V111Readiness): string {
  const mark = (ok: boolean) => (ok ? "ready  " : "MISSING");
  const c = r.configuration, l = r.limits;
  const lines = [
    `Spectral v1.1.1 benchmark readiness: ${r.ready ? "READY FOR APPROVAL" : "NOT READY"}`,
    r.notice, "",
    `[${mark(r.intake.valid)}] Intake: dev photos ${r.intake.dev.valid}/${r.intake.dev.required}, test photos ${r.intake.test.valid}/${r.intake.test.required}, answer boxes ${r.intake.answerBoxes.valid}/${r.intake.answerBoxes.required}`,
    ...(r.intake.invalidPhotos.length ? [`          Photos missing or unusable: ${r.intake.invalidPhotos.join(", ")}`] : []),
    ...(r.intake.missingAnswerBoxes.length ? [`          Answer boxes missing or invalid: ${r.intake.missingAnswerBoxes.join(", ")}`] : []),
    `[${mark(c.valid)}] Model: ${c.model ?? "(not set)"}; max_tokens ${c.maxTokens ?? "invalid"} [${c.maxTokensSource}]; temperature 0; ${c.parameters.max_attempts} attempts; ${c.parameters.attempt_timeout_ms} ms per attempt`,
    `          Frozen prompt SHA-256 ${c.promptSha256}`,
    `          Frozen schema SHA-256 ${c.schemaSha256}`,
    `[${mark(r.registry.configured && r.registry.alreadyScored === false)}] Registry: ${r.registry.path ?? "(SPECTRAL_V111_TEST_REGISTRY not set)"}${r.registry.exists === false ? " (does not exist yet)" : ""}`,
    `          ${r.registry.detail}`,
    `[${mark(r.credentials.apiKeyConfigured)}] API key: ${r.credentials.apiKeyConfigured ? "configured (not shown)" : "not configured"}; endpoint ${r.credentials.endpoint}${r.credentials.liveEndpoint ? " (live)" : " (local)"}`,
    "",
    `Run limits: ${l.testPhotos} test photos, at most ${l.maxRequests} API requests (${l.maxAttemptsPerPhoto} per photo under the frozen retry rule), at most ${l.maxOutputTokens ?? "?"} output tokens (${l.maxRequests} x ${l.maxTokensPerRequest ?? "?"}).`,
    r.cost.estimated
      ? `Cost: output ceiling ${r.cost.outputUsdCeiling === null ? "not estimated" : `$${r.cost.outputUsdCeiling.toFixed(4)}`}; input ${r.cost.inputUsdEstimate === null ? "not estimated" : `$${r.cost.inputUsdEstimate.toFixed(4)}`}. ${r.cost.detail}`
      : `Cost: ${r.cost.detail}`,
    ...(r.warnings.length ? ["", "Warnings:", ...r.warnings.map(w => `- ${w}`)] : []),
    ...(r.blockers.length ? ["", "Blockers:", ...r.blockers.map(b => `- ${b}`)] : []),
  ];
  return lines.join("\n") + "\n";
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const take = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const num = (name: string) => { const v = take(name); if (v === undefined) return undefined; const n = Number(v); if (!Number.isFinite(n) || n < 0) throw new Error(`${name} needs a non-negative number.`); return n; };
  try {
    const json = args.includes("--json"); if (json) args.splice(args.indexOf("--json"), 1);
    const opts = { inputUsdPerMTok: num("--input-usd-per-mtok"), outputUsdPerMTok: num("--output-usd-per-mtok"), inputTokensPerRequest: num("--input-tokens-per-request") };
    const [inputs, ...extra] = args;
    if (!inputs || extra.length) {
      console.error("Usage: v111-readiness.ts <inputs-dir> [--json] [--output-usd-per-mtok N] [--input-usd-per-mtok N --input-tokens-per-request N]");
      process.exitCode = 2;
    } else {
      const r = await checkV111Readiness(inputs, opts);
      process.stdout.write(json ? JSON.stringify(r, null, 2) + "\n" : renderReadiness(r));
      process.exitCode = r.ready ? 0 : 1;
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 2;
  }
}
