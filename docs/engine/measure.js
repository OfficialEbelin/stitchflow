// Stitchflow measurement engine.
//
// Input: two calibrated views of a person (front in A-pose, side profile),
// each with a binary body mask and 33 MediaPipe pose landmarks in pixel
// coordinates, plus the person's stated height.
// Output: tailoring measurements in cm, each with a confidence level,
// an expected error band, and the method used, plus quality flags.
//
// The engine is pure JavaScript with no browser dependencies so it can be
// unit-tested in Node and reused on a server later.

import { CALIBRATION, correct } from "./calibration.js";

export const LM = {
  nose: 0, lEye: 2, rEye: 5, lEar: 7, rEar: 8,
  lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16,
  lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28,
  lHe: 29, rHe: 30, lFt: 31, rFt: 32,
};

// ---------- mask helpers ----------

export function thresholdMask(floatData, w, h, t = 0.5) {
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = floatData[i] > t ? 1 : 0;
  return { w, h, data };
}

// Keep only the largest 4-connected component (removes background specks).
export function largestComponent(m) {
  const { w, h, data } = m;
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best = 0, bestSize = 0, cur = 0;
  for (let i = 0; i < data.length; i++) {
    if (!data[i] || label[i]) continue;
    cur++;
    let sp = 0, size = 0;
    stack[sp++] = i; label[i] = cur;
    while (sp) {
      const p = stack[--sp]; size++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && data[p - 1] && !label[p - 1]) { label[p - 1] = cur; stack[sp++] = p - 1; }
      if (x < w - 1 && data[p + 1] && !label[p + 1]) { label[p + 1] = cur; stack[sp++] = p + 1; }
      if (y > 0 && data[p - w] && !label[p - w]) { label[p - w] = cur; stack[sp++] = p - w; }
      if (y < h - 1 && data[p + w] && !label[p + w]) { label[p + w] = cur; stack[sp++] = p + w; }
    }
    if (size > bestSize) { bestSize = size; best = cur; }
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = label[i] === best ? 1 : 0;
  return { w, h, data: out, area: bestSize };
}

function runsAt(m, y) {
  y = Math.round(y);
  const r = [];
  if (y < 0 || y >= m.h) return r;
  let x0 = -1;
  const off = y * m.w;
  for (let x = 0; x < m.w; x++) {
    const v = m.data[off + x];
    if (v && x0 < 0) x0 = x;
    else if (!v && x0 >= 0) { r.push([x0, x - 1]); x0 = -1; }
  }
  if (x0 >= 0) r.push([x0, m.w - 1]);
  return r;
}

function runContaining(runs, x, tol = 6) {
  let best = null, bd = Infinity;
  for (const r of runs) {
    if (x >= r[0] && x <= r[1]) return r;
    const d = Math.min(Math.abs(x - r[0]), Math.abs(x - r[1]));
    if (d < bd) { bd = d; best = r; }
  }
  return bd <= tol ? best : null;
}

function verticalExtent(m) {
  let top = -1, bottom = -1;
  for (let y = 0; y < m.h && top < 0; y++) {
    const off = y * m.w;
    for (let x = 0; x < m.w; x++) if (m.data[off + x]) { top = y; break; }
  }
  for (let y = m.h - 1; y >= 0 && bottom < 0; y--) {
    const off = y * m.w;
    for (let x = 0; x < m.w; x++) if (m.data[off + x]) { bottom = y; break; }
  }
  return { top, bottom };
}

function isOn(m, x, y) {
  x = Math.round(x); y = Math.round(y);
  return x >= 0 && y >= 0 && x < m.w && y < m.h && m.data[y * m.w + x] === 1;
}

// Distance along a direction until the mask ends (tolerates 2-px holes).
function march(m, px, py, ux, uy, maxLen) {
  let last = 0, miss = 0;
  for (let t = 0; t < maxLen; t++) {
    if (isOn(m, px + ux * t, py + uy * t)) { last = t; miss = 0; }
    else if (++miss > 2) break;
  }
  return last;
}

// ---------- geometry helpers ----------

const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// Ramanujan's approximation of an ellipse perimeter from full width/depth.
export function ellipsePerimeter(width, depth) {
  const a = width / 2, b = depth / 2;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

function median(arr) {
  const s = arr.filter((v) => v != null && isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return null;
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}

// x on a polyline (list of points sorted by y) at height y, or null.
function polyXAt(pts, y) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
    if (y >= lo && y <= hi && hi > lo) return lerp(a.x, b.x, (y - a.y) / (b.y - a.y));
  }
  return null;
}

// ---------- view preparation ----------

