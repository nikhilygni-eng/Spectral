import { Simulation } from "eecircuit-engine";

interface Query {
  id: string;
  vector: string;
  at: number;
  expected: number;
}

declare const __PHONE_FIXTURES__: Array<{ id: string; netlist: string; queries: Query[] }>;

function voltageAt(times: number[], values: number[], at: number): number {
  if (times.length !== values.length || times.length === 0 || at < times[0] || at > times.at(-1)! + 1e-12)
    throw new Error("Requested time is outside the returned transient waveform.");
  let low = 0, high = times.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (times[mid] < at) low = mid + 1;
    else high = mid;
  }
  if (low === 0 || times[low] <= at) return values[low];
  const weight = (at - times[low - 1]) / (times[low] - times[low - 1]);
  return values[low - 1] + weight * (values[low] - values[low - 1]);
}

async function check() {
  const sim = new Simulation();
  await sim.start();
  postMessage({ type: "ready" });
  const cases = [];
  for (const fixture of __PHONE_FIXTURES__) {
    sim.setNetList(fixture.netlist);
    const start = performance.now();
    const result = await sim.runSim();
    const runMs = performance.now() - start;
    if (result.dataType !== "real" || sim.getError().length)
      throw new Error(`${fixture.id}: ngspice did not return a real transient result.`);
    const time = result.data.find(v => v.type === "time")?.values;
    if (!time) throw new Error(`${fixture.id}: transient time vector missing.`);
    const checks = fixture.queries.map(query => {
      const voltages = result.data.find(v => v.name.toLowerCase() === query.vector)?.values;
      if (!voltages) throw new Error(`${fixture.id}: voltage vector ${query.vector} missing.`);
      const measured = voltageAt(time, voltages, query.at);
      if (!Number.isFinite(measured)) throw new Error(`${fixture.id}: non-finite measurement.`);
      const relativeError = Math.abs(measured - query.expected) / Math.abs(query.expected);
      return { ...query, measured, relativeError, pass: relativeError <= 0.01 };
    });
    cases.push({ id: fixture.id, runMs, checks });
  }
  postMessage({ type: "result", cases });
}

globalThis.addEventListener("unhandledrejection", event => {
  event.preventDefault();
  postMessage({ type: "error", message: "The ngspice engine could not initialize." });
});
check().catch(error => postMessage({ type: "error", message: String(error?.message ?? error) }));
