// CI-only stand-in for the vision API (authored by Claude). Returns a fixed, schema-valid reading
// and a usage block, so the deployed container can be exercised end to end with NO real key or spend.
import { createServer } from "node:http";
const WIRE = {
  parts: [
    { id: "V1", kind: "V", terminals: ["V1.1", "V1.2"], bbox: [140, 300, 120, 240], confidence: 0.95, value_text: "5V", value_confidence: 0.92, polarity_confidence: 0.95, alternatives: [] },
    { id: "R1", kind: "R", terminals: ["R1.1", "R1.2"], bbox: [520, 170, 300, 110], confidence: 0.94, value_text: "1k", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] },
    { id: "R2", kind: "R", terminals: ["R2.1", "R2.2"], bbox: [1180, 330, 110, 260], confidence: 0.94, value_text: "2k", value_confidence: 0.9, polarity_confidence: 1, alternatives: [] },
  ],
  nets: [{ id: "a", terminals: ["V1.1", "R1.1"], confidence: 0.95 }, { id: "b", terminals: ["R1.2", "R2.1"], confidence: 0.9 }, { id: "g", terminals: ["V1.2", "R2.2"], confidence: 0.93 }],
  junctions: [], ground_net: "g", ground_confidence: 0.9, image_quality_notes: "",
};
let calls = 0;
createServer((req, res) => {
  if (req.url === "/calls") { res.end(String(calls)); return; }
  req.resume(); req.on("end", () => {
    calls++;
    res.writeHead(200, { "content-type": "application/json", "request-id": `req_fake_${calls}` });
    res.end(JSON.stringify({ id: `msg_fake_${calls}`, type: "message", role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name: "report_circuit", input: WIRE }], usage: { input_tokens: 3000, output_tokens: 800 } }));
  });
}).listen(9000, "0.0.0.0", () => console.log("fake vision on :9000"));
