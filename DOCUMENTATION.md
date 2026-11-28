# Stitchflow: Technical Documentation

**Living document.** It is updated every time the engine, the app or the way we work changes.
Last updated: **28 November 2026** · Engine version: **0.1.0-initial** · Status: **working prototype, calibration pending**

Stitchflow is the working name; it may change before launch, because "Stitchflow" is already used by another software company.

---

## 1. What this is

Stitchflow is a **body measurement engine for tailoring**. A customer anywhere in the world uses only a phone, with no tape measure and no shop visit, to get a full set of tailoring measurements, which they then send to any tailor.

**The problem it solves:** a customer abroad who wants clothes from a tailor in another country, for example Nigeria, today has to fly over, find a local tailor to measure them, or measure themselves (often wrongly). Bad measurements cause bad fit, remakes and wasted shipping.

**What the user does:**
1. Enters height (and optionally weight), body type, hair type and clothing type.
2. Picks the garment to be made (shirt, suit, kaftan, agbada, gown and so on).
3. Props the phone up. A guided scan, like Face ID setup, positions them by voice and captures a **front** view (A-pose) and a **side** view automatically.
4. Gets every measurement for that garment, each with a **confidence mark**. Sets the **fit** (tighter or looser) with a slider. Downloads a **PDF for the tailor** or copies the measurements as text for WhatsApp.

**Live app:** https://officialebelin.github.io/stitchflow/
**Code:** https://github.com/OfficialEbelin/stitchflow

---

## 2. Current status (be honest with this section)

| Area | Status |
|---|---|
| Guided live scan (voice, auto-capture, tilt and framing checks) | ✅ Working on iPhone (tested by the founder, 28 Nov 2026) |
| Photo-upload mode | ✅ Working |
| Body detection AI on the phone | ✅ Working |
| Measurement engine (38 measurements) | ✅ Produces results; **accuracy not yet validated against tape** |
| Garment templates + fit slider + PDF + WhatsApp text | ✅ Working |
| Calibration from real tape data | ⏳ **Next step.** Waiting for paired tape measurements |
| A4-sheet scale calibration, 360° turn capture, 3D body model | 🔜 Planned (see Roadmap) |
| Virtual try-on | 🔜 Planned |

**Known accuracy issues from the first real scans (28 Nov 2026):**
- Thin parts (upper arm, wrist) read **too small**. The AI body outline is generated at low resolution and loses edge pixels on narrow body parts. Calibration with tape data will correct this.
- Sleeve length reads **short** by roughly 1–3 in (to be confirmed with tape).
- Knee and ankle measure the **trouser width** when trousers are loose. Users must wear fitted clothes.
- Neck is unreliable when the head is tilted down.

---

## 3. How it works (pipeline)

```
Camera / photos
   │
   ▼
[1] Guided capture ── engine/guide.js
   │   live pose tracking at video rate; checks tilt, framing (head and feet margins),
   │   distance, centring, pose (front A-pose / side profile), stillness;
   │   3-2-1 countdown; captures 4 frames per pose
   ▼
[2] Body detection (AI) ── engine/vision.js
   │   MediaPipe Pose Landmarker (full) on each frame →
   │   33 body landmarks + a body segmentation mask (silhouette)
   ▼
[3] Measurement engine ── engine/measure.js
   │   scale → body levels → widths/depths → girths and lengths → self-checks
   ▼
[4] Fusion ── fuseResults()
   │   median across frame pairs; frames that disagree lower the confidence
   ▼
[5] Verdict + confidence ── applyVerdict()
   │   good / fair / poor scan; High / Check / Verify per value
   ▼
[6] Garment + fit ── engine/garments.js
   │   pick the garment's measurement list, add ease (fit slider)
   ▼
[7] Output ── engine/pdf.js
       PDF sheet for the tailor, WhatsApp text
```

Everything runs **on the user's phone, in the browser**. No photo or measurement is uploaded to any server.

---

## 4. AI and libraries used

| Component | What | Licence | Where |
|---|---|---|---|
| **MediaPipe Pose Landmarker, "full" model (float16)** | Detects 33 body landmarks and outputs a body segmentation mask. Runs on the GPU (WebGL), falls back to CPU. | Apache 2.0 (commercial use OK) | `public/models/pose_landmarker_full.bin.wasm` (the `.task` model file, renamed so static hosts serve it) |
| **@mediapipe/tasks-vision 0.10.21** | JavaScript + WebAssembly runtime for the model | Apache 2.0 | `public/vendor/vision_bundle.js`, `public/vendor/wasm/` |
| **jsPDF 2.5.1 / 3.0.4** | Builds the PDF in the browser | MIT | CDN, with a local fallback in `public/vendor/jspdf.umd.min.js` |
| Web Speech API | Voice guidance | Built into browsers | `app.js` → `speak()` |
| DeviceOrientation API | Phone tilt check | Built into browsers | `app.js` |

