# Frozen v1.1.1 recognition input check

Use the original archive at `bench/incoming/Spectral_benchmark_kit_v1.1.1.zip`. Its `INSTRUCTIONS.md`, `manifest.json`, and two PDFs in `print/` specify the worksheets, answer lines, lighting, and filenames.

1. Have two people draw the 15 sheets each. Photograph them as JPEGs and use the manifest filenames under `bench/frozen-photos/photos/`. This gives 10 development and 20 test photos. The test sheets `T09_B` and `T10_B` carry no handwritten answers.
2. Generate a list of the 54 required answer-line labels. The command writes the list to stdout, so create the file only once.

   ```sh
   mkdir -p bench/frozen-photos/photos bench/frozen-photos/ground_truth
   npm run --silent bench:recognition:v111 -- label-template > bench/frozen-photos/ground_truth/answer_boxes.json
   ```

3. Replace each `"box": null` with the hand-labelled `[x0, y0, x1, y1]` for that answer line. Use fractions from 0 to 1, measured after displaying the JPEG with its EXIF orientation applied. The coordinates are left, top, right, and bottom.

   To label on a phone, download the `Spectral_Answer_Box_Labeller` artifact from a private CI run. Open `Spectral_Answer_Box_Labeller.html` in the phone browser:
   - **Load:** choose the `answer_boxes.json` from step 2, then the 20 test JPEGs. Photos are matched by manifest filename.
   - **Draw:** drag a box around each answer line, then adjust it by dragging a corner or the box itself. You can also type the coordinates.
   - **Save:** use **Save answer_boxes.json** at any time. Unlabelled lines are saved as `null`, and loading that file again resumes where you stopped.

   The page measures boxes on the photo as displayed with its EXIF orientation applied. The tool makes no network requests: photos and labels stay on the device. To rebuild and test it: `npm run build:label-tool && npm run test:label-tool`.
4. Run the offline check.

   ```sh
   npm run bench:recognition:v111 -- check bench/frozen-photos
   ```

Add `--json` to get a machine-readable result with hashes and oriented dimensions for the checked files. The command validates the archive checksum, JPEG decodability and limits, duplicate files, and completeness and format of the labels. Handwriting, capture conditions, and the accuracy of the boxes require human review. The input directory is excluded from Git and Docker.

The preflight makes zero network or vision calls. It produces an input check, while the pinned model, prompt, scoring, and device checks belong to the live evaluation. The older `bench:kit` and `recognition-benchmark` workflow use the separate two-tap trial protocol.

## Mobile intake package

`npm run build:mobile-intake` builds `bench/mobile-intake/dist/Spectral_Mobile_Intake.zip`. It holds the official print PDFs and `INSTRUCTIONS.md`, byte-identical to the frozen kit. It also holds a 30-photo checklist from the manifest (10 development, 20 test), the blank `label-template` output (54 null boxes), the offline labeller, a phone guide (`START_HERE.txt`), and `SHA256SUMS.txt`. It contains no `ground_truth/` file, credential or photo. `npm run test:mobile-intake` verifies the ZIP independently: it opens, its kit bytes and tool outputs match, those exclusions hold, and the build is reproducible. CI uploads the verified files as the private `Spectral_Mobile_Intake` artifact.

## Check readiness before approving live calls

```sh
npm run bench:readiness:v111 -- bench/frozen-photos [--json] [--output-usd-per-mtok N] [--input-usd-per-mtok N --input-tokens-per-request N]
```

This check runs offline. It makes no API call, writes nothing, and never prints the key. It exits 0 only when nothing blocks the run. It reports:
- **Inputs:** the existing photo and label preflight, listing missing or unusable photos and answer boxes by ID.
- **Configuration:** the pinned `SPECTRAL_VISION_MODEL`, the `max_tokens` that would be sent, and the frozen prompt and schema hashes.
- **Registry:** whether `SPECTRAL_V111_TEST_REGISTRY` is set and absolute, and whether the registry already holds a score for this configuration. A legacy entry with no recorded token limit counts as scored.
- **Key:** whether one is configured.
- **Run limits:** 20 test photos, at most 40 requests under the frozen retry rule, and at most 40 × `max_tokens` output tokens.

