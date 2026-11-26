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
