// Screenshots the wheel card in each state at 390 px, light and dark, from the pages scripts/wheel-previews.mjs writes.
// Usage: node scripts/capture-wheel-card.mjs <pagesDir> <pngDir>
// Needs playwright-core and a Chrome: PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core CHROME=/usr/bin/google-chrome
import {mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const [pagesDir, pngDir] = process.argv.slice(2).map((p) => resolve(p));
if (!pngDir) throw new Error('Usage: node scripts/capture-wheel-card.mjs <pagesDir> <pngDir>');
mkdirSync(pngDir, {recursive: true});
const hub = '.wx-hub';
// [state, page, steps]: a step is a tap (selector) or a wait (ms). The shot is of the wheel card only.
const SHOTS = [
  ['1-ready', 'ready', [1400]],
  ['2-mid-spin', 'spinning', [1200, hub, 2300]],
  ['3-landed-stamp', 'landed', [1200, hub, 7950]],
  ['3b-landed-settled', 'landed', [1200, hub, 10500]],
  ['4-already-spun', 'spent', [1600]],
  ['5-milestone-extra-spin', 'extra', [1200, hub, 10500]],
  ['5b-extra-spin-set-complete', 'set-complete', [1200, hub, 10500, hub, 10500]],
  ['6-stamp-collection', 'stamps', [1600, '[data-role=stamps]', 900]],
  ['7-lucky-ready', 'lucky-ready', [1400]],
  ['7b-lucky-landed', 'lucky-landed', [1200, hub, 9500]],
];
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
const errors = []; let shots = 0;
try {
  for (const theme of ['dark', 'light']) {
    for (const [name, page, steps] of SHOTS) {
      if (only && !only.has(name)) continue;
      const tab = await browser.newPage({viewport: {width: 390, height: 1400}, deviceScaleFactor: 1});
      tab.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await tab.goto(`file://${resolve(pagesDir, `${page}.html`)}?theme=${theme}`);
      for (const s of steps) {
        if (typeof s === 'number') await tab.waitForTimeout(s);
        else await tab.click(s, {force: true});
      }
      const card = tab.locator('.wx');
      const box = await card.boundingBox();
      // At most 1024 px tall.
      await tab.screenshot({path: `${pngDir}/${name}-${theme}.png`, clip: {x: 0, y: Math.max(0, box.y - 8), width: 390, height: Math.min(1024, box.height + 16)}});
      shots += 1;
      await tab.close();
    }
  }
} finally { await browser.close(); }
console.log(`${errors.length ? 'FAIL' : 'PASS'} ${shots} shots in ${pngDir}; page errors ${errors.length}${errors.length ? `: ${errors.slice(0, 4).join(' | ')}` : ''}`);
