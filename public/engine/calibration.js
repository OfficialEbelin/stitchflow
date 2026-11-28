// Calibration constants for the Stitchflow measurement engine.
//
// These are STARTING values derived from published anthropometric ratios
// (body breadth/depth vs. tape circumference). They are meant to be re-fitted
// from real paired data (phone scan vs. professional tape), which is the
// "learning loop" in the roadmap. Every number the engine outputs passes
// through `correction` so a fitted linear model can be dropped in here
// without touching the geometry code.

export const CALIBRATION = {
  version: "0.1.0-initial",

  // Ratio between the true tape girth and the perimeter of an ellipse with the
  // same breadth (front width) and depth (side width). Torso cross-sections are
  // flatter at the back and boxier than an ellipse, so the ratio is > 1.
  ellipseToGirth: {
    neck: 1.02,
    chest: 1.09,
    bust: 1.08,
    underbust: 1.07,
    waist: 1.06,
    trouserWaist: 1.06,
    hip: 1.07,
    thigh: 1.03,
    knee: 1.03,
    calf: 1.02,
    ankle: 1.04,
    head: 1.01,
  },

  // Limb girths seen from the front only: depth is estimated as a fraction of width.
  limbDepthRatio: {
    bicep: 0.95,
    forearm: 0.85,
    wrist: 0.7,
  },

  // Fabric thickness + air gap per side (cm) removed from silhouettes.
  clothingAllowanceCm: {
    fitted: 0.25,
    light: 0.6,
    loose: 1.6,
  },

  // Standing eye height as a fraction of stature (hair-independent scale).
  eyeHeightRatio: { male: 0.9335, female: 0.932, other: 0.933 },

  // MediaPipe shoulder landmarks sit at the joint centre; the tailor's shoulder
  // point (acromion) is further out. Fraction of landmark shoulder distance.
  acromionExtension: 0.075,

  // Tailor's shoulder width as a fraction of the body outline width at
  // shoulder-joint level (which includes the deltoid muscles).
  shoulderFromOutline: 0.92,

  // Per-measurement linear correction: value = slope * raw + offsetCm.
  // Identity until fitted on real tape data.
  correction: {},
};

export function correct(key, cm) {
  const c = CALIBRATION.correction[key];
  return c ? c.slope * cm + c.offsetCm : cm;
}
