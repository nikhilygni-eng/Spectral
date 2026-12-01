# First approved API smoke test (v1.1.1)

Run this only after the owner approves live API use, and before any frozen test photo is sent. It makes at most two requests, using a synthetic circuit image. Its results are not benchmark results, and no frozen photo, label or answer key is involved.

## Before the call
1. Set a monthly spend limit in the Anthropic console.
2. On the private machine, export `SPECTRAL_VISION_API_KEY`, `SPECTRAL_VISION_MODEL` (an exact pinned ID), `SPECTRAL_MAX_OUTPUT_TOKENS` (optional, default 4096) and `SPECTRAL_V111_TEST_REGISTRY` (an absolute, persistent, private directory).
3. Run the offline readiness check and confirm it shows no blockers apart from photos and labels you haven't supplied yet:
   ```sh
   npm run bench:readiness:v111 -- bench/frozen-photos
   ```

## The call
Save this as `bench/results/tmp/smoke.mts`. It is ignored by Git and is not part of the capture CLI. Run it once with `npx tsx bench/results/tmp/smoke.mts`.

```ts
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import Ajv2020 from "ajv/dist/2020.js";
import { claudeV111ProviderFromEnv } from "../../../recognition/bench/v111-claude-provider.ts";
import { readModelSideInputs } from "../../../recognition/bench/v111-model-inputs.ts";

// A synthetic hand-drawn-style divider: never one of the frozen photos.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="#fbfaf4"/>
<g stroke="#223" stroke-width="5" fill="none"><path d="M200 200v400M200 200h300l20-30 30 60 30-60 30 60 30-60 20 30h200v400H200"/>
<circle cx="200" cy="400" r="45"/></g><g font-family="sans-serif" font-size="40" fill="#223"><text x="120" y="410">+</text>
<text x="40" y="470">V1 5V</text><text x="560" y="150">R1 1k</text></g></svg>`;
const photo = await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const dir = "bench/frozen-photos/photos";
if (existsSync(dir) && readdirSync(dir).some(f => sha(readFileSync(`${dir}/${f}`)) === sha(photo))) throw new Error("Not synthetic.");

const frozen = readModelSideInputs();
const provider = claudeV111ProviderFromEnv(process.env, { liveApproved: true }); // the owner's approval, in code
const reply = await provider.read({ photo, prompt: frozen.prompt, schema: frozen.schema }, AbortSignal.timeout(60_000));
writeFileSync("bench/results/tmp/smoke-reply.json", reply.bytes); // exact bytes, kept for review
const text = reply.bytes.toString("utf8");
const validate = new Ajv2020({ strict: true }).compile(JSON.parse(frozen.schema.toString("utf8")));
console.log({
  model: reply.model, pinned: reply.model === provider.model, max_tokens: provider.maxTokens, usage: reply.usage,
  plainJson: /^\s*\{/.test(text) && !text.includes("`".repeat(3)), schemaValid: validate(JSON.parse(text)),
});
```

## Pass criteria (all must hold before any frozen photo is sent)
- **Temperature 0 accepted.** The request carries `temperature: 0` (built by the provider). If the API rejects it with a 400, stop: the frozen protocol requires it.
- **Exact plain JSON.** `plainJson: true`. `smoke-reply.json` holds a bare JSON object with no prose and no code fence. The provider has already refused tool output, several text blocks and unrecoverable text.
- **Schema-valid.** `schemaValid: true` against the frozen v2 schema. If it fails, record why and retry once at most. Two failures mean stop and review; do not change the frozen prompt.
- **Pinned model.** `pinned: true`. If the API reports a different model ID, pin that exact ID only as a new, deliberate configuration.
- **Usage recorded.** Note `usage.input_tokens`. Pass it to the readiness check as `--input-tokens-per-request`, with your rates, for a cost estimate.

If any criterion fails, don't run the 20-photo capture. The capture CLI's live mode runs only with `--i-approve-live-vision-calls` (see `bench/OWNER_RECOGNITION_RUNBOOK.md`).
