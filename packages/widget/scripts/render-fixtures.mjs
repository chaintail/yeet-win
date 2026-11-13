// Writes static preview pages: each fixture fed to its card through window.openai globals.
// Usage: node scripts/render-fixtures.mjs [outDir]   (default dist/preview; run build.mjs first)
// Screenshot one with headless Chrome, for example:
//   google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --virtual-time-budget=3000 \
//     --window-size=400,720 --screenshot=basket.png file://$PWD/dist/preview/basket.html
import {mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {brandTokens, winCode} from '../index.mjs';

const root = new URL('../', import.meta.url);
const out = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : new URL('dist/preview/', root);
mkdirSync(out, {recursive: true});
// Pages from an earlier run go first, so a fixture that no longer exists leaves no page behind. Only .html files.
for (const f of readdirSync(out)) if (f.endsWith('.html')) unlinkSync(new URL(f, out));

const VIEW_OF = {fund: 'fund', referral: 'referral', overview: 'overview', basket: 'basket', receipt: 'receipt', home: 'home', spin: 'wheel', lucky: 'lucky', wheel: 'wheel', portfolio: 'portfolio', leaderboard: 'leaderboard', error: 'basket'};
const json = (v) => JSON.stringify(v).replaceAll('<', '\\u003c');
const pages = [];
for (const file of readdirSync(new URL('fixtures/', root)).filter((f) => f.endsWith('.json')).sort()) {
  const name = file.slice(0, -5);
  const {result} = JSON.parse(readFileSync(new URL(`fixtures/${file}`, root), 'utf8'));
  const view = VIEW_OF[name.split('-')[0]];
  const output = result.isError ? JSON.parse(result.content[0].text) : result.structuredContent;
  const meta = structuredClone(result._meta ?? null);
  // Previews show a live quote: the code expires an hour after the page opens.
  const boot = `<script>(()=>{const meta=${json(meta)};const c=meta&&meta['yeet/confirm'];if(c)c.expires_at=new Date(Date.now()+120e3).toISOString();
window.openai={theme:/[?&]theme=light/.test(location.search)?'light':'dark',toolOutput:${json(output)},toolResponseMetadata:meta,widgetState:null,setWidgetState(){},openExternal:async()=>{},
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
window.openai={theme:/[?&]theme=light/.test(location.search)?'light':'dark',toolOutput:${json(home)},toolResponseMetadata:null,widgetState:null,setWidgetState(){},openExternal:async()=>{},
callTool:(name)=>new Promise((resolve)=>setTimeout(()=>resolve({structuredContent:name==='daily_spin'?drawn:null}),700))};})();</script>`;
  const html = readFileSync(new URL('dist/home-v1.html', root), 'utf8').replace('<script>', () => `${boot}<script>`);
  writeFileSync(new URL(`${page}.html`, out), html);
  pages.push(`${page}.html`);
}
// Cards after a tap or at another amount: the same fixtures, with one change or one click each.
const preview = ({page, view, output, meta = null, tools = '() => new Promise(() => {})', click = null, extra = ''}) => {
  const tap = click ? `addEventListener('load',()=>setTimeout(()=>document.querySelector(${json(click)})?.click(),700));` : '';
  const boot = `<script>(()=>{const meta=${json(meta)};const c=meta&&meta['yeet/confirm'];if(c)c.expires_at=new Date(Date.now()+120e3).toISOString();
const fresh=(r)=>{const m=r._meta&&r._meta['yeet/confirm'];if(m)m.expires_at=new Date(Date.now()+120e3).toISOString();return r};
window.openai={theme:/[?&]theme=light/.test(location.search)?'light':'dark',toolOutput:${json(output)},toolResponseMetadata:meta,widgetState:null,setWidgetState(){},openExternal:async()=>{},
callTool:(${tools})};window.yeetFresh=fresh;${extra}${tap}})();</script>`;
  const html = readFileSync(new URL(`dist/${view}-v1.html`, root), 'utf8').replace('<script>', () => `${boot}<script>`);
  writeFileSync(new URL(`${page}.html`, out), html);
  pages.push(`${page}.html`);
};
const fx = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, root), 'utf8')).result;
/** The basket quoted at another amount: each coin's USDC split by parts again, its estimates scaled with it. */
const atAmount = (b, usdc) => {
  const sum = b.legs.reduce((a, l) => a + l.parts, 0), total = Math.round(Number(usdc) * 1e6);
  const shares = b.legs.map((l) => Math.floor((total * l.parts) / sum));
  let big = 0; b.legs.forEach((l, k) => { if (l.parts > b.legs[big].parts) big = k; });
  shares[big] += total - shares.reduce((a, c) => a + c, 0);
  let out = 0;
  b.legs = b.legs.map((l, k) => {
    const f = shares[k] / Math.round(Number(l.amount_in) * 1e6), usd = Math.round(Number(l.est_out_usd) * f * 100) / 100; out += usd;
    return {...l, amount_in: String(shares[k] / 1e6), est_out: (Number(l.est_out) * f).toFixed(6), est_out_usd: usd.toFixed(2), min_out: (Number(l.min_out) * f).toFixed(6)};
  });
  b.amount_usdc = usdc; b.totals = {...b.totals, in_usd: usdc, out_usd: out.toFixed(2)};
  return b;
};
for (const [page, usdc] of [['basket-low', '10'], ['basket-high', '25']]) {
  const r = fx('basket'); atAmount(r.structuredContent, usdc);
  preview({page, view: 'basket', output: r.structuredContent, meta: r._meta});
}
{
  const one = fx('basket');
  one.structuredContent.legs = [{...one.structuredContent.legs[0], parts: 1}];
  atAmount(one.structuredContent, '5');
  preview({page: 'portfolio-yeet-more', view: 'portfolio', output: fx('portfolio').structuredContent, click: 'button[aria-label="YEET more WIF"]',
    tools: `(name)=>name==='yeet_propose'?new Promise((done)=>setTimeout(()=>done(window.yeetFresh(${json(one)})),300)):new Promise(()=>{})`});
  preview({page: 'portfolio-share', view: 'portfolio', output: fx('portfolio').structuredContent, click: 'button[data-role=share]'});
  const done = fx('receipt-success');
  preview({page: 'receipt-share', view: 'receipt', output: done.structuredContent, click: 'button[data-role=share]'});
  const b = fx('basket');
  preview({page: 'basket-sending', view: 'basket', output: b.structuredContent, meta: b._meta, click: 'button[data-role=trade]'});
}
// The overview on a device that is not signed in: the sign-in (email), then the code step after Send code.
{
  const o = fx('overview').structuredContent;
  const meta = {'yeet/signer': {privy_app_id: 'previewappid0001', script_url: 'https://chatgpt.yeet.win/cards/yeet-signer-000000000000.js', sign_page_url: 'https://chatgpt.yeet.win/sign'}};
  const signedOut = 'window.YeetSigner={version:1,create:()=>({session:async()=>null,sendCode:async()=>{},login:async()=>({})})};';
  preview({page: 'overview-signin', view: 'overview', output: o, meta, extra: signedOut});
  preview({page: 'overview-code', view: 'overview', output: o, meta, click: 'button[data-role=signin-send]',
    extra: `${signedOut}addEventListener('load',()=>setTimeout(()=>{const f=document.querySelector('input[data-role=signin-email]');if(f){f.value='you@example.com';f.dispatchEvent(new Event('input'))}},400));`});
}
// The hand-off to the YEET page for an account with no emailed code (it connected with Google or Apple): the first
// trade on a device (one press), the page open, back in the chat with the trade still open, and stopped.
{
  const b = fx('basket');
  const signer = {privy_app_id: 'previewappid0001', script_url: 'https://chatgpt.yeet.win/cards/yeet-signer-000000000000.js', sign_page_url: 'https://chatgpt.yeet.win/sign'};
  const account = (over = {}) => ({user: 'did:privy:preview', email: null, masked: null, google: true, apple: false, wallets: [], ...over});
  const symbols = b.structuredContent.legs.map((l) => l.symbol);
  const trade = 't_q8w2e6r4t1y9u3i7o5p0', wallet = '7x3qiZtcsqC2paa7p7XnfUffedPDNP7GvZVuMD7VXvDe';
  const legs = symbols.map((_, i) => i);
  const request = {trade_id: trade, leg: 0, attempt_id: 'a'.repeat(64), kind: 'solana_tx', chain: 'sol', wallet, payload: {transaction_base64: 'AQID', last_valid_block_height: '312000000'}, payload_sha256: 'b'.repeat(64),
    summary: {side: 'buy', asset: 'USDC', amount_raw: '3000000', decimals: 6, to: 'Dep01ClickAddr111111111111111111111111111111'}, legs,
    leg_summaries: legs.map((leg) => ({leg, side: 'buy', asset: 'USDC', amount_raw: '3000000', decimals: 6, to: `Dep${leg}1ClickAddr111111111111111111111111111111`}))};
  const execute = {trade_id: trade, proposal_id: b.structuredContent.proposal_id, direction: 'yeet', status: 'awaiting_signature',
    legs: symbols.map((symbol) => ({symbol, deposit_address: 'Dep01ClickAddr111111111111111111111111111111', tx_hash: null, explorer_url: null, status: 'awaiting_signature'})), sign_requests: [request]};
  const status = {trade_id: trade, direction: 'yeet', status: 'signing', updated_at: '2026-11-13T12:03:00Z', xp_award: null, received: [],
    legs: b.structuredContent.legs.map((l) => ({symbol: l.symbol, status: 'PENDING_DEPOSIT', amount_in: l.amount_in, amount_out: null, origin_tx: null, destination_tx: null, refund_reason: null}))};
  const tools = `(name)=>Promise.resolve(name==='execute_trade'?{structuredContent:Object.assign(${json(execute)},{sign_requests:[Object.assign(${json(request)},{expires_at:new Date(Date.now()+600e3).toISOString()})]})}:name==='trade_status'?{structuredContent:${json(status)}}:null)`;
  const locked = 'window.YeetSigner={version:1,create:()=>({session:async()=>null,sendCode:async()=>{},login:async()=>({}),wallets:async()=>[],logout:async()=>{}})};';
  // A press and hold of the YEET button, then one step per entry: [ms after load, what to do].
  const steps = (...list) => `${locked}addEventListener('load',()=>{setTimeout(()=>document.querySelector('button[data-role=trade]')?.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})),200);`
    + list.map(([ms, js]) => `setTimeout(()=>{${js}},${ms});`).join('') + '});';
  const press = (role) => `document.querySelector('[data-role=${role}]')?.click()`;
  const backInChat = "document.dispatchEvent(new Event('visibilitychange'))";
  const meta = (acct) => ({...b._meta, 'yeet/signer': signer, ...(acct ? {'yeet/account': acct} : {})});
  // The button at rest for an account whose trades finish on the YEET page: YEET with a lock, a tap.
  preview({page: 'handoff-button-google', view: 'basket', output: b.structuredContent, meta: meta(account()), tools, extra: locked});
  // An account with an email login, first trade on this device: press and hold, then "Trust this device".
  preview({page: 'trusted-device-email', view: 'basket', output: b.structuredContent, meta: meta(account({email: 'gina@gmail.example', masked: 'g•••@g•••.example'})), tools, extra: steps()});
  preview({page: 'trusted-device-code', view: 'basket', output: b.structuredContent, meta: meta(account({email: 'gina@gmail.example', masked: 'g•••@g•••.example'})), tools, extra: steps([1300, press('signin-send')])});
  preview({page: 'handoff-first-unknown', view: 'basket', output: b.structuredContent, meta: meta(null), tools, extra: steps()});
  preview({page: 'handoff-page-open', view: 'basket', output: b.structuredContent, meta: meta(account()), tools, extra: steps([1200, press('trade')])});
  preview({page: 'handoff-not-finished', view: 'basket', output: b.structuredContent, meta: meta(account()), tools, extra: steps([1200, press('trade')], [1500, backInChat])});
  preview({page: 'handoff-stopped', view: 'basket', output: b.structuredContent, meta: meta(account()), tools, extra: steps([1200, press('trade')], [1500, backInChat], [1800, press('page-cancel')])});
}
// The six-slot win-code box on the brand's ground.
writeFileSync(new URL('win-code.html', out), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Win code</title>
<style>${brandTokens()}${winCode()['win-code.css']}body{margin:0;padding:20px;background:var(--ink-950);color:var(--text);font:400 1rem/1.5 var(--font-body)}label{display:block;margin:0 0 10px;font-weight:700}</style>
<label for="code">Got a win code?</label><input id="code" data-win-code name="referral_code" value="WIN"><script>${winCode()['win-code.js']}</script></html>`);
pages.push('win-code.html');
const index = `<!doctype html><meta charset="utf-8"><title>YEET cards</title><body style="background:#06071C;color:#F4F5FF;font-family:system-ui">
<h1>YEET cards</h1><ul>${pages.map((p) => `<li><a style="color:#FFE03A" href="${p}">${p}</a></li>`).join('')}</ul>`;
writeFileSync(new URL('index.html', out), index);
console.log(`${pages.length} previews in ${out.pathname}`);
