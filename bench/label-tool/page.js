// Spectral v1.1.1 answer-box labeller. Offline, on-device: photos are read as blob: URLs and never leave the page.
// Injected by build.mjs: MANIFEST_TEST_PHOTOS ([{photo_id, file}] from the frozen manifest; no answer key).
const $ = (s) => document.querySelector(s);
const byFile = new Map(MANIFEST_TEST_PHOTOS.map((p) => [p.file.split("/").pop(), p.photo_id]));
const byFileLower = new Map([...byFile].map(([f, id]) => [f.toLowerCase(), id]));
const testIds = new Set(MANIFEST_TEST_PHOTOS.map((p) => p.photo_id));

let rows = [];               // [{photo_id, question_id, box: [x0,y0,x1,y1] | null}], template order
let index = 0;
const photos = new Map();    // photo_id -> { url, name }
let zoom = 1, pan = false, dirty = false;

const round = (v) => Math.round(v * 10000) / 10000;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const isBox = (b) => Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1) && b[0] < b[2] && b[1] < b[3];
const done = () => rows.filter((r) => r.box).length;
const status = (msg) => { $("#status").textContent = msg; };
const note = (ul, items) => { ul.replaceChildren(...items.map(([cls, text]) => { const li = document.createElement("li"); li.className = cls; li.textContent = text; return li; })); };

// ---------- load the label list (template or a resumed export)
$("#labels").addEventListener("change", async (e) => {
  const f = e.target.files?.[0]; e.target.value = "";
  if (!f) return;
  if (dirty && !confirm("Replace the current labels? Unsaved boxes will be lost.")) return;
  let data;
  try { data = JSON.parse(await f.text()); } catch { note($("#labelNotes"), [["err", `${f.name} is not JSON.`]]); return; }
  const problems = [];
  const seen = new Set();
  if (!Array.isArray(data)) problems.push("Expected a JSON array of {photo_id, question_id, box} rows.");
  const next = [];
  for (const [i, r] of (Array.isArray(data) ? data : []).entries()) {
    if (!r || typeof r.photo_id !== "string" || typeof r.question_id !== "string") { problems.push(`Row ${i + 1}: needs photo_id and question_id.`); continue; }
    const id = `${r.photo_id}/${r.question_id}`;
    if (!testIds.has(r.photo_id)) { problems.push(`${id}: not a test photo in the frozen manifest.`); continue; }
    if (seen.has(id)) { problems.push(`${id}: listed twice.`); continue; }
    if (r.box !== null && r.box !== undefined && !isBox(r.box)) { problems.push(`${id}: box must be [x0, y0, x1, y1] fractions with x0 < x1 and y0 < y1.`); continue; }
    seen.add(id);
    next.push({ photo_id: r.photo_id, question_id: r.question_id, box: r.box ? r.box.slice() : null });
  }
  if (problems.length) { note($("#labelNotes"), problems.map((p) => ["err", p])); return; }
  rows = next; index = Math.max(0, rows.findIndex((r) => !r.box)); dirty = false;
  note($("#labelNotes"), [["", `Loaded ${rows.length} answer lines from ${f.name}: ${done()} already have boxes.`]]);
  $("#required").textContent = String(rows.length);
  refresh();
});

// ---------- choose photos, matched by manifest filename
$("#photos").addEventListener("change", (e) => {
  const files = [...(e.target.files ?? [])]; e.target.value = "";
  const notes = [];
  for (const f of files) {
    const id = byFile.get(f.name) ?? byFileLower.get(f.name.toLowerCase());
    if (!id) { notes.push(["warn", `${f.name}: not a test-photo filename in the manifest; skipped.`]); continue; }
    if (!/^image\/jpeg$/i.test(f.type) && !/\.jpe?g$/i.test(f.name)) { notes.push(["warn", `${f.name}: not a JPEG; skipped.`]); continue; }
    const old = photos.get(id); if (old) URL.revokeObjectURL(old.url);
    photos.set(id, { url: URL.createObjectURL(f), name: f.name });
    notes.push(["", `${f.name} → ${id}`]);
  }
  const needed = [...new Set(rows.map((r) => r.photo_id))].filter((id) => !photos.has(id));
  if (rows.length && needed.length) notes.push(["warn", `Still missing: ${needed.join(", ")}`]);
  note($("#photoNotes"), notes);
  refresh();
});

