// Writes gallery-terms.html: every state of the terms card side by side at phone width, dark on the first row and
// light on the second, plus the welcome card right after sign-up with ChatGPT's line above it. One self-contained file:
// the built terms and welcome templates ride inline once, and each state is one frame stamped from them.
// Usage: node build.mjs && node scripts/gallery-terms.mjs [out.html]   (default packages/widget/gallery-terms.html)
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root = new URL('../', import.meta.url);
const out = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) : new URL('gallery-terms.html', root);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const fx = (name) => JSON.parse(read(`fixtures/${name}.json`)).result;
const json = (v) => JSON.stringify(v).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');

const terms = fx('terms').structuredContent;
const accepted = {terms: {...terms.terms, accepted: true, accepted_at: '2026-11-15T14:02:11Z'}, overview: null};
const required = terms.terms.statements.filter((s) => s.required).map((s) => s.id);
// What a tap brings: never (stays busy), the recorded acceptance, or an outage.
const ANSWER = {
  never: 'new Promise(()=>{})',
  ok: `Promise.resolve({structuredContent:${json(accepted)}})`,
  fail: `Promise.resolve({isError:true,content:[{type:'text',text:${json(JSON.stringify({error: 'TEMPORARILY_UNAVAILABLE', message: 'x', retryable: true}))}}]})`,
};
const STATES = [
  {id: 'none', label: 'Nothing ticked', view: 'terms', output: terms},
  {id: 'some', label: 'Some ticked (3 of 8)', view: 'terms', output: terms, ticks: required.slice(0, 3)},
  {id: 'all', label: 'All required ticked', view: 'terms', output: terms, ticks: required},
  {id: 'accepting', label: 'Accepting', view: 'terms', output: terms, ticks: required, tap: true, answer: 'never'},
  {id: 'accepted', label: 'Accepted', view: 'terms', output: terms, ticks: [...required, 'product_email'], tap: true, answer: 'ok'},
  {id: 'error', label: 'Error, with retry', view: 'terms', output: terms, ticks: required, tap: true, answer: 'fail'},
  {id: 'already', label: 'Already accepted', view: 'terms', output: fx('terms-accepted').structuredContent},
  {id: 'signup', label: 'Right after sign-up (welcome card)', view: 'overview', output: fx('overview-terms').structuredContent, line: true},
];
// The busy state stays up: the card's own 20 s deadline (which would turn it into the error state) is not started.
const hold = "const st=window.setTimeout.bind(window);window.setTimeout=(f,ms,...a)=>ms===20000?0:st(f,ms,...a);";
const boot = (s, theme) => `<script>(()=>{${s.answer === 'never' && s.tap ? hold : ''}
window.openai={theme:${json(theme)},toolOutput:${json(s.output)},toolResponseMetadata:null,widgetState:null,setWidgetState(){},openExternal:async()=>{},sendFollowUpMessage:async()=>{},
callTool:()=>${ANSWER[s.answer ?? 'never']}};
addEventListener('load',()=>setTimeout(()=>{
 for(const id of ${json(s.ticks ?? [])})document.querySelector('.ct-row[data-id="'+id+'"] .ct-tick')?.click();
 ${s.tap ? "document.querySelector('[data-role=terms-accept]')?.click();" : ''}
},60));})();</script>`;

const templates = {terms: read('dist/terms-v1.html'), overview: read('dist/overview-v1.html')};
const frames = [];
for (const theme of ['dark', 'light']) for (const s of STATES) frames.push({theme, id: s.id, label: s.label, view: s.view, line: !!s.line, boot: boot(s, theme)});