**Not used yet (and why):**
- **SMPL / SMPL-X body models, and AI models trained on them (SHAPY, HMR 2.0 and others):** free licences are research-only. They may be tested internally; shipping one needs a commercial licence (through Max Planck Innovation, since the Meshcapade route closed in 2026), which is the founder's decision. Candidates for a future 3D body model with commercial-friendly licences are **Meta MHR / SAM 3D Body** and **NAVER Anny (Apache 2.0)**. Check their licence files before use.
- **Paid body-scan APIs (3DLook, Bodygram and others):** $500+/month, no independent accuracy proof, and we would not own the data. We build our own engine and collect our own calibration data, which becomes our advantage.
- **LiDAR:** only on iPhone Pro, and not reachable from a website. Possible later in a native iOS app.

Full background research: `research/Phone body measurement research (Nov 2026).md`.

---

## 5. The measurement method (engine/measure.js)

Input for each view (front and side): a binary body mask plus 33 landmarks in pixel coordinates. Other input: height (cm), sex, hair type, clothing type, optional weight.

### 5.1 Scale (pixels → centimetres)
- `scale = height_cm / body_height_px`, where body height runs from the top of the mask (head) to the bottom of the mask (floor contact).
- **Tall hair** (afro, bun): uses **eye height** instead. Eye height ≈ 0.933 × stature, so the scale is `(floor − eye_y) / 0.933`.
- Each view gets its own scale, so small changes in distance between the front and side photos don't matter.
- **Height is the most important input.** A 1 cm height error shifts every measurement by about 0.6%.

### 5.2 Body levels
From the landmarks (shoulders, hips, knees, ankles, ears) the engine scans bands of rows:
- **Chest/bust:** the fullest girth between 16% and 46% of the shoulder-to-hip distance.
- **Waist (natural):** the narrowest girth between 50% and 86%.
- **Hip/seat:** the fullest girth from just above the hip joints down to the crotch.
- **Crotch:** the first row below the hips with a gap between the legs; there is a fallback if no gap is found.
- **Thigh:** 3 cm below the crotch. **Knee** at the knee landmarks. **Calf:** the fullest part of the shin. **Ankle:** the narrowest part above the ankle.
- **Neck:** middle of the narrowest neck rows, then 35% of the way down to where the shoulders start (the collar line).

### 5.3 Girths (circumferences)
At each level: **front width** (from the front mask) and **side depth** (from the side mask, at the same fraction of body height). Then:

`girth = ellipse_perimeter(width − 2·allowance, depth − 2·allowance) × shape_factor`

- `ellipse_perimeter` uses Ramanujan's formula.
- `shape_factor` (≈1.02–1.09, in `calibration.js`) accounts for the torso being boxier than an ellipse.
- `allowance` is fabric thickness per side: fitted 0.25 cm, light 0.6 cm, loose 1.6 cm.

**Cleaning the silhouette:**
- **Arms touching the torso** in the front view are clipped using the arm landmark lines and the measured arm width.
- **Arms and hands hanging in front of the body** in the side view are cut off at the arm centre line.
- **Legs touching** (or inside loose trousers) are split between the two leg lines.

**Limb girths** (upper arm, forearm, wrist) come from the front view only: width perpendicular to the limb, with depth estimated as a ratio of width.

### 5.4 Lengths
- **Shoulder width:** body outline width at shoulder-joint level × 0.92 (removes the deltoid muscles), × 1.02 for the curve of the back.
- **Sleeve:** shoulder point (at the top of the shoulder) → elbow → wrist, plus 1 cm to the wrist bone. Averaged over both arms.
- **Vertical lengths** (shoulder to waist/hip/knee/ankle/floor, waist to knee/floor, inseam, outseam, crotch depth) come from the row differences × scale, with small curve factors.
- **Derived (low confidence):** armhole, bust span, bust point, short sleeve, wrist-to-wrist span (agbada).

### 5.5 Self-checks and confidence
- **Pose checks:** facing the camera, arms in an A, feet apart, true side profile.
- **Framing:** head and feet inside the frame with margins.
- **Consistency:** left/right sleeve and leg symmetry, front/side scale agreement (warns over 8%), whether hair adds height.
- **Plausibility:** waist/hip, chest/waist and neck/chest ratios; waist compared with what height and weight suggest.
- **Multi-frame fusion:** the median of 4 frame pairs. If a value moves between frames by more than its confidence band, its confidence drops one level.
- **Verdict:** **good** (no warnings), **fair** (1 warning), or **poor** (2 or more: every value is marked Verify, ±5 cm).
- **Confidence levels:** High ≈ ±1 cm, Check ≈ ±2 cm, Verify ≈ ±3.5 cm or more. These bands are design targets, not proven accuracy yet.

---