// ---------- drawing
const img = $("#photo"), overlay = $("#overlay");
// "Fit" shows the whole photo inside the frame (width and height); zoom scales from there.
function layout() {
  if (!img.naturalWidth) return;
  const maxH = Math.max(200, innerHeight * 0.72 - 2);
  const fit = Math.min($("#scroller").clientWidth, (img.naturalWidth / img.naturalHeight) * maxH);
  $("#stage").style.width = `${Math.floor(fit * zoom)}px`;
}
addEventListener("resize", layout);
img.addEventListener("load", () => { $("#dims").textContent = `Photo as displayed (EXIF orientation applied): ${img.naturalWidth} × ${img.naturalHeight} px`; layout(); drawBoxes(); });
img.addEventListener("error", () => { $("#dims").textContent = "This photo could not be decoded."; });

function frac(ev) {
  const r = img.getBoundingClientRect();
  return [clamp01((ev.clientX - r.left) / r.width), clamp01((ev.clientY - r.top) / r.height)];
}
let drag = null; // {mode: "new"|"move"|"corner", start, orig, corner, id}
overlay.addEventListener("pointerdown", (ev) => {
  const row = rows[index];
  if (!row || pan || !photos.has(row.photo_id) || drag) return;
  ev.preventDefault();
  const p = frac(ev);
  const corner = ev.target.dataset?.corner;
  if (corner && row.box) drag = { mode: "corner", corner: Number(corner), orig: row.box.slice() };
  else if (ev.target.classList.contains("cur") && row.box) drag = { mode: "move", start: p, orig: row.box.slice() };
  else drag = { mode: "new", start: p, orig: row.box ? row.box.slice() : null };
  drag.id = ev.pointerId;
  overlay.setPointerCapture(ev.pointerId);
});
overlay.addEventListener("pointermove", (ev) => {
  if (!drag || ev.pointerId !== drag.id) return;
  const row = rows[index], [x, y] = frac(ev);
  if (drag.mode === "new") {
    const [sx, sy] = drag.start;
    row.box = [Math.min(sx, x), Math.min(sy, y), Math.max(sx, x), Math.max(sy, y)];
  } else if (drag.mode === "move") {
    const [x0, y0, x1, y1] = drag.orig, w = x1 - x0, h = y1 - y0;
    const nx = Math.min(1 - w, Math.max(0, x0 + x - drag.start[0])), ny = Math.min(1 - h, Math.max(0, y0 + y - drag.start[1]));
    row.box = [nx, ny, nx + w, ny + h];
  } else {
    const b = drag.orig.slice(), c = drag.corner; // 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left
    if (c === 0 || c === 3) b[0] = x; else b[2] = x;
    if (c === 0 || c === 1) b[1] = y; else b[3] = y;
    row.box = [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
  }
  drawBoxes();
});
function endDrag(ev) {
  if (!drag || ev.pointerId !== drag.id) return;
  const row = rows[index];
  if (row.box && (row.box[2] - row.box[0] < 0.004 || row.box[3] - row.box[1] < 0.004)) row.box = drag.orig; // a tap, not a box
  if (row.box) { row.box = row.box.map(round); if (!isBox(row.box)) row.box = drag.orig; }
  const changed = JSON.stringify(row.box) !== JSON.stringify(drag.orig);
  drag = null;
  if (changed) { dirty = true; status(`Box set for ${row.photo_id} ${row.question_id}.`); }
  refresh();
}
overlay.addEventListener("pointerup", endDrag);
overlay.addEventListener("pointercancel", endDrag);

function drawBoxes() {
  const row = rows[index];
  overlay.replaceChildren();
  if (!row) return;
  for (const r of rows) {
    if (r.photo_id !== row.photo_id || !r.box) continue;
    const el = document.createElement("div");
    const [x0, y0, x1, y1] = r.box;
    Object.assign(el.style, { left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` });
    el.className = r === row ? "box cur" : "box";
    if (r === row) {
      el.setAttribute("aria-label", `Box for ${row.question_id}`);
      [[0, 0], [100, 0], [100, 100], [0, 100]].forEach(([l, t], c) => {
        const h = document.createElement("div");
        h.className = "handle"; h.dataset.corner = String(c);
        Object.assign(h.style, { left: `${l}%`, top: `${t}%` });
        el.append(h);
      });
    }
    overlay.append(el);
  }
}

// ---------- coordinates, navigation, zoom
for (const k of ["x0", "y0", "x1", "y1"]) $(`#${k}`).addEventListener("change", () => {
  const row = rows[index]; if (!row) return;
  const vals = ["x0", "y0", "x1", "y1"].map((n) => Number($(`#${n}`).value));
  if ($("#x0").value === "" && $("#y0").value === "" && $("#x1").value === "" && $("#y1").value === "") return;
  const box = vals.map(round);
  if (!isBox(box)) { status("Coordinates need 0 ≤ x0 < x1 ≤ 1 and 0 ≤ y0 < y1 ≤ 1."); return; }
  row.box = box; dirty = true; status(`Box set for ${row.photo_id} ${row.question_id}.`); refresh();
});
$("#item").addEventListener("change", (e) => { index = Number(e.target.value); refresh(); });
$("#prev").addEventListener("click", () => { index = Math.max(0, index - 1); refresh(); });
$("#next").addEventListener("click", () => { index = Math.min(rows.length - 1, index + 1); refresh(); });
$("#nextTodo").addEventListener("click", () => {
  const n = rows.length; for (let k = 1; k <= n; k++) { const i = (index + k) % n; if (!rows[i].box) { index = i; refresh(); return; } }
  status("Every answer line has a box. Save the file.");
});
$("#clear").addEventListener("click", () => { const r = rows[index]; if (r?.box) { r.box = null; dirty = true; status(`Cleared ${r.photo_id} ${r.question_id}.`); refresh(); } });
for (const b of document.querySelectorAll(".zoom")) b.addEventListener("click", () => {
  zoom = Number(b.dataset.zoom); layout();
  for (const o of document.querySelectorAll(".zoom")) o.setAttribute("aria-pressed", String(o === b));
});
$("#pan").addEventListener("click", () => { pan = !pan; $("#pan").setAttribute("aria-pressed", String(pan)); $("#scroller").classList.toggle("pan", pan); });

// ---------- export (partial or complete) in the preflight's format
const exportJson = () => JSON.stringify(rows.map(({ photo_id, question_id, box }) => ({ photo_id, question_id, box })), null, 2) + "\n";
$("#save").addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([exportJson()], { type: "application/json" }));
  a.download = "answer_boxes.json";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  dirty = false;
  status(`Saved ${done()} / ${rows.length} boxes${done() < rows.length ? " (partial; load this file to resume)" : ""}.`);
});
$("#copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(exportJson()); status("JSON copied."); }
  catch { $("#out").focus(); $("#out").select(); status("Clipboard unavailable: the JSON is selected, copy it manually."); }
});
addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

