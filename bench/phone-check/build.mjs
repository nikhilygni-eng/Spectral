// Run with Bun. The finished HTML embeds the worker, WASM, and two frozen fixtures.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ORIGINAL_ARCHIVE, readV111Archive } from "../../recognition/bench/v111-preflight.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = readV111Archive(ORIGINAL_ARCHIVE, `
import re
key = json.loads(kit.read("ground_truth/answer_key.json"))["circuits"]
fixtures = []
for cid in ("D03", "T05"):
    case = key[cid]
    net = kit.read("ground_truth/" + case["netlist_file"]).decode("utf8")
    control = re.search(r"^\\.control[ \\t]*\\n(.*?)^\\.endc[^\\S\\n]*$", net, re.M | re.S)
    directives = control[1].splitlines()
    tran, *measurements = directives
    assert tran.startswith("tran "), cid
    queries = []
    by_id = {q["id"].lower(): q for q in case["questions"]}
    for line in measurements:
        m = re.fullmatch(r"meas tran (q[0-9]+) find (v\\([a-z0-9]+\\)) at=([0-9.]+)(m?)", line)
        assert m, line
        number = float(m[3])
        q = by_id[m[1]]
        queries.append(dict(id=q["id"], vector=m[2], at=number / 1000 if m[4] else number,
                            expected=q["check"]["closed_form_si"]))
    assert {q["id"].lower() for q in queries} == set(by_id), cid
    browser_net = net[:control.start()] + "." + tran + net[control.end():]
    fixtures.append(dict(id=cid, netlist=browser_net, queries=queries))
print(json.dumps(fixtures))
`);

const out = await Bun.build({
  entrypoints: [join(here, "worker.ts")],
  target: "browser",
  format: "iife",
  minify: true,
  define: { "import.meta.url": "globalThis.location.href", __PHONE_FIXTURES__: JSON.stringify(fixtures) },
});
if (!out.success || out.outputs.length !== 1) throw new Error(`Worker bundle failed: ${out.logs.join("\n")}`);
const bundled = await out.outputs[0].text();
const js = readFileSync(join(here, "page.js"), "utf8");
const packageRoot = dirname(dirname(createRequire(import.meta.url).resolve("eecircuit-engine")));
const license = readFileSync(join(packageRoot, "LICENSE"), "utf8");
const { version } = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
const script = `const workerSource = ${JSON.stringify(bundled)};\nconst engineVersion = ${JSON.stringify(version)};\n${js}`;
const template = readFileSync(join(here, "template.html"), "utf8");
const html = template
  .replace("<!-- ENGINE_LICENSE -->", () => `<!-- eecircuit-engine license\n${license}\n-->`)
  .replace("/* PAGE_SCRIPT */", () => script.replace(/<\/script/gi, "<\\/script"));
const path = join(here, "dist", "Spectral_Phone_Check.html");
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, html);
console.log(`${path} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MiB)`);
