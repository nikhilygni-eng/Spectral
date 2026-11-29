# Recognition benchmark: owner runbook (v1.1.1, Gemini free tier)

Prepared by Claude on 2026-11-29. No photos have been taken and no live vision call has been made. Every result this
produces comes from your real photos and one live run that you start yourself.

Kit: `bench/incoming/Spectral_benchmark_kit_v1.1.1.zip` (SHA-256 `97f5e877…328a`, frozen 14 Nov 2026). Don't edit it.

## Quick version (one screen)

1. Print both PDFs from `~/Downloads` (2 copies each).
2. Two people each draw all 15 sheets (rules in section 2).
3. Each drafter photographs their 15 sheets **in order D01…D05, T01…T10**, on the phone's standard 12 MP JPEG
   setting, with the lighting in section 3. No flash, no edits.
4. Copy each drafter's 15 photos into its own folder on the laptop, e.g. `~/Downloads/drafterA/`, then:
   `npx tsx bench/import-photos.mts ~/Downloads/drafterA --drafter A` (and the same for B).
   Open the `review-A.html` / `review-B.html` it writes and check every sheet ID.
5. Label the 54 answer lines with `bench/frozen-photos/Spectral_Answer_Box_Labeller.html` (section 4).
6. Free Gemini key, hidden prompt, readiness, one live run, import and score (sections 5–9).

## 1. Print (2 copies of each)

- `print/Spectral_worksheets_15_circuits.pdf`: 16 pages, the 15 circuits with current arrows. No answers.
- `print/Answer_scripts_drafter_A_and_B.pdf`: 4 pages, the lines each drafter copies under each circuit. Some are
  wrong on purpose. Give drafter A only the A pages and drafter B only the B pages.

`ground_truth/` (answer key, netlists) is never printed, shown to drafters, or sent to a model.

## 2. Draw (two people, 15 sheets each)

- Plain white A4, one circuit per sheet, blue or black pen, no pencil.
- Copy every connection, value, node name, + / − mark, and every blue current arrow in the same direction.
- **Drafter A** copies the printed layout. **Drafter B** rearranges T01–T10 (rotate, mirror, move parts) without
  changing connections, names, polarity or arrow direction. D01–D05: either layout.
- Filled dot where 3+ wires meet; draw the ground symbol; write values your usual way (2.2k, 4.7kΩ, 10uF, 1M).
- Sheet ID small in the top-right corner, for example `T05-B`.
- Under the circuit, copy your answer lines exactly, including the wrong ones. **Drafter B writes no answers on T09
  and T10.** Nothing else on the page.

## 3. Photograph (30 photos)

Phone camera, normal mode, no flash, whole page in frame, roughly overhead (up to ~15° tilt). No cropping, filters
or scanner apps; JPEG. One photo per sheet. Retake only if blurred or cut off, and log it in `photos/RETAKES.txt`.

Lighting rotates in this order for each file: daylight near a window → indoor tube light → dim desk lamp.

| Lighting | Files |
|---|---|
| Daylight near a window | D01_A, D02_B, D04_A, D05_B, T02_A, T03_B, T05_A, T06_B, T08_A, T09_B |
| Indoor tube light | D01_B, D03_A, D04_B, T01_A, T02_B, T04_A, T05_B, T07_A, T08_B, T10_A |
| Dim desk lamp | D02_A, D03_B, D05_A, T01_B, T03_A, T04_B, T06_A, T07_B, T09_A, T10_B |

Import them with `bench/import-photos.mts` (quick version, step 4). It copies the bytes unchanged, names them, refuses
anything that isn't a real JPEG or is over 7.5 MiB, and never overwrites. The resulting layout:

```
~/Projects/Spectral-evidence/bench/frozen-photos/
  photos/D01_A.jpg … D05_B.jpg, T01_A.jpg … T10_B.jpg   (30 files)
  photos/RETAKES.txt                                    (only if you retook any)
  ground_truth/answer_boxes.json                        (already created: 54 boxes, all null)
  Spectral_Answer_Box_Labeller.html                     (built locally, offline)
```

