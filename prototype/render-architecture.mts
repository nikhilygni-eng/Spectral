// Renders docs/architecture.html to docs/architecture.png (authored by Claude). Offline; no network.
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const docs = join(dirname(fileURLToPath(import.meta.url)), "..", "docs");
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1520, height: 900 }, deviceScaleFactor: 2 });
await p.route(/^https?:/, (r) => r.abort());
await p.goto(pathToFileURL(join(docs, "architecture.html")).href);
await p.locator(".wrap").screenshot({ path: join(docs, "architecture.png") });
await b.close();
console.log("wrote docs/architecture.png");
