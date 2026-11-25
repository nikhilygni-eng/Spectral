# Recognition provider adapter

*By Claude, 2026-11-25. Code: `recognition/src/` (schema.ts, adapter.ts, mock.ts). Tests: `recognition/test/adapter.test.ts` (16 tests). **No real recognition exists in this package.** Every provider here is a mock, and the UI labels it as one. Nothing is integrated with Task 3.*

## Contract
```ts
interface RecognitionProvider { id: string; recognize(image, { signal }): Promise<unknown> }
recognizeCircuit(provider, { bytes, mime }, { timeoutMs = 15000, signal, maxBytes = 12 MB,
                 confidenceThreshold = 0.8, junctionThreshold = 0.9, onStage }) → RecognitionOutcome
```
Stages are reported in order: `checking-image → waiting-for-provider → checking-result → building-circuit`. The UI shows them as they really happen; there's no fake percentage bar.

## Errors (structured, never thrown)
| Code | When | Retryable |
|---|---|---|
| INPUT_INVALID | empty file, over the size limit, MIME type not JPEG/PNG/WebP/HEIC | no |
| TIMEOUT | provider slower than `timeoutMs`, **including a provider that ignores the abort signal** (its late result is discarded) | yes |
| CANCELLED | the user aborted (before or during the call) | yes |
| PROVIDER_ERROR | the provider threw or rejected; its message is sanitised (control characters removed, 300-character cap) | yes |
| SCHEMA_INVALID | not JSON, or it fails validation; `issues[]` gives the JSON path and code for each problem | no |
| EMPTY_RESULT | valid, but there are zero parts | yes |
| CONVERSION_FAILED | an unexpected error while building the circuit | no |

## Output schema (proposal: "spectral.recognition/0.1")
Parts carry `{id, kind, terminals[], bbox, confidence, value?{text, confidence}, source?, alternatives?}`. Nets list the terminals they join. There are optional `junctions` (crossing or junction, with a confidence) and optional `ground`. The validator checks:
- types and required fields;
- confidence ranges;
- bbox inside the image;
- unique ids;
- known kinds;
- exactly 2 terminals for R/C/L/V/I;
- each terminal belongs to exactly one part;
- each terminal is in at most one net;
- every reference resolves;
- limits of 300 parts and 600 nets.

## Conversion guarantees
- **Ids and node names are sanitised** to `[A-Za-z0-9_]` and de-duplicated. Netlist injection through recognition output is tested.
- **Low-confidence readings are flagged** with reasons: part confidence, value confidence, an unreadable value, or the SPICE "M" = milli trap.
- **Alternatives become one-tap patches**, with values parsed in SPICE notation.
- **Unsupported kinds are kept out of the circuit** and listed separately. The grader then withholds.
- **Junction confidence decides connections.** An uncertain crossing or junction becomes an ambiguous junction, and the grader withholds until the user answers. A confident junction merges the two nets.
- **Unconnected terminals get their own node,** so the validator reports them as dangling.
- **Missing ground is reported as a note.** It is not guessed, and validation then fails with NO_GROUND.

## Plugging in a real recognizer (laptop, with Kiro)
Write `providers/task3.ts`, a provider that calls the Task 3 code and translates its output into this schema. If Task 3's schema is richer, extend `schema.ts` rather than dropping information. Then run the same 16 tests, plus golden tests on real photos once they exist. **Do not** report recognition accuracy from the mocks.
