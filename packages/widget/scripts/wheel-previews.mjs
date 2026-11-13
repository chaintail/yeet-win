// Writes the wheel card's state pages and one interactive page, from the built home template and the fixtures.
// Usage: node scripts/wheel-previews.mjs <outDir>   (run build.mjs first)
//   <outDir>/states/<state>.html   one page per state, for scripts/capture-wheel-card.mjs
//   <outDir>/wheel-preview.html    the daily wheel and the lucky wheel in a chat, interactive, self-contained
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

const root = new URL('../', import.meta.url);
if (!process.argv[2]) throw new Error('Usage: node scripts/wheel-previews.mjs <outDir>');
const out = resolve(process.argv[2]);
mkdirSync(resolve(out, 'states'), {recursive: true});
const json = (v) => JSON.stringify(v).replaceAll('<', '\\u003c');
const fx = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, root), 'utf8')).result;
const template = (view) => readFileSync(new URL(`dist/${view}-v1.html`, root), 'utf8');

/** The lucky wheel as docs/WHEEL-CARD.md proposes it (lucky_wheel / lucky_spin): five hot coins, then the landed one. */
const lucky = (slice) => ({lucky: {lucky_id: 'l_7k2m9q4x8v1b', wheel: ['WIF', 'BOME', 'PENGU', 'TRUMP', 'NEARKAT'].map((coin) => ({coin})),
  slice, amount_usdc: '5', claimed: false, expires_at: '2026-11-14T00:00:00Z'}});
const home = (patch = {}) => { const h = fx('home').structuredContent; Object.assign(h.xp, patch); return h; };
const spun = () => fx('home-spun').structuredContent;

/**
 * A boot script: window.openai with the first tool output, and tools that answer from queues after `delay` ms.
 * next_spin_at in every answer is moved to the next UTC midnight, so "Next spin in" reads true.
 */
function boot({output, tools = {}, delay = 600, theme = null, after = ''}) {
  return `<script>(()=>{const q=${json(tools)};const mid=()=>{const d=new Date();d.setUTCHours(24,0,0,0);return d.toISOString()};
const fix=v=>{if(v&&typeof v==='object'){if(typeof v.next_spin_at==='string')v.next_spin_at=mid();if(v._meta&&v._meta['yeet/confirm'])v._meta['yeet/confirm'].expires_at=new Date(Date.now()+120e3).toISOString()}return v};
const out=fix(${json(output)});
window.openai={theme:${theme ? json(theme) : `/[?&]theme=light/.test(location.search)?'light':'dark'`},toolOutput:out,toolResponseMetadata:null,widgetState:null,setWidgetState(){},openExternal:async()=>{},
callTool:(name,args)=>new Promise(done=>{const list=q[name];if(!list||!list.length){setTimeout(()=>done({isError:true,content:[{type:'text',text:JSON.stringify({error:'TEMPORARILY_UNAVAILABLE',message:'x',retryable:true})}]}),${delay});return}
const r=JSON.parse(JSON.stringify(list.length>1?list.shift():list[0]));if(r.structuredContent)fix(r.structuredContent);fix(r);setTimeout(()=>done(r),${delay})})};${after}})();</script>`;
}
const page = (file, opts) => writeFileSync(resolve(out, file), template('home').replace('<script>', () => `${boot(opts)}<script>`));

// One page per state. The capture script taps where a state needs a tap and waits for the frame it wants.
const states = {
  ready: {output: home()},
  spinning: {output: home(), tools: {daily_spin: [fx('spin')]}, delay: 900},
  landed: {output: home(), tools: {daily_spin: [fx('spin')]}},
  spent: {output: spun(), tools: {daily_spin: [fx('spin')]}, delay: 0},
  extra: {output: home({streak_days: 6, next_streak_milestone: {days: 7, xp: 25}}), tools: {daily_spin: [fx('spin-streak'), fx('spin-extra')]}},
  'set-complete': {output: home({streak_days: 6, next_streak_milestone: {days: 7, xp: 25}}), tools: {daily_spin: [fx('spin-streak'), fx('spin-extra')]}},
  stamps: {output: spun(), tools: {daily_spin: [fx('spin')]}, delay: 0},
  'lucky-ready': {output: lucky(null)},
  'lucky-landed': {output: lucky(null), tools: {lucky_spin: [{structuredContent: lucky(2)}]}},
};
for (const [name, opts] of Object.entries(states)) page(`states/${name}.html`, opts);

