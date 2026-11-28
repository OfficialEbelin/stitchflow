import { measureBody, fuseResults, applyVerdict, LM } from "./engine/measure.js";
import { GARMENTS, MEASURES, GIRTH_KEYS, garmentValue, fitLabel, fmtIn, fmtCm } from "./engine/garments.js";
import { checkPose, Stillness, TILT_MAX } from "./engine/guide.js";
import { analyzeStill, trackFrame, warmUp } from "./engine/vision.js";
import { buildPdf, textSummary } from "./engine/pdf.js";

const $ = (id) => document.getElementById(id);
const screens = ["home", "profile", "garment", "setup", "photos", "processing", "result"];
const state = {
  profile: { name: "", sex: "male", heightCm: null, weightKg: null, hair: "short", clothing: "fitted" },
  garmentId: "kaftan", fit: 0.4, units: "in",
  front: null, side: null, // {canvas}
  result: null, overrides: {},
};

// ---------- small utilities ----------
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem("tailorscan:" + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem("tailorscan:" + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
function show(id) {
  for (const s of screens) $(s).hidden = s !== id;
  window.scrollTo(0, 0);
}
document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go) show(go.dataset.go);
});
const garment = () => GARMENTS.find((g) => g.id === state.garmentId) || GARMENTS[0];

// ---------- voice ----------
let lastSpoken = "", lastSpokenAt = 0;
function speak(text, force = false) {
  if (!$("voiceOn").checked || !("speechSynthesis" in window)) return;
  const now = performance.now();
  if (!force && text === lastSpoken && now - lastSpokenAt < 6000) return;
  if (!force && now - lastSpokenAt < 1800) return;
  lastSpoken = text; lastSpokenAt = now;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.0;
    speechSynthesis.speak(u);
  } catch { /* speech unavailable */ }
}

// ---------- profile ----------
function loadProfile() {
  const p = store.get("profile");
  if (p) Object.assign(state.profile, p);
  const g = store.get("garment"); if (g) state.garmentId = g;
  const P = state.profile;
  $("pName").value = P.name || "";
  if (P.heightCm) $("hCm").value = P.heightCm;
  if (P.weightKg) $("pWeight").value = P.weightKg;
  for (const [n, v] of [["sex", P.sex], ["hair", P.hair], ["clothing", P.clothing]]) {
    const el = document.querySelector(`input[name=${n}][value=${v}]`); if (el) el.checked = true;
  }
}
$("hUnit").addEventListener("change", () => {
  const ft = $("hUnit").value === "ft";
  $("hCmBox").hidden = ft; $("hFtBox").hidden = !ft;
});
$("toGarment").addEventListener("click", () => {
  const P = state.profile;
  P.name = $("pName").value.trim();
  P.sex = document.querySelector("input[name=sex]:checked").value;
  P.hair = document.querySelector("input[name=hair]:checked").value;
  P.clothing = document.querySelector("input[name=clothing]:checked").value;
  let h;
  if ($("hUnit").value === "ft") h = (parseFloat($("hFt").value) || 0) * 30.48 + (parseFloat($("hIn").value) || 0) * 2.54;
  else h = parseFloat($("hCm").value);
  const err = $("profileErr");
  if (!h || h < 120 || h > 230) { err.textContent = "Enter your height between 120 and 230 cm (about 4 ft to 7 ft 6 in)."; err.hidden = false; return; }
  err.hidden = true;
  P.heightCm = Math.round(h * 10) / 10;
  P.weightKg = parseFloat($("pWeight").value) || null;
  store.set("profile", P);
  renderGarments();
  show("garment");
});

