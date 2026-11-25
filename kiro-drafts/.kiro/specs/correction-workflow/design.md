<!-- DRAFT by Claude. -->
# Design: recognition correction workflow

## Data
```ts
interface RecognizedComponent extends Component {
  bbox: [x, y, w, h];                 // image pixels
  confidence: number;                 // 0..1, calibrated (see TECH_REVIEW §2)
  alternatives: Array<{ label: string; patch: Partial<Component>; confidence: number }>;
  confirmed: boolean;
}
interface CorrectionEvent { t: number; kind: "alt" | "confirm" | "kind" | "value" | "delete" | "wire"; componentId?: string; before: unknown; after: unknown }
```
The event log is the source of the tap count. Undo pops the log. This prototype implements a simpler history stack.

## Flow
1. Recognition → `RecognizedComponent[]` plus wires.
2. `validate()` runs on every change (pure, < 1 ms for small circuits).
3. The preview solver runs on every change. ngspice runs debounced (300 ms) in a worker, and its result replaces the preview values when it arrives.
4. Selection auto-advances through flagged components, ordered by "answer impact": parts on the path between the probed or asked nodes and the sources come first.

## Answer gating
`canGrade = !hasErrors(issues) && flagged.length === 0 && ngspiceResult.ok`.
The prototype gates on the preview result instead, and labels it as such.

## Error mapping (validation → message → likely fix)
| Code | Likely recognition cause | Suggested one-tap fix |
|---|---|---|
| NO_GROUND | ground symbol missed | "Make node X ground" (choose the node with the most connections to the source's − terminal) |
| FLOATING_SUBCIRCUIT | wire stroke not detected | "Connect X to nearest node Y" (nearest endpoint in image space) |
| NO_DC_PATH | capacitor misread, or a wire missed | offer kind swap C→R, or "connect" |
| VOLTAGE_LOOP | duplicate detection of one source, or an inductor read as a wire | "Remove duplicate V2" |
| DANGLING_NODE (warning) | wire end not joined | "Join to nearest node" |
