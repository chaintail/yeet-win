// Screenshots every card preview at 390 px (WIDTH=320 for another width, REDUCED=1 for reduced motion) in headless
// Chrome, in pieces of at most 1000 px, and counts script errors on the pages.
// Usage: node scripts/capture-cards.mjs <outDir> [page ...]   (run `npm run cards` first; pages default to all previews)
// Needs playwright-core and a Chrome: PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core CHROME=/usr/bin/google-chrome
import {mkdirSync, readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const here = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw new Error('Usage: node scripts/capture-cards.mjs <outDir> [page ...]');
const out = resolve(process.argv[2]);
mkdirSync(out, {recursive: true});
const all = readdirSync(resolve(here, 'dist/preview')).filter((f) => f.endsWith('.html') && f !== 'index.html').map((f) => f.slice(0, -5)).sort();
const pages = process.argv.length > 3 ? process.argv.slice(3) : all;
const MAX = 1000;
const WIDTH = Number(process.env.WIDTH) || 390;
const reducedMotion = process.env.REDUCED ? 'reduce' : 'no-preference';
// THEME=light or THEME=dark: the host theme the preview hands the card (?theme=), also added to each file name.
const THEME = process.env.THEME === 'light' || process.env.THEME === 'dark' ? process.env.THEME : null;

const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
let shots = 0; const errors = [];
try {
  for (const page of pages) {
    const tab = await browser.newPage({viewport: {width: WIDTH, height: 844}, deviceScaleFactor: 1, reducedMotion});
    tab.on('pageerror', (e) => { errors.push(`${page}: ${e.message}`); });
    await tab.goto(`file://${resolve(here, 'dist/preview', `${page}.html`)}${THEME ? `?theme=${THEME}` : ''}`);
    await tab.waitForTimeout(2600);
    const height = await tab.evaluate(() => Math.ceil(document.documentElement.getBoundingClientRect().height));
    await tab.setViewportSize({width: WIDTH, height: Math.max(200, Math.min(height, 4000))});
    await tab.waitForTimeout(250);
    for (let y = 0, n = 0; y < height; y += MAX, n += 1) {
      await tab.screenshot({path: `${out}/${page}${THEME ? `-${THEME}` : ''}${height > MAX ? `-${n + 1}` : ''}.png`, clip: {x: 0, y, width: WIDTH, height: Math.min(MAX, height - y)}});
      shots += 1;
    }
    await tab.close();
  }
} finally { await browser.close(); }
console.log(`${errors.length ? 'FAIL' : 'PASS'} ${shots} shots of ${pages.length} cards at ${WIDTH} px in ${out}; page errors ${errors.length}${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