// The interactive page: a chat with the daily wheel (home) and the lucky wheel, each card in its own frame.
const daily = template('home').replace('<script>', () => `${boot({output: home({streak_days: 6, next_streak_milestone: {days: 7, xp: 25}}),
  tools: {daily_spin: [fx('spin-streak'), fx('spin-extra')]}, theme: '__THEME__', after: 'window.yeetFrame=1;'})}<script>`);
// The offer opens a 5 USDC quote for the landed coin (PENGU, slice 2): the fixture's PENGU leg scaled to 5 USDC.
const basket = fx('basket');
{
  const b = basket.structuredContent, leg = b.legs.find((l) => l.symbol === 'PENGU'), k = 5 / Number(leg.amount_in);
  const one = {...leg, parts: 1, amount_in: '5', est_out: (Number(leg.est_out) * k).toFixed(6), est_out_usd: (Number(leg.est_out_usd) * k).toFixed(2), min_out: (Number(leg.min_out) * k).toFixed(6)};
  basket.structuredContent = {...b, amount_usdc: '5', legs: [one], totals: {...b.totals, in_usd: '5', out_usd: one.est_out_usd}};
}
const luckyCard = template('home').replace('<script>', () => `${boot({output: lucky(null), theme: '__THEME__',
  tools: {lucky_spin: [{structuredContent: lucky(2)}], yeet_propose: [basket], execute_trade: [fx('receipt-success')]}})}<script>`);
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>YEET</title>
<style>
:root{color-scheme:dark}
body{margin:0;background:#212121;color:#ECECEC;font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
body.light{background:#fff;color:#0D0D0D;color-scheme:light}
.chat{max-width:600px;margin:0 auto;padding:16px 12px 80px}
.top{display:flex;align-items:center;justify-content:space-between;padding:6px 4px 14px}
.top b{font-weight:700}
.top button{border:0;border-radius:999px;padding:6px 12px;font:600 13px inherit;background:#303030;color:inherit;cursor:pointer}
.light .top button{background:#F1F1F1}
.me{margin:18px 0 10px auto;max-width:80%;width:fit-content;padding:10px 16px;border-radius:20px;background:#303030}
.light .me{background:#F1F1F1}
.say{margin:10px 2px}
iframe{display:block;width:100%;border:0;height:760px;background:transparent}
</style></head><body>
<div class="chat">
<div class="top"><b>ChatGPT</b><button type="button" id="theme">Light</button></div>
<div class="me">@yeet spin my wheel</div>
<p class="say">Here’s your daily spin. Tap the middle of the wheel.</p>
<iframe id="daily" title="YEET daily spin"></iframe>
<div class="me">@yeet me a win</div>
<p class="say">Here are today’s five hottest coins. Spin the wheel and see where it lands.</p>
<iframe id="lucky" title="YEET lucky wheel"></iframe>
</div>
<script>(()=>{
const pages={daily:${json(daily)},lucky:${json(luckyCard)}};
let theme=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
const frames={daily:document.getElementById('daily'),lucky:document.getElementById('lucky')};
function load(){document.body.classList.toggle('light',theme==='light');document.getElementById('theme').textContent=theme==='light'?'Dark':'Light';
 for(const [k,f] of Object.entries(frames)){const url=URL.createObjectURL(new Blob([pages[k].replace('"__THEME__"',JSON.stringify(theme))],{type:'text/html'}));if(f.dataset.url)URL.revokeObjectURL(f.dataset.url);f.dataset.url=url;f.src=url}}
addEventListener('message',e=>{const m=e.data;if(!m||m.jsonrpc!=='2.0')return;const f=Object.values(frames).find(x=>x.contentWindow===e.source);if(!f)return;
 if(m.method==='ui/notifications/size-changed'&&m.params&&m.params.height)f.style.height=Math.ceil(m.params.height)+'px';
 if(m.id!==undefined&&m.method==='ui/initialize')e.source.postMessage({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'none'}},'*')});
document.getElementById('theme').onclick=()=>{theme=theme==='light'?'dark':'light';load()};
load();})();</script></body></html>`;
writeFileSync(resolve(out, 'wheel-preview.html'), html);
console.log(`${Object.keys(states).length} state pages and wheel-preview.html in ${out}`);
