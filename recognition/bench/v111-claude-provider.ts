// Claude Messages API provider for the frozen v1.1.1 capture runner. SERVER-SIDE ONLY.
// Status: tested against a local fake of the Messages API. Never called against the live API.
//
// Follows recognition/server/vision-claude.ts conventions (base URL, x-api-key, anthropic-version,
// SPECTRAL_VISION_* environment names, injectable fetch). It deliberately does NOT use tool_use: the
// API returns a tool's input as a parsed object, so the model's original JSON bytes would be lost.
// It reads the model's single text block instead. Decoding the response envelope's JSON string gives
// back exactly the characters the model emitted, including its whitespace and escapes.
//
// What the request contains, and nothing more: the pinned model, temperature 0, max_tokens, and one
// user message with [the original JPEG as base64, the frozen prompt text, the frozen schema text].
// No system prompt, no tools, no extra instructions. No retries here: the runner owns the frozen
// retry policy, and its abort signal is passed to the HTTP request.
import type { V111Provider, V111Reply, V111Request } from "./v111-capture.ts";
import { FIXTURE_MODEL_PREFIX } from "./v111-test-registry.ts";

export const PROVIDER_ID = "anthropic-messages-text";
const DEFAULT_BASE_URL = "https://api.anthropic.com";
/** Base64 size limit per image, from the repo's API notes (vision-claude.ts); refused before any request. */
export const MAX_IMAGE_BASE64_BYTES = 10 * 1024 * 1024;

export interface ClaudeV111Config {
  apiKey: string;
  /** Exact pinned model ID. Aliases ending in -latest are refused. */
  model: string;
  baseUrl?: string;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
  /**
   * Must be true for any non-loopback base URL. Nothing in the repo sets it: the benchmark CLI stays
   * fixture-only until the owner approves live use.
   */
  liveApproved?: boolean;
}

export class V111ProviderError extends Error {
  constructor(public code: "HTTP" | "NETWORK" | "BAD_ENVELOPE" | "NOT_RECOVERABLE" | "TRUNCATED" | "REFUSED" | "IMAGE_TOO_LARGE", message: string, public status?: number) {
    super(message);
  }
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const strictUtf8 = (bytes: Buffer, what: string) => {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new V111ProviderError("BAD_ENVELOPE", `${what} is not valid UTF-8.`); }
};
const short = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").slice(0, 200);

/** The exact request body. Exported so tests can check it is built from the three inputs only. */
export function buildV111Body(cfg: Pick<ClaudeV111Config, "model" | "maxTokens">, req: V111Request) {
  const prompt = strictUtf8(req.prompt, "The frozen prompt"), schema = strictUtf8(req.schema, "The frozen schema");
  const data = req.photo.toString("base64");
  if (data.length > MAX_IMAGE_BASE64_BYTES) throw new V111ProviderError("IMAGE_TOO_LARGE", `The photo is ${data.length} bytes as base64; the limit is ${MAX_IMAGE_BASE64_BYTES}.`);
  return {
    model: cfg.model,
    max_tokens: cfg.maxTokens ?? 4096,
    temperature: 0,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data } },
        { type: "text", text: prompt },
        { type: "text", text: schema },
      ],
    }],
  };
}

/** Recover the model's exact JSON bytes from a Messages API response body, or refuse. */
export function recoverReplyBytes(body: Buffer): V111Reply {
  let env: any;
  try { env = JSON.parse(strictUtf8(body, "The API response")); }
  catch (e) { throw e instanceof V111ProviderError ? e : new V111ProviderError("BAD_ENVELOPE", "The API response is not JSON."); }
  if (env?.type !== "message" || !Array.isArray(env.content)) throw new V111ProviderError("BAD_ENVELOPE", "The API response is not a message.");
  if (typeof env.model !== "string" || !env.model) throw new V111ProviderError("BAD_ENVELOPE", "The API response does not name its model.");
  if (env.stop_reason === "refusal") throw new V111ProviderError("REFUSED", "The model declined to read the photo.");
  if (env.stop_reason === "max_tokens") throw new V111ProviderError("TRUNCATED", "The reply was cut off at max_tokens.");
  if (env.stop_reason !== "end_turn") throw new V111ProviderError("BAD_ENVELOPE", `Unexpected stop_reason ${short(env.stop_reason)}.`);
  // Exactly one text block: anything else (tool_use input, several text blocks to join) means the
  // emitted bytes can't be recovered unambiguously.
  const [block, ...rest] = env.content;
  if (rest.length || block?.type !== "text" || typeof block.text !== "string")
    throw new V111ProviderError("NOT_RECOVERABLE", `Expected exactly one text block; got ${env.content.map((b: any) => short(b?.type)).join(", ") || "none"}.`);
  if (LONE_SURROGATE.test(block.text)) throw new V111ProviderError("NOT_RECOVERABLE", "The reply text contains an unpaired surrogate, so its UTF-8 bytes can't be recovered.");
  const bytes = Buffer.from(block.text, "utf8");
  if (bytes.toString("utf8") !== block.text) throw new V111ProviderError("NOT_RECOVERABLE", "The reply text does not round-trip through UTF-8.");
  const u = env.usage;
  const usage = u && typeof u === "object"
    ? { ...(Number.isFinite(u.input_tokens) ? { input_tokens: u.input_tokens } : {}), ...(Number.isFinite(u.output_tokens) ? { output_tokens: u.output_tokens } : {}) }
    : undefined;
  return { bytes, model: env.model, ...(usage ? { usage } : {}) };
}

