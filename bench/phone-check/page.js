const button = document.querySelector("#run");
const status = document.querySelector("#status");
const summary = document.querySelector("#summary");
const measurements = document.querySelector("#measurements");
const evidence = document.querySelector("#evidence");
const evidenceText = document.querySelector("#result");
const copy = document.querySelector("#copy");

function row(cells) {
  const tr = document.createElement("tr");
  for (const value of cells) {
    const td = document.createElement("td");
    td.textContent = value;
    tr.append(td);
  }
  return tr;
}

function showEvidence(report) {
  evidenceText.value = JSON.stringify({
    check: "Spectral v1.1.1 phone simulator",
    engineVersion,
    recordedAt: new Date().toISOString(),
    browser: navigator.userAgent,
    ...report,
  }, null, 2);
  evidence.hidden = false;
}

copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(evidenceText.value);
    copy.textContent = "Copied";
  } catch {
    evidenceText.focus();
    evidenceText.select();
    copy.textContent = "Result selected";
  }
});

button.addEventListener("click", () => {
  button.disabled = true;
  status.textContent = "Loading the ngspice engine…";
  summary.textContent = "";
  measurements.replaceChildren();
  evidence.hidden = true;
  copy.textContent = "Copy result";

  const started = performance.now();
  let loadMs = null, workerUrl, worker, timer;
  let finished = false;
  function stop() {
    finished = true;
    clearTimeout(timer);
    worker?.terminate();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    button.disabled = false;
  }
  function fail(message) {
    if (finished) return;
    stop();
    message = message.slice(0, 320);
    status.textContent = "Check could not finish.";
    summary.textContent = message;
    showEvidence({ outcome: "ERROR", loadMs, message });
  }

  try {
    workerUrl = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    worker = new Worker(workerUrl);
    timer = setTimeout(() => fail("The engine did not finish within 60 seconds."), 60_000);
    worker.addEventListener("error", event => fail(event.message || "The browser could not start the WebAssembly worker."));
    worker.addEventListener("message", ({ data }) => {
      if (finished) return;
      if (data.type === "ready") {
        loadMs = performance.now() - started;
        status.textContent = "Running the two transient circuits…";
      } else if (data.type === "error") {
        fail(data.message);
      } else if (data.type === "result") {
        stop();
        const { cases } = data;
        const checks = cases.flatMap(c => c.checks);
        const matches = checks.filter(q => q.pass).length;
        const pass = checks.length === 5 && matches === checks.length;
        status.textContent = `${pass ? "PASS" : "FAIL"} · ${matches}/${checks.length} values within 1%`;
        summary.textContent = `Engine load ${Math.round(loadMs)} ms · ${cases.map(c => `${c.id} ${Math.round(c.runMs)} ms`).join(" · ")}`;
        for (const c of cases) {
          for (const q of c.checks) {
            measurements.append(row([`${c.id} ${q.id}`, `${q.at * 1000} ms`, q.expected.toFixed(4), q.measured.toFixed(4)]));
          }
        }
        showEvidence({ outcome: pass ? "PASS" : "FAIL", loadMs, cases });
      }
    });
  } catch (error) {
    fail(String(error?.message ?? error));
  }
});
