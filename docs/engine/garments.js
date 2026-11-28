// Garment templates: which measurements each garment needs, what tailors
// call them, and how much ease (extra room) each fit level adds.
//
// ease: [fitted, loose] in cm added to the body girth. The fit slider moves
// linearly between the two. Lengths get no ease.

export const MEASURES = {
  height: { label: "Height", group: "General" },
  neck: { label: "Neck", alias: "Collar", group: "Upper body" },
  shoulder: { label: "Shoulder width", alias: "Shoulder", group: "Upper body" },
  chest: { label: "Chest", group: "Upper body" },
  bust: { label: "Bust", group: "Upper body" },
  underbust: { label: "Under bust", group: "Upper body" },
  bustSpan: { label: "Bust span", alias: "Nipple to nipple", group: "Upper body" },
  bustPoint: { label: "Shoulder to bust point", alias: "Bust point", group: "Upper body" },
  shoulderToUnderbust: { label: "Shoulder to under bust", group: "Upper body" },
  waist: { label: "Waist (natural)", alias: "Waist", group: "Upper body" },
  armhole: { label: "Armhole", alias: "Round armhole", group: "Arms" },
  bicep: { label: "Upper arm", alias: "Round sleeve", group: "Arms" },
  forearm: { label: "Forearm", group: "Arms" },
  wrist: { label: "Wrist", alias: "Cuff", group: "Arms" },
  sleeve: { label: "Long sleeve length", alias: "Sleeve", group: "Arms" },
  shortSleeve: { label: "Short sleeve length", alias: "Short sleeve", group: "Arms" },
  armSpan: { label: "Wrist to wrist across shoulders", alias: "Agbada sleeve / span", group: "Arms" },
  frontLength: { label: "Shoulder to waist (front)", alias: "Half length", group: "Lengths" },
  backLength: { label: "Nape to waist (back)", alias: "Back length", group: "Lengths" },
  waistToHip: { label: "Waist to hip", group: "Lengths" },
  lenToHip: { label: "Shoulder to hip", alias: "Top length (short)", group: "Lengths" },
  lenToThigh: { label: "Shoulder to mid thigh", alias: "Top length", group: "Lengths" },
  lenToKnee: { label: "Shoulder to knee", alias: "Kaftan / dress length (knee)", group: "Lengths" },
  lenToCalf: { label: "Shoulder to mid calf", alias: "Midi length", group: "Lengths" },
  lenToAnkle: { label: "Shoulder to ankle", alias: "Full length", group: "Lengths" },
  lenToFloor: { label: "Shoulder to floor", alias: "Floor length", group: "Lengths" },
  trouserWaist: { label: "Trouser waist", alias: "Waist (trouser)", group: "Lower body" },
  hip: { label: "Hip / seat", alias: "Hip", group: "Lower body" },
  thigh: { label: "Thigh", alias: "Lap / Thigh", group: "Lower body" },
  knee: { label: "Knee", alias: "Round knee", group: "Lower body" },
  calf: { label: "Calf", group: "Lower body" },
  ankle: { label: "Ankle", alias: "Round ankle / Bottom", group: "Lower body" },
  crotchDepth: { label: "Crotch depth (rise)", alias: "Crotch / Flap", group: "Lower body" },
  inseam: { label: "Inseam (to floor)", alias: "Inside leg", group: "Lower body" },
  outseam: { label: "Trouser length (to floor)", alias: "Trouser length", group: "Lower body" },
  waistToKnee: { label: "Waist to knee", alias: "Skirt length (knee)", group: "Lower body" },
  waistToFloor: { label: "Waist to floor", alias: "Iro / wrapper length", group: "Lower body" },
  kneeToAnkle: { label: "Knee to ankle", group: "Lower body" },
  head: { label: "Head", alias: "Cap (fila) / gele size", group: "General" },
};

// Typical ease ranges in cm [fitted, loose].
const E = {
  neck: [1.5, 3],
  chest: [6, 26], bust: [6, 24], underbust: [3, 12],
  waist: [3, 24], trouserWaist: [1, 6],
  hip: [4, 22], thigh: [4, 16], knee: [6, 22], calf: [4, 16], ankle: [6, 24],
  bicep: [4, 14], forearm: [3, 12], wrist: [3, 8], armhole: [2, 10], head: [1, 2],
};

const T = (id, name, category, keys, opts = {}) => ({ id, name, category, keys, ease: { ...E, ...(opts.ease || {}) }, note: opts.note || "", forSex: opts.forSex || "any", defaultFit: opts.defaultFit ?? 0.35 });

