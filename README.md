# Stitchflow: phone measurement engine (v0.1)

**Live app:** https://officialebelin.github.io/stitchflow/ · **Full technical documentation:** [DOCUMENTATION.md](DOCUMENTATION.md)

Two guided phone photos (front A-pose and side) → full tailoring measurement set → fit (ease) slider → PDF for the tailor.
Everything runs on the phone: body detection uses MediaPipe Pose Landmarker (Apache 2.0) in the browser. No photos are uploaded.

## Run it
- `node build.mjs` creates `dist/`, a static site. Host it on any **HTTPS** host (Netlify, Vercel, GitHub Pages, Cloudflare Pages).
  HTTPS is required for the live camera.
- Local test: `cd dist && python3 -m http.server 8765`, then open http://localhost:8765.
- Engine test: `node test/synthetic.test.mjs` (virtual mannequin with known dimensions).

## How it measures
1. **Scale**: your stated height ÷ body height in pixels (or eye height when hair is tall).
2. **Silhouettes**: AI body mask + 33 body points for the front and side photos.
3. **Girths**: front width × side depth at each body level → ellipse perimeter × shape factor (`engine/calibration.js`).
4. **Lengths**: from body points and silhouette levels (shoulder point, elbow, wrist, crotch, knee, ankle, floor).
5. **Self-checks**: pose, scale consistency, left/right symmetry, body proportions, height/weight sanity → confidence per value and an overall verdict.

## Accuracy roadmap (the learning loop)
The shape factors and corrections in `engine/calibration.js` are starting values from published body-shape ratios.
To reach tailor-grade accuracy, collect paired data (phone scan + professional tape on the same person, 200–500 people),
then fit `CALIBRATION.ellipseToGirth` and the per-measurement `correction` slopes and offsets. No code changes are needed.

## Files
- `public/engine/measure.js`: measurement engine (pure JS, testable in Node)
- `public/engine/garments.js`: garment templates, tailor terms, ease ranges
- `public/engine/guide.js`: live pose guidance (Face ID-style)
- `public/engine/vision.js`: MediaPipe wrapper
- `public/engine/pdf.js`: tailor PDF + WhatsApp text
- `public/app.js`, `public/index.html`: the app
