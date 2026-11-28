// Synthetic mannequin test: renders front and side silhouettes of a body with
// known cross-sections and checks that the engine recovers them.
import { measureBody, ellipsePerimeter } from "../public/engine/measure.js";
import { CALIBRATION } from "../public/engine/calibration.js";

const W = 720, H = 1280;

function makeBody({ stature = 175, pxPerCm = 6.5, hairCm = 0, sex = "male", sideScale = 1 } = {}) {
  // profile: [zCm, frontWidthCm, sideDepthCm] for the torso/head column
  const torso = [
    [stature + hairCm, 0.1, 0.1],
    [stature - 2, 13, 16],
    [stature - 9, 15.5, 19.5],
    [stature - 15, 13, 17],
    [stature - 18, 11.5, 12],
    [stature - 25, 11.5, 12.5],
    [stature - 29, 26, 18],
    [stature - 31, 34, 22], // shoulder line (torso only)
    [128, 33, 24], // chest
    [106, 29, 21], // waist
    [92, 35, 25], // hip
    [84, 33, 23],
    [82, 0, 0], // crotch
  ];
  const legs = [ // [z, widthCm (each leg), depthCm]
    [84, 17.5, 23],
    [78, 17, 17],
    [50, 11, 11.5],
    [35, 11.5, 12],
    [12, 7, 7.5],
    [8, 7.5, 8],
    [0, 9, 24],
  ];
  const interp = (prof, z) => {
    for (let i = 0; i < prof.length - 1; i++) {
      const [z0, w0, d0] = prof[i], [z1, w1, d1] = prof[i + 1];
      if (z <= z0 && z >= z1) {
        const t = (z0 - z) / (z0 - z1 || 1);
        return [w0 + (w1 - w0) * t, d0 + (d1 - d0) * t];
      }
    }
    return null;
  };
  const floor = 1220;
  const cx = W / 2;
  const k = pxPerCm;
  const Y = (z) => floor - z * k;
  const legHalfSep = 9.0; // leg centre offset from body centre (cm)

  // joints (cm, x relative to centre, z from floor)
  const sh = 144, armAng = (32 * Math.PI) / 180;
  const shX = 18, upper = 30, fore = 27;
  const el = (s) => ({ x: s * (shX + Math.sin(armAng) * upper), z: sh - Math.cos(armAng) * upper });
  const wr = (s) => ({ x: s * (shX + Math.sin(armAng) * (upper + fore)), z: sh - Math.cos(armAng) * (upper + fore) });

  function front() {
    const data = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const z = (floor - y) / k;
      const t = interp(torso, z);
      if (t && t[0] > 0) {
        const half = (t[0] / 2) * k;
        for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) data[y * W + x] = 1;
      }
      const l = interp(legs, z);
      if (l && z <= 84) {
        for (const s of [-1, 1]) {
          const c = cx + s * legHalfSep * k, half = (l[0] / 2) * k;
          for (let x = Math.round(c - half); x <= Math.round(c + half); x++) data[y * W + x] = 1;
        }
      }
    }
    // arms as capsules
    const capsule = (a, b, r) => {
      const ax = cx + a.x * k, ay = Y(a.z), bx = cx + b.x * k, by = Y(b.z);
      const rr = r * k;
      for (let y = Math.floor(Math.min(ay, by) - rr); y <= Math.ceil(Math.max(ay, by) + rr); y++)
        for (let x = Math.floor(Math.min(ax, bx) - rr); x <= Math.ceil(Math.max(ax, bx) + rr); x++) {
          const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
          let t = ((x - ax) * vx + (y - ay) * vy) / L2; t = Math.max(0, Math.min(1, t));
          const dx = x - (ax + vx * t), dy = y - (ay + vy * t);
          if (dx * dx + dy * dy <= rr * rr && x >= 0 && x < W && y >= 0 && y < H) data[y * W + x] = 1;
        }
    };
    for (const s of [-1, 1]) {
      capsule({ x: s * shX, z: sh }, el(s), 5);
      capsule(el(s), wr(s), 4);
      capsule(wr(s), { x: wr(s).x + s * 2, z: wr(s).z - 15 }, 3); // hand
    }
    const P = (x, z) => ({ x: cx + x * k, y: Y(z), visibility: 0.99 });
    const lm = Array.from({ length: 33 }, () => P(0, 100));
    lm[0] = P(0, stature - 12); lm[2] = P(-3, stature - 11.7); lm[5] = P(3, stature - 11.7);
    lm[7] = P(-7, stature - 12); lm[8] = P(7, stature - 12);
    lm[11] = P(-shX, sh); lm[12] = P(shX, sh);
    const e1 = el(-1), e2 = el(1), w1 = wr(-1), w2 = wr(1);
    lm[13] = P(e1.x, e1.z); lm[14] = P(e2.x, e2.z); lm[15] = P(w1.x, w1.z); lm[16] = P(w2.x, w2.z);
    lm[23] = P(-9, 90); lm[24] = P(9, 90); lm[25] = P(-9.5, 50); lm[26] = P(9.5, 50);
    lm[27] = P(-9.5, 8); lm[28] = P(9.5, 8); lm[29] = P(-9.5, 2); lm[30] = P(9.5, 2);
    // the synthetic eye height is set to match the calibration ratio
    const eyeZ = stature * CALIBRATION.eyeHeightRatio[sex];
    lm[2].y = Y(eyeZ); lm[5].y = Y(eyeZ);
    return { mask: { w: W, h: H, data }, landmarks: lm };
  }

  function side() {
    const kk = k * sideScale;
    const data = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const z = (floor - y) / kk;
      const t = interp(torso, z);
      const l = interp(legs, z);
      let d = 0;
      if (t && t[1] > 0) d = t[1];
      if (l && z <= 84) d = Math.max(d, l[1]);
      if (d > 0) {
        const half = (d / 2) * kk;
        for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) data[y * W + x] = 1;
      }
    }
    const YY = (z) => floor - z * kk;
    const P = (x, z) => ({ x: cx + x * kk, y: YY(z), visibility: 0.99 });
    const lm = Array.from({ length: 33 }, () => P(0, 100));
    lm[0] = P(8, stature - 12); lm[2] = P(6, stature - 11.7); lm[5] = P(6, stature - 11.7);
    lm[7] = P(0, stature - 12); lm[8] = P(0, stature - 12);
    lm[11] = P(0, sh); lm[12] = P(0, sh); lm[13] = P(0, 115); lm[14] = P(0, 115);
    lm[15] = P(0, 90); lm[16] = P(0, 90);
    lm[23] = P(0, 90); lm[24] = P(0, 90); lm[25] = P(0, 50); lm[26] = P(0, 50);
    lm[27] = P(0, 8); lm[28] = P(0, 8);
    return { mask: { w: W, h: H, data }, landmarks: lm };
  }

  return { front: front(), side: side(), expected: { stature, armUpper: upper, armFore: fore } };
}

