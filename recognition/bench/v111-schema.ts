import Ajv2020 from "ajv/dist/2020.js";
import type { AnySchema } from "ajv";
import { ORIGINAL_ARCHIVE, readV111Archive } from "./v111-preflight.ts";

export function frozenV111Schema() {
  const { schema, sha256 } = readV111Archive<{ schema: AnySchema; sha256: string }>(ORIGINAL_ARCHIVE, `
schema = kit.read("kiro/recognition_schema.json")
print(json.dumps({"schema": json.loads(schema), "sha256": hashlib.sha256(schema).hexdigest()}))
`);
  const validate = new Ajv2020({ strict: true }).compile(schema);
  return {
    sha256,
    invalidDetail(value: unknown): string | null {
      if (validate(value)) return null;
      const first = validate.errors?.[0];
      return first ? `${first.instancePath || "/"} ${first.message}` : "Schema validation failed.";
    },
  };
}
