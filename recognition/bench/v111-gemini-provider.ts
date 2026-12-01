// Gemini API (generateContent) provider for the frozen v1.1.1 capture runner. SERVER-SIDE ONLY.
// Authored by Claude, 2026-11-29. Status: tested against a local fake of the API. Never called live by Claude.
//
// Same contract as v111-claude-provider.ts. The request holds the pinned model, temperature 0, maxOutputTokens,
// and one user turn of [the original JPEG as base64, the frozen prompt text, the frozen schema text]. There is no
// system instruction, no tools, no JSON mode and no safety overrides. The reply must be exactly one non-thought
// text part, and its characters are saved byte for byte. The runner owns the frozen retry policy and passes its
// abort signal through.
//
// Cost: Google's free tier applies only to a project with NO billing account linked. Such a project cannot be
// charged: a request over the free limits fails with HTTP 429 instead. Free-tier content may be used by Google to
// improve its products (Google's pricing page). The key is sent in the x-goog-api-key header, never in the URL,
// so it doesn't end up in logs.
import type { V111Provider, V111Reply, V111Request } from "./v111-capture.ts";
import { MAX_IMAGE_BASE64_BYTES, V111ProviderError, v111ProviderSettingProblems, DEFAULT_MAX_TOKENS } from "./v111-claude-provider.ts";

export const GEMINI_PROVIDER_ID = "google-gemini-generatecontent-text";
export const GEMINI_DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com";

export interface GeminiV111Config {
  apiKey: string;
  /** Exact model ID as listed in Google AI Studio (e.g. a Flash model). Aliases ending in -latest are refused. */
  model: string;
  baseUrl?: string;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
  /** Must be true for any non-loopback base URL; only the owner's explicit CLI approval sets it. */
  liveApproved?: boolean;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const short = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").slice(0, 200);
const utf8 = (b: Buffer, what: string) => {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); }
  catch { throw new V111ProviderError("BAD_ENVELOPE", `${what} is not valid UTF-8.`); }
};
const MODEL_ID = /^[a-z0-9][a-z0-9.\-]*$/;

export function geminiSettingProblems(model: string | undefined, maxTokens: number): string[] {
  const p = v111ProviderSettingProblems(model, maxTokens);
  if (!p.length && !MODEL_ID.test(model!)) p.push(`"${model}" is not a plain Gemini model ID (lowercase letters, digits, dots and dashes).`);
  return p;
}

/** The exact request body. Exported so tests can check it is built from the three inputs only. */
export function buildGeminiBody(cfg: { maxTokens?: number }, req: V111Request) {
  const prompt = utf8(req.prompt, "The frozen prompt"), schema = utf8(req.schema, "The frozen schema");
  const data = req.photo.toString("base64");
  if (data.length > MAX_IMAGE_BASE64_BYTES) throw new V111ProviderError("IMAGE_TOO_LARGE", `The photo is ${data.length} bytes as base64; the limit is ${MAX_IMAGE_BASE64_BYTES}.`);
  return {
    contents: [{ role: "user", parts: [{ inline_data: { mime_type: "image/jpeg", data } }, { text: prompt }, { text: schema }] }],
    generationConfig: { temperature: 0, maxOutputTokens: cfg.maxTokens ?? DEFAULT_MAX_TOKENS },
  };
}