const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>YEET terms card: every state</title>
<style>
:root{color-scheme:dark}
body{margin:0;background:#171717;color:#ECECEC;font:15px/1.4 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
header{position:sticky;left:0;padding:16px 20px 4px}
h1{margin:0 0 4px;font-size:20px}
header p{margin:0;color:#A6A6A6;font-size:13.5px;max-width:820px}
.widths{display:flex;gap:6px;margin:10px 0 0}
.widths button{border:0;border-radius:10px;padding:8px 12px;background:#303030;color:#ECECEC;font:600 13px ui-monospace,Menlo,monospace;cursor:pointer}
.widths button[aria-pressed=true]{background:#ECECEC;color:#171717}
.row{display:flex;gap:18px;overflow-x:auto;padding:14px 20px 22px;scroll-snap-type:x proximity}
.row h2{position:sticky;left:0;align-self:flex-start;writing-mode:vertical-rl;transform:rotate(180deg);margin:0;font:600 12px ui-monospace,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#A6A6A6}
.cell{flex:none;scroll-snap-align:start}
.cell .label{margin:0 0 8px;font:600 12.5px ui-monospace,Menlo,monospace;color:#A6A6A6}
.phone{width:var(--w,360px);border-radius:22px;overflow:hidden;padding:10px 0;background:#212121;box-shadow:0 0 0 1px rgba(255,255,255,.08)}
.row.light .phone{background:#fff;box-shadow:0 0 0 1px #E5E5E5}
.say{margin:2px 14px 10px;font-size:15.5px;line-height:1.45;color:#ECECEC}
.row.light .say{color:#0D0D0D}
.say small{display:block;margin-top:4px;font:600 11px ui-monospace,Menlo,monospace;color:#8E8E8E}
iframe{display:block;width:100%;height:640px;border:0;background:transparent}
</style></head><body>
<header><h1>The yeet rules: the terms card, every state</h1>
<p>Built from packages/widget (terms-v1.html and overview-v1.html) with the server's current statements. Each frame is the real card; the states after a tap are reached by tapping in the card. Scroll sideways. The line above the welcome card is ChatGPT's own sentence, set by the server's guidance; it is shown here as one example.</p>
<div class="widths" role="group" aria-label="Phone width"><button type="button" data-w="320">320 px</button><button type="button" data-w="360" aria-pressed="true">360 px</button><button type="button" data-w="390">390 px</button></div></header>
<div class="row dark" id="row-dark"><h2>Dark</h2></div>
<div class="row light" id="row-light"><h2>Light</h2></div>
<script>(()=>{
const T=${json(templates)},F=${json(frames)};
const SAY='Ah, sorry, this is the boring part, but we have to do the legal bit first. Tick each rule below and you are in.';
for(const f of F){
 const cell=document.createElement('div');cell.className='cell';
 const label=document.createElement('p');label.className='label';label.textContent=f.label;cell.append(label);
 const phone=document.createElement('div');phone.className='phone';
 if(f.line){const p=document.createElement('p');p.className='say';p.textContent=SAY;const n=document.createElement('small');n.textContent='ChatGPT, one line';p.append(n);phone.append(p)}
 const frame=document.createElement('iframe');frame.title=f.label+' ('+f.theme+')';
 const html=T[f.view];frame.srcdoc=html.replace('<script>',()=>f.boot+'<script>');
 phone.append(frame);cell.append(phone);document.getElementById('row-'+f.theme).append(cell);
}
// Each card reports its height (ui/notifications/size-changed); its frame takes it.
addEventListener('message',e=>{const m=e.data;if(!m||m.method!=='ui/notifications/size-changed')return;for(const fr of document.querySelectorAll('iframe'))if(fr.contentWindow===e.source)fr.style.height=Math.max(80,Math.ceil(m.params.height)+4)+'px'});
for(const b of document.querySelectorAll('.widths button'))b.onclick=()=>{document.documentElement.style.setProperty('--w',b.dataset.w+'px');for(const x of document.querySelectorAll('.widths button'))x.setAttribute('aria-pressed',String(x===b))};
})();</script></body></html>
`;
writeFileSync(out, page);
console.log(`${out.pathname} ${Buffer.byteLength(page)} B, ${frames.length} frames`);
