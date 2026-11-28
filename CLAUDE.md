# Stitchflow: rules for every Claude Code session

Stitchflow is a phone-only body measurement engine for tailors (no tape measure).
Read `DOCUMENTATION.md` first: it explains the pipeline, the AI used, the measurement method and calibration.

## The goal
Solve accurate phone measurement first. Branding and selling come later. The engine is global (any garment, any country), not only Nigerian garments.

## Working with the founder
- Work on your own. The founder often leaves Claude working, so don't stop to ask about minor things: make a sensible choice, note it in the change log and keep going.
- Ask first only for big decisions: anything that costs money (including licences), uploading or storing user data, deleting work, changing the repository between public and private, or changing what the product does.
- When a piece of work is finished, give a short summary: what was done, what's next, and anything that needs the founder (for example tape measurements or a GitHub setting).

## After every change
1. Run `node test/synthetic.test.mjs`. It must print "All checks passed".
2. Rebuild the site: `node build.mjs && rm -rf docs && cp -r dist docs && touch docs/.nojekyll`
3. Update `DOCUMENTATION.md`:
   - "Current status" (section 2) if anything works differently now
   - the method sections if the engine logic changed
   - "AI and libraries used" if a model or library was added or removed
   - a new row in the **Change log** (date, change, why)
   - "Last updated" date and engine version at the top
4. Update `README.md` if setup, structure or usage changed.
5. Commit with a clear message and push to GitHub (`git push origin main`). The live site updates from `docs/` in about 1–2 minutes.
6. Send the founder the updated `DOCUMENTATION.md` when it changed (it goes with the summary above).

## Ground rules
- Never present an accuracy number as proven unless it was checked against real tape measurements. Label estimates as estimates.
- Tunable numbers belong in `public/engine/calibration.js`, not hard-coded in the engine.
- **Budget: free tools only.** Use free, open models, libraries and hosting (MediaPipe, Anny, MHR, GitHub Pages, Cloudflare free tier). Mention a paid option only if no free path exists, clearly marked as paid, and never spend without the founder's approval.
- Accuracy comes first within that budget. For anything shipped in the product, check the licence allows commercial use and record it in DOCUMENTATION.md.
- Research-only models (for example SMPL/SMPL-X, BEDLAM-trained models) may be tested internally to measure how much they help. Prefer free commercial-friendly alternatives (Anny, MHR). Only if a research-only model is clearly better and nothing free matches it, tell the founder the gain and the licence options. Shipping it is the founder's decision.
- Photos and measurements stay on the user's phone. Don't add uploads without the founder agreeing.
- Never commit personal photos, test photos of real people, passwords or API keys. The repository is public.
- Keep `public/` as the source. `docs/` is the built site; don't edit it by hand.

## Where things are
- Live app: https://officialebelin.github.io/stitchflow/
- Engine: `public/engine/measure.js` · constants: `public/engine/calibration.js` · garments: `public/engine/garments.js`
- Tests: `test/synthetic.test.mjs`, `test/browser/`