/** Recover the model's exact JSON bytes from a generateContent response, or refuse. */
export function recoverGeminiReply(body: Buffer, pinnedModel: string): V111Reply {
  let env: any;
  try { env = JSON.parse(utf8(body, "The API response")); }
  catch (e) { throw e instanceof V111ProviderError ? e : new V111ProviderError("BAD_ENVELOPE", "The API response is not JSON."); }
  if (env?.promptFeedback?.blockReason) throw new V111ProviderError("REFUSED", `The photo was blocked (${short(env.promptFeedback.blockReason)}).`);
  if (!Array.isArray(env?.candidates) || env.candidates.length !== 1) throw new V111ProviderError("BAD_ENVELOPE", "Expected exactly one candidate.");
  const c = env.candidates[0];
  if (c.finishReason === "MAX_TOKENS") throw new V111ProviderError("TRUNCATED", "The reply was cut off at maxOutputTokens.");
  if (["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY"].includes(c.finishReason)) throw new V111ProviderError("REFUSED", `The model stopped (${c.finishReason}).`);
  if (c.finishReason !== "STOP") throw new V111ProviderError("BAD_ENVELOPE", `Unexpected finishReason ${short(c.finishReason)}.`);
  const parts = Array.isArray(c.content?.parts) ? c.content.parts.filter((p: any) => p?.thought !== true) : [];
  const [part, ...rest] = parts;
  if (rest.length || typeof part?.text !== "string" || Object.keys(part).some((k) => k !== "text" && k !== "thoughtSignature"))
    throw new V111ProviderError("NOT_RECOVERABLE", `Expected exactly one text part; got ${parts.map((p: any) => short(Object.keys(p ?? {}).join("+"))).join(", ") || "none"}.`);
  if (LONE_SURROGATE.test(part.text)) throw new V111ProviderError("NOT_RECOVERABLE", "The reply text contains an unpaired surrogate.");
  const bytes = Buffer.from(part.text, "utf8");
  if (bytes.toString("utf8") !== part.text) throw new V111ProviderError("NOT_RECOVERABLE", "The reply text does not round-trip through UTF-8.");
  // Gemini reports the serving version in modelVersion; it must be the pinned model (the runner aborts otherwise).
  const model = typeof env.modelVersion === "string" && env.modelVersion ? env.modelVersion : pinnedModel;
  const u = env.usageMetadata;
  const usage = u && typeof u === "object"
    ? { ...(Number.isFinite(u.promptTokenCount) ? { input_tokens: u.promptTokenCount } : {}), ...(Number.isFinite(u.candidatesTokenCount) ? { output_tokens: u.candidatesTokenCount + (Number.isFinite(u.thoughtsTokenCount) ? u.thoughtsTokenCount : 0) } : {}) }
    : undefined;
  return { bytes, model, ...(usage ? { usage } : {}) };
}

export function geminiV111Provider(cfg: GeminiV111Config): V111Provider {
  if (!cfg.apiKey) throw new Error("An API key is required (read it server-side from SPECTRAL_VISION_API_KEY).");
  const maxTokens = cfg.maxTokens ?? DEFAULT_MAX_TOKENS;
  const [problem] = geminiSettingProblems(cfg.model, maxTokens);
  if (problem) throw new Error(problem);
  const model = cfg.model;
  const base = new URL(cfg.baseUrl ?? GEMINI_DEFAULT_BASE_URL);
  if (!LOOPBACK.has(base.hostname) && cfg.liveApproved !== true)
    throw new Error(`Refusing ${base.origin}: live vision calls need the owner's explicit approval. Use a local fake API for tests.`);
  const url = `${base.href.replace(/\/$/, "")}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const f = cfg.fetchImpl ?? fetch;
  return {
    id: GEMINI_PROVIDER_ID, model, temperature: 0, synthetic: false, maxTokens,
    async read(request: V111Request, signal: AbortSignal): Promise<V111Reply> {
      const built = buildGeminiBody({ maxTokens }, request);
      if (built.generationConfig.maxOutputTokens !== maxTokens || built.generationConfig.temperature !== 0)
        throw new Error("Request parameters differ from the recorded configuration; nothing was sent.");
      let res: Response;
      try {
        res = await f(url, { method: "POST", signal, headers: { "content-type": "application/json", "x-goog-api-key": cfg.apiKey }, body: JSON.stringify(built) });
      } catch (e) {
        if (signal.aborted) throw e;
        throw new V111ProviderError("NETWORK", `Could not reach the Gemini API: ${short((e as Error)?.message)}`);
      }
      const raw = Buffer.from(await res.arrayBuffer());
      if (!res.ok) {
        let st = "";
        try { st = short(JSON.parse(raw.toString("utf8"))?.error?.status); } catch { /* not JSON */ }
        const hint = res.status === 429 ? " Free-tier limit reached: wait and rerun, or stop. Nothing is charged on a project without billing." : "";
        const err = new V111ProviderError("HTTP", `Gemini API returned HTTP ${res.status}${st ? ` (${st})` : ""}.${hint}`, res.status);
        // A 429 is a quota or rate limit, not the model failing the photo: the runner aborts instead of spending a retry.
        if (res.status === 429) Object.assign(err, { abortRun: true });
        throw err;
      }
      return recoverGeminiReply(raw, model);
    },
  };
}

export function geminiV111ProviderFromEnv(env: NodeJS.ProcessEnv = process.env, extra: Pick<GeminiV111Config, "fetchImpl" | "liveApproved"> = {}): V111Provider {
  return geminiV111Provider({
    apiKey: env.SPECTRAL_VISION_API_KEY ?? "",
    model: env.SPECTRAL_VISION_MODEL ?? "",
    baseUrl: env.SPECTRAL_VISION_BASE_URL || undefined,
    maxTokens: env.SPECTRAL_MAX_OUTPUT_TOKENS ? Number(env.SPECTRAL_MAX_OUTPUT_TOKENS) : undefined,
    ...extra,
  });
}