function prepView(view, heightCm, sex, hair) {
  const mask = largestComponent(view.mask);
  const lm = view.landmarks;
  const ext = verticalExtent(mask);
  const eyeY = (lm[LM.lEye].y + lm[LM.rEye].y) / 2;
  const floorY = ext.bottom;
  const eyeRatio = CALIBRATION.eyeHeightRatio[sex] || CALIBRATION.eyeHeightRatio.other;
  const statureFromMask = floorY - ext.top;
  const statureFromEye = (floorY - eyeY) / eyeRatio;
  const useEye = hair === "tall";
  const staturePx = useEye ? statureFromEye : statureFromMask;
  const topY = floorY - staturePx;
  return {
    mask, lm, floorY, topY, staturePx,
    scale: heightCm / staturePx, // cm per pixel
    statureFromMask, statureFromEye,
    shY: (lm[LM.lSh].y + lm[LM.rSh].y) / 2,
    hipY: (lm[LM.lHip].y + lm[LM.rHip].y) / 2,
  };
}

// Map a front-image row to the side-image row at the same fraction of stature.
function toSideRow(F, S, yF) {
  return S.topY + ((yF - F.topY) / F.staturePx) * S.staturePx;
}

// ---------- front analysis ----------

function buildArms(F) {
  const lm = F.lm;
  const arms = [];
  for (const [s, e, w] of [[LM.lSh, LM.lEl, LM.lWr], [LM.rSh, LM.rEl, LM.rWr]]) {
    const sh = lm[s], el = lm[e], wr = lm[w];
    const side = sh.x < (lm[LM.lSh].x + lm[LM.rSh].x) / 2 ? -1 : 1; // image left / right
    // Upper-arm width perpendicular to the shoulder->elbow axis, 55% down.
    const upper = limbWidth(F.mask, sh, el, 0.55, side);
    const fore = limbWidth(F.mask, el, wr, 0.45, side);
    const wrist = limbWidth(F.mask, el, wr, 0.97, side);
    arms.push({ side, sh, el, wr, upper, fore, wrist });
  }
  return arms;
}

