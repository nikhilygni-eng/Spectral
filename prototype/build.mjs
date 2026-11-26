// Builds the prototype into ONE self-contained HTML file (dist/index.html).
// Usage: bun build.mjs   (requires bun; React resolved from node_modules)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const out = await Bun.build({ entrypoints: ["./src/main.tsx"], minify: true, target: "browser", define: { "process.env.NODE_ENV": '"production"' } });
if (!out.success) { console.error(out.logs); process.exit(1); }
const js = await out.outputs[0].text();
const css = readFileSync("./src/styles.css", "utf8");
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Spectral: bring your circuits to life</title><meta name="description" content="Turn a hand-drawn circuit into an editable schematic, explore its signals, and verify your answers with SPICE.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@700;800&family=Caveat:wght@500&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${css}</style></head>
<body><div id="root"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
mkdirSync("./dist", { recursive: true });
writeFileSync("./dist/index.html", html);
console.log(`dist/index.html ${(html.length / 1024).toFixed(1)} KB`);
