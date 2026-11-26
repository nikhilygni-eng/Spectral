// Spectral landing page (V6) — authored by Claude, design direction from ChatGPT (issue #1).
// "From pencil to pulse": the hero is the REAL renderer (Schematic) on the RC sample, and every
// number shown is computed by core/solve() — nothing is typed in. Recognition is labelled a demo.
// No network requests: nothing here talks to /api.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { solve, formatSI, type Circuit } from "../../core/src/index.ts";
import { SAMPLES, type PlacedComponent } from "./samples.ts";
import { Schematic, type Probe } from "./Schematic.tsx";

type Stage = 1 | 2 | 3;
const STAGES: Array<{ n: Stage; label: string; caption: string }> = [
  { n: 1, label: "Sketch", caption: "A pencil sketch of an RC low-pass filter. Demonstration: this is the built-in sample, not a live photo reading." },
  { n: 2, label: "Schematic", caption: "Spectral inks a schematic over the sketch and marks the two readings it isn't sure about (C1 and R2) in coral." },
  { n: 3, label: "Probe", caption: "After two taps (C1 is a 1 µF capacitor, R2 is 4.7 kΩ) the circuit is simulated. The ghost probe and scope show the solver's result." },
];
const NONE = new Set<string>();
const T_PROBE = 3e-3; // matches the sample's homework question: voltage across R2 at t = 3 ms

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The RC sample, before and after the two documented one-tap corrections. */
function useRcDemo() {
  return useMemo(() => {
    const sample = SAMPLES.find((s) => s.key === "rc")!;
    const raw: PlacedComponent[] = sample.components.map((c) => ({ ...c, nodes: [...c.nodes] as [string, string] }));
    const fixed: PlacedComponent[] = raw.map((c) => {
      if (c.id === "C1") return { ...c, kind: "C", value: 1e-6, confirmed: true };
      if (c.id === "R2") return { ...c, value: 4.7e3, confirmed: true };
      return { ...c, confirmed: true };
    });
    const circuit: Circuit = { title: sample.title, components: fixed };
    const r = solve(circuit, sample.analysis);
    const at = (series: number[] | undefined, time: number[]) => {
      if (!series) return null;
      const i = time.findIndex((t) => t >= T_PROBE);
      if (i <= 0) return series[0];
      const f = (T_PROBE - time[i - 1]) / (time[i] - time[i - 1]);
      return series[i - 1] + f * (series[i] - series[i - 1]);
    };
    const tran = r.ok && r.type === "tran" ? r : null;
    return {
      sample, raw, fixed, tran,
      vOut: tran ? at(tran.voltages.out, tran.time) : null,
      vIn: tran ? at(tran.voltages.in, tran.time) : null,
    };
  }, []);
}

