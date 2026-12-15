// Writes one self-contained template per view to dist/ and dist/templates.json (ui:// URI -> file).
import {mkdirSync, writeFileSync} from 'node:fs';
import {CARDS, VIEWS, cardHtml, landingWheel, CHECK_CARD, checkCardHtml} from './index.mjs';

// 320 KB since the CoinGecko check (src/check-panel.js) joined the cards with a basket; the lucky card is the largest.
const MAX_BYTES = 320 * 1024;
const dist = new URL('./dist/', import.meta.url);
mkdirSync(dist, {recursive: true});
const templates = {};
for (const view of VIEWS) {
  const file = `${view}-v1.html`;
  const html = cardHtml(view);
  const bytes = Buffer.byteLength(html);
  if (bytes > MAX_BYTES) throw new Error(`${file} is ${bytes} bytes, over ${MAX_BYTES}`);
  writeFileSync(new URL(file, dist), html);
  templates[CARDS[view].uri] = file;
  console.log(`${file} ${bytes} B`);
}
// The connector's own check card: next to the contract's cards, not in templates.json (those are the contract's).
writeFileSync(new URL(CHECK_CARD.file, dist), checkCardHtml());
console.log(`${CHECK_CARD.file} ${Buffer.byteLength(checkCardHtml())} B`);
writeFileSync(new URL('templates.json', dist), JSON.stringify(templates, null, 2) + '\n');

// The landing page mounts the same wheel as its background: a plain script and stylesheet next to its page.
const landing = new URL('../../apps/landing/', import.meta.url);
for (const [file, text] of Object.entries(landingWheel())) writeFileSync(new URL(file, landing), text);
