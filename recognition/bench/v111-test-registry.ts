import { createHash } from "node:crypto";
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE_MODEL_PREFIX = "synthetic-fixture";
export const MAX_ATTEMPTS = 2; // Frozen protocol allows one retry.
/** The capture runner's per-attempt limit unless a run overrides it; part of the test configuration. */
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 60_000;

interface TestParameters {
  temperature: 0;
  max_attempts: typeof MAX_ATTEMPTS;
  attempt_timeout_ms: number;
  /**
   * The output-token limit the provider sends. Absent only in legacy captures made before it was
   * recorded: that limit is unknown, and is never guessed. null means the provider sends no request
   * (fixtures only).
   */
  max_tokens?: number | null;
}
const MAX_TOKENS_LIMIT = 1_000_000;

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
  const keys = Object.keys(parameters).sort().join(",");
  const legacy = keys === "attempt_timeout_ms,max_attempts,temperature";
  const { temperature, max_attempts, attempt_timeout_ms, max_tokens } = parameters as Record<string, unknown>;
  if ((!legacy && keys !== "attempt_timeout_ms,max_attempts,max_tokens,temperature") || temperature !== 0 || max_attempts !== MAX_ATTEMPTS ||
      typeof attempt_timeout_ms !== "number" || !Number.isInteger(attempt_timeout_ms) ||
      attempt_timeout_ms < 1 || attempt_timeout_ms > 2_147_483_647)
    throw new Error("Invalid v1.1.1 test parameters. Use temperature 0, two attempts, and a supported timeout in milliseconds.");
  const synthetic = model.startsWith(FIXTURE_MODEL_PREFIX);
  if (!legacy && !(max_tokens === null ? synthetic : typeof max_tokens === "number" && Number.isInteger(max_tokens) && max_tokens >= 1 && max_tokens <= MAX_TOKENS_LIMIT))
    throw new Error("Invalid v1.1.1 max_tokens: real providers record the positive integer they send; only fixtures may record null.");
  if (saved.synthetic !== undefined && saved.synthetic !== synthetic)
    throw new Error("The capture's synthetic flag must agree with its model identifier.");
  return {
    model, prompt_sha256, schema_sha256,
    parameters: { temperature, max_attempts, attempt_timeout_ms, ...(legacy ? {} : { max_tokens: max_tokens as number | null }) },
  };
}

export const DEFAULT_REGISTRY = fileURLToPath(new URL("../../bench/results/tmp/v111-scored", import.meta.url));
const registryRoot = () => process.env.SPECTRAL_V111_TEST_REGISTRY ?? DEFAULT_REGISTRY;
const hashKey = (parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

/**
 * Family key: everything except max_tokens. It is also the exact key of a legacy configuration, so
 * entries written before max_tokens was recorded keep their original file names.
 */
function familyKey({ model, prompt_sha256, schema_sha256, parameters: p }: V111TestConfiguration): string {
  return hashKey(["v1.1.1", "test", model, prompt_sha256, schema_sha256, p.temperature, p.max_attempts, p.attempt_timeout_ms]);
}
/** A recorded token limit makes a distinct key; a legacy configuration keeps the family key. */
export function testConfigurationKey(config: V111TestConfiguration): string {
  const family = familyKey(config);
  return config.parameters.max_tokens === undefined ? family : hashKey(["v1.1.1-max_tokens", family, config.parameters.max_tokens]);
}

function readEntry(path: string): string | undefined {
  let recorded: string;
  try {
    recorded = readFileSync(path, "utf8").trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || (error as NodeJS.ErrnoException).code === "ENOTDIR") return undefined;
    throw error;
  }
  if (!isSha256(recorded)) throw new Error(`Invalid v1.1.1 test score entry: ${path}`);
  return recorded;
}

/** Read-only. Throws if the configuration was already scored by another saved run. `root` overrides the environment. */
export function checkTestScore(config: V111TestConfiguration | undefined, snapshot?: string, root = registryRoot()): void {
  if (!config || config.model.startsWith(FIXTURE_MODEL_PREFIX)) return;
  const family = familyKey(config);
  const exact = readEntry(resolve(root, `${testConfigurationKey(config)}.sha256`));
  if (exact !== undefined && exact !== snapshot)
    throw new Error(`This configuration has already been scored on the v1.1.1 test split (saved run SHA-256 ${exact}).`);
  if (config.parameters.max_tokens !== undefined) {
    // A legacy score has no recorded token limit, so it may have used this one. Never let the new key bypass it.
    const legacy = readEntry(resolve(root, `${family}.sha256`));
    if (legacy !== undefined && legacy !== snapshot)
      throw new Error(`This configuration has already been scored on the v1.1.1 test split by a legacy run with no recorded max_tokens (saved run SHA-256 ${legacy}); it may have used the same token limit.`);
  } else {
    // A legacy saved run has no recorded token limit, so it may match any later score in its family.
    const dir = resolve(root, "families", family);
    let markers: string[] = [];
    try { markers = readdirSync(dir).filter(f => f.endsWith(".sha256")); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    for (const m of markers) {
      const recorded = readEntry(join(dir, m));
      if (recorded !== undefined && recorded !== snapshot)
        throw new Error(`This legacy saved run has no recorded max_tokens, and its configuration family was already scored on the v1.1.1 test split (saved run SHA-256 ${recorded}).`);
    }
  }
}

function publish(path: string, snapshot: string, config: V111TestConfiguration): void {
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

export function recordTestScore(config: V111TestConfiguration | undefined, snapshot: string): void {
  if (!config || config.model.startsWith(FIXTURE_MODEL_PREFIX)) return;
  if (!isSha256(snapshot)) throw new Error("Expected the SHA-256 of the scored saved run.");
  const root = registryRoot(), key = testConfigurationKey(config);
  // Family marker first, so a legacy saved run can never be scored past this one in the gap between writes.
  if (config.parameters.max_tokens !== undefined) publish(resolve(root, "families", familyKey(config), `${key}.sha256`), snapshot, config);
  publish(resolve(root, `${key}.sha256`), snapshot, config);
}