Cost is estimated only from rates you supply. The input estimate also needs the measured input tokens per request from the smoke test. Follow [`V111_SMOKE_TEST.md`](V111_SMOKE_TEST.md) for the first approved call before any frozen photo is sent.

## Record a test run (capture runner)

`recognition/bench/v111-capture.ts` reads the 20 test photos in manifest order and writes the capture directory that the importer expects. It writes `capture.json`, the exact bytes of each schema-valid reply at `raw/<photo_id>.json`, a per-attempt log in `attempts.json`, and rejected replies under `rejected/` for audit.

- **Input isolation.** The provider receives only the original JPEG bytes, the frozen `kiro/recognition_prompt_v2.md` and the frozen `kiro/recognition_schema.json`. The runner and its imports have no path to the preflight, replay or scorer modules. Its archive read takes only the manifest photo list, the prompt and the schema. A test checks the import graph and shows the runner works on a folder that holds photos only.
- **Frozen rules.** Temperature 0 and a pinned model. A reply that reports another model aborts the run, and nothing is written. Each reply is validated against the v2 schema. A failed attempt is retried once; this covers an invalid reply, a provider error, or a timeout (60 s by default). A second failure is recorded with `completed_ms` and `response_sha256` set to `null`, and the photo stays in the 20.
- **Timing.** Both timestamps come from one monotonic clock (`performance.now()`). They run from the first request to the schema-valid reply, including any retry.
- **Offline fixtures.** Without `--live`, the CLI runs only the fixture provider, so it makes no vision calls. A fixture reply is a file named `<photo_sha256>.<attempt>.json`; a file named `<photo_sha256>.<attempt>.error` simulates a provider error. Fixture runs must use a model ID starting with `synthetic-fixture`. They are marked `"synthetic": true` with a notice, and that model ID carries the label into every report. A live run uses `--live gemini|claude --i-approve-live-vision-calls` (added 2026-11-29); without that flag the CLI refuses and sends nothing. See `bench/OWNER_RECOGNITION_RUNBOOK.md`.
- **Gemini provider (wired behind the owner's flag, not live-tested).** `recognition/bench/v111-gemini-provider.ts` sends one user turn with the original JPEG, the frozen prompt text and the frozen schema text, `temperature: 0` and `maxOutputTokens`, with the key in the `x-goog-api-key` header. It skips thought parts and keeps the single text part byte-for-byte. It refuses truncated, blocked, multi-part or tool replies. An HTTP 429 aborts the run with nothing written, and the CLI paces photo starts at 120 s / `SPECTRAL_VISION_RPM`. Tested only against a local fake API with dummy credentials.
- **Claude provider (wired behind the owner's flag, not live-tested).** `recognition/bench/v111-claude-provider.ts` is the adapter for a future live run. It sends the pinned model, `temperature: 0`, `max_tokens`, and one user message. That message holds the original JPEG, the frozen prompt text and the frozen schema text, with no system prompt or tools. It reads the model's single text block, so the saved bytes are exactly what the model emitted. It refuses `tool_use` input, several text blocks, unpaired surrogates, truncated replies and refusals. The runner owns retries, and its abort signal reaches the HTTP request. The key comes from `SPECTRAL_VISION_API_KEY` on the server. Any non-loopback base URL needs `liveApproved: true`, which only the CLI's `--i-approve-live-vision-calls` path sets. It is tested only against a local fake API with dummy credentials.

```sh
npm run bench:capture:v111 -- bench/frozen-photos bench/results/tmp/capture --fixtures bench/results/tmp/fixtures
npm run bench:import-capture:v111 -- bench/frozen-photos bench/results/tmp/capture bench/results/tmp/v111-run
```

## Import a recorded test run

Keep capture data and run output inside ignored directories such as `bench/results/tmp/`. Put `capture.json` and a `raw/` folder in the capture directory. The index has `split: "test"`, `profile: "laptop_wifi"`, the exact recorded `model` identifier, the frozen `prompt_sha256` and `schema_sha256`, and a `photos` array.

Provide one row for each of the 20 test photos. Record `photo_id`, the original JPEG's `photo_sha256`, `started_ms`, `completed_ms`, and `response_sha256`. Use the same monotonic clock for both timestamps. A successful read supplies the exact response bytes at `raw/<photo_id>.json` and their SHA-256. A failed read uses `null` for both `completed_ms` and `response_sha256`.

```sh
npm run bench:import-capture:v111 -- bench/frozen-photos bench/results/tmp/capture bench/results/tmp/v111-run
```

The importer verifies the frozen photo, prompt, and schema hashes, checks each captured response against the archived v2 schema, and writes `saved-run.json`, `timings.json` bound to its exact bytes, and the original successful replies under `raw/`. The published run uses a new output directory. Feed the generated JSON files into the scorers below. Verdict scoring also requires the evaluator's recorded verdict ledger.

### Test split score registry

A test configuration includes the pinned model ID, frozen prompt and schema hashes, and the runner's `parameters` object. `parameters.max_tokens` is the output-token limit the provider actually puts in each request; the Claude provider builds every request from that same value. Fixture runs record `null` because they send no request. The value is carried through `capture.json`, `saved-run.json`, each report's `testConfiguration`, and the registry key, so a different limit is a different configuration.

Captures made before `max_tokens` was recorded have three parameters. They are imported unchanged, and their token limit stays unknown rather than guessed. Their registry entries keep their original file names. A legacy entry blocks every token limit for the same model, prompt, schema and other parameters, because it may have used any of them. Each new score also writes a family marker under `families/`, so a legacy saved run can't be scored after a newer run in its family. The importer preserves those parameters. When a scoring command writes a report, it binds the configuration to the saved run's SHA-256, including when the run misses a gate. Other scoring commands can report on those same saved bytes. The capture runner refuses that configuration before calling a provider again, even in a new capture directory.

The default registry is `bench/results/tmp/v111-scored/`. Set `SPECTRAL_V111_TEST_REGISTRY` to the same persistent, private directory for all capture and scoring commands across sessions. Keep the registry with the private benchmark records when moving between workspaces. Fixture runs can be repeated. Older or manual replay packets without recorded parameters can still be diagnosed offline and are ineligible as evidence of a frozen test configuration.

## Score saved v2 answers offline

Use the same input directory and a saved test-run JSON file with:

- `split` set to `"test"`, a `model` identifier, and `prompt_sha256` for the exact `kiro/recognition_prompt_v2.md` file in the frozen archive.
- A `photos` array with one row for each of the 20 test photos. Each row contains `photo_id`, `photo_sha256` for the original JPEG, and `output` with the saved v2 response. Use `output: null` for a failed response. The scorer consumes the response's `schema_version` and `answers` fields.
- The hand labels from preflight. All 54 written answers stay in both denominators, including missed answers or failed reads.

```sh
npm run bench:score-answers:v111 -- bench/frozen-photos saved-run.json bench/results/tmp/v111-answers
```

The report applies the frozen 85% reading and 90% location gates and includes 95% Wilson intervals. It associates an answer with its explicit question ID, or its quantity when the ID is absent and the quantity is unique. Ambiguous readings count as misses. Reading uses the correct quantity and as-written unit and the frozen 0.5% numeric tolerance. The scorer reads the literal digits and unit from the frozen worksheet text. For example, T04_A/Q2 says 5.00 mA, while the numeric answer-key field stores 5000 in µA for comparison with the circuit reference. A location passes when the predicted box contains the hand-labelled box centre after EXIF orientation.

These results cover two metrics on saved outputs.


## Score saved v2 circuits offline

Use the same saved test-run file. Circuit scoring reads the v2 response's `elements`, `nodes` and `ground_node` fields. Each failed recognition stays in the denominator of 20 test photos.

```sh
npm run bench:score-circuits:v111 -- bench/frozen-photos saved-run.json bench/results/tmp/v111-circuits
```

- **Exact typed circuit (12/20).** Matches topology, component types, the explicit ground, and voltage-source polarity. Matching is invariant to node and part names, values, and waveform parameters.
- **Values and units (17/20).** Match the part labels written on the worksheets and compare each SI value within 0.5%, with the expected type and unit. This metric can pass when wiring differs.
- **At most three correction edits (18/20).** A correction is an added or removed part, a moved terminal, a changed reading, or a flipped voltage source. The search considers one-to-one node and part assignments with ground pinned. It reports a minimum when proven within three edits, a lower bound when the cutoff is ruled out, and an inconclusive result if the search limit prevents a decision. A verified solution within three edits passes the gate even when the exact minimum is unknown.

## Audit recorded grading verdicts offline

Save the evaluator's verdict ledger before opening the expected verdicts. Set `predictions_sha256` to the SHA-256 of the exact saved-run JSON file and include a `verdicts` array with one row for each of the 54 written answers.

- Each row has `photo_id`, `question_id`, and `verdict` set to `correct`, `incorrect`, or `needs_confirmation`. Record a withheld grade explicitly, including when recognition failed.
- Set `engine` to `ngspice` for a completed native simulation, `preview` for a preview-only calculation, or `none` when no simulation result was used.
- Record `emitted_at` and `confirmed_at` in UTC ISO 8601, such as `2026-11-26T06:00:01.000Z`. Set `confirmed_at` to `null` if the circuit was never confirmed.

```sh
npm run bench:audit-verdicts:v111 -- bench/frozen-photos saved-run.json verdicts.json bench/results/tmp/v111-verdicts
```

The audit checks the full ledger and snapshot binding before loading expected verdicts. The frozen gate allows zero confident wrong grades. The report also flags confident grades before confirmation, without a recorded native simulation, or after failed recognition. It reports the share of answers that received confident grades, including when the evaluator withholds every grade. A failing audit still writes its report and exits non-zero.

This command verifies the supplied verdict evidence offline. The real grading audit requires recorded evaluator verdicts from the test photos.

## Audit recorded recognition timing offline

Use a timing JSON file with `profile: "laptop_wifi"`, the SHA-256 of the exact saved-run JSON in `predictions_sha256`, and a `measurements` array with one row per test photo. Each row contains `photo_id`, `started_ms`, and `completed_ms`. Capture both timestamps on the same monotonic clock, from the first model request to the final schema-valid reply. Include any permitted retry time and use `completed_ms: null` for a failed recognition.

```sh
npm run bench:audit-latency:v111 -- bench/frozen-photos saved-run.json timings.json bench/results/tmp/v111-latency
```

The audit checks completed outputs against the archived v2 JSON Schema. At least 18 of the 20 test photos must have a schema-valid result in 20 seconds or less. Failures and invalid responses remain in the denominator. The report includes a 95% Wilson interval for the gate and p50, p95, and maximum latency for schema-valid replies.

An optional `phone_4g` array can record up to five distinct kit photos using the same row fields for the phone uploads. The report shows those upload timings in a separate section and calculates the gate using the laptop Wi-Fi measurements.


## Run the phone simulator check

Download and extract the `Spectral_Phone_Check` artifact from the private GitHub CI run. Open `Spectral_Phone_Check.html` in the phone browser and tap **Run checks**. Use **Copy result** to capture the measurements, browser identifier, engine startup time, and per-circuit simulation times. Record Android Chrome and iPhone Safari results separately in `runs/phone_check.md`.

The HTML includes the engine and both test fixtures. It loads without external requests. It checks two D03 voltages and three T05 voltages against the frozen answer key's 1% device tolerance. The existing archive supplies the component values and transient parameters. The build converts each `tran` command into a `.tran` directive and measures the returned waveforms in the browser.

To reproduce the artifact from the repository with Bun and Chromium installed:

```sh
npm run build:phone-check
npm run test:phone-check
```

The automated checks run the real WebAssembly engine in offline Chromium on desktop and in an emulated Pixel 7 profile. Physical-phone results depend on running the file in the actual browser.


### Cloudflare Pages Function compatibility probe

A local Miniflare probe used the same D03 and T05 transient netlists and eecircuit-engine 1.9.0. With compatibility date `2026-08-06` and `nodejs_compat`, the request returned HTTP 500 after the engine's 8-second startup timeout. Neither circuit produced a result under that runtime. The bundled Function probe was 20,186,598 bytes uncompressed and 5,641,807 bytes gzipped. The offline browser page is the verified option for this check.