// ---------- garments ----------
function renderGarments() {
  const list = $("garmentList");
  list.textContent = "";
  for (const g of GARMENTS) {
    if (g.forSex !== "any" && g.forSex !== state.profile.sex) continue;
    const b = document.createElement("button");
    b.className = "garment";
    b.setAttribute("aria-pressed", String(g.id === state.garmentId));
    const t = document.createElement("span"); t.textContent = g.name;
    const s = document.createElement("small"); s.textContent = `${g.category} · ${g.keys.length} measurements`;
    b.append(t, s);
    b.addEventListener("click", () => {
      state.garmentId = g.id; state.fit = g.defaultFit; store.set("garment", g.id);
      for (const el of list.children) el.setAttribute("aria-pressed", "false");
      b.setAttribute("aria-pressed", "true");
    });
    list.appendChild(b);
  }
  if (!GARMENTS.find((g) => g.id === state.garmentId && (g.forSex === "any" || g.forSex === state.profile.sex))) state.garmentId = "all";
}

// ---------- live scan ----------
const scan = { stream: null, facing: "user", step: "front", running: false, still: new Stillness(1300), tilt: null, counting: false };
window.addEventListener("deviceorientation", (e) => { if (e.beta != null) scan.tilt = { beta: e.beta, gamma: e.gamma }; });

$("startLive").addEventListener("click", async () => {
  const note = $("liveNote");
  if (!navigator.mediaDevices?.getUserMedia) {
    note.textContent = "Live camera is not available here. Use photo mode, or open the app in your phone's browser.";
    note.hidden = false; return;
  }
  try { if (typeof DeviceOrientationEvent?.requestPermission === "function") await DeviceOrientationEvent.requestPermission(); } catch { /* tilt check optional */ }
  speak("Let's start. Stand the phone upright and step back until your whole body is on screen.", true);
  try {
    await startCamera();
  } catch (e) {
    note.textContent = "The camera could not start (" + (e.message || e.name) + "). Allow camera access, or use photo mode.";
    note.hidden = false; return;
  }
  $("scan").hidden = false;
  scan.step = "front"; scan.still.reset(); scan.running = true;
  $("scanStep").textContent = "Front · 1 of 2";
  $("scanMsg").textContent = "Loading the body tracker…";
  warmUp().catch(() => {});
  loop();
});

async function startCamera() {
  stopCamera();
  scan.stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: scan.facing, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  // widest view the camera offers (no digital zoom), where supported
  try {
    const track = scan.stream.getVideoTracks()[0];
    const caps = track.getCapabilities?.() || {};
    if (caps.zoom) await track.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] });
  } catch { /* zoom control not supported */ }
  const v = $("video");
  v.srcObject = scan.stream;
  v.style.transform = scan.facing === "user" ? "scaleX(-1)" : "none";
  $("scanOv").style.transform = v.style.transform;
  await v.play();
}
function stopCamera() {
  scan.stream?.getTracks().forEach((t) => t.stop());
  scan.stream = null;
}
$("cancelScan").addEventListener("click", () => { scan.running = false; stopCamera(); $("scan").hidden = true; show("setup"); });
$("flipCam").addEventListener("click", async () => { scan.facing = scan.facing === "user" ? "environment" : "user"; try { await startCamera(); } catch { toast("Could not switch camera"); } });

let lastTs = 0;
async function loop() {
  if (!scan.running) return;
  const v = $("video");
  if (v.readyState >= 2 && !scan.counting) {
    const ts = Math.max(lastTs + 1, performance.now()); lastTs = ts;
    let lm = null;
    try { lm = await trackFrame(v, ts); } catch { /* model still loading */ }
    const aspect = v.videoWidth / v.videoHeight;
    // the front camera image is mirrored on screen, so left/right hints flip for the rear camera
    let res = checkPose(scan.step, lm, scan.tilt, aspect);
    if (scan.facing === "environment" && (res.code === "left" || res.code === "right"))
      res = { ...res, text: res.code === "left" ? "Move a little to your right." : "Move a little to your left." };
    $("scanTilt").textContent = scan.tilt
      ? `Tilt ${Math.round(scan.tilt.beta - 90)}° · ${Math.round(scan.tilt.gamma)}°${Math.abs(scan.tilt.beta - 90) <= TILT_MAX && Math.abs(scan.tilt.gamma) <= TILT_MAX ? " ✓" : ""}`
      : "Tilt: n/a";
    drawOverlay(lm, res.ok);
    const hold = res.ok ? scan.still.update(lm, performance.now()) : (scan.still.reset(), 0);
    $("holdBar").style.width = Math.round(hold * 100) + "%";
    $("scanMsg").textContent = res.ok ? (hold < 1 ? "Perfect. Hold still…" : "Capturing") : res.text;
    if (!res.ok) speak(res.text);
    if (res.ok && hold >= 1) await countdownAndCapture();
  }
  requestAnimationFrame(loop);
}

