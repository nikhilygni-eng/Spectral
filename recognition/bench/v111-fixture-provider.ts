// Offline fixture provider for the v1.1.1 capture runner. It makes no network call: each reply is read
// from a file named by the SHA-256 of the photo it receives, so it never learns a photo ID either.
//   <fixtures>/<photo_sha256>.<attempt>.json   reply bytes for that attempt, returned exactly
//   <fixtures>/<photo_sha256>.<attempt>.error  the attempt throws with this text (simulated provider error)
// A missing file for an attempt is a provider error. Every result is SYNTHETIC.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { V111Provider } from "./v111-capture.ts";

import { FIXTURE_MODEL_PREFIX } from "./v111-test-registry.ts";

export function fixtureProvider(dir: string, model = FIXTURE_MODEL_PREFIX): V111Provider {
  if (!model.startsWith(FIXTURE_MODEL_PREFIX)) throw new Error(`Fixture model IDs must start with "${FIXTURE_MODEL_PREFIX}".`);
  const root = resolve(dir);
  const attempts = new Map<string, number>();
  return {
    id: "offline-fixture", model, temperature: 0, synthetic: true, maxTokens: null, // sends no request
    async read(request) {
      const key = createHash("sha256").update(request.photo).digest("hex");
      const n = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, n);
      const base = join(root, `${key}.${n}`);
      if (existsSync(`${base}.error`)) throw new Error(readFileSync(`${base}.error`, "utf8").trim() || "fixture error");
      if (!existsSync(`${base}.json`)) throw new Error(`no fixture reply for attempt ${n}`);
      return { bytes: readFileSync(`${base}.json`), model };
    },
  };
}
