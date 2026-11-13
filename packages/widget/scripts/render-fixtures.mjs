// Writes static preview pages: each fixture fed to its card through window.openai globals.
// Usage: node scripts/render-fixtures.mjs [outDir]   (default dist/preview; run build.mjs first)
// Screenshot one with headless Chrome, for example:
//   google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --virtual-time-budget=3000 \
//     --window-size=400,720 --screenshot=basket.png file://$PWD/dist/preview/basket.html
import {mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root = new URL('../', import.meta.url);
const out = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : new URL('dist/preview/', root);
mkdirSync(out, {recursive: true});

const VIEW_OF = {basket: 'basket', receipt: 'receipt', home: 'home', spin: 'home', portfolio: 'portfolio', leaderboard: 'leaderboard', error: 'basket'};
const json = (v) => JSON.stringify(v).replaceAll('<', '\\u003c');
const pages = [];
for (const file of readdirSync(new URL('fixtures/', root)).filter((f) => f.endsWith('.json')).sort()) {
  const name = file.slice(0, -5);
  const {result} = JSON.parse(readFileSync(new URL(`fixtures/${file}`, root), 'utf8'));
  const view = VIEW_OF[name.split('-')[0]];
  const output = result.isError ? JSON.parse(result.content[0].text) : result.structuredContent;
  const meta = structuredClone(result._meta ?? null);
  // Previews show a live quote: the code expires an hour after the page opens.
  const boot = `<script>(()=>{const meta=${json(meta)};const c=meta&&meta['yeet/confirm'];if(c)c.expires_at=new Date(Date.now()+3600e3).toISOString();
window.openai={theme:'dark',toolOutput:${json(output)},toolResponseMetadata:meta,widgetState:null,setWidgetState(){},openExternal:async()=>{},
callTool:()=>new Promise(()=>{})};})();</script>`;
  const html = readFileSync(new URL(`dist/${view}-v1.html`, root), 'utf8').replace('<script>', () => `${boot}<script>`);
  writeFileSync(new URL(`${name}.html`, out), html);
  pages.push(`${name}.html`);
}
// The daily spin as a person sees it: the home card with its wheel, and a draw that answers 700 ms after the tap.
for (const [page, draw] of [['wheel-spin', 'spin'], ['wheel-spin-streak', 'spin-streak']]) {
  const home = JSON.parse(readFileSync(new URL('fixtures/home.json', root), 'utf8')).result.structuredContent;
  const drawn = JSON.parse(readFileSync(new URL(`fixtures/${draw}.json`, root), 'utf8')).result.structuredContent;
  const boot = `<script>(()=>{const drawn=${json(drawn)};drawn.next_spin_at=new Date(Date.now()+3600e3).toISOString();
window.openai={theme:'dark',toolOutput:${json(home)},toolResponseMetadata:null,widgetState:null,setWidgetState(){},openExternal:async()=>{},
callTool:(name)=>new Promise((resolve)=>setTimeout(()=>resolve({structuredContent:name==='daily_spin'?drawn:null}),700))};})();</script>`;
  const html = readFileSync(new URL('dist/home-v1.html', root), 'utf8').replace('<script>', () => `${boot}<script>`);
  writeFileSync(new URL(`${page}.html`, out), html);
  pages.push(`${page}.html`);
}
const index = `<!doctype html><meta charset="utf-8"><title>YEET cards</title><body style="background:#0b0814;color:#f6f3ff;font-family:system-ui">
<h1>YEET cards</h1><ul>${pages.map((p) => `<li><a style="color:#3ee8ff" href="${p}">${p}</a></li>`).join('')}</ul>`;
writeFileSync(new URL('index.html', out), index);
console.log(`${pages.length} previews in ${out.pathname}`);