function drawOverlay(lm, ok) {
  const v = $("video"), c = $("scanOv");
  const r = c.getBoundingClientRect();
  if (c.width !== Math.round(r.width) || c.height !== Math.round(r.height)) { c.width = Math.round(r.width); c.height = Math.round(r.height); }
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  // map normalized video coords to the object-fit: contain canvas (whole camera frame visible)
  const vw = v.videoWidth || 1, vh = v.videoHeight || 1;
  const s = Math.min(c.width / vw, c.height / vh);
  const ox = (c.width - vw * s) / 2, oy = (c.height - vh * s) / 2;
  const P = (p) => [ox + p.x * vw * s, oy + p.y * vh * s];
  // guide frame
  ctx.strokeStyle = ok ? "#4fb57a" : "#ffffff66";
  ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
  ctx.strokeRect(ox + vw * s * 0.08, oy + vh * s * 0.03, vw * s * 0.84, vh * s * 0.94);
  ctx.setLineDash([]);
  if (!lm) return;
  const bones = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [28, 30]];
  ctx.strokeStyle = ok ? "#4fb57a" : "#f2c230"; ctx.lineWidth = 5; ctx.lineCap = "round";
  for (const [a, b] of bones) { ctx.beginPath(); ctx.moveTo(...P(lm[a])); ctx.lineTo(...P(lm[b])); ctx.stroke(); }
  ctx.fillStyle = "#fff";
  for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) { const [x, y] = P(lm[i]); ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); }
}

async function countdownAndCapture() {
  scan.counting = true;
  const cd = $("countdown");
  cd.hidden = false;
  for (const n of [3, 2, 1]) {
    cd.textContent = n; speak(String(n), true);
    await new Promise((r) => setTimeout(r, 800));
  }
  cd.hidden = true;
  // several frames per pose; the engine combines them and checks they agree
  const frames = [];
  for (let i = 0; i < 4; i++) {
    frames.push(grabFrame($("video")));
    if (i < 3) await new Promise((r) => setTimeout(r, 250));
  }
  const shot = { canvas: frames[0], extra: frames.slice(1) };
  if (scan.step === "front") {
    state.front = shot;
    speak("Great. Now turn to your left so your side faces the phone, and let your arms hang down.", true);
    scan.step = "side"; scan.still.reset();
    $("scanStep").textContent = "Side · 2 of 2";
    await new Promise((r) => setTimeout(r, 1500));
    scan.counting = false;
  } else {
    state.side = shot;
    speak("Done. Measuring you now.", true);
    scan.running = false; scan.counting = false;
    stopCamera(); $("scan").hidden = true;
    runMeasurement();
  }
}

