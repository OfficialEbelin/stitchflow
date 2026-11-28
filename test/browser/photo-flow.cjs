const { chromium } = require('playwright');
// Usage: TEST_IMAGES=/path/to/photos node photo-flow.cjs front.jpg side.jpg 180
// Needs the built site served at http://localhost:8765 (see DOCUMENTATION.md).
const dir = (process.env.TEST_IMAGES || __dirname + '/images') + '/';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  const logs = [];
  p.on('console', m => { if (m.type() !== 'log') logs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', e => logs.push('PAGEERROR: ' + e.message));
  await p.route('https://fonts.googleapis.com/**', r => r.abort());
  await p.goto('http://localhost:8765/');
  await p.click('text=Start measuring');
  await p.fill('#pName', 'Test Person');
  await p.fill('#hCm', process.argv[4] || '178');
  await p.fill('#pWeight', '72');
  await p.screenshot({ path: 'profile.png' });
  await p.click('#toGarment');
  await p.click('text=Kaftan / Senator');
  await p.screenshot({ path: 'garment.png' });
  await p.click('#garment >> text=Next');
  await p.screenshot({ path: 'setup.png', fullPage: true });
  await p.click('text=Use photos instead');
  await p.setInputFiles('#frontFile', dir + process.argv[2]);
  await p.setInputFiles('#sideFile', dir + process.argv[3]);
  await p.waitForTimeout(500);
  await p.click('#analyzePhotos');
  await p.waitForSelector('#result:not([hidden]), #procErr:not([hidden])', { timeout: 120000 });
  const state = await p.evaluate(() => ({ err: document.getElementById('procErr').hidden ? null : document.getElementById('procErrText').textContent }));
  console.log('error:', state.err);
  await p.screenshot({ path: 'result.png', fullPage: true });
  if (!state.err) {
    const rows = await p.$$eval('#mTable tbody tr', trs => trs.map(t => t.innerText.replace(/\s+/g, ' ').trim()));
    console.log(rows.join('\n'));
    console.log('FLAGS:', await p.$eval('#flagsBox', e => e.innerText));
    await p.fill('#fitRange', '80'); await p.dispatchEvent('#fitRange', 'input');
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('#dlPdf')]);
    await dl.saveAs(__dirname + '/sheet.pdf');
    console.log('PDF saved', require('fs').statSync(__dirname + '/sheet.pdf').size);
  }
  console.log(logs.join('\n'));
  await b.close();
})();
