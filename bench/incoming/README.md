# Frozen benchmark intake

`Spectral_benchmark_kit_v1.1.1.zip` is the original 159,402-byte archive.
Its verified SHA-256 is `97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a`.

Run from the repository root with ngspice installed.

```sh
npm run bench:intake -- bench/incoming/Spectral_benchmark_kit_v1.1.1.zip
```

Intake checks the entire ZIP before extraction and verifies the frozen answer-key hash. The original `manifest.json` defines the photo benchmark protocol. The intake command runs the app's native and preview solvers and writes a report under `bench/results`. Use a fresh path with `--out` for subsequent runs. The archive belongs in the private repository and is excluded from the Docker build context.