function grabFrame(src, maxH = 1600) {
  const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
  const k = Math.min(1, maxH / h);
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// ---------- photo mode ----------
async function loadFile(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (bmp) { const c = grabFrame(bmp); bmp.close?.(); return c; }
  const url = URL.createObjectURL(file);
  const img = new Image(); img.src = url; await img.decode();
  const c = grabFrame(img); URL.revokeObjectURL(url); return c;
}
for (const [which, input, slot] of [["front", "frontFile", "frontSlot"], ["side", "sideFile", "sideSlot"]]) {
  $(input).addEventListener("change", async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const canvas = await loadFile(f);
    state[which] = { canvas };
    const img = document.createElement("img"); img.alt = which + " photo"; img.src = canvas.toDataURL("image/jpeg", 0.8);
    $(slot).replaceChildren(img);
    $("analyzePhotos").disabled = !(state.front && state.side);
  });
}
$("analyzePhotos").addEventListener("click", () => runMeasurement());

// ---------- measurement ----------
function setProc(pct, msg) { $("procBar").style.width = pct + "%"; $("procMsg").textContent = msg; }
async function runMeasurement() {
  show("processing");
  $("procErr").hidden = true; $("procTitle").textContent = "Measuring…";
  try {
    setProc(10, "Loading the body model on your phone…");
    await warmUp();
    const P = state.profile;
    const fCanv = [state.front.canvas, ...(state.front.extra || [])];
    const sCanv = [state.side.canvas, ...(state.side.extra || [])];
    const fs = [], ss = [];
    for (let i = 0; i < fCanv.length; i++) {
      setProc(20 + Math.round((i / fCanv.length) * 30), `Finding your body in the front view (${i + 1} of ${fCanv.length})…`);
      const r = await analyzeStill(fCanv[i]); if (r) fs.push(r);
    }
    if (!fs.length) throw new Error("No person was found in the front photo. Make sure your whole body is in view, with good light.");
    for (let i = 0; i < sCanv.length; i++) {
      setProc(50 + Math.round((i / sCanv.length) * 30), `Finding your body in the side view (${i + 1} of ${sCanv.length})…`);
      const r = await analyzeStill(sCanv[i]); if (r) ss.push(r);
    }
    if (!ss.length) throw new Error("No person was found in the side photo. Make sure your whole body is in view, with good light.");
    // Drop frames where the head or feet are clipped; measure from the rest.
    const cut = (r, view) => {
      const c = checkPose(view, r.normalized, null, r.mask.w / r.mask.h);
      r.check = c;
      return c.code === "feet_cut" || c.code === "head_cut";
    };
    const fOk = fs.filter((r) => !cut(r, "front"));
    const sOk = ss.filter((r) => !cut(r, "side"));
    if (!fOk.length || !sOk.length) {
      const bad = (!fOk.length ? fs : ss)[0].check;
      throw new Error(`${!fOk.length ? "Front" : "Side"} view: ${bad.text} The engine needs your whole body in every photo, from the top of your head to the floor.`);
    }
    const f = fOk[0], s = sOk[0];
    const fCheck = f.check, sCheck = s.check;
    setProc(85, "Taking your measurements…");
    await new Promise((r) => setTimeout(r, 30));
    const n = Math.min(fOk.length, sOk.length);
    const results = [];
    for (let i = 0; i < n; i++)
      results.push(measureBody({ front: fOk[i], side: sOk[i], heightCm: P.heightCm, sex: P.sex, hair: P.hair, clothing: P.clothing, weightKg: P.weightKg }));
    const res = fuseResults(results);
    if (!fCheck.ok) res.flags.unshift({ level: "warn", code: "front_pose", text: "Front photo: " + fCheck.text });
    if (!sCheck.ok) res.flags.unshift({ level: "warn", code: "side_pose", text: "Side photo: " + sCheck.text });
    applyVerdict(res);
    state.result = res; state.overrides = {};
    state.views = { front: f, side: s };
    setProc(100, "Done.");
    renderResult();
    show("result");
  } catch (e) {
    $("procTitle").textContent = "We couldn't measure this scan";
    $("procErrText").textContent = e.message || String(e);
    $("procErr").hidden = false;
  }
}

