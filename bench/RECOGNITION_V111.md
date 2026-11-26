# Frozen v1.1.1 recognition input check

Use the original archive at `bench/incoming/Spectral_benchmark_kit_v1.1.1.zip`. Its `INSTRUCTIONS.md`, `manifest.json`, and two PDFs in `print/` specify the worksheets, answer lines, lighting, and filenames.

1. Have two people draw the 15 sheets each. Photograph them as JPEGs and use the manifest filenames under `bench/frozen-photos/photos/`. This gives 10 development and 20 test photos. The test sheets `T09_B` and `T10_B` carry no handwritten answers.
2. Generate a list of the 54 required answer-line labels. The command writes the list to stdout, so create the file only once.

   ```sh
   mkdir -p bench/frozen-photos/photos bench/frozen-photos/ground_truth
   npm run --silent bench:recognition:v111 -- label-template > bench/frozen-photos/ground_truth/answer_boxes.json
   ```

3. Replace each `"box": null` with the hand-labelled `[x0, y0, x1, y1]` for that answer line. Use fractions from 0 to 1, measured after displaying the JPEG with its EXIF orientation applied. The coordinates are left, top, right, and bottom.
4. Run the offline check.

   ```sh
   npm run bench:recognition:v111 -- check bench/frozen-photos
   ```

Add `--json` to get a machine-readable result with hashes and oriented dimensions for the checked files. The command validates the archive checksum, JPEG decodability and limits, duplicate files, and completeness and format of the labels. Handwriting, capture conditions, and the accuracy of the boxes require human review. The input directory is excluded from Git and Docker.

The preflight makes zero network or vision calls. It produces an input check, while the pinned model, prompt, scoring, and device checks belong to the live evaluation. The older `bench:kit` and `recognition-benchmark` workflow use the separate two-tap trial protocol.

## Score saved v2 answers offline

Use the same input directory and a saved test-run JSON file with:

- `split` set to `"test"`, a `model` identifier, and `prompt_sha256` for the exact `kiro/recognition_prompt_v2.md` file in the frozen archive.
- A `photos` array with one row for each of the 20 test photos. Each row contains `photo_id`, `photo_sha256` for the original JPEG, and `output` with the saved v2 response. Use `output: null` for a failed response. The scorer consumes the response's `schema_version` and `answers` fields.
- The hand labels from preflight. All 54 written answers stay in both denominators, including missed answers or failed reads.

```sh
npm run bench:score-answers:v111 -- bench/frozen-photos saved-run.json bench/results/tmp/v111-answers
```

The report applies the frozen 85% reading and 90% location gates and includes 95% Wilson intervals. It associates an answer with its explicit question ID, or its quantity when the ID is absent and the quantity is unique. Ambiguous readings count as misses. Reading uses the correct quantity and as-written unit and the frozen 0.5% numeric tolerance. The scorer reads the literal digits and unit from the frozen worksheet text. For example, T04_A/Q2 says 5.00 mA, while the numeric answer-key field stores 5000 in µA for comparison with the circuit reference. A location passes when the predicted box contains the hand-labelled box centre after EXIF orientation.

These results cover two metrics on saved outputs. The remaining evaluation covers circuit matching, correction effort, value accuracy, grading safety, recognition latency and device simulation.
