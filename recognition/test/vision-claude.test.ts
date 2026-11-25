// Authored by Claude. Claude-vision provider tests against canned API responses (no live API).
import { test } from "node:test";
import assert from "node:assert/strict";
import { WIRE_TOOL, buildRequest, parseResponse, wireToSchema, callClaude, UpstreamError, TOOL_NAME } from "../server/vision-claude.ts";
import { validateRecognition } from "../src/schema.ts";
import { toCandidate } from "../src/adapter.ts";

export const WIRE_RC = {
  parts: [
    { id: "V1", kind: "V", terminals: ["V1.1", "V1.2"], bbox: [100, 200, 80, 160], confidence: 0.95, value_text: "5V", value_confidence: 0.9, polarity_confidence: 0.92, alternatives: [] },
    { id: "R1", kind: "R", terminals: ["R1.1", "R1.2"], bbox: [260, 120, 180, 60], confidence: 0.93, value_text: "1k", value_confidence: 0.88, polarity_confidence: 1, alternatives: [] },
    { id: "R2", kind: "r", terminals: ["R2.1", "R2.2"], bbox: [520, 200, 60, 160], confidence: 0.9, value_text: "4.7", value_confidence: 0.5, polarity_confidence: 1,
      alternatives: [{ kind: "R", value_text: "4.7k", confidence: 0.45 }, { kind: "R", value_text: "", confidence: 0.1 }] },
  ],
  nets: [
    { id: "a", terminals: ["V1.1", "R1.1"], confidence: 0.95 },
    { id: "b", terminals: ["R1.2", "R2.1"], confidence: 0.9 },
    { id: "g", terminals: ["V1.2", "R2.2"], confidence: 0.93 },
  ],
  junctions: [],
  ground_net: "g", ground_confidence: 0.9,
  image_quality_notes: "slight blur at right",
};
const DIMS = { width: 800, height: 450 };
export const apiResponse = (input: unknown, extra: Record<string, unknown> = {}) => ({
  id: "msg_test", type: "message", role: "assistant", stop_reason: "tool_use",
  content: [{ type: "text", text: "Reading the circuit." }, { type: "tool_use", id: "toolu_x", name: TOOL_NAME, input }], usage: { input_tokens: 1500, output_tokens: 400 }, ...extra,
});

test("strict tool schema follows the documented constraints", () => {
  assert.equal(WIRE_TOOL.strict, true);
  const walk = (s: any, path: string, optionals: { n: number }) => {
    if (s.type === "object") {
      assert.equal(s.additionalProperties, false, `${path} needs additionalProperties:false`);
      const props = Object.keys(s.properties);
      optionals.n += props.filter((p) => !s.required.includes(p)).length;
      for (const p of props) walk(s.properties[p], `${path}.${p}`, optionals);
    }
    if (s.type === "array") walk(s.items, `${path}[]`, optionals);
    for (const k of ["minimum", "maximum", "minLength", "maxLength", "anyOf", "oneOf"]) assert.ok(!(k in s), `${path} uses ${k}`);
  };
  const opt = { n: 0 };
  walk(WIRE_TOOL.input_schema, "$", opt);
  assert.ok(opt.n <= 24, `${opt.n} optional params`);
  assert.match(WIRE_TOOL.name, /^[a-zA-Z0-9_-]{1,128}$/);
});

test("request: image block before text, auto tool choice (forced choice 400s on newer models), key not in body", () => {
  const r = buildRequest({ model: "claude-opus-5-5" }, { base64: "AAAA", mediaType: "image/jpeg", width: 800, height: 450 });
  assert.equal(r.messages[0].content[0].type, "image");
  assert.equal(r.messages[0].content[1].type, "text");
  assert.deepEqual(r.tool_choice, { type: "auto" });
  assert.match(r.messages[0].content[1].text as string, /800×450/);
  assert.ok(!JSON.stringify(r).includes("x-api-key"));
});

test("response parsing: tool_use extracted; text-only, truncated and refused responses are structured errors", () => {
  assert.deepEqual(parseResponse(apiResponse(WIRE_RC)), WIRE_RC);
  const code = (fn: () => unknown) => { try { fn(); return "none"; } catch (e) { return (e as UpstreamError).code; } };
  assert.equal(code(() => parseResponse({ stop_reason: "end_turn", content: [{ type: "text", text: "I see a resistor" }] })), "NO_STRUCTURED_OUTPUT");
  assert.equal(code(() => parseResponse({ stop_reason: "max_tokens", content: [{ type: "text", text: "..." }] })), "TRUNCATED");
  assert.equal(code(() => parseResponse(apiResponse(WIRE_RC, { stop_reason: "max_tokens" }))), "TRUNCATED");
  assert.equal(code(() => parseResponse({ stop_reason: "refusal", content: [] })), "REFUSED");
  assert.equal(code(() => parseResponse({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "other_tool", input: {} }] })), "NO_STRUCTURED_OUTPUT");
});