export function Landing() {
  const demo = useRcDemo();
  const [stage, setStage] = useState<Stage>(() => (reducedMotion() ? 3 : 1));
  const [born, setBorn] = useState(0);
  const timers = useRef<number[]>([]);
  const howRef = useRef<HTMLElement>(null);

  // plays once (~3 s) and stops on the probe stage; never loops, so no pause control is needed
  useEffect(() => {
    if (reducedMotion()) return;
    timers.current = [window.setTimeout(() => go(2, false), 1300), window.setTimeout(() => go(3, false), 2900)];
    return () => timers.current.forEach(clearTimeout);
  }, []);
  const go = (s: Stage, user = true) => {
    if (user) timers.current.forEach(clearTimeout);
    setStage(s); if (s === 2) setBorn((b) => b + 1);
  };

  const probes: Probe[] = stage === 3 ? [{ node: "in", color: "#ffd84a" }, { node: "out", color: "#ff7a63" }] : [];
  const probeValue = (node: string) => (node === "out" ? demo.vOut : node === "in" ? demo.vIn : null);
  const comps = stage === 3 ? demo.fixed : demo.raw;

  return (
    <div className="landing">
      <header className="lp-top">
        <a className="lp-brand" href="#/" aria-label="Spectral home">
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path d="M6 26V13a10 10 0 0 1 20 0v13l-3.3-2.4-3.4 2.4-3.3-2.4-3.3 2.4-3.4-2.4Z" className="logo" /><circle cx="12.5" cy="13" r="1.8" className="logoeye" /><circle cx="19.5" cy="13" r="1.8" className="logoeye" /></svg>
          <span className="word">Spectral</span>
        </a>
        <nav className="lp-nav" aria-label="Primary">
          <button type="button" className="lp-link" onClick={() => { howRef.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }); howRef.current?.focus({ preventScroll: true }); }}>How it works</button>
          <a className="lp-btn lp-small" href="#/workspace"><span className="lp-long">Launch workspace</span><span className="lp-short">Open app</span></a>
        </nav>
      </header>

      <main>
        <section className="lp-hero" aria-labelledby="lp-title">
          <div className="lp-copy">
            <p className="lp-eyebrow"><span className="lp-dot" aria-hidden="true" />Kiroween 2026 · Frankenstein</p>
            <h1 id="lp-title" tabIndex={-1}>Bring your circuits <span className="lp-life">to life.<svg viewBox="0 0 200 18" preserveAspectRatio="none" aria-hidden="true"><path d="M2 12 H40 L48 12 L56 3 L64 15 L72 6 L80 12 H120 Q140 12 150 4 Q160 12 198 12" /></svg></span></h1>
            <p className="lp-lede">Turn a hand-drawn circuit into an editable schematic, explore its signals, and verify your answers with SPICE.</p>
            <div className="lp-ctas">
              <a className="lp-btn lp-primary" href="#/workspace">Launch Spectral</a>
              <a className="lp-btn lp-ghost" href="#/workspace/sample/rc">Try the sample circuit</a>
            </div>
            <p className="lp-fine">The sample runs in your browser: no sign-in, no paid API calls.</p>
          </div>

          <figure className="lp-blueprint" aria-labelledby="lp-cap">
            <div className="lp-sheet">
              <div className="lp-stages" role="group" aria-label="Demonstration steps">
                {STAGES.map((s) => (
                  <button key={s.n} type="button" aria-pressed={stage === s.n} className={stage === s.n ? "on" : stage > s.n ? "done" : ""} onClick={() => go(s.n)}>
                    <span className="n" aria-hidden="true">{s.n}</span>{s.label}
                  </button>
                ))}
                <span className="lp-demo">Demo · sample sketch</span>
              </div>
              <div className={`lp-canvas stage-${stage}`} inert>
                <Schematic sample={demo.sample} comps={comps} layer={stage === 1 ? "sketch" : "both"} selected={null}
                  problemIds={NONE} problemNodes={NONE} probes={probes} probeValue={probeValue}
                  currentOf={() => null} onSelect={() => {}} onProbe={() => {}} photo={null} bornKey={born} detections={null} trust={null} />
                {stage === 1 && <p className="lp-pencil" aria-hidden="true">your sketch ↘</p>}
                {stage === 2 && <p className="lp-flagnote" aria-hidden="true">2 readings to confirm</p>}
              </div>
              {stage === 3 && demo.tran && <MiniScope time={demo.tran.time} vin={demo.tran.voltages.in} vout={demo.tran.voltages.out} vAt={demo.vOut} />}
              <div className="lp-titleblock" aria-hidden="true"><span>RC low-pass with load</span><span>sheet 1 / 1</span><span>engine: preview MNA</span></div>
            </div>
            <figcaption id="lp-cap" aria-live="polite"><b>Step {stage} of 3.</b> {STAGES[stage - 1].caption}</figcaption>
          </figure>
        </section>

        <section className="lp-how" id="how" ref={howRef} tabIndex={-1} aria-labelledby="lp-how-h">
          <h2 id="lp-how-h">How it works</h2>
          <ol className="lp-steps">
            <li>
              <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 40 L12 28 L34 6 L42 14 L20 36 Z M30 10 L38 18 M8 40 L20 36" /></svg>
              <h3>Upload or choose a sample</h3>
              <p>Photograph a circuit you drew, or start from a built-in sample. Spectral reads parts, values and wires into a circuit you can edit.</p>
            </li>
            <li>
              <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" strokeDasharray="5 4" /><path d="M15 25 L21 31 L33 17" /></svg>
              <h3>Confirm uncertain parts</h3>
              <p>Anything it isn't sure about is marked, with one-tap alternatives that show the answer each would give. Nothing is guessed silently.</p>
            </li>
            <li>
              <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M4 30 H12 L16 30 L20 12 L26 40 L31 22 L34 30 H44" /></svg>
              <h3>Simulate and verify</h3>
              <p>Touch any wire to probe it, scrub the waveform, then check your answer against the simulation.</p>
            </li>
          </ol>
        </section>

        <section className="lp-trust" aria-labelledby="lp-trust-h">
          <div className="lp-trust-copy">
            <h2 id="lp-trust-h">Two engines. One verdict, or none.</h2>
            <p>Spectral solves your circuit twice: instantly in your browser, and with <b>ngspice</b>, the Berkeley SPICE engine, on the Spectral server. A grade is given only when they agree.</p>
            <p>If they disagree, if a reading is still unconfirmed, or if anything else is in doubt, it says <b>“Not judging yet”</b> and tells you why. It never gives a confident verdict on a circuit it isn't sure about.</p>
            <p className="lp-fine">Without the server (offline, or this preview), grades come from the browser solver alone and are labelled “not cross-checked”.</p>
          </div>
          <div className="lp-hearts" aria-hidden="true">
            <div className="lp-engine"><span className="k">in your browser</span><b>Preview solver</b><span className="m">instant · drives probes</span></div>
            <div className="lp-cmp"><span>compare</span><svg viewBox="0 0 80 24"><path d="M2 12 H24 L30 4 L36 20 L42 8 L48 12 H78" /></svg></div>
            <div className="lp-engine"><span className="k">on the server</span><b>ngspice</b><span className="m">reference engine</span></div>
            <ul className="lp-outcomes">
              <li className="ok">✓ Agree → graded</li>
              <li className="hold">Doubt → “Not judging yet”</li>
              <li className="bad">⚠ Disagree → grading paused</li>
            </ul>
          </div>
        </section>

        <section className="lp-status" aria-labelledby="lp-status-h">
          <h2 id="lp-status-h">What's real today</h2>
          <dl>
            <div><dt>Works now</dt><dd>Samples, correction, live probes and waveforms, answer checking, all offline in your browser.</dd></div>
            <div><dt>Needs the Spectral server</dt><dd>The native ngspice cross-check and photo recognition. Both are passcode-protected whenever the server is reachable beyond your own machine.</dd></div>
            <div><dt>Not tested live yet</dt><dd>Photo recognition is built and tested against a stand-in, but hasn't read a real photo with the real model yet. This preview's recognition options are labelled mocks.</dd></div>
            <div><dt>Not measured yet</dt><dd>No accuracy figures. They'll be published only after the 30-photo benchmark runs.</dd></div>
          </dl>
        </section>
      </main>

      <footer className="lp-foot">
        <p><b>Spectral</b>, a Kiroween 2026 entry (Frankenstein category). Prototype.</p>
        <p>Engineering assisted by Claude (Anthropic). Kiro's part is recorded in the project's KIRO_LOG. No trackers, no cookies on this page.</p>
      </footer>
    </div>
  );
}

