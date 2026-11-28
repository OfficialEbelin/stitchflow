// Live scan guidance: turns pose landmarks (normalized 0..1) into one clear
// instruction at a time, like a face-unlock setup screen.

const deg = (r) => (r * 180) / Math.PI;
export const TILT_MAX = 14; // degrees from upright that still give good measurements

export function armAngle(sh, wr) {
  return deg(Math.atan2(Math.abs(wr.x - sh.x), Math.max(1e-6, wr.y - sh.y)));
}

/**
 * @param {"front"|"side"} step
 * @param {Array} lm normalized landmarks (or null)
 * @param {{beta:number,gamma:number}|null} tilt device orientation, if known
 * @param {number} aspect video width / height
 * @returns {{ok:boolean, code:string, text:string}}
 */
export function checkPose(step, lm, tilt, aspect = 9 / 16) {
  if (tilt && tilt.beta != null) {
    const pitch = tilt.beta - 90;
    if (Math.abs(pitch) > TILT_MAX) return no("tilt", pitch < 0 ? "The phone is leaning back. Stand it more upright." : "The phone is tipping forward. Stand it more upright.");
    if (Math.abs(tilt.gamma) > TILT_MAX) return no("roll", "Straighten the phone so it isn't leaning to one side.");
  }
  if (!lm) return no("none", "Step into the frame so your whole body is visible.");
  const v = (i) => lm[i].visibility ?? 1;
  const nose = lm[0], lSh = lm[11], rSh = lm[12], lHip = lm[23], rHip = lm[24];
  const lAn = lm[27], rAn = lm[28], lHe = lm[29], rHe = lm[30], lWr = lm[15], rWr = lm[16];

  // Leave a safety margin above the head and below the feet: the engine needs
  // the floor and the top of the head inside every frame to set the scale.
  const headTop = nose.y - 0.09;
  const feet = Math.max(lHe.y, rHe.y, lAn.y + 0.02, rAn.y + 0.02);
  const size = feet - headTop;
  // in the side view the far ankle is hidden behind the near one, so one visible ankle is enough
  const lowVisFeet = (step === "side" ? Math.max(v(27), v(28)) : Math.min(v(27), v(28))) < 0.4;
  if (feet > 0.95 || lowVisFeet) {
    if (headTop > 0.14 && !lowVisFeet) return no("feet_cut", "Your feet are near the bottom edge. Lower the phone a little, to about waist height.");
    return no("feet_cut", "Step back so your feet are fully in view, with some floor below them.");
  }
  if (headTop < 0.03) {
    if (feet < 0.82) return no("head_cut", "Your head is near the top edge. Raise the phone a little.");
    return no("head_cut", "Step back. Your head is too close to the top edge.");
  }
  if (size < 0.55) return no("far", "Come a little closer to the phone.");
  if (size > 0.93) return no("close", "Step back a little.");
  const cx = (lHip.x + rHip.x) / 2;
  if (cx < 0.3) return no("left", "Move a little to your left.");
  if (cx > 0.7) return no("right", "Move a little to your right.");

  // Pixel-space ratios (x is scaled by aspect ratio so it matches y units).
  const shW = Math.abs(lSh.x - rSh.x) * aspect;
  const torso = Math.abs((lHip.y + rHip.y) / 2 - (lSh.y + rSh.y) / 2);
  const ratio = shW / (torso || 1);

  if (step === "front") {
    if (ratio < 0.55) return no("face", "Face the camera straight on.");
    const aL = armAngle(lSh, lWr), aR = armAngle(rSh, rWr);
    if (Math.min(aL, aR) < 15) return no("arms_low", "Lift your arms a little away from your body, like the letter A.");
    if (Math.max(aL, aR) > 55) return no("arms_high", "Lower your arms a little. Keep them about a hand's width from your hips.");
    const hipW = Math.abs(lHip.x - rHip.x);
    const ankleGap = Math.abs(lAn.x - rAn.x);
    if (ankleGap < hipW * 0.75) return no("feet", "Place your feet apart, about shoulder width.");
  } else {
    if (ratio > 0.3) return no("turn", "Turn to your left so your side faces the camera.");
    const aL = armAngle(lSh, lWr), aR = armAngle(rSh, rWr);
    if (Math.max(aL, aR) > 25) return no("arms_side", "Let your arms hang straight down by your sides.");
  }
  return { ok: true, code: "ok", text: "Perfect. Hold still." };
}

function no(code, text) { return { ok: false, code, text }; }

// Tracks how much the body moves; stable when key points barely move for `ms`.
export class Stillness {
  constructor(ms = 1200, thresh = 0.006) { this.ms = ms; this.thresh = thresh; this.prev = null; this.since = null; }
  update(lm, now) {
    if (!lm) { this.prev = null; this.since = null; return 0; }
    const pts = [0, 11, 12, 23, 24, 27, 28, 15, 16].map((i) => lm[i]);
    if (this.prev) {
      let d = 0;
      for (let i = 0; i < pts.length; i++) d += Math.hypot(pts[i].x - this.prev[i].x, pts[i].y - this.prev[i].y);
      d /= pts.length;
      if (d > this.thresh) this.since = now;
    } else this.since = now;
    this.prev = pts.map((p) => ({ x: p.x, y: p.y }));
    return Math.min(1, (now - this.since) / this.ms);
  }
  reset() { this.prev = null; this.since = null; }
}