function refresh() {
  const has = rows.length > 0;
  $("#work").hidden = !has; $("#exportSection").hidden = !has; $("#save").disabled = !has;
  $("#progress").textContent = `${done()} / ${rows.length} boxes`;
  if (!has) return;
  index = Math.min(Math.max(0, index), rows.length - 1);
  const row = rows[index];
  const sel = $("#item");
  sel.replaceChildren(...rows.map((r, i) => { const o = document.createElement("option"); o.value = String(i); o.textContent = `${r.box ? "✓" : "○"} ${r.photo_id} · ${r.question_id}`; return o; }));
  sel.value = String(index);
  $("#current").replaceChildren(document.createTextNode(`${row.photo_id} · `), Object.assign(document.createElement("span"), { className: "q", textContent: row.question_id }), document.createTextNode(` (${index + 1} of ${rows.length})`));
  const p = photos.get(row.photo_id);
  $("#missing").hidden = !!p;
  $("#missing").textContent = p ? "" : `Photo ${row.photo_id}.jpg is not loaded yet. Choose it in step 2.`;
  $("#scroller").hidden = !p;
  if (p && img.dataset.photo !== row.photo_id) { img.dataset.photo = row.photo_id; img.alt = `Test photo ${row.photo_id}`; img.src = p.url; }
  for (const [i, k] of ["x0", "y0", "x1", "y1"].entries()) $(`#${k}`).value = row.box ? String(row.box[i]) : "";
  $("#prev").disabled = index === 0; $("#next").disabled = index === rows.length - 1;
  $("#out").value = exportJson();
  drawBoxes();
}
