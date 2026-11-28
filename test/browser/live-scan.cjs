// Usage: FAKE_VIDEO=/path/to/clip.y4m node live-scan.cjs  (a .y4m video stands in for the camera)
// Needs the built site served at http://localhost:8765.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=' + (process.env.FAKE_VIDEO || __dirname + '/fake.y4m')] });
  const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, permissions: ['camera'] });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/');
  await p.click('text=Start measuring');
  await p.fill('#hCm', '178');
  await p.click('#toGarment');
  await p.click('#garment >> text=Next');
  await p.click('#startLive');
  await p.waitForTimeout(9000);
  console.log('msg:', await p.textContent('#scanMsg'));
  await p.screenshot({ path: 'live.png' });
  console.log('errors:', errs);
  await b.close();
})();
