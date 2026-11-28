// Thin wrapper around MediaPipe Pose Landmarker (runs fully on the phone).
// One instance for still photos (with body segmentation), one for live video.

import { thresholdMask } from "./measure.js";

const base = new URL("../", import.meta.url);
const fileset = {
  wasmLoaderPath: new URL("vendor/wasm/vision_wasm_internal.js", base).href,
  wasmBinaryPath: new URL("vendor/wasm/vision_wasm_internal.wasm", base).href,
};
const MODEL = new URL("models/pose_landmarker_full.bin.wasm", base).href;

let mp = null, still = null, live = null, modelBuf = null;

async function lib() {
  if (!mp) mp = await import(new URL("vendor/vision_bundle.js", base).href);
  return mp;
}

async function model() {
  if (!modelBuf) {
    const r = await fetch(MODEL);
    if (!r.ok) throw new Error("Could not load the body model (" + r.status + ")");
    modelBuf = new Uint8Array(await r.arrayBuffer());
  }
  return modelBuf;
}

async function create(runningMode, masks) {
  const { PoseLandmarker } = await lib();
  const buf = await model();
  for (const delegate of ["GPU", "CPU"]) {
    try {
      return await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: buf, delegate },
        runningMode,
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: masks,
      });
    } catch (e) {
      if (delegate === "CPU") throw e;
    }
  }
}

export async function warmUp() {
  if (!still) still = await create("IMAGE", true);
  return true;
}

// Analyse a still photo (canvas). Returns {mask, landmarks} in pixel coords, or null.
export async function analyzeStill(canvas) {
  await warmUp();
  const res = still.detect(canvas);
  if (!res.landmarks?.length || !res.segmentationMasks?.length) {
    res.segmentationMasks?.forEach((m) => m.close());
    return null;
  }
  const m = res.segmentationMasks[0];
  const w = m.width, h = m.height;
  const mask = thresholdMask(m.getAsFloat32Array(), w, h, 0.5);
  m.close();
  const landmarks = res.landmarks[0].map((p) => ({ x: p.x * w, y: p.y * h, z: p.z, visibility: p.visibility ?? 1 }));
  return { mask, landmarks, normalized: res.landmarks[0] };
}

// Live video tracking (no masks, fast). Returns normalized landmarks or null.
export async function trackFrame(video, ts) {
  if (!live) live = await create("VIDEO", false);
  const res = live.detectForVideo(video, ts);
  return res.landmarks?.[0] || null;
}