export const GARMENTS = [
  T("shirt", "Shirt", "Western", ["neck", "shoulder", "chest", "waist", "hip", "sleeve", "shortSleeve", "bicep", "wrist", "armhole", "lenToHip", "backLength"], { defaultFit: 0.3 }),
  T("trousers", "Trousers", "Western", ["trouserWaist", "hip", "thigh", "knee", "ankle", "crotchDepth", "inseam", "outseam"], { defaultFit: 0.3 }),
  T("suit", "Suit (jacket + trousers)", "Western", ["neck", "shoulder", "chest", "waist", "hip", "sleeve", "bicep", "wrist", "armhole", "backLength", "lenToHip", "trouserWaist", "thigh", "knee", "ankle", "crotchDepth", "inseam", "outseam"], { defaultFit: 0.25, ease: { chest: [8, 18], waist: [6, 16] } }),
  T("kaftan", "Kaftan / Senator", "African", ["neck", "shoulder", "chest", "waist", "hip", "sleeve", "bicep", "wrist", "lenToKnee", "lenToThigh", "trouserWaist", "thigh", "knee", "ankle", "outseam", "crotchDepth"], { defaultFit: 0.4 }),
  T("agbada", "Agbada (3-piece)", "African", ["armSpan", "lenToAnkle", "shoulder", "neck", "chest", "sleeve", "bicep", "lenToThigh", "trouserWaist", "hip", "thigh", "knee", "ankle", "outseam", "crotchDepth", "head"], { defaultFit: 0.75, note: "The outer agbada is cut wide. Its width comes from the wrist-to-wrist span and its length from shoulder to ankle." }),
  T("buba_sokoto", "Buba & Sokoto", "African", ["neck", "shoulder", "chest", "hip", "sleeve", "bicep", "lenToThigh", "trouserWaist", "thigh", "knee", "ankle", "outseam", "crotchDepth", "head"], { defaultFit: 0.55 }),
  T("iro_buba", "Iro & Buba", "African", ["shoulder", "bust", "underbust", "waist", "hip", "sleeve", "shortSleeve", "bicep", "lenToHip", "waistToFloor", "head"], { defaultFit: 0.55, forSex: "female" }),
  T("boubou", "Boubou / Abaya", "African & Middle East", ["shoulder", "chest", "hip", "sleeve", "bicep", "lenToAnkle", "lenToFloor", "head"], { defaultFit: 0.85 }),
  T("gown", "Fitted gown / dress", "Women", ["bust", "underbust", "waist", "hip", "shoulder", "bustPoint", "bustSpan", "shoulderToUnderbust", "frontLength", "backLength", "waistToHip", "lenToKnee", "lenToCalf", "lenToAnkle", "sleeve", "shortSleeve", "bicep", "armhole"], { defaultFit: 0.15, forSex: "female", ease: { bust: [4, 14], waist: [2, 12], hip: [3, 14] } }),
  T("blouse", "Blouse / top", "Women", ["bust", "underbust", "waist", "shoulder", "bustPoint", "bustSpan", "frontLength", "backLength", "sleeve", "shortSleeve", "bicep", "armhole", "lenToHip"], { defaultFit: 0.3, forSex: "female" }),
  T("skirt", "Skirt", "Women", ["waist", "hip", "waistToHip", "waistToKnee", "waistToFloor"], { defaultFit: 0.2, forSex: "female" }),
  T("all", "Full body (every measurement)", "Everything", Object.keys(MEASURES), { defaultFit: 0.3 }),
];

export const GIRTH_KEYS = new Set(Object.keys(E));

export function fitLabel(t) {
  if (t < 0.15) return "Fitted";
  if (t < 0.4) return "Regular";
  if (t < 0.7) return "Relaxed";
  return "Loose / flowing";
}

// Garment (finished) value for a body measurement at fit level t in [0,1].
export function garmentValue(garment, key, bodyCm, t) {
  const e = garment.ease[key];
  if (!e || !GIRTH_KEYS.has(key)) return bodyCm;
  return bodyCm + e[0] + (e[1] - e[0]) * t;
}

export function toInches(cm) { return cm / 2.54; }
export function fmtIn(cm) {
  const q = Math.round(toInches(cm) * 4) / 4; // nearest 1/4 inch
  const whole = Math.floor(q), frac = q - whole;
  const f = { 0: "", 0.25: "¼", 0.5: "½", 0.75: "¾" }[frac] ?? "";
  return `${whole}${f}"`;
}
export function fmtCm(cm) { return `${(Math.round(cm * 2) / 2).toFixed(1)} cm`; }