// Width of a limb segment a->b at fraction t, measured perpendicular to the axis.
// `side` tells which way is "outward" so torso contact on the inner side can be ignored.
function limbWidth(m, a, b, t, side) {
  const len = dist(a, b);
  if (len < 4) return null;
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  let nx = -uy, ny = ux; // perpendicular
  if (Math.sign(nx || 1) !== side) { nx = -nx; ny = -ny; } // make n point outward
  const p = { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
  if (!isOn(m, p.x, p.y)) return null;
  const maxL = len * 0.8;
  const out = march(m, p.x, p.y, nx, ny, maxL);
  const inn = march(m, p.x, p.y, -nx, -ny, maxL);
  // If the inner side runs much further, the arm touches the torso: mirror the outer half.
  const merged = inn > out * 1.6;
  const w = merged ? out * 2 + 1 : out + inn + 1;
  return { w, merged, at: p };
}

function armHalfAt(arm, y) {
  if (y >= Math.min(arm.sh.y, arm.el.y) && y <= Math.max(arm.sh.y, arm.el.y))
    return arm.upper ? arm.upper.w / 2 : null;
  if (y >= Math.min(arm.el.y, arm.wr.y) && y <= Math.max(arm.el.y, arm.wr.y))
    return arm.fore ? arm.fore.w / 2 : null;
  return null;
}

function frontCenterX(F, y) {
  const lm = F.lm;
  const s = mid(lm[LM.lSh], lm[LM.rSh]);
  const h = mid(lm[LM.lHip], lm[LM.rHip]);
  const t = Math.max(0, Math.min(1.4, (y - s.y) / (h.y - s.y || 1)));
  return lerp(s.x, h.x, t);
}

// Torso width at a row, with the arms clipped off if they touch the body.
// shoulder -> elbow -> wrist -> fingertips (hand ≈ 0.6 forearm length past the wrist)
function armChain(sh, el, wr) {
  const hand = { x: wr.x + (wr.x - el.x) * 0.6, y: wr.y + (wr.y - el.y) * 0.6 };
  return [sh, el, wr, hand];
}

function torsoWidthFront(F, y) {
  const runs = runsAt(F.mask, y);
  const r = runContaining(runs, frontCenterX(F, y));
  if (!r) return null;
  let [x0, x1] = r;
  let clipped = false;
  for (const arm of F.arms) {
    const ax = polyXAt(armChain(arm.sh, arm.el, arm.wr), y);
    const half = armHalfAt(arm, y) ?? (y > arm.wr.y && arm.wrist ? arm.wrist.w * 0.75 : null);
    if (ax == null || half == null) continue;
    if (arm.side < 0 && x0 < ax + half) { x0 = ax + half; clipped = true; }
    if (arm.side > 0 && x1 > ax - half) { x1 = ax - half; clipped = true; }
  }
  if (x1 <= x0) return null;
  return { w: x1 - x0 + 1, x0, x1, clipped };
}

function sideCenterX(S, y) {
  const lm = S.lm;
  const s = mid(lm[LM.lSh], lm[LM.rSh]);
  const h = mid(lm[LM.lHip], lm[LM.rHip]);
  const t = Math.max(-0.6, Math.min(1.4, (y - s.y) / (h.y - s.y || 1)));
  return lerp(s.x, h.x, t);
}

function torsoDepthSide(S, y) {
  const runs = runsAt(S.mask, y);
  const r = runContaining(runs, sideCenterX(S, y), 12);
  if (!r) return null;
  let [x0, x1] = r;
  // An arm hanging in front of (or behind) the torso widens the profile: cut it off at the arm's centre line.
  if (S.arm) {
    const ax = polyXAt(S.arm.chain, y);
    const half = y <= S.arm.chain[1].y ? S.arm.upperHalf : y <= S.arm.chain[2].y ? S.arm.foreHalf : S.arm.foreHalf * 1.1;
    if (ax != null && half && ax > x0 && ax < x1) {
      if (x1 - ax < half * 1.3) x1 = Math.min(x1, ax);
      else if (ax - x0 < half * 1.3) x0 = Math.max(x0, ax);
    }
  }
  return { w: x1 - x0 + 1, x0, x1 };
}

function legLine(lm, side) {
  return side === "l"
    ? [lm[LM.lHip], lm[LM.lKn], lm[LM.lAn]]
    : [lm[LM.rHip], lm[LM.rKn], lm[LM.rAn]];
}

// Width of each leg at a front row, corrected for leg tilt.
function legWidthsFront(F, y) {
  const runs = runsAt(F.mask, y);
  const out = [];
  const xl = polyXAt(legLine(F.lm, "l"), y), xr = polyXAt(legLine(F.lm, "r"), y);
  const rl = xl != null ? runContaining(runs, xl) : null, rr = xr != null ? runContaining(runs, xr) : null;
  // Legs touching (or loose trousers): one run holds both legs, so split it between the leg lines.
  const merged = rl && rr && rl === rr;
  if (merged) F.legsMerged = true;
  for (const side of ["l", "r"]) {
    const pts = legLine(F.lm, side);
    const x = side === "l" ? xl : xr;
    if (x == null) continue;
    let r = side === "l" ? rl : rr;
    if (!r) continue;
    if (merged) {
      const m = (xl + xr) / 2;
      r = x < m ? [r[0], m] : [m, r[1]];
    }
    // tilt: angle of the segment containing y
    const seg = y < pts[1].y ? [pts[0], pts[1]] : [pts[1], pts[2]];
    const cos = Math.abs(seg[1].y - seg[0].y) / (dist(seg[0], seg[1]) || 1);
    out.push({ w: (r[1] - r[0] + 1) * cos, run: r, side });
  }
  return out;
}

function legDepthSide(S, y) {
  const runs = runsAt(S.mask, y);
  const pts = [
    mid(S.lm[LM.lHip], S.lm[LM.rHip]),
    mid(S.lm[LM.lKn], S.lm[LM.rKn]),
    mid(S.lm[LM.lAn], S.lm[LM.rAn]),
  ];
  const x = polyXAt(pts, y);
  if (x == null) return null;
  const r = runContaining(runs, x, 12);
  return r ? { w: r[1] - r[0] + 1, x0: r[0], x1: r[1] } : null;
}

// ---------- main entry ----------

/**
 * @param {object} input
 * @param {{mask:{w,h,data}, landmarks:{x,y,visibility}[]}} input.front
 * @param {{mask:{w,h,data}, landmarks:{x,y,visibility}[]}} input.side
 * @param {number} input.heightCm
 * @param {"male"|"female"|"other"} input.sex
 * @param {"short"|"tall"} input.hair
 * @param {"fitted"|"light"|"loose"} input.clothing
 * @param {number} [input.weightKg]
 */
export function measureBody(input) {
  const { heightCm, sex = "other", hair = "short", clothing = "fitted", weightKg } = input;
  const flags = [];
  const F = prepView(input.front, heightCm, sex, hair);
  const S = prepView(input.side, heightCm, sex, hair);
  F.arms = buildArms(F);
  {
    // the arm nearest the camera in the side view, with widths taken from the front view
    const v = (i) => S.lm[i].visibility ?? 1;
    const near = v(LM.lSh) + v(LM.lEl) + v(LM.lWr) >= v(LM.rSh) + v(LM.rEl) + v(LM.rWr)
      ? [LM.lSh, LM.lEl, LM.lWr] : [LM.rSh, LM.rEl, LM.rWr];
    const chain = armChain(...near.map((i) => S.lm[i]));
    const toS = F.scale / S.scale;
    const ups = F.arms.map((a) => a.upper?.w).filter(Boolean), fos = F.arms.map((a) => a.fore?.w).filter(Boolean);
    if (chain[0].y < chain[1].y && chain[1].y < chain[2].y && ups.length && fos.length)
      S.arm = { chain, upperHalf: (median(ups) * toS) / 2, foreHalf: (median(fos) * toS) / 2 };
  }

  const allow = CALIBRATION.clothingAllowanceCm[clothing] ?? 0.6;
  const kF = F.scale, kS = S.scale;
  const T = F.hipY - F.shY; // torso length in front px
  const lines = []; // for drawing the result overlays
  const sideLines = [];

  // --- quality checks on capture ---
  const scaleRatio = F.staturePx / F.mask.h > 0 ? kF / kS : 1;
  if (Math.abs(scaleRatio - 1) > 0.08)
    flags.push({ level: "warn", code: "scale_mismatch", text: "Front and side photos show the body at different sizes. Keep the phone in the same place and stand on the same spot for both photos." });
  if (hair !== "tall") {
    const hairGap = (F.statureFromMask - F.statureFromEye) / F.statureFromEye;
    if (hairGap > 0.025)
      flags.push({ level: "warn", code: "hair_volume", text: "Your hair seems to add height on top. If your hair is full or styled up, choose \"Full / tall hair\" and scan again for a more accurate scale." });
  }
  const lowVis = [LM.lSh, LM.rSh, LM.lHip, LM.rHip, LM.lKn, LM.rKn, LM.lAn, LM.rAn]
    .filter((i) => (input.front.landmarks[i].visibility ?? 1) < 0.5);
  if (lowVis.length) flags.push({ level: "warn", code: "low_visibility", text: "Some body points were hard to see in the front photo. Use brighter, even light and a plain background." });
  if (clothing === "loose")
    flags.push({ level: "warn", code: "loose_clothing", text: "Loose clothes hide your body shape. Circumferences are estimates. Wear fitted clothes for best results." });

  // front arm abduction check (A-pose)
  for (const arm of F.arms) {
    const ang = Math.atan2(Math.abs(arm.wr.x - arm.sh.x), arm.wr.y - arm.sh.y) * 180 / Math.PI;
    arm.angle = ang;
  }
  if (F.arms.some((a) => a.angle < 12))
    flags.push({ level: "warn", code: "arms_too_close", text: "Arms were close to the body in the front photo. Hold them slightly away from your sides." });

  // --- level search helpers ---
  const girthAt = (yF, key) => {
    const tw = torsoWidthFront(F, yF);
    const td = torsoDepthSide(S, toSideRow(F, S, yF));
    if (!tw || !td) return null;
    const wCm = Math.max(1, tw.w * kF - 2 * allow);
    const dCm = Math.max(1, td.w * kS - 2 * allow);
    return { cm: ellipsePerimeter(wCm, dCm) * CALIBRATION.ellipseToGirth[key], wCm, dCm, tw, td, y: yF };
  };
  const scanBand = (y0, y1, key, pick) => {
    let best = null;
    const step = Math.max(1, (y1 - y0) / 60);
    const samples = [];
    for (let y = y0; y <= y1; y += step) {
      const g = girthAt(y, key);
      if (g) samples.push(g);
    }
    // pick the extreme on a 5-sample median (resists mask noise), then take
    // the raw extreme within that neighbourhood so smoothing does not bias it
    let bi = -1, bv = null;
    for (let i = 0; i < samples.length; i++) {
      const m = median(samples.slice(Math.max(0, i - 2), i + 3).map((s) => s.cm));
      if (bi < 0 || (pick === "max" ? m > bv : m < bv)) { bi = i; bv = m; }
    }
    if (bi < 0) return null;
    const near = samples.slice(Math.max(0, bi - 5), bi + 6);
    best = near.reduce((a, b) => (pick === "max" ? (b.cm > a.cm ? b : a) : (b.cm < a.cm ? b : a)));
    return best;
  };

  const M = {}; // results
  const put = (key, cm, conf, method, extra = {}) => {
    if (cm == null || !isFinite(cm)) return;
    M[key] = { cm: correct(key, cm), conf, method, ...extra };
  };

  // --- neck ---
  const earY = (F.lm[LM.lEar].y + F.lm[LM.rEar].y) / 2;
  const neckRows = [];
  for (let y = earY + (F.shY - earY) * 0.3; y < F.shY - T * 0.03; y++) {
    const r = runContaining(runsAt(F.mask, y), frontCenterX(F, y));
    if (r) neckRows.push({ y, w: r[1] - r[0] + 1 });
  }
  let hpsRow = F.shY - T * 0.08;
  if (neckRows.length) {
    const neckW = Math.min(...neckRows.map((r) => r.w));
    const plateau = neckRows.filter((r) => r.w <= neckW * 1.03);
    const neckRow = (plateau[0].y + plateau[plateau.length - 1].y) / 2; // middle of the narrow part
    for (let y = neckRow; y < F.shY; y++) {
      const rr = runContaining(runsAt(F.mask, y), frontCenterX(F, y));
      if (rr && rr[1] - rr[0] + 1 > neckW * 1.8) { hpsRow = y; break; }
    }
    const baseRow = neckRow + (hpsRow - neckRow) * 0.35; // collar line, just above the shoulder slope
    const r = runContaining(runsAt(F.mask, baseRow), frontCenterX(F, baseRow));
    const d = torsoDepthSide(S, toSideRow(F, S, baseRow));
    if (r && d) {
      const wCm = (r[1] - r[0] + 1) * kF, dCm = d.w * kS;
      put("neck", ellipsePerimeter(wCm, dCm) * CALIBRATION.ellipseToGirth.neck, "low", "front neck width + side neck depth");
      lines.push({ key: "neck", y: baseRow, x0: r[0], x1: r[1] });
    }
  }

  // --- chest / bust ---
  const isF = sex === "female";
  const chest = scanBand(F.shY + T * 0.16, F.shY + T * 0.46, isF ? "bust" : "chest", "max");
  if (chest) {
    put(isF ? "bust" : "chest", chest.cm, chest.tw.clipped ? "low" : "medium",
      "fullest girth between armpit and mid-torso", { row: chest.y });
    if (isF) put("chest", chest.cm, chest.tw.clipped ? "low" : "medium", "same as bust", { row: chest.y });
    lines.push({ key: isF ? "bust" : "chest", y: chest.y, x0: chest.tw.x0, x1: chest.tw.x1 });
    sideLines.push({ key: isF ? "bust" : "chest", y: toSideRow(F, S, chest.y), x0: chest.td.x0, x1: chest.td.x1 });
    if (chest.tw.clipped)
      flags.push({ level: "info", code: "arm_contact", text: "Arms touched the chest in the front photo, so the chest edge was estimated." });
  }

  // --- under bust (female) ---
  if (isF && chest) {
    const ub = scanBand(chest.y + T * 0.06, chest.y + T * 0.22, "underbust", "min");
    if (ub) {
      put("underbust", ub.cm, "low", "smallest girth just below the bust", { row: ub.y });
      lines.push({ key: "underbust", y: ub.y, x0: ub.tw.x0, x1: ub.tw.x1 });
    }
  }

  // --- waist (natural, narrowest) ---
  const waist = scanBand(F.shY + T * 0.5, F.shY + T * 0.86, "waist", "min");
  if (waist) {
    put("waist", waist.cm, "medium", "narrowest girth between chest and hips", { row: waist.y });
    lines.push({ key: "waist", y: waist.y, x0: waist.tw.x0, x1: waist.tw.x1 });
    sideLines.push({ key: "waist", y: toSideRow(F, S, waist.y), x0: waist.td.x0, x1: waist.td.x1 });
  }

  // --- crotch (gap between legs) ---
  const midHipX = (F.lm[LM.lHip].x + F.lm[LM.rHip].x) / 2;
  const kneeY = (F.lm[LM.lKn].y + F.lm[LM.rKn].y) / 2;
  const ankleY = (F.lm[LM.lAn].y + F.lm[LM.rAn].y) / 2;
  let crotchY = null;
  for (let y = F.hipY - T * 0.1; y < kneeY; y++) {
    const xm = lerp(midHipX, (F.lm[LM.lKn].x + F.lm[LM.rKn].x) / 2, (y - F.hipY) / (kneeY - F.hipY || 1));
    if (!isOn(F.mask, xm, y) && !isOn(F.mask, xm, y + 1) && !isOn(F.mask, xm, y + 2) && !isOn(F.mask, xm, y + 3)) {
      crotchY = y; break;
    }
  }
  let crotchEstimated = false;
  if (crotchY == null || crotchY > F.hipY + (kneeY - F.hipY) * 0.6) {
    crotchY = F.floorY - F.staturePx * (sex === "female" ? 0.455 : 0.47);
    crotchEstimated = true;
    flags.push({ level: "warn", code: "no_leg_gap", text: "No gap was found between the legs, so inseam and crotch are estimated. Stand with feet apart and wear trousers or leggings." });
  }

  // --- trouser waist (between natural waist and hip joint) ---
  const waistRow = waist ? waist.y : F.shY + T * 0.68;
  const tWaistRow = waistRow + (F.hipY - waistRow) * 0.4;
  const tw = girthAt(tWaistRow, "trouserWaist");
  if (tw) {
    put("trouserWaist", tw.cm, "medium", "girth where trousers sit, below the natural waist", { row: tWaistRow });
    lines.push({ key: "trouserWaist", y: tWaistRow, x0: tw.tw.x0, x1: tw.tw.x1 });
  }

  // --- hips / seat (fullest) ---
  const hipBandEnd = Math.min(F.hipY + T * 0.3, crotchY - 2);
  const hip = scanBand(F.hipY - T * 0.18, hipBandEnd, "hip", "max");
  if (hip) {
    put("hip", hip.cm, "medium", "fullest girth around the seat", { row: hip.y });
    lines.push({ key: "hip", y: hip.y, x0: hip.tw.x0, x1: hip.tw.x1 });
    sideLines.push({ key: "hip", y: toSideRow(F, S, hip.y), x0: hip.td.x0, x1: hip.td.x1 });
  }

  // --- leg girths ---
  const legGirth = (yF, key) => {
    const ws = legWidthsFront(F, yF);
    const d = legDepthSide(S, toSideRow(F, S, yF));
    if (!ws.length || !d) return null;
    const wPx = median(ws.map((v) => v.w));
    const wCm = Math.max(1, wPx * kF - 2 * allow);
    const dCm = Math.max(1, d.w * kS - 2 * allow);
    if (ws.length === 2 && Math.abs(ws[0].w - ws[1].w) / wPx > 0.15 && !flags.some((f) => f.code === "leg_asym_" + key))
      flags.push({ level: "info", code: "leg_asym_" + key, text: `Left and right ${key} widths differ. Stand evenly on both feet.` });
    return { cm: ellipsePerimeter(wCm, dCm) * CALIBRATION.ellipseToGirth[key], ws, d, y: yF };
  };
  const thighRow = crotchY + 3 / kF;
  const thigh = legGirth(thighRow, "thigh");
  if (thigh) {
    put("thigh", thigh.cm, crotchEstimated ? "low" : "medium", "top of thigh, just below the crotch", { row: thighRow });
    lines.push({ key: "thigh", y: thighRow, x0: thigh.ws[0].run[0], x1: thigh.ws[0].run[1] });
  }
  const knee = legGirth(kneeY, "knee");
  if (knee) {
    put("knee", knee.cm, "medium", "around the knee", { row: kneeY });
    lines.push({ key: "knee", y: kneeY, x0: knee.ws[0].run[0], x1: knee.ws[0].run[1] });
  }
  let calf = null;
  for (let t = 0.12; t <= 0.5; t += 0.02) {
    const g = legGirth(lerp(kneeY, ankleY, t), "calf");
    if (g && (!calf || g.cm > calf.cm)) calf = g;
  }
  if (calf) {
    put("calf", calf.cm, "medium", "fullest part of the calf", { row: calf.y });
    lines.push({ key: "calf", y: calf.y, x0: calf.ws[0].run[0], x1: calf.ws[0].run[1] });
  }
  let ankle = null;
  for (let t = 0.75; t <= 0.95; t += 0.02) {
    const g = legGirth(lerp(kneeY, ankleY, t), "ankle");
    if (g && (!ankle || g.cm < ankle.cm)) ankle = g;
  }
  if (ankle) {
    put("ankle", ankle.cm, "low", "narrowest part just above the ankle bone", { row: ankle.y });
    lines.push({ key: "ankle", y: ankle.y, x0: ankle.ws[0].run[0], x1: ankle.ws[0].run[1] });
  }

  // --- arm girths (front view only) ---
  const armVals = (prop) => F.arms.map((a) => a[prop]).filter((v) => v && !v.merged);
  const limbGirth = (prop, ratioKey) => {
    const vs = armVals(prop);
    if (!vs.length) return null;
    const wCm = Math.max(1, median(vs.map((v) => v.w)) * kF - 2 * allow);
    return ellipsePerimeter(wCm, wCm * CALIBRATION.limbDepthRatio[ratioKey]);
  };
  put("bicep", limbGirth("upper", "bicep"), "low", "upper arm (round sleeve), front view");
  put("forearm", limbGirth("fore", "forearm"), "low", "forearm, front view");
  put("wrist", limbGirth("wrist", "wrist"), "low", "wrist, front view");

  // --- head (cap / gele) ---
  {
    const r = runContaining(runsAt(F.mask, earY), F.lm[LM.nose].x);
    const d = torsoDepthSide(S, toSideRow(F, S, earY));
    const rs = runsAt(S.mask, toSideRow(F, S, earY));
    const sr = rs.length ? rs.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a)) : null;
    if (r && sr) {
      put("head", ellipsePerimeter((r[1] - r[0] + 1) * kF, (sr[1] - sr[0] + 1) * kS) * CALIBRATION.ellipseToGirth.head,
        "low", "around the head at forehead level (includes hair)");
    }
  }

  // --- lengths ---
  const lm = F.lm;
  const lSh = lm[LM.lSh], rSh = lm[LM.rSh];
  const shDist = dist(lSh, rSh);
  // Shoulder width: body outline at shoulder-joint level spans the deltoids; the
  // tailor's shoulder points sit slightly inside that.
  const shRow = F.shY;
  const shRun = runContaining(runsAt(F.mask, shRow), frontCenterX(F, shRow));
  const lmShW = shDist * (1 + 2 * CALIBRATION.acromionExtension);
  let shW = shRun ? (shRun[1] - shRun[0] + 1) * CALIBRATION.shoulderFromOutline : lmShW;
  if (shW < lmShW * 0.95 || shW > lmShW * 1.6) shW = lmShW; // outline unusable (arms touching etc.)
  const cxS = frontCenterX(F, shRow);
  const topAt = (x) => { // top of the shoulder above the joint
    let y = shRow;
    while (y > 0 && isOn(F.mask, x, y - 1)) y--;
    return y + 1 / kF; // about 1 cm below the outline
  };
  const leftIsL = lSh.x < rSh.x;
  const pxA = { x: cxS - shW / 2 }, pxB = { x: cxS + shW / 2 };
  pxA.y = Math.max(topAt(pxA.x), shRow - T * 0.15); pxB.y = Math.max(topAt(pxB.x), shRow - T * 0.15);
  const aL = leftIsL ? pxA : pxB, aR = leftIsL ? pxB : pxA;
  put("shoulder", shW * kF * 1.02, "medium", "shoulder point to shoulder point across the back");
  lines.push({ key: "shoulder", y: (aL.y + aR.y) / 2, x0: Math.min(aL.x, aR.x), x1: Math.max(aL.x, aR.x) });

  const sleeves = [
    dist(aL, lm[LM.lEl]) + dist(lm[LM.lEl], lm[LM.lWr]),
    dist(aR, lm[LM.rEl]) + dist(lm[LM.rEl], lm[LM.rWr]),
  ].map((v) => v * kF + 1.0);
  if (Math.abs(sleeves[0] - sleeves[1]) / ((sleeves[0] + sleeves[1]) / 2) > 0.05)
    flags.push({ level: "info", code: "sleeve_asym", text: "Left and right arm lengths differ by more than 5%. Keep both arms straight and at the same angle." });
  const sleeve = (sleeves[0] + sleeves[1]) / 2;
  put("sleeve", sleeve, "high", "shoulder point over the elbow to the wrist bone");
  put("shortSleeve", sleeve * 0.42, "medium", "shoulder point to mid upper arm (standard short sleeve)");
  put("armSpan", sleeve * 2 + M.shoulder.cm, "medium", "wrist to wrist across the shoulders (agbada width)");
  if (M.chest && M.bicep)
    put("armhole", M.chest.cm * 0.3 + M.bicep.cm * 0.55, "low", "estimated from chest and upper arm");

  const V = (y0, y1, f = 1) => Math.abs(y1 - y0) * kF * f; // vertical length in cm
  const hipRow = hip ? hip.y : F.hipY;
  put("backLength", V(hpsRow, waistRow, 1.02), "medium", "nape of neck to natural waist (back)");
  put("frontLength", V(hpsRow, waistRow, isF ? 1.07 : 1.03), "medium", "high shoulder point over the chest to the waist (front)");
  put("waistToHip", V(waistRow, hipRow, 1.02), "medium", "natural waist down to the fullest hip");
  put("lenToHip", V(hpsRow, hipRow, 1.03), "high", "high shoulder point to the hip line");
  put("lenToThigh", V(hpsRow, lerp(crotchY, kneeY, 0.45), 1.03), "high", "high shoulder point to mid thigh");
  put("lenToKnee", V(hpsRow, kneeY, 1.03), "high", "high shoulder point to the knee");
  put("lenToCalf", V(hpsRow, lerp(kneeY, ankleY, 0.5), 1.03), "high", "high shoulder point to mid calf");
  put("lenToAnkle", V(hpsRow, ankleY, 1.03), "high", "high shoulder point to the ankle");
  put("lenToFloor", V(hpsRow, F.floorY, 1.03), "high", "high shoulder point to the floor");
  put("waistToKnee", V(waistRow, kneeY, 1.01), "high", "natural waist to the knee");
  put("waistToFloor", V(waistRow, F.floorY, 1.01), "high", "natural waist to the floor");
  put("outseam", V(tWaistRow, F.floorY, 1.01), "high", "trouser waist down the side of the leg to the floor");
  put("inseam", V(crotchY, F.floorY), crotchEstimated ? "low" : "high", "crotch to the floor, inside leg");
  put("crotchDepth", V(tWaistRow, crotchY) + 1.0, crotchEstimated ? "low" : "medium", "trouser waist to the crotch (rise)");
  put("kneeToAnkle", V(kneeY, ankleY), "high", "knee to the ankle");

  if (isF && chest) {
    const span = M.bust.cm * 0.205;
    put("bustSpan", span, "low", "nipple to nipple, estimated from the bust");
    const dv = Math.abs(chest.y - hpsRow) * kF;
    const neckHalf = M.neck ? M.neck.cm / Math.PI / 2 : 6;
    put("bustPoint", Math.hypot(dv, span / 2 - neckHalf * 0.5) * 1.05, "low", "high shoulder point to the bust point");
    if (M.underbust) put("shoulderToUnderbust", V(hpsRow, M.underbust.row, 1.06), "low", "high shoulder point to under the bust");
  }

  put("height", heightCm, "high", "your stated height (used as scale)");

  // --- plausibility checks ---
  const c = M.chest?.cm, w = M.waist?.cm, h = M.hip?.cm, n = M.neck?.cm;
  if (w && h && (w / h < 0.6 || w / h > 1.2))
    flags.push({ level: "warn", code: "ratio_waist_hip", text: "The waist-to-hip ratio looks unusual. Check that you stood straight with arms away from the hips." });
  if (c && w && (c / w < 0.75 || c / w > 1.7))
    flags.push({ level: "warn", code: "ratio_chest_waist", text: "The chest-to-waist ratio looks unusual. A rescan is recommended." });
  if (n && c && (n / c < 0.28 || n / c > 0.5)) {
    if (M.neck) M.neck.conf = "low";
    flags.push({ level: "info", code: "ratio_neck", text: "The neck looks out of proportion with the chest. Check the collar size against a shirt that fits." });
  }
  if (weightKg && w) {
    const bmi = weightKg / ((heightCm / 100) ** 2);
    // rough population relation between BMI and waist (cm); wide tolerance
    const expected = (sex === "female" ? 2.3 : 2.6) * bmi + (sex === "female" ? 21 : 22);
    if (Math.abs(w - expected) / expected > 0.2)
      flags.push({ level: "info", code: "bmi_waist", text: "The waist is far from what height and weight suggest. Check that clothes are fitted, then confirm with a rescan." });
  }

  // downgrade girths if loose clothing
  if (clothing === "loose")
    for (const k of ["chest", "bust", "underbust", "waist", "trouserWaist", "hip", "thigh", "knee", "calf", "bicep", "forearm"])
      if (M[k]) M[k].conf = "low";
  if (flags.some((f) => f.code === "scale_mismatch"))
    for (const k of Object.keys(M)) if (M[k].conf === "high") M[k].conf = "medium";

  for (const k of Object.keys(M)) M[k].errCm = { high: 1, medium: 2, low: 3.5 }[M[k].conf];

  return applyVerdict({
    measurements: M,
    flags,
    debug: {
      front: { lines, topY: F.topY, floorY: F.floorY, hpsRow, crotchY, scale: kF },
      side: { lines: sideLines, topY: S.topY, floorY: S.floorY, scale: kS },
      scaleRatio,
    },
    engine: CALIBRATION.version,
  });
}