## 6. Calibration: how accuracy improves (most important for the next phase)

All tunable numbers live in **`public/engine/calibration.js`**:
- `ellipseToGirth`: shape factor per girth.
- `limbDepthRatio`: depth/width ratios for arms.
- `clothingAllowanceCm`, `eyeHeightRatio`, `acromionExtension`, `shoulderFromOutline`.
- `correction`: a **per-measurement linear correction** `value = slope × raw + offsetCm`. It is empty (no correction) until it is fitted on real data.

**Calibration protocol:**
1. For each volunteer, run the scan (fitted clothes, barefoot, good light). Save the raw engine values: the app's "Copy as text" output, or the `state.result` JSON.
2. On the same day, a trained person measures with a tape: neck, shoulder, chest, waist, hip, sleeve, upper arm, wrist, thigh, knee, inseam, plus height.
3. Collect pairs in a spreadsheet: `measurement, engine_cm, tape_cm, person_id, sex, height`.
4. Fit `slope` and `offsetCm` per measurement (linear regression). Update the shape factors if a whole family (for example all torso girths) is biased.
5. Bump `CALIBRATION.version`, rebuild, deploy. Record the before/after error in the change log below.
6. **Targets:** about 50 people for a first correction, and 200–500 people (mixed body types, both sexes) before unlocking fitted garments.

---

## 7. Garments and fit (engine/garments.js)

- `MEASURES`: every measurement with its plain label, tailor alias (for example "Round sleeve", "Round knee", "Top length", "Cap (fila) / gele size") and display group.
- `GARMENTS`: 12 templates (Shirt, Trousers, Suit, Kaftan/Senator, Agbada, Buba & Sokoto, Iro & Buba, Boubou/Abaya, Fitted gown, Blouse, Skirt, Full body). Each has its measurement list, ease ranges and default fit. **To add a garment, add a template; no engine change is needed.**
- **Fit slider:** each girth has an ease range `[fitted, loose]` in cm. The cut value is `body + fitted + (loose − fitted) × slider`. Lengths get no ease.
- **Units:** inches to the nearest ¼" (tailor convention) and cm to the nearest 0.5.

---

## 8. Code structure

```
stitchflow/
├── public/                 source of the web app (edit here)
│   ├── index.html          screens + styles (no <html>/<head>; build.mjs wraps it)
│   ├── app.js              UI flow: profile → garment → scan/photos → results → PDF
│   ├── engine/
│   │   ├── measure.js      measurement engine (pure JS, no browser needed)
│   │   ├── calibration.js  all tunable constants + per-measurement corrections
│   │   ├── garments.js     garment templates, tailor terms, ease, units
│   │   ├── guide.js        live pose guidance + stillness detection
│   │   ├── vision.js       MediaPipe wrapper (still photos + live video)
│   │   └── pdf.js          tailor PDF + WhatsApp text
│   ├── models/             AI model file
│   └── vendor/             MediaPipe runtime + jsPDF
├── docs/                   BUILT site served by GitHub Pages (do not edit by hand)
├── test/
│   ├── synthetic.test.mjs  virtual mannequin test of the engine geometry
│   └── browser/            Playwright end-to-end tests (photo flow, live scan)
├── research/               background research report
├── build.mjs               builds dist/ (static site)
├── DOCUMENTATION.md        this file
└── README.md               short overview
```

---

## 9. Build, test, deploy

```bash
npm install                      # dev dependencies (MediaPipe + jsPDF copies)
node test/synthetic.test.mjs     # engine geometry test (must print "All checks passed")
node build.mjs                   # builds dist/
python3 -m http.server 8765 --directory dist   # local test at http://localhost:8765
# browser tests (Playwright + Chromium):
TEST_IMAGES=/path/to/photos node test/browser/photo-flow.cjs front.jpg side.jpg 180
FAKE_VIDEO=/path/to/clip.y4m node test/browser/live-scan.cjs
```

**Deploy (current):** GitHub Pages serves the `docs/` folder of the `main` branch.
```bash
node build.mjs && rm -rf docs && cp -r dist docs && touch docs/.nojekyll
git add -A && git commit -m "..." && git push origin main    # live in about 1–2 minutes
```
The site must be served over **HTTPS** for the camera to work. It also works on any static host (Netlify, Vercel, Cloudflare Pages) by uploading `dist/`.

---

## 10. Integration guide (for the developer connecting this to the main app)

### Option A: embed the web app
Link to or embed the hosted page in a WebView. Allow camera access in the WebView (iOS: `NSCameraUsageDescription` and `allowsInlineMediaPlayback`; Android: `onPermissionRequest`).

### Option B: use the engine as a module
The engine is plain ES modules with no framework.

