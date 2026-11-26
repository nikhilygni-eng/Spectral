// Shared test fixtures (V8): a plain module, so importing them doesn't re-run another file's tests.
import { TOOL_NAME } from "../server/vision-claude.ts";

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
export const DIMS = { width: 800, height: 450 };
export const apiResponse = (input: unknown, extra: Record<string, unknown> = {}) => ({
  id: "msg_test", type: "message", role: "assistant", stop_reason: "tool_use",
  content: [{ type: "text", text: "Reading the circuit." }, { type: "tool_use", id: "toolu_x", name: TOOL_NAME, input }], usage: { input_tokens: 1500, output_tokens: 400 }, ...extra,
});
