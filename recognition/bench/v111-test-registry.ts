import { createHash } from "node:crypto";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE_MODEL_PREFIX = "synthetic-fixture";
export const MAX_ATTEMPTS = 2; // Frozen protocol allows one retry.

interface TestParameters {
  temperature: 0;
  max_attempts: typeof MAX_ATTEMPTS;
  attempt_timeout_ms: number;
}

export interface V111TestConfiguration {
  model: string;
  prompt_sha256: string;
  schema_sha256: string;
  parameters: TestParameters;
}

const isSha256 = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

export function readTestConfiguration(saved: Record<string, unknown>): V111TestConfiguration | undefined {
  if (saved.parameters === undefined) return undefined;
  const { model, prompt_sha256, schema_sha256, parameters } = saved;
  if (typeof model !== "string" || !model || model !== model.trim() ||
      !isSha256(prompt_sha256) || !isSha256(schema_sha256) ||
      typeof parameters !== "object" || parameters === null || Array.isArray(parameters))
    throw new Error("Expected a pinned model, frozen prompt and schema hashes, and test parameters.");
  const { temperature, max_attempts, attempt_timeout_ms } = parameters as Record<string, unknown>;
  if (Object.keys(parameters).length !== 3 || temperature !== 0 || max_attempts !== MAX_ATTEMPTS ||
      typeof attempt_timeout_ms !== "number" || !Number.isInteger(attempt_timeout_ms) ||
      attempt_timeout_ms < 1 || attempt_timeout_ms > 2_147_483_647)
    throw new Error("Invalid v1.1.1 test parameters. Use temperature 0, two attempts, and a supported timeout in milliseconds.");
  if (saved.synthetic !== undefined && saved.synthetic !== model.startsWith(FIXTURE_MODEL_PREFIX))
    throw new Error("The capture's synthetic flag must agree with its model identifier.");
  return { model, prompt_sha256, schema_sha256, parameters: { temperature, max_attempts, attempt_timeout_ms } };
}

function entryPath(config: V111TestConfiguration): string {
  const { model, prompt_sha256, schema_sha256, parameters } = config;
  const { temperature, max_attempts, attempt_timeout_ms } = parameters;
  const key = createHash("sha256")
    .update(JSON.stringify(["v1.1.1", "test", model, prompt_sha256, schema_sha256, temperature, max_attempts, attempt_timeout_ms]))
    .digest("hex");
  const root = process.env.SPECTRAL_V111_TEST_REGISTRY ??
    fileURLToPath(new URL("../../bench/results/tmp/v111-scored", import.meta.url));
  return resolve(root, `${key}.sha256`);
}

export function checkTestScore(config: V111TestConfiguration | undefined, snapshot?: string): void {
  if (!config || config.model.startsWith(FIXTURE_MODEL_PREFIX)) return;
  const path = entryPath(config);
  let recorded: string;
  try {
    recorded = readFileSync(path, "utf8").trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!isSha256(recorded)) throw new Error(`Invalid v1.1.1 test score entry: ${path}`);
  if (recorded !== snapshot)
    throw new Error(`This configuration has already been scored on the v1.1.1 test split (saved run SHA-256 ${recorded}).`);
}

export function recordTestScore(config: V111TestConfiguration | undefined, snapshot: string): void {
  if (!config || config.model.startsWith(FIXTURE_MODEL_PREFIX)) return;
  if (!isSha256(snapshot)) throw new Error("Expected the SHA-256 of the scored saved run.");
  const path = entryPath(config);
  const root = dirname(path);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const stage = mkdtempSync(join(root, ".score-"));
  try {
    const file = join(stage, "snapshot");
    writeFileSync(file, `${snapshot}\n`, { flag: "wx", mode: 0o600 });
    try {
      // Publish a complete entry without overwriting a concurrent scorer's snapshot.
      linkSync(file, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      checkTestScore(config, snapshot);
    }
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