const DOWN = { high: "medium", medium: "low", low: "low" };

// Overall scan verdict from the warnings; a poor scan marks every value Verify.
export function applyVerdict(res) {
  const warns = res.flags.filter((f) => f.level === "warn").length;
  res.quality = warns === 0 ? "good" : warns <= 1 ? "fair" : "poor";
  for (const [k, m] of Object.entries(res.measurements)) {
    m.errCm = Math.max(m.errCm ?? 0, { high: 1, medium: 2, low: 3.5 }[m.conf]);
    if (res.quality === "poor" && k !== "height") { m.conf = "low"; m.errCm = Math.max(m.errCm, 5); }
  }
  return res;
}

// Combine several front/side frame pairs of the same pose: median value per
// measurement, and use the spread between frames as a repeatability check.
export function fuseResults(results) {
  if (results.length === 1) return results[0];
  const base = results[0];
  const M = {};
  const unstable = [];
  for (const [k, m0] of Object.entries(base.measurements)) {
    const vals = results.map((r) => r.measurements[k]?.cm).filter((v) => v != null).sort((a, b) => a - b);
    const med = median(vals);
    const spread = vals[vals.length - 1] - vals[0];
    const m = { ...m0, cm: med, spread, frames: vals.length };
    const limit = { high: 1.5, medium: 3, low: 5 }[m0.conf];
    if (k !== "height" && spread > limit) { m.conf = DOWN[m0.conf]; unstable.push(k); }
    m.errCm = Math.max({ high: 1, medium: 2, low: 3.5 }[m.conf], spread / 2);
    M[k] = m;
  }
  const flags = [...base.flags];
  for (const r of results.slice(1)) for (const f of r.flags) if (!flags.some((g) => g.code === f.code)) flags.push(f);
  if (unstable.length)
    flags.push({ level: unstable.length > 4 ? "warn" : "info", code: "frame_spread", text: `Some values changed between frames (${unstable.slice(0, 5).join(", ")}${unstable.length > 5 ? "…" : ""}). Hold still during the countdown, and breathe out normally.` });
  return applyVerdict({ ...base, measurements: M, flags, frames: results.length });
}