/** Small read-only scope: in and out over the run, a cursor at 3 ms. Values come from core/solve(). */
function MiniScope({ time, vin, vout, vAt }: { time: number[]; vin?: number[]; vout?: number[]; vAt: number | null }) {
  const W = 560, H = 150, pad = 10;
  const t1 = time[time.length - 1];
  const vmax = 5.5;
  const x = (t: number) => pad + (t / t1) * (W - 2 * pad);
  const y = (v: number) => H - pad - (v / vmax) * (H - 2 * pad);
  const path = (vs?: number[]) => {
    if (!vs) return "";
    const step = Math.max(1, Math.floor(time.length / 400));
    let d = "";
    for (let i = 0; i < time.length; i += step) d += `${d ? "L" : "M"}${x(time[i]).toFixed(1)} ${y(vs[i]).toFixed(1)}`;
    return d;
  };
  return (
    <div className="lp-scope">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Scope: input steps from 0 to 5 V at 0.5 ms; output charges to ${vAt === null ? "—" : formatSI(vAt, "V")} at 3 ms.`}>
        {Array.from({ length: 11 }, (_, i) => <line key={"v" + i} x1={pad + (i * (W - 2 * pad)) / 10} x2={pad + (i * (W - 2 * pad)) / 10} y1={pad} y2={H - pad} className="g" />)}
        {Array.from({ length: 6 }, (_, i) => <line key={"h" + i} y1={pad + (i * (H - 2 * pad)) / 5} y2={pad + (i * (H - 2 * pad)) / 5} x1={pad} x2={W - pad} className="g" />)}
        <path d={path(vin)} className="tin" />
        <path d={path(vout)} className="tout" />
        <line x1={x(T_PROBE)} x2={x(T_PROBE)} y1={pad} y2={H - pad} className="cur" />
        {vAt !== null && <circle cx={x(T_PROBE)} cy={y(vAt)} r={4} className="dotout" />}
      </svg>
      <p className="lp-read"><span className="in">in</span> <span className="out">out {vAt === null ? "—" : formatSI(vAt, "V")}</span> at t = 3 ms · computed in your browser</p>
    </div>
  );
}