// ---------- result ----------
function rows() {
  const g = garment(), M = state.result.measurements;
  const order = ["General", "Upper body", "Arms", "Lengths", "Lower body"];
  const keys = g.keys.filter((k) => M[k] || state.overrides[k])
    .map((k, i) => [k, i]).sort((a, b) => order.indexOf(MEASURES[a[0]].group) - order.indexOf(MEASURES[b[0]].group) || a[1] - b[1]).map((x) => x[0]);
  return keys.map((k) => {
    const o = state.overrides[k];
    return { key: k, cm: o ?? M[k].cm, conf: M[k]?.conf ?? "high", errCm: M[k]?.errCm, method: M[k]?.method, edited: o != null };
  });
}
const fmt = (cm) => (state.units === "in" ? fmtIn(cm) : fmtCm(cm));

function renderResult() {
  const g = garment(), P = state.profile, res = state.result;
  $("resTitle").textContent = `${P.name ? P.name + " · " : ""}${g.name}`;
  const chips = $("resChips"); chips.textContent = "";
  for (const t of [`Height ${fmtIn(P.heightCm)} · ${fmtCm(P.heightCm)}`, P.sex === "female" ? "Female set" : "Male set", "Clothing: " + P.clothing, res.frames ? `${res.frames} frames combined` : "Single photo pair", `Engine ${res.engine}`]) {
    const c = document.createElement("span"); c.className = "chip"; c.textContent = t; chips.appendChild(c);
  }
  const sel = $("resGarment");
  if (!sel.options.length) for (const gg of GARMENTS) sel.add(new Option(gg.name, gg.id));
  sel.value = g.id;
  const hasEase = g.keys.some((k) => GIRTH_KEYS.has(k));
  $("fitBox").hidden = !hasEase;
  $("fitRange").value = Math.round(state.fit * 100);
  $("fitLbl").textContent = fitLabel(state.fit);
  renderTable();
  renderFlags();
  drawResultView($("ovFront"), state.views.front, res.debug.front);
  drawResultView($("ovSide"), state.views.side, res.debug.side);
  $("shareBtn").hidden = !(navigator.canShare && navigator.canShare({ files: [new File([""], "a.pdf", { type: "application/pdf" })] }));
}

function renderTable() {
  const g = garment(), t = $("mTable");
  t.textContent = "";
  const head = t.createTHead().insertRow();
  for (const h of ["Measurement", "Body", g.keys.some((k) => GIRTH_KEYS.has(k)) ? "Cut" : "", ""]) {
    const th = document.createElement("th"); th.textContent = h; if (h === "Body" || h === "Cut") th.style.textAlign = "right"; head.appendChild(th);
  }
  const body = t.createTBody();
  let group = null;
  for (const r of rows()) {
    const meta = MEASURES[r.key];
    if (meta.group !== group) {
      group = meta.group;
      const gr = body.insertRow(); gr.className = "group";
      const td = gr.insertCell(); td.colSpan = 4; td.textContent = group;
    }
    const tr = body.insertRow();
    const name = tr.insertCell(); name.className = "name";
    const dot = document.createElement("i"); dot.className = "dot " + (r.edited ? "high" : r.conf);
    dot.title = r.edited ? "Edited by you" : { high: "High confidence", medium: "Check this one", low: "Verify against a garment" }[r.conf];
    name.append(dot, " " + meta.label + (r.edited ? " *" : ""));
    const small = document.createElement("small");
    small.textContent = [meta.alias && meta.alias !== meta.label ? meta.alias : "", r.edited ? "edited" : `±${r.errCm} cm`].filter(Boolean).join(" · ");
    name.appendChild(small);
    const bodyTd = tr.insertCell(); bodyTd.className = "num"; bodyTd.textContent = fmt(r.cm);
    const cutTd = tr.insertCell(); cutTd.className = "num";
    cutTd.textContent = GIRTH_KEYS.has(r.key) && g.ease[r.key] ? fmt(garmentValue(g, r.key, r.cm, state.fit)) : "";
    const ed = tr.insertCell();
    const b = document.createElement("button"); b.className = "edit"; b.textContent = "Edit";
    b.setAttribute("aria-label", "Edit " + meta.label);
    b.addEventListener("click", () => editValue(r, bodyTd, b));
    ed.appendChild(b);
  }
}