export const DEFAULT_MAX_TOKENS = 4096;

/** The model and max_tokens rules this provider enforces, as a list of problems (empty when valid). */
export function v111ProviderSettingProblems(model: string | undefined, maxTokens: number): string[] {
  const problems: string[] = [];
  const m = model?.trim();
  if (!m || m !== model) problems.push("A pinned model ID is required.");
  else if (/-latest$/.test(m)) problems.push(`"${m}" is an alias; pin an exact model ID.`);
  else if (m.startsWith(FIXTURE_MODEL_PREFIX)) problems.push("Synthetic model IDs belong to the fixture provider.");
  if (!Number.isInteger(maxTokens) || maxTokens < 1024 || maxTokens > 16000) problems.push("maxTokens must be an integer from 1024 to 16000.");
  return problems;
}

export function claudeV111Provider(cfg: ClaudeV111Config): V111Provider {
  if (!cfg.apiKey) throw new Error("An API key is required (read it server-side, e.g. SPECTRAL_VISION_API_KEY).");
  const maxTokens = cfg.maxTokens ?? DEFAULT_MAX_TOKENS;
  const [problem] = v111ProviderSettingProblems(cfg.model, maxTokens);
  if (problem) throw new Error(problem);
  const model = cfg.model;
  const base = new URL(cfg.baseUrl ?? DEFAULT_BASE_URL);
  if (!LOOPBACK.has(base.hostname) && cfg.liveApproved !== true)
    throw new Error(`Refusing ${base.origin}: live vision calls need the owner's approval (liveApproved). Use a local fake API for tests.`);
  const url = `${base.href.replace(/\/$/, "")}/v1/messages`;
  const f = cfg.fetchImpl ?? fetch;
  return {
    id: PROVIDER_ID,
    model, temperature: 0, synthetic: false,
    // The one value used both to build every request and to record parameters.max_tokens.
    maxTokens,
    async read(request: V111Request, signal: AbortSignal): Promise<V111Reply> {
      const built = buildV111Body({ model, maxTokens }, request);
      // The recorded setting and the request can't drift: refuse to send anything else.
      if (built.max_tokens !== maxTokens || built.temperature !== 0 || built.model !== model)
        throw new Error("Request parameters differ from the recorded configuration; nothing was sent.");
      const body = JSON.stringify(built);
      let res: Response;
      try {
        res = await f(url, { method: "POST", signal, headers: { "content-type": "application/json", "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01" }, body });
      } catch (e) {
        if (signal.aborted) throw e;
        throw new V111ProviderError("NETWORK", `Could not reach the Messages API: ${short((e as Error)?.message)}`);
      }
      const raw = Buffer.from(await res.arrayBuffer());
      if (!res.ok) {
        let type = "";
        try { type = short(JSON.parse(raw.toString("utf8"))?.error?.type); } catch { /* not JSON */ }
        const rid = res.headers.get("request-id");
        throw new V111ProviderError("HTTP", `Messages API returned HTTP ${res.status}${type ? ` (${type})` : ""}${rid ? `, request ${short(rid)}` : ""}.`, res.status);
      }
      return recoverReplyBytes(raw);
    },
  };
}

/** Server-side construction from the environment. Never sets liveApproved. */
export function claudeV111ProviderFromEnv(env: NodeJS.ProcessEnv = process.env, extra: Pick<ClaudeV111Config, "fetchImpl" | "liveApproved"> = {}): V111Provider {
  return claudeV111Provider({
    apiKey: env.SPECTRAL_VISION_API_KEY ?? "",
    model: env.SPECTRAL_VISION_MODEL ?? "",
    baseUrl: env.SPECTRAL_VISION_BASE_URL || undefined,
    maxTokens: env.SPECTRAL_MAX_OUTPUT_TOKENS ? Number(env.SPECTRAL_MAX_OUTPUT_TOKENS) : undefined,
    ...extra,
  });
}