```js
import { analyzeStill } from "./engine/vision.js";          // browser only
import { measureBody, fuseResults } from "./engine/measure.js";

const front = await analyzeStill(frontCanvas);   // {mask:{w,h,data}, landmarks:[{x,y,visibility}], normalized}
const side  = await analyzeStill(sideCanvas);
const result = measureBody({
  front, side,
  heightCm: 180, sex: "male",          // "male" | "female" | "other"
  hair: "short",                       // "short" | "tall"
  clothing: "fitted",                  // "fitted" | "light" | "loose"
  weightKg: 72,                        // optional
});
// several frame pairs → fuseResults([result1, result2, ...])
```

**Output shape:**
```json
{
  "measurements": {
    "chest": { "cm": 89.2, "conf": "medium", "errCm": 2, "method": "fullest girth between armpit and mid-torso", "row": 512 },
    "sleeve": { "cm": 58.1, "conf": "high", "errCm": 1, "method": "..." }
  },
  "flags": [ { "level": "warn" | "info", "code": "scale_mismatch", "text": "human-readable advice" } ],
  "quality": "good" | "fair" | "poor",
  "frames": 4,
  "engine": "0.1.0-initial",
  "debug": { "front": { "lines": [...] }, "side": { "lines": [...] } }
}
```
Measurement keys and labels are listed in `MEASURES` in `garments.js`. For a backend, store the raw `cm` values plus `engine` version, so measurements can be recalculated when calibration improves.

**Server-side option:** `measure.js`, `calibration.js` and `garments.js` run unchanged in Node.js. Only `vision.js` (MediaPipe) needs a browser; on a server use MediaPipe Python with the same model and pass the same mask and landmark format.

---

## 11. Roadmap

1. **Calibration v1:** collect tape data (founder first, then 50 people) and fit `correction`. ← **current**
2. **Accuracy upgrades:**
   - A4 paper marker on the floor for scale (removes reliance on typed height).
   - Higher-resolution segmentation for thin parts (arms, wrists, neck).
   - 360° slow-turn capture for more views.
   - Garment cross-check: photograph a well-fitting shirt laid flat on A4.
3. **3D body model:** fit a commercially-licensed parametric body (MHR or Anny) to all views; measure on the 3D body.
4. **Try-on:** picture try-on through an AI service, then a true 3D fit preview on the measured body, with the fit slider.
5. **Tailor feedback loop:** the tailor reports the fit outcome, which feeds monthly recalibration. Fitted garments unlock once proven.
6. **Native app (optional):** iPhone LiDAR depth mode.

---

## 12. How this was built (process)

- Built by the founder working with **Claude (Anthropic's AI)** in Claude Code. The founder sets the direction and tests on a real phone; Claude researches, writes the code, tests and deploys.
- **Research first** (Nov 2026): commercial scan apps, open-source body models and their licences, phone 3D capture, scale calibration, tailor tolerances and Nigerian garment measurement terms. The report is in `research/`.
- **Testing approach:**
  - A virtual mannequin with known dimensions checks that the geometry is correct.
  - Headless-browser tests check the full app with sample photos and a simulated camera.
  - The founder tests real scans on an iPhone and sends screenshots and screen recordings, which drive the fixes.

---

## 13. Change log

| Date | Change | Why |
|---|---|---|
| 28 Nov 2026 | v0.1 built: guided scan, MediaPipe on-device, engine, 12 garments, fit slider, PDF, WhatsApp text | First working version |
| 28 Nov 2026 | Multi-frame capture: 4 frames per pose, median fusion, frame-agreement confidence | Reduce noise from breathing and sway |
| 28 Nov 2026 | Deployed to GitHub Pages | Live camera needs real HTTPS hosting |
| 28 Nov 2026 | Live scan shows the whole camera frame (was cropped/zoomed); widest camera zoom; tilt check relaxed to ±14° with an on-screen angle readout | First iPhone test: body never fit in frame, tilt check blocked the tripod |
| 28 Nov 2026 | Live and final framing checks aligned; side view needs only the near ankle visible; clipped frames are skipped instead of failing | Second iPhone test: scan captured but failed at measuring |
| 28 Nov 2026 | Legs split when touching; arm and hand removed from side-view torso; shoulder and sleeve from the body outline | Real-photo test: thigh doubled, waist and hip inflated by the arm, shoulder too narrow |
| 28 Nov 2026 | Front/side scale warning relaxed from 3% to 8% | Each view has its own scale; 3% caused false warnings |
| 28 Nov 2026 | Policy: accuracy first. Paid or commercial AI is allowed; research-only models can be tested and proposed with licence options | Founder's decision: licensing should not limit the goal |
| 28 Nov 2026 | Budget: free tools only. Paid options are mentioned only when no free path exists | Founder's constraint |
| 28 Nov 2026 | Hosting note: Cloudflare Pages (works with private repositories) is the planned move when the code goes private; R2 storage for calibration data later | Founder has a Cloudflare account |