const allow = CALIBRATION.clothingAllowanceCm.fitted;
const exp = (key, w, d) => ellipsePerimeter(w - 2 * allow, d - 2 * allow) * CALIBRATION.ellipseToGirth[key];
const expected = {
  chest: exp("chest", 33, 24),
  waist: exp("waist", 29, 21),
  hip: exp("hip", 35, 25),
  knee: exp("knee", 11, 11.5),
  calf: exp("calf", 11.5, 12),
  inseam: 82,
  outseam: null,
  sleeve: 30 + 27 + 1.0, // + extension handled below
};

let fail = 0;
function check(name, got, want, tolCm) {
  const ok = got != null && Math.abs(got - want) <= tolCm;
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(28)} got ${got?.toFixed(2)}  want ${want.toFixed(2)}  (±${tolCm})`);
}

for (const sc of [
  { label: "baseline 175cm" },
  { label: "side photo 2% further away", sideScale: 0.98 },
  { label: "tall hair (+6cm) with eye scale", hairCm: 6, hair: "tall" },
]) {
  console.log(`\n== ${sc.label} ==`);
  const body = makeBody(sc);
  const res = measureBody({ front: body.front, side: body.side, heightCm: 175, sex: "male", hair: sc.hair || "short", clothing: "fitted" });
  const m = res.measurements;
  check("chest", m.chest?.cm, expected.chest, 1.0);
  check("waist", m.waist?.cm, expected.waist, 1.0);
  check("hip", m.hip?.cm, expected.hip, 1.2);
  check("knee", m.knee?.cm, expected.knee, 1.0);
  check("calf", m.calf?.cm, expected.calf, 1.0);
  check("inseam (crotch to floor)", m.inseam?.cm, expected.inseam, 1.0);
  check("waistToFloor", m.waistToFloor?.cm, 106 * 1.01, 1.5);
  console.log("  flags:", res.flags.map((f) => f.code).join(", ") || "none");
  console.log("  sleeve", m.sleeve?.cm.toFixed(1), " shoulder", m.shoulder?.cm.toFixed(1), " neck", m.neck?.cm.toFixed(1), " bicep", m.bicep?.cm.toFixed(1), " thigh", m.thigh?.cm.toFixed(1), " ankle", m.ankle?.cm.toFixed(1));
}

console.log(fail ? `\n${fail} check(s) failed` : "\nAll checks passed");
process.exit(fail ? 1 : 0);