test("wire -> schema: valid, enum case normalised, empty strings dropped, polarity kept for sources only", () => {
  const { result, notes } = wireToSchema(WIRE_RC, DIMS);
  const v = validateRecognition(result);
  assert.ok(v.ok, JSON.stringify(!v.ok && v.issues));
  assert.equal(result.parts[2].kind, "R");
  assert.equal(result.parts[0].polarityConfidence, 0.92);
  assert.equal(result.parts[1].polarityConfidence, undefined);
  assert.deepEqual(result.parts[2].alternatives, [{ confidence: 0.45, valueText: "4.7k" }]);
  assert.ok(notes.some((n) => /slight blur/.test(n)));
  const c = toCandidate(result);
  assert.deepEqual(c.readings.filter((r) => r.flagged).map((r) => r.id), ["R2"]);
});

test("wire -> schema never invents: no ground drawn -> no ground; unreadable value -> flagged", () => {
  const w = structuredClone(WIRE_RC); w.ground_net = ""; w.parts[1].value_text = ""; w.parts[1].value_confidence = 0;
  const { result } = wireToSchema(w, DIMS);
  assert.equal(result.ground, undefined);
  assert.equal(result.parts[1].value, undefined);
  const c = toCandidate(result);
  assert.ok(c.notes.some((n) => /No ground/.test(n)));
  assert.ok(c.readings.find((r) => r.id === "R1")!.reasons.includes("no value"));
});

test("bbox overshoot: small is clamped with a note, large is left for the validator to reject", () => {
  const w = structuredClone(WIRE_RC); w.parts[2].bbox = [760, 200, 50, 100]; // 10 px over an 800 px image
  const a = wireToSchema(w, DIMS);
  assert.ok(validateRecognition(a.result).ok);
  assert.ok(a.notes.some((n) => /clamped/.test(n)));
  w.parts[2].bbox = [700, 200, 400, 100];
  assert.equal(validateRecognition(wireToSchema(w, DIMS).result).ok, false);
});

test("hallucinated structure that breaks the schema is rejected, not repaired", () => {
  const w = structuredClone(WIRE_RC);
  w.nets.push({ id: "x", terminals: ["R9.1"], confidence: 0.9 }); // terminal of a part that doesn't exist
  assert.equal(validateRecognition(wireToSchema(w, DIMS).result).ok, false);
  const w2 = structuredClone(WIRE_RC);
  w2.nets[0].terminals.push("R1.2"); // terminal in two nets
  assert.equal(validateRecognition(wireToSchema(w2, DIMS).result).ok, false);
});

// ---------------- HTTP behaviour with an injected fetch ----------------
const img = { base64: "AAAA", mediaType: "image/jpeg", width: 800, height: 450 };
const resp = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });

test("callClaude: success returns wire + request id; sends key only in header", async () => {
  let seen: RequestInit | undefined, seenUrl = "";
  const r = await callClaude({ apiKey: "sk-test-SECRET", baseUrl: "http://fake", fetchImpl: (async (u: string, init: RequestInit) => { seen = init; seenUrl = u; return resp(200, apiResponse(WIRE_RC), { "request-id": "req_1" }); }) as typeof fetch }, img, new AbortController().signal);
  assert.equal(r.requestId, "req_1");
  assert.equal(seenUrl, "http://fake/v1/messages");
  assert.equal((seen!.headers as Record<string, string>)["x-api-key"], "sk-test-SECRET");
  assert.equal((seen!.headers as Record<string, string>)["anthropic-version"], "2023-06-01");
  assert.ok(!String(seen!.body).includes("SECRET"));
});

test("callClaude: HTTP errors map to codes; messages never contain the key or upstream body", async () => {
  const cases: Array<[number, string, boolean]> = [[401, "UPSTREAM_AUTH", false], [403, "UPSTREAM_AUTH", false], [429, "UPSTREAM_RATE_LIMITED", true], [400, "UPSTREAM_BAD_REQUEST", false], [413, "UPSTREAM_BAD_REQUEST", false], [500, "UPSTREAM_UNAVAILABLE", true], [529, "UPSTREAM_UNAVAILABLE", true]];
  for (const [status, code, retryable] of cases) {
    let calls = 0;
    try {
      await callClaude({ apiKey: "sk-test-SECRET", maxRetries: 1, fetchImpl: (async () => { calls++; return resp(status, { error: { message: "invalid x-api-key sk-test-SECRET" } }, { "retry-after": "7" }); }) as typeof fetch }, img, new AbortController().signal);
      assert.fail("should throw");
    } catch (e) {
      const u = e as UpstreamError;
      assert.equal(u.code, code, String(status));
      assert.equal(u.retryable, retryable);
      assert.ok(!u.message.includes("SECRET") && !u.message.includes("invalid x-api-key"), u.message);
      if (status === 429) assert.equal(u.retryAfterS, 7);
      assert.equal(calls, status >= 500 ? 2 : 1, `${status}: retries only for 5xx`);
    }
  }
});

test("callClaude: network failure retried once then UPSTREAM_NETWORK; abort propagates", async () => {
  let calls = 0;
  await assert.rejects(callClaude({ apiKey: "k", maxRetries: 1, fetchImpl: (async () => { calls++; throw new TypeError("fetch failed"); }) as typeof fetch }, img, new AbortController().signal), (e: UpstreamError) => e.code === "UPSTREAM_NETWORK");
  assert.equal(calls, 2);
  const ac = new AbortController();
  const p = callClaude({ apiKey: "k", fetchImpl: ((_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))))) as typeof fetch }, img, ac.signal);
  ac.abort();
  await assert.rejects(p);
});