function editValue(r, td, btn) {
  const inp = document.createElement("input");
  inp.type = "number"; inp.className = "edit-in"; inp.step = state.units === "in" ? "0.25" : "0.5";
  inp.value = state.units === "in" ? (r.cm / 2.54).toFixed(2) : r.cm.toFixed(1);
  inp.setAttribute("aria-label", "New value in " + (state.units === "in" ? "inches" : "cm"));
  td.replaceChildren(inp); inp.focus();
  btn.textContent = "Save";
  btn.onclick = () => {
    const v = parseFloat(inp.value);
    if (v > 0) state.overrides[r.key] = state.units === "in" ? v * 2.54 : v;
    renderTable();
  };
}

function renderFlags() {
  const box = $("flagsBox"); box.textContent = "";
  const fl = state.result.flags;
  const q = state.result.quality;
  const banner = document.createElement("div");
  banner.className = "card verdict " + q;
  const bt = document.createElement("h3");
  bt.textContent = { good: "Scan quality: good", fair: "Scan quality: fair. Check the notes", poor: "Rescan recommended" }[q];
  const bp = document.createElement("p"); bp.className = "hint";
  bp.textContent = { good: "No problems were found in your photos.", fair: "One thing may affect accuracy. Fix it and scan again for the best result.", poor: "Several problems were found, so every value is marked Verify. Follow the notes below and scan again before sending this to a tailor." }[q];
  banner.append(bt, bp);
  $("verdictBox").replaceChildren(banner);
  if (!fl.length) return;
  const h = document.createElement("h3"); h.textContent = "Notes from the scan";
  box.appendChild(h);
  for (const f of fl) {
    const d = document.createElement("div"); d.className = "flag";
    const dot = document.createElement("i"); dot.className = "dot " + (f.level === "warn" ? "medium" : "info");
    const p = document.createElement("p"); p.textContent = f.text;
    d.append(dot, p); box.appendChild(d);
  }
  const g = garment();
  if (g.note) { const p = document.createElement("p"); p.className = "hint"; p.textContent = g.note; box.appendChild(p); }
}

function drawResultView(canvas, view, dbg) {
  const m = view.mask;
  const k = Math.min(1, 520 / m.h);
  canvas.width = Math.round(m.w * k); canvas.height = Math.round(m.h * k);
  const ctx = canvas.getContext("2d");
  const src = view === state.views.front ? state.front.canvas : state.side.canvas;
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  // tint body mask
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
    const on = m.data[Math.min(m.h - 1, Math.round(y / k)) * m.w + Math.min(m.w - 1, Math.round(x / k))];
    const i = (y * canvas.width + x) * 4;
    if (on) { img.data[i] = img.data[i] * 0.6 + 242 * 0.4; img.data[i + 1] = img.data[i + 1] * 0.6 + 194 * 0.4; img.data[i + 2] = img.data[i + 2] * 0.6 + 48 * 0.4; }
    else { img.data[i] *= 0.45; img.data[i + 1] *= 0.45; img.data[i + 2] *= 0.45; }
  }
  ctx.putImageData(img, 0, 0);
  ctx.lineWidth = 2; ctx.font = "600 11px Inter, system-ui, sans-serif";
  for (const L of dbg.lines) {
    ctx.strokeStyle = "#c4402f"; ctx.beginPath(); ctx.moveTo(L.x0 * k, L.y * k); ctx.lineTo(L.x1 * k, L.y * k); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.fillText(MEASURES[L.key]?.label.split(" ")[0] || L.key, L.x1 * k + 4, L.y * k + 4);
  }
  ctx.strokeStyle = "#4fb57a"; ctx.setLineDash([4, 4]);
  for (const yy of [dbg.topY, dbg.floorY]) { ctx.beginPath(); ctx.moveTo(0, yy * k); ctx.lineTo(canvas.width, yy * k); ctx.stroke(); }
  ctx.setLineDash([]);
}