`bench/frozen-photos/` is git-ignored, so photos never enter a commit.

## 4. Label the 54 answer lines (test photos only, about 30 minutes, before any model run)

Open `Spectral_Answer_Box_Labeller.html` in a browser on the laptop or phone. It makes no network requests.
Load `ground_truth/answer_boxes.json`, then the 20 `T*.jpg` photos. Drag one box around each handwritten answer line
and press **Save answer_boxes.json** (unfinished lines save as null; reloading resumes). Put the saved file back at
`ground_truth/answer_boxes.json`. Then check offline:

```sh
cd ~/Projects/Spectral-evidence
npm run bench:recognition:v111 -- check bench/frozen-photos
```

## 5. Get a free Gemini key (no billing)

1. Open https://aistudio.google.com and sign in. Create a project and an API key.
2. **Don't add a billing account** to that project. Without billing it stays on the free tier: requests over the
   limits fail with HTTP 429 and nothing is charged.
3. On the AI Studio **Rate limit** page, pick a vision-capable **Flash-Lite** model whose free requests-per-day
   limit is at least 40, and copy its exact model ID (not a `-latest` alias). The full Flash models were reported at
   about 20 requests per day on the free tier, which is too few for a 40-request worst case. Also note its
   requests-per-minute limit for `SPECTRAL_VISION_RPM` below.
4. Note: free-tier prompts and photos may be used by Google to improve its products. These are hand-drawn circuit
   sheets with no personal data, but don't photograph anything else on the desk.

## 6. Set the key without exposing it

Type it at a hidden prompt in the terminal you'll run from (it is never echoed or saved to shell history):

```sh
read -rs SPECTRAL_VISION_API_KEY && export SPECTRAL_VISION_API_KEY
export SPECTRAL_VISION_PROVIDER=gemini
export SPECTRAL_VISION_MODEL='<exact model ID from AI Studio>'
export SPECTRAL_VISION_RPM=10        # that model's free requests-per-minute limit
export SPECTRAL_V111_TEST_REGISTRY="$HOME/spectral-private/v111-scored"
mkdir -p "$SPECTRAL_V111_TEST_REGISTRY"
```

Don't paste the key into chat, a file, a commit or a screenshot. Close the terminal afterwards.

## 7. Readiness check (offline, sends nothing)

```sh
npm run bench:readiness:v111 -- bench/frozen-photos
```

It must say READY. If not, it lists the blockers.

## 8. The one live run (you start it)

```sh
npm run bench:capture:v111 -- bench/frozen-photos bench/results/v111-gemini-capture \
  --live gemini --i-approve-live-vision-calls
```

- Sends the 20 test photos, one at a time, each with only the frozen prompt and schema. Temperature 0.
- **Requests: 20 minimum, 40 maximum** (at most 2 attempts per photo). Dev photos are not sent.
- Photo starts are paced at 120 s / `SPECTRAL_VISION_RPM` (12 s at 10 RPM), so a full run takes about 4–5 minutes.
- If the API returns 429 (limit reached), the run stops and writes nothing. Wait for the daily reset (midnight
  Pacific, 13:30 IST) and rerun the same command. A 429 never counts as the model failing a photo.
- Run the test split once per model. The registry refuses a second scored run of the same configuration.

## 9. Import and score (offline)

```sh
npm run bench:import-capture:v111 -- bench/frozen-photos bench/results/v111-gemini-capture bench/results/v111-gemini-run
npm run bench:score-answers:v111 -- bench/frozen-photos bench/results/v111-gemini-run/saved-run.json bench/results/v111-gemini-answers
npm run bench:score-circuits:v111 -- bench/frozen-photos bench/results/v111-gemini-run/saved-run.json bench/results/v111-gemini-circuits
```

Then tell Claude the run finished. The results stay local until you approve publishing them.
