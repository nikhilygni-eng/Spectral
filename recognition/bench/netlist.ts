// Spectral recognition benchmark — minimal SPICE reader for REFERENCE netlists. Authored by Claude.
// Scope: R, C, L, V, I with DC / PULSE / SIN, comments, '+' continuations, .end. Anything else
// (subcircuits, models, controlled sources) is reported as unsupported, never guessed.
// This is harness-local; the project's Task 2 parser (laptop) remains the canonical one.

import type { Circuit, Component, Waveform } from "../../core/src/model.ts";
import { parseValue } from "../../core/src/units.ts";

export class NetlistParseError extends Error {}

export function parseNetlist(text: string): { circuit: Circuit; unsupported: string[] } {
  const raw = text.replace(/\r/g, "").split("\n");
  const title = (raw[0] ?? "").replace(/^\*\s?/, "").trim() || "reference";
  const lines: string[] = [];
  for (const l of raw.slice(1)) {
    const s = l.replace(/;.*$/, "").trim();
    if (!s || s.startsWith("*")) continue;
    if (s.startsWith("+") && lines.length) lines[lines.length - 1] += " " + s.slice(1).trim();
    else lines.push(s);
  }
  const components: Component[] = [], unsupported: string[] = [];
  let inControl = false;
  for (const l of lines) {
    if (/^\.control\b/i.test(l)) { inControl = true; continue; }
    if (/^\.endc\b/i.test(l)) { inControl = false; continue; }
    if (inControl) continue;
    if (/^\.end\b/i.test(l)) break;
    if (l.startsWith(".")) continue; // analysis/control lines are not part of the circuit
    const tok = l.replace(/\(/g, " ( ").replace(/\)/g, " ) ").split(/\s+/).filter(Boolean);
    const name = tok[0], kind = name[0].toUpperCase();
    if (!"RCLVI".includes(kind)) { unsupported.push(name); continue; }
    if (tok.length < 4) throw new NetlistParseError(`Line too short: ${l}`);
    const nodes: [string, string] = [norm(tok[1]), norm(tok[2])];
    const c: Component = { id: name, kind: kind as Component["kind"], nodes };
    if (kind === "R" || kind === "C" || kind === "L") {
      const v = parseValue(tok[3]);
      if (v === null) throw new NetlistParseError(`Bad value on ${name}: ${tok[3]}`);
      c.value = v;
    } else c.wave = parseSource(tok.slice(3), name);
    components.push(c);
  }
  return { circuit: { title, components }, unsupported };
}

function norm(n: string): string { return /^(0|gnd)$/i.test(n) ? "0" : n; }

function parseSource(t: string[], name: string): Waveform {
  const nums = (xs: string[]) => xs.filter((x) => x !== "(" && x !== ")").map((x) => { const v = parseValue(x); if (v === null) throw new NetlistParseError(`Bad number on ${name}: ${x}`); return v; });
  let i = 0;
  let dc: number | undefined;
  while (i < t.length) {
    const k = t[i].toUpperCase();
    if (k === "DC") { dc = parseValue(t[i + 1]) ?? undefined; i += 2; continue; }
    if (k === "PULSE" || k === "SIN") {
      const end = t.indexOf(")", i);
      const p = nums(t.slice(i + 1, end < 0 ? t.length : end));
      if (k === "PULSE") { const [v1, v2, td = 0, tr = 0, tf = 0, pw = Infinity, per = 0] = p; return { type: "pulse", v1, v2, td, tr, tf, pw, per }; }
      const [vo, va, freq, td = 0] = p; return { type: "sin", vo, va, freq, td };
    }
    if (k === "AC") { i += 2; continue; }
    const v = parseValue(t[i]);
    if (v !== null && dc === undefined) { dc = v; i++; continue; }
    i++;
  }
  if (dc === undefined) throw new NetlistParseError(`No value for source ${name}`);
  return { type: "dc", value: dc };
}