$("resGarment").addEventListener("change", (e) => {
  state.garmentId = e.target.value; state.fit = garment().defaultFit; store.set("garment", state.garmentId); renderResult();
});
$("fitRange").addEventListener("input", (e) => {
  state.fit = e.target.value / 100; $("fitLbl").textContent = fitLabel(state.fit); renderTable();
});
document.querySelectorAll("input[name=units]").forEach((r) => r.addEventListener("change", (e) => { state.units = e.target.value; renderTable(); }));

async function ensureJsPDF() {
  if (window.jspdf?.jsPDF) return;
  await new Promise((res, rej) => {
    const sc = document.createElement("script");
    sc.src = new URL("vendor/jspdf.umd.min.js", import.meta.url).href;
    sc.onload = res; sc.onerror = () => rej(new Error("The PDF tool did not load."));
    document.head.appendChild(sc);
  });
}
function pdfDoc() {
  const jsPDF = window.jspdf?.jsPDF;
  if (!jsPDF) throw new Error("The PDF tool did not load. Check your connection and try again.");
  const img = (c) => { const u = c.toDataURL("image/jpeg", 0.85); return { url: u, w: c.width, h: c.height }; };
  return buildPdf({ jsPDF, profile: state.profile, garment: garment(), fit: state.fit, rows: rows(), flags: state.result.flags, images: [img($("ovFront")), img($("ovSide"))], engine: state.result.engine, quality: state.result.quality });
}
const pdfName = () => `Stitchflow-${(state.profile.name || "measurements").replace(/[^\w-]+/g, "_")}-${garment().id}.pdf`;

$("dlPdf").addEventListener("click", async () => {
  let doc;
  try { await ensureJsPDF(); doc = pdfDoc(); } catch (e) { toast(e.message); return; }
  const blob = doc.output("blob");
  // Inside a Claude artifact, files go through the downloads capability.
  const dl = window.claude?.use ? await window.claude.use("downloads").catch(() => null) : null;
  if (dl) {
    try { await dl.save({ filename: pdfName(), data: blob }); toast("PDF saved"); }
    catch (e) { toast(e?.code === "declined" ? "Download cancelled" : "This view cannot save files. Use Copy as text instead."); }
    return;
  }
  doc.save(pdfName());
});
$("shareBtn").addEventListener("click", async () => {
  try {
    await ensureJsPDF();
    const file = new File([pdfDoc().output("blob")], pdfName(), { type: "application/pdf" });
    await navigator.share({ files: [file], title: "My measurements", text: "My Stitchflow measurements for " + garment().name });
  } catch (e) { if (e.name !== "AbortError") toast("Sharing is not available here."); }
});
$("copyBtn").addEventListener("click", async () => {
  const text = textSummary({ profile: state.profile, garment: garment(), fit: state.fit, rows: rows() });
  const ta = $("copyText"); ta.value = text; ta.hidden = false;
  try { await navigator.clipboard.writeText(text); toast("Copied. Paste it into WhatsApp."); }
  catch { ta.focus(); ta.select(); toast("Select the text below and copy it."); }
});

// ---------- boot ----------
loadProfile();
renderGarments();
if (!navigator.mediaDevices?.getUserMedia) {
  $("startLive").disabled = true;
  $("liveNote").textContent = "Live camera is not available in this view. Use photo mode, or open the app in your phone's browser for the guided scan.";
  $("liveNote").hidden = false;
}
// Start loading the model early so measuring is quick.
setTimeout(() => warmUp().catch(() => {}), 1500);
export { state, LM };
