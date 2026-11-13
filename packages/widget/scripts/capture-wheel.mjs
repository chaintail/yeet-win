// Screenshots the daily-spin wheel card at 390 px in headless Chrome: ready, mid-spin and won.
// Usage: node scripts/capture-wheel.mjs [outDir]   (run build.mjs and render-fixtures.mjs first; default outDir docs/screens)
// Needs playwright-core and a Chrome: PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core CHROME=/usr/bin/google-chrome
import {mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const here = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(process.argv[2] || resolve(here, '../../docs/screens'));
mkdirSync(out, {recursive: true});

const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required']});
const shots = [];
try {
  for (const [page, prefix] of [['wheel-spin', 'wheel'], ['wheel-spin-streak', 'wheel-streak']]) {
    const tab = await browser.newPage({viewport: {width: 390, height: 844}, deviceScaleFactor: 1});
    await tab.goto(`file://${resolve(here, 'dist/preview', `${page}.html`)}`);
    const state = () => tab.$eval('.wheel-stage', (s) => s.dataset.state);
    await tab.waitForTimeout(900);
    if (prefix === 'wheel') { await tab.screenshot({path: `${out}/${prefix}-ready.png`, fullPage: true}); shots.push(`${prefix}-ready.png`); }
    await tab.click('.wheel-hub');
    await tab.waitForFunction(() => document.querySelector('.wheel-stage')?.dataset.state === 'spin', null, {timeout: 5000});
    await tab.waitForTimeout(prefix === 'wheel' ? 2500 : 8500);
    if (prefix === 'wheel') { await tab.screenshot({path: `${out}/${prefix}-mid-spin.png`, fullPage: true}); shots.push(`${prefix}-mid-spin.png (${await state()})`); }
    await tab.waitForFunction(() => document.querySelector('.wheel-stage')?.dataset.state === 'won', null, {timeout: 20000});
    await tab.waitForTimeout(2600);
    await tab.screenshot({path: `${out}/${prefix}-won.png`, fullPage: true}); shots.push(`${prefix}-won.png`);
    await tab.close();
  }
} finally { await browser.close(); }
console.log(`${shots.length} shots in ${out}: ${shots.join(', ')}`);
