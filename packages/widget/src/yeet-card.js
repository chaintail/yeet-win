(function yeetCard(window){
'use strict';
// One runtime for every YEET card. build.mjs stamps the view, the error copy, the coin names and the brand's
// outlines per template. Rendering uses textContent and node-by-node SVG only. The one-time confirm code lives in one closure variable and nowhere else.
const document=window.document;
const VIEW=__VIEW__;
const ERRORS=__ERRORS__;
const COINS=__COINS__;
const LOGOS=__LOGOS__;     // {SYMBOL: data URI}: each coin's own logo (src/coin-logos.json)
const SPIN=__SPIN__;
const TYPE=__TYPE__;       // display outlines: Archivo Italic, wide and narrow (brand/tools/outline.py)
const BRAND=__BRAND__;     // {logo,mark}: the wordmark and the mark as {box,d}
const WheelCard=__WHEELCARD__(window); // src/wheel-card.js: the daily wheel (views home and wheel) and the lucky wheel (view lucky)
const Fair=__FAIR__; // packages/fair/fair.mjs: the fair wheel's check, run in the card (views with the daily wheel; null elsewhere)
const Check=__CHECK__(window); // src/check-panel.js: CoinGecko's check beside a quote (views with a basket; null elsewhere)
const SIGNING=__SIGNING__(__WALLET_REQUEST__);   // src/trade-signing.js over src/vendor/wallet-request.mjs
const signerCfg=__SIGNER__;  // {app_id,script,page}: build-time; a result's _meta['yeet/signer'] overrides
const BUILD=__BUILD__;     // the yeet-win commit this template was built from; null for a local build
const APP=__APP__;         // {manage_url,refresh_label,refresh_steps}: where the person refreshes the app in ChatGPT
const CONFIRM_KEY='yeet/confirm',SIGNER_KEY='yeet/signer',BUILD_KEY='yeet/build',FAILURE_KEY='yeet/failure';
const POLL_MS=5000,POLL_MAX=360,SKEW_MS=2000,MAX_PARTS=99,AMOUNT_MAX=25,MORE_USDC='5';
const FINAL=new Set(['success','partial','refunded','failed']);
// Refusals whose message is the server's own sentence: the tier's numbers, or the USDC the person can trade with.
// AMOUNT_TOO_SMALL: a sale under the sell minimum comes with the server's own sentence (the coin, the limit, what works).
const OWN_MESSAGE=new Set(['LIMIT_EXCEEDED','BALANCE_LOW','AMOUNT_TOO_SMALL']);
const SYMBOL=/^[A-Z0-9]{2,12}$/,DECIMAL=/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;
const PROPOSAL_ID=/^p_[a-z0-9]{20}$/,TRADE_ID=/^t_[a-z0-9]{20}$/,CODE=/^[A-Za-z0-9_-]{43}$/;
const EVM_TX=/^0x[0-9a-fA-F]{64}$/,SOL_TX=/^[1-9A-HJ-NP-Za-km-z]{43,90}$/;
const EXPLORERS=new Set(['basescan.org','solscan.io','explorer.near-intents.org','nearblocks.io']);
const WAITING={coin:'Looking up the coin…',fund:'Reading your balance…',wheel:'Opening the wheel…',lucky:'Opening the lucky wheel…',overview:'Opening YEET…',home:'Opening YEET…',basket:'Getting your quote…',receipt:'Checking your trade…',portfolio:'Reading your wallet…',leaderboard:'Loading the board…',referral:'Opening the win code…'};

const root=document.getElementById('root');
const pending=new Map();let sequence=0;
const host={ready:false,canOpen:false,canCallTools:false};
let state=readState();
let current=null;          // {kind,data}: what the card shows
let confirm=null;          // {proposal_id,revision,code,expires}: memory only, cleared on use or change
const spent=new Set();     // proposal revisions already tapped; their code is never accepted again
let inlineMessage=null;
let draft=null,busy=false,quoting=false,queuedQuote=null,inlineError=null,note=null,spinWon=null;
let amountDraft=null;      // the USDC amount set on the slider or in the field, not yet quoted
let basketUi=null;         // the live basket's nodes, so the slider can repaint without a full render
let back=null;             // the holdings a basket was opened from, for the Back button
let shareOpen=false,shareSay=null,lastKind=null,prevKeys=new Map();
let roster=null;           // {proposal_id,symbols}: every coin of the YEET basket, also those stepped to 0 parts
let hold=null;             // {title,text}: why the stepped parts can't be quoted yet (a coin under the minimum, or no parts)
let peek=null;             // the proposal_id whose shares are locked by Preview YEET (estimates and the YEET button); null: edit
let previewing=null;       // the proposal_id whose Preview YEET waits for a fresh quote; the card locks when it comes
let spinBusy=false,spinRecalled=false,luckyData=null,homeStack=null;
spinWon=(VIEW==='home'||VIEW==='wheel')&&state.spin?state.spin:null;
let expiryTimer=null,pollTimer=null,polls=0,pollFailures=0,lastKey=null,lastHeight=-1,heightFrame=null;

const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined&&text!==null)n.textContent=String(text);return n};
const has=(o,k)=>o!==null&&typeof o==='object'&&Object.hasOwn(o,k);
const now=()=>Date.now();
const NS='http://www.w3.org/2000/svg';
const svg=(tag,attrs,kids)=>{const n=document.createElementNS(NS,tag);for(const k of Object.keys(attrs||{}))n.setAttribute(k,attrs[k]);if(kids)n.append(...kids);return n};
const REDUCED=typeof window.matchMedia==='function'&&!!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const mark=(n,k,text)=>{n.dataset.k=k;if(text)n.dataset.t='1';return n};
const newId=()=>typeof window.crypto?.randomUUID==='function'?window.crypto.randomUUID():`r${now()}${Math.random().toString(36).slice(2)}`;

// ---- Host bridge: the Apps JSON-RPC channel first, ChatGPT's window.openai second -----------------
function request(method,params,timeoutMs=4000){return new Promise((resolve,reject)=>{const id=++sequence;const timer=window.setTimeout(()=>{pending.delete(id);reject(Error('timeout'))},timeoutMs);pending.set(id,{resolve,reject,timer});window.parent.postMessage({jsonrpc:'2.0',id,method,params},'*')})}
function notify(method,params={}){window.parent.postMessage({jsonrpc:'2.0',method,params},'*')}
function canCall(){return host.canCallTools||typeof window.openai?.callTool==='function'}
// ---- A card from before the last deploy: ChatGPT keeps a card template and the tool list for a while. The card
// sends its build with every call it makes; every result names the server's card build (_meta['yeet/build']). When
// they differ, or the host no longer knows a tool the card calls, the card shows the refresh line and tells the model. ----
let stale=false;
const SHA=/^[0-9a-f]{7,40}$/;
function markStale(){
 if(stale)return;stale=true;
 tell('refresh','refresh',`This card comes from an older version of YEET than the server runs. Refresh: ${APP.manage_url} (${APP.refresh_steps}).`);
}
function takeBuild(meta){const b=meta?.[BUILD_KEY];if(BUILD&&typeof b==='string'&&SHA.test(b)&&b!==BUILD){markStale();return true}return false}
// ---- Terms not accepted (a card from an older conversation, or a new version of the terms): every tool answers
// TERMS_REQUIRED with the terms. The card shows one line and tells the model once; the terms themselves are shown by
// ChatGPT (mode chat) or on the YEET terms page (mode page), never in a card. ----
let termsDue=null;
// ---- The connected account, from the server in card-only _meta['yeet/account']: its Privy user id, its email (the
// card emails the code there; the person never types an address), a masked form to show, and its wallet addresses. ----
const ACCOUNT_KEY='yeet/account';
let account=null;
function takeAccount(meta){
 const v=meta?.[ACCOUNT_KEY];if(!v||typeof v!=='object')return;
 const before=account;
 account={user:typeof v.user==='string'?v.user:null,email:typeof v.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)?v.email:null,
  masked:typeof v.masked==='string'?v.masked.slice(0,80):null,google:v.google===true,apple:v.apple===true,wallets:Array.isArray(v.wallets)?v.wallets.filter(x=>typeof x==='string').map(x=>x.toLowerCase()):[]};
 emailLinked(before);
}
// ---- An account with no emailed code (it connected with Google or Apple): its trades finish on the YEET page. The
// card knows that before the person touches the button (pageMode): the button is then a tap that opens the page, with
// a lock on it, and the press and hold happens on the page. The card also marks, per account on this device, that a
// trade was finished there (how a later card notices that the email was confirmed on the page since). ----
const viaPageAccount=()=>!!account&&!account.email;
const pageMode=()=>viaPageAccount()&&!!signerCfg.page;
const PAGE_HINT='Finishes on the YEET page.';
const PAGE_DEVICE='yeet.page-device.';
function pageDevice(){try{return !!account?.user&&window.localStorage.getItem(PAGE_DEVICE+account.user)==='1'}catch{return false}}
function markPageDevice(){try{if(account?.user&&!account.email)window.localStorage.setItem(PAGE_DEVICE+account.user,'1')}catch{/* without storage the card asks once more next time */}}
function clearPageDevice(){try{window.localStorage.removeItem(PAGE_DEVICE+account.user)}catch{/* nothing was kept */}}
// The person confirmed their email on the YEET page (after a trade finished there): the server's account facts now
// name an email. The card sees it while it follows that trade (the same Google or Apple account had none a moment
// ago), or a later card sees it on a device that finished a trade on the page (its mark, which is dropped: this
// account has no use for the page any more). The model is told once, in one sentence; nothing is shown or asked.
const LINKED_TOLD='They confirmed their email on the YEET page, so future trades on this YEET account finish inside ChatGPT.';
function emailLinked(before){
 if(!account?.user||!account.email)return;
 const gained=!!before&&before.user===account.user&&!before.email&&(before.google||before.apple);
 const marked=pageDevice();
 if(marked)clearPageDevice();
 if(gained||(marked&&(account.google||account.apple)))tell('signin',`email-linked:${account.user}`,LINKED_TOLD);
}
/** The device session belongs to the connected account: the same Privy user, and one of its wallets when both sides name wallets. */
async function sameAccount(s,u){
 if(!account)return true;
 if(account.user&&typeof u?.id==='string'&&u.id!==account.user)return false;
 if(account.wallets.length&&typeof s?.wallets==='function'){try{const w=(await s.wallets()).map(x=>String(x?.address??'').toLowerCase()).filter(Boolean);if(w.length&&!w.some(a=>account.wallets.includes(a)))return false}catch{/* the user id decided */}}
 return true;
}
const otherAccount=()=>`That is a different YEET account than the one in your ChatGPT. Use ${account?.masked??'the email of your YEET account'}, or trade on the YEET page.`;
function markTerms(t){
 const first=!termsDue,page=t?.mode==='page'&&typeof t?.page_url==='string';
 termsDue={mode:page?'page':'chat',page_url:page?t.page_url:null};
 if(!first)return;
 tell('terms','terms',page
  ?'The person has not accepted the current YEET terms, so this card is waiting. The card links to the YEET terms page, where they accept. Nothing that touches money works until then.'
  :'The person has not accepted the current YEET terms, so this card is waiting. The statements are in yeet_terms; yeet_accept_terms records the acceptance.');
}
function takeTerms(r){
 if(r?.isError===true){const v=errorEnvelope(r);if(v?.error==='TERMS_REQUIRED'){markTerms(v.terms);return true}return false}
 if(termsDue&&r&&typeof r==='object'){termsDue=null;return true}
 return false;
}
function renderTerms(){
 const c=el('div','yc terms');c.dataset.role='terms-required';c.setAttribute('role','status');
 c.append(el('p','msg',termsDue.mode==='page'?'Accept the YEET terms to continue.':'Accept the YEET terms in the chat to continue'));
 if(termsDue.mode==='page'){const a=link('Open the YEET terms',termsDue.page_url);a.dataset.role='terms-link';c.append(a)}
 return c;
}
const unknownTool=e=>/unknown tool|tool not found|tool .* not found|no such tool/i.test(String(e?.message??e??''));
async function callTool(name,args,timeoutMs=20000){
 try{const r=await callHost(name,BUILD?{...args,card_build:BUILD}:args,timeoutMs);takeAccount(r?._meta);const t=takeTerms(r);if(takeBuild(r?._meta)||t)render();return r}
 catch(e){if(unknownTool(e)){markStale();render()}throw e}
}
async function callHost(name,args,timeoutMs){
 if(host.canCallTools)return request('tools/call',{name,arguments:args},timeoutMs);
 if(typeof window.openai?.callTool==='function'){
  // The same deadline as the JSON-RPC path: a call the host never settles must still end (the wheel aborts on it).
  let timer;
  const deadline=new Promise((_,reject)=>{timer=window.setTimeout(()=>reject(Error('timeout')),timeoutMs)});
  try{return await Promise.race([Promise.resolve().then(()=>window.openai.callTool(name,args)),deadline])}
  finally{window.clearTimeout(timer)}
 }
 throw Error('unsupported');
}
async function openLink(url){
 if(host.canOpen){const r=await request('ui/open-link',{url});if(r?.isError)throw Error('refused');return}
 if(typeof window.openai?.openExternal==='function'){await window.openai.openExternal({href:url});return}
 const w=window.open(url,'_blank','noopener,noreferrer');if(!w)throw Error('blocked');
}
// Widget state holds only what survives a reload: the view and the last trade id. Never a code.
function readState(){const s=window.openai?.widgetState;return s&&s.version===1&&s.view===VIEW?{version:1,view:VIEW,...(typeof s.trade_id==='string'&&TRADE_ID.test(s.trade_id)?{trade_id:s.trade_id}:{}),...(typeof s.proposal_id==='string'&&PROPOSAL_ID.test(s.proposal_id)?{proposal_id:s.proposal_id}:{}),...(spinToday(s.spin)?{spin:spinToday(s.spin)}:{}),...(Array.isArray(s.told)?{told:s.told.filter(k=>typeof k==='string'&&k.length<=80).slice(-12)}:{})}:{version:1,view:VIEW}}
// Today's spin, kept so a reopened card shows it at rest instead of offering another. Gone once next_spin_at passes.
function spinToday(v){const s=WheelCard.logic.normalizeSpin(v);return s&&Date.parse(s.next_spin_at)>Date.now()?s:null}
function saveState(patch){state={...state,...patch,version:1,view:VIEW};try{window.openai?.setWidgetState?.(events.length?{...state,modelContent:eventText()}:state)}catch{/* The card still works without persistence. */}}
// ---- Card -> ChatGPT. What the card reports goes into the model's context (ui/update-model-context; each request
// replaces the last, so the last six events ride together; widget state carries the same text as modelContent).
// The kinds in SAY also post one chat message so ChatGPT answers right away (window.openai.sendFollowUpMessage, else
// ui/message). One report per event: `told` survives a reload of the card through widget state.
const SAY=new Set(['spin','refused','trade','funds','referral']);
const told=new Set(state.told??[]);let events=[];
const eventText=()=>events.map(e=>`YEET card: ${e}`).join('\n');
function tell(kind,key,text){
 if(told.has(key))return;told.add(key);
 events=[...events,String(text).slice(0,600)].slice(-6);
 saveState({told:[...told].slice(-12)});
 if(host.ready)request('ui/update-model-context',{content:[{type:'text',text:eventText()}]}).catch(()=>{/* the host may not take context updates */});
 if(!SAY.has(kind))return;
 const body=`YEET card: ${text}`;
 try{
  if(typeof window.openai?.sendFollowUpMessage==='function')Promise.resolve(window.openai.sendFollowUpMessage({prompt:body})).catch(()=>{});
  else if(host.ready)request('ui/message',{role:'user',content:{type:'text',text:body}}).catch(()=>{});
 }catch{/* the report stays in the context update */}
}
// What the person asks for with a button on a card (the coin card's YEET): their own words as one chat message, so
// ChatGPT answers as if they had typed it. Never a "YEET card:" report, which the model answers without a tool.
function canAsk(){return typeof window.openai?.sendFollowUpMessage==='function'||host.ready}
function ask(text){
 try{
  if(typeof window.openai?.sendFollowUpMessage==='function'){Promise.resolve(window.openai.sendFollowUpMessage({prompt:text})).catch(()=>{});return true}
  if(host.ready){request('ui/message',{role:'user',content:{type:'text',text}}).catch(()=>{});return true}
 }catch{/* the card says what to type instead */}
 return false;
}
function reportHeight(){if(heightFrame!==null)return;heightFrame=window.requestAnimationFrame(()=>{heightFrame=null;const h=Math.ceil(root.getBoundingClientRect().height);if(h!==lastHeight){lastHeight=h;if(window.parent!==window)notify('ui/notifications/size-changed',{height:h});try{window.openai?.notifyIntrinsicHeight?.(h)}catch{/* optional */}}})}
function applyInsets(insets){if(!insets)return;for(const edge of ['top','right','bottom','left']){const v=insets[edge];document.documentElement.style.setProperty(`--host-${edge}`,`${typeof v==='number'&&Number.isFinite(v)&&v>=0?v:0}px`)}}
/** Light or dark, as the chat is: window.openai.theme (Apps SDK) or hostContext.theme (apps bridge); the system's when the host says nothing. */
let hostTheme=null;
function applyTheme(t){
 if(t==='light'||t==='dark')hostTheme=t;
 const v=hostTheme??(window.matchMedia?.('(prefers-color-scheme: light)')?.matches?'light':'dark');
 document.documentElement.dataset.theme=v;document.body.dataset.theme=v;document.documentElement.style.colorScheme=v;
}
try{window.matchMedia?.('(prefers-color-scheme: light)')?.addEventListener?.('change',()=>applyTheme(null))}catch{/* older engines: the host's theme still applies */}

// ---- Results -----------------------------------------------------------------------------------
const ERROR_TEXT_MAX=4096;
function errorEnvelope(r){
 const text=Array.isArray(r?.content)?r.content.find(c=>c&&c.type==='text'&&typeof c.text==='string')?.text:undefined;
 if(typeof text!=='string'||text.length>ERROR_TEXT_MAX)return null;
 try{const v=JSON.parse(text);if(!v||typeof v!=='object'||typeof v.error!=='string'||!/^[A-Z_]{1,40}$/.test(v.error))return null;const fund=fundUrl(v.fund_url);const out=fund?{error:v.error,fund_url:fund}:{error:v.error};
 if(v.error==='TERMS_REQUIRED'&&v.terms&&typeof v.terms==='object'){const page=fundUrl(v.terms.page_url);out.terms={mode:v.terms.mode==='page'&&page?'page':'chat',page_url:page}}
 // LIMIT_EXCEEDED names the person's tier and numbers: the server's sentence replaces the catalogue copy.
 if(OWN_MESSAGE.has(v.error)&&typeof v.message==='string'&&v.message.length>0&&v.message.length<=500)out.message=v.message;return out}catch{return null}
}
// An error result carries no structuredContent (the tools' output schemas describe successes only). The bridge that
// hands the card just toolOutput and the result's _meta then shows the refusal from the card-only _meta copy.
function metaFailure(meta){
 const f=meta?.[FAILURE_KEY];if(!f||typeof f!=='object')return null;
 try{const raw={content:[{type:'text',text:JSON.stringify(f)}]};return errorEnvelope(raw)?raw:null}catch{return null}
}
// A tool result from either bridge: {structuredContent,_meta,isError,content}. Returns {data,meta}.
function unwrap(r){
 if(!r||typeof r!=='object')return {data:{error:'TEMPORARILY_UNAVAILABLE'},meta:null};
 if(r.isError===true)return {data:errorEnvelope(r)||{error:'TEMPORARILY_UNAVAILABLE'},meta:null};
 const meta=r._meta&&typeof r._meta==='object'?r._meta:null;
 if(has(r,'structuredContent'))return {data:r.structuredContent,meta};
 if(typeof r.result==='string'){try{return {data:JSON.parse(r.result),meta}}catch{/* fall through */}}
 return {data:{error:'TEMPORARILY_UNAVAILABLE'},meta:null};
}
function kindOf(d){
 if(!d||typeof d!=='object')return null;
 if(typeof d.error==='string')return 'error';
 if(VIEW==='overview'&&typeof d.username==='string'&&Array.isArray(d.suggestions))return 'overview';
 if(VIEW==='coin'&&typeof d.symbol==='string'&&has(d,'price_usd')&&has(d,'change_pct'))return 'coin';
 if(typeof d.proposal_id==='string'&&Array.isArray(d.legs)&&d.totals)return 'basket';
 if(typeof d.trade_id==='string'&&Array.isArray(d.legs))return 'receipt';
 if(typeof d.ready==='string'&&has(d,'recent_wins'))return 'home';
 if(d.solana&&d.base&&has(d,'priced_at'))return 'portfolio';
 if(Array.isArray(d.rows)&&d.me)return 'leaderboard';
 if(VIEW==='fund'&&Array.isArray(d.presets)&&has(d,'usdc'))return 'fund';
 if(VIEW==='referral'&&typeof d.status==='string'&&has(d,'default_code'))return 'referral';
 if(d.checkin&&typeof d.checkin==='object'&&Number.isInteger(d.checkin.total))return 'checkin';
 // The lucky wheel is its own card (a trading offer); the daily wheel never shows it.
 if(VIEW==='lucky'&&WheelCard.logic.normalizeLucky(d))return 'lucky';
 if(Number.isInteger(d.xp_won))return 'spin';
 return null;
}
// CoinGecko's check on this very quote (card-only _meta['yeet/check']): what the person reads before the trade button.
// It belongs to one revision; without one for the current quote nothing is drawn. No button ever looks at it.
let checkOf=null;const checkOpen=new Set();
function takeCheck(p,meta){const v=meta?.['yeet/check'];checkOf=v&&typeof v==='object'?{key:`${p.proposal_id}:${p.revision}`,v}:checkOf?.key===`${p.proposal_id}:${p.revision}`?checkOf:null}
// The quote was ready before CoinGecko's answer: ask once for this revision, beside everything else. Whatever comes of
// it, the trade goes on; a host that does not know the tool yet is no reason to call the card stale (callHost, not callTool).
const lateAsked=new Set();
async function lateCheck(p){
 const key=`${p.proposal_id}:${p.revision}`;
 if(checkOf?.key!==key||checkOf.v.status!=='pending'||lateAsked.has(key)||!canCall())return;
 lateAsked.add(key);
 try{
  const r=await callHost('yeet_check',{proposal_id:p.proposal_id,...(BUILD?{card_build:BUILD}:{})},8000),v=r?._meta?.['yeet/check'];
  if(v&&v.revision===p.revision&&checkOf?.key===key){checkOf={key,v};if(current?.kind==='basket'&&peek===p.proposal_id&&!hold&&TRADE.phase==='idle'&&!busy)render()}
 }catch{/* no check for this quote */}
}
function checkPanel(key){
 if(!Check||checkOf?.key!==key)return null;
 try{const open=async(e,url)=>{if(!host.canOpen&&typeof window.openai?.openExternal!=='function')return;e.preventDefault();try{await openLink(url)}catch{/* the link stays a link */}};
  return mark(Check.quote(checkOf.v,{opened:checkOpen,open,onToggle:reportHeight}),'check')}catch{return null}
}
function takeConfirm(p,meta){
 const c=meta?.[CONFIRM_KEY];const key=`${p.proposal_id}:${p.revision}`;
 const expires=typeof c?.expires_at==='string'?Date.parse(c.expires_at):NaN;
 if(c&&typeof c.code==='string'&&CODE.test(c.code)&&Number.isFinite(expires)&&!spent.has(key))confirm={proposal_id:p.proposal_id,revision:p.revision,code:c.code,expires,at:now()};
 else if(confirm&&(confirm.proposal_id!==p.proposal_id||confirm.revision!==p.revision))confirm=null;
 window.clearTimeout(expiryTimer);
 if(confirm){const left=confirm.expires-SKEW_MS-now();if(left>0)expiryTimer=window.setTimeout(onExpiry,Math.min(left+50,2147483000))}
}
// The offer ran out while the card was open and idle: ask for a fresh one, once per basket and without a word.
// If none comes, Preview says "This quote ran out." beside Refresh quote. No countdown leads up to this.
const freshened=new Set();
function onExpiry(){
 const p=current?.kind==='basket'?current.data:null;
 const idle=!busy&&!quoting&&!draft&&amountDraft===null&&!hold&&!signin&&TRADE.phase==='idle';
 if(p&&idle&&canCall()&&!document.hidden&&!freshened.has(p.proposal_id)){freshened.add(p.proposal_id);freshen(p)}
 render();
}
async function freshen(p){
 let u;try{u=unwrap(await callTool('yeet_quote',{proposal_id:p.proposal_id}))}catch{return}
 const cur=current?.kind==='basket'?current.data:null;
 const idle=!busy&&!quoting&&!draft&&amountDraft===null&&!hold&&!signin&&TRADE.phase==='idle';
 if(cur&&idle&&kindOf(u.data)==='basket'&&u.data.proposal_id===cur.proposal_id&&u.data.revision>cur.revision&&u.data.direction===cur.direction)show(u.data,u.meta);
}
function show(data,meta){
 let kind=kindOf(data);
//#if terms,overview
 // The terms card: a yeet_terms or yeet_accept_terms answer, or the welcome while the current terms wait in the chat.
 if(VIEW==='terms'?!kind&&termsOf(data):kind==='overview'&&pendingTerms(data))kind='terms';
//#end
 if(data?.error==='TERMS_REQUIRED')markTerms(data.terms);else if(kind&&kind!=='error')termsDue=null;
 if(kind==='basket'){
  const cur=current?.kind==='basket'?current.data:null;
  if(cur&&cur.proposal_id===data.proposal_id&&data.revision<cur.revision)return;
  if(state.trade_id&&state.proposal_id===data.proposal_id){current={kind:'receipt',data:{trade_id:state.trade_id,direction:data.direction,status:'submitted',legs:[]}};render();poll(0);return}
  // A new basket opens on its coins; a new revision of the one in Preview (a requote, the price moved) stays there.
  if(previewing===data.proposal_id){peek=data.proposal_id;previewing=null}else if(peek!==data.proposal_id)peek=null;
  takeConfirm(data,meta);takeCheck(data,meta);lateCheck(data);keepRoster(data);if(!hold){draft=null;amountDraft=null}inlineError=null;
  // A new quote, or a new revision of it, starts with an idle trade button.
  if(TRADE.key!==`${data.proposal_id}:${data.revision}`&&!busy){TRADE.phase='idle';TRADE.key=null}
 }
 if(kind==='receipt'&&data.status==='requote_required'&&data.requote){note='The price moved. This is the new quote.';return show(data.requote,meta)}
 if(kind==='receipt'&&TRADE_ID.test(data.trade_id)){if(state.trade_id!==data.trade_id){polls=0;pollFailures=0}saveState({trade_id:data.trade_id,...(PROPOSAL_ID.test(data.proposal_id??'')?{proposal_id:data.proposal_id}:{})});if(!FINAL.has(data.status)){openTrades.add(data.trade_id);poll(POLL_MS)}else{window.clearTimeout(pollTimer);if(openTrades.has(data.trade_id))tellTrade(data)}}
 if(kind==='coin'){takeChart(meta);coinAsked=null}
 if(kind==='lucky')luckyData=data;
 if(kind==='spin'){
  spinWon=data;saveState({spin:spinToday(data)??undefined});
  if(data&&typeof data==='object'&&'fair_next' in data){fairNext=data.fair_next;fairFromSpin=true}
  // The daily wheel's numbers live in the home card's xp block, or in the check-in card's checkin block.
  const at=current?.kind==='home'?'xp':current?.kind==='checkin'?'checkin':null;
  if(at){
   const x=current.data[at]||{};const m=x.next_streak_milestone&&x.next_streak_milestone.days>data.streak_days?x.next_streak_milestone:null;
   const left=Number.isInteger(data.spins_available)?data.spins_available:0;
   current.data={...current.data,[at]:{...x,total:data.total,streak_days:data.streak_days,spin_available:left>0,spins_available:left,extra_spin_reason:data.extra_spin_reason??null,
    ...(Array.isArray(data.stamps)?{stamps:data.stamps}:{}),...(Number.isInteger(data.sets_completed)?{sets_completed:data.sets_completed}:{}),next_streak_milestone:m}};
   render();return;
  }
 }
 if(kind!=='basket'&&kind!=='receipt'){confirm=null;window.clearTimeout(expiryTimer)}
 if(kind!=='receipt')note=kind==='basket'?note:null;
 if(kind!=='basket')back=null;
 if(kind!==current?.kind){shareOpen=false;shareSay=null}
 current={kind:kind??'error',data:kind?data:{error:'TEMPORARILY_UNAVAILABLE'}};
 render();
}
// Hosts may deliver the same result more than once; the key never includes the code itself.
function receive(structured,meta,isError,raw){
 if(structured===undefined&&!isError)return;
 const data=isError?(errorEnvelope(raw)||{error:'TEMPORARILY_UNAVAILABLE'}):structured;
 takeSigner(meta);takeAccount(meta);takeBuild(meta);if(VIEW==='fund')takeDeposit(meta);
 const c=meta?.[CONFIRM_KEY];
 const key=JSON.stringify([data,typeof c?.expires_at==='string'?c.expires_at:null,!!isError]);
 if(key===lastKey)return;lastKey=key;
 if(data===null)return;
 show(data,meta);
}

// ---- Actions -----------------------------------------------------------------------------------
function canTap(p){return !!confirm&&confirm.proposal_id===p.proposal_id&&confirm.revision===p.revision&&now()<confirm.expires-SKEW_MS&&!busy&&!quoting&&!draft&&amountDraft===null&&canCall()}
// ---- Signing with the person's own wallet (src/trade-signing.js; the Privy signer loads from the connector) -------
const HTTPS=v=>{if(typeof v!=='string'||v.length>2048)return null;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}};
function takeSigner(meta){
 const v=meta?.[SIGNER_KEY];if(!v||typeof v!=='object')return;
 if(typeof v.privy_app_id==='string'&&/^[a-z0-9]{10,40}$/i.test(v.privy_app_id))signerCfg.app_id=v.privy_app_id;
 if(HTTPS(v.script_url))signerCfg.script=HTTPS(v.script_url);
 if(HTTPS(v.sign_page_url))signerCfg.page=HTTPS(v.sign_page_url);
}
let signerP=null;
function loadSigner(){
 if(signerP)return signerP;
 if(!signerCfg.app_id||!signerCfg.script)return Promise.resolve(null);
 signerP=new Promise((resolve,reject)=>{
  const made=()=>{try{resolve(window.YeetSigner.create({appId:signerCfg.app_id}))}catch(e){reject(e)}};
  if(window.YeetSigner)return made();
  const s=document.createElement('script');s.src=signerCfg.script;s.async=true;
  const t=window.setTimeout(()=>reject(Error('signer did not load')),15000);
  s.onload=()=>{window.clearTimeout(t);window.YeetSigner?made():reject(Error('no signer'))};
  s.onerror=()=>{window.clearTimeout(t);reject(Error('signer blocked'))};
  document.head.append(s);
 });
 signerP.catch(()=>{signerP=null});
 return signerP;
}
// Lab tab C: the first-party page opens through window.openai.openExternal, else the apps bridge.
async function openPage(url){
 if(typeof window.openai?.openExternal==='function'){await window.openai.openExternal({href:url});return}
 if(host.canOpen){await request('ui/open-link',{url});return}
 throw Error('unsupported');
}
let trading=null;            // the running trade's state from the signing machine
let signin=null;           // {stage:'email'|'code',email,code,error,wait,s,resolve,reject}: the inline email-code sign-in
const firstSeen=new Map(); // trade_id -> when this card first showed it (elapsed time for trades it did not start)
const FAIL_NOTE={inline:'This card couldn’t send your trade. Nothing was sent.',page_timeout:'The YEET page didn’t finish the trade. Ask in the chat for your trade status.',
 expired:'Time ran out before the trade went out. Nothing was sent. Refresh for a new quote.',not_sent:'Nothing was sent. Your funds are still in your wallet.',
 wallet:'This sign-in has a different wallet than your YEET account. Nothing was sent.',
 page_cancelled:'You stopped this trade. Nothing was sent. Your funds are still in your wallet.',page_expired:'Time ran out. Nothing was sent.'};
// What the model is told when a trade is refused or stops: the reason in one sentence, then what was protected, so it
// can say so in its own words (owner: "it looks like the AI saved their ass"). The card keeps its own short message.
const SAFE='Nothing left their wallet.';
const REFUSED={COST_TOO_HIGH:`The trade was stopped before anything was sent, because the swap cost had risen above the YEET limit. ${SAFE}`,
 REQUOTE_REQUIRED:`The trade was stopped before anything was sent, because the price moved past their minimum between the quote and the hold. ${SAFE} The card shows a fresh quote.`,
 TRADING_PAUSED:`The trade did not go out, because trading is paused right now. ${SAFE}`,
 CONFIRMATION_REQUIRED:`The trade did not go out, because the quote had expired. ${SAFE} A fresh quote is needed.`,
 LIMIT_EXCEEDED:`The trade did not go out, because it is over their limit. ${SAFE}`,
 BALANCE_LOW:`The trade did not go out, because they do not hold enough USDC for it. ${SAFE}`,
 expired:`Time ran out before the trade went out. ${SAFE} A fresh quote is needed.`,not_sent:`The trade was not sent. ${SAFE}`,
 inline:`The card could not send the trade from this window. ${SAFE}`,page_timeout:'The trade was not finished on the YEET page in time. Check its status before a retry.',
 wallet:`This device is signed in with another account than their YEET account, so the trade was not sent. ${SAFE}`,
 page_cancelled:`They stopped the trade before finishing it on the YEET page. ${SAFE} The unfinished trade closes by itself within 10 minutes; a retry needs a fresh quote.`,
 page_expired:`The trade was not signed on the YEET page in time, so it closed. ${SAFE} The card offers a fresh quote.`};
// The hand-off, told to the model once per trade (context only): the person is on the YEET page, nothing to ask.
const PAGE_TOLD='Their YEET account uses Google or Apple, so this trade finishes on the YEET page, which they open from the card: they confirm it is them there and press and hold. The card follows it and reports the result.';
let activeRun=null;        // the signing machine of the trade this card is running (poke on return, cancel of the hand-off)
function tellRefused(key,code,message){
 const own=OWN_MESSAGE.has(code)&&typeof message==='string'&&message?` ${message.slice(0,300)}`:'';
 tell('refused',`refused:${key}:${code}`,(REFUSED[code]??`The trade did not go out (${ERRORS[code]?.[0]??'YEET could not reach a service it needs'}). ${SAFE}`)+own);
}
// The trades this card saw before they were final: only those are reported when they finish.
const openTrades=new Set();
function tellTrade(t){
 const skeet=t.direction==='skeet',legs=Array.isArray(t.legs)?t.legs:[],landed=legs.filter(l=>l?.status==='SUCCESS').length;
 const got=(Array.isArray(t.received)?t.received:[]).filter(r=>safeSymbol(r?.symbol)&&amount(r?.amount)).map(r=>`${amount(r.amount)} ${r.symbol}`);
 const xp=t.xp_award&&Number.isInteger(t.xp_award.points)&&t.xp_award.points>0?` They earned ${t.xp_award.points} XP.`:'';
 const what=skeet?'SKEET':'YEET';
 const text=t.status==='success'?`The ${what} landed${got.length?`: they got ${listOf(got)}`:''}.${xp}`
  :t.status==='partial'?`The ${what} is done: ${landed} of ${legs.length} coins landed${got.length?` (${listOf(got)})`:''} and the rest was refunded to their wallet.${xp}`
  :t.status==='refunded'?`Nothing was ${skeet?'sold':'bought'}: the ${what} was refunded to their wallet.`
  :`The ${what} did not go through. Check their portfolio before a retry.`;
 tell('trade',`trade:${t.trade_id}`,text);
}
async function tap(){
 const p=current?.data;if(current?.kind!=='basket'||!canTap(p))return;
 const c=confirm;const key=`${c.proposal_id}:${c.revision}`;
 note=null;setTrade('preparing',key);
 const run=SIGNING.createTradeRun({
  async call(name,args,ms){
   // The code is spent the moment execute_trade goes out, never before (a cancelled sign-in keeps the quote).
   if(name==='execute_trade'){spent.add(key);if(confirm===c){confirm=null;window.clearTimeout(expiryTimer)}}
   const u=unwrap(await callTool(name,args,ms));takeSigner(u.meta);return u;
  },
  signer:loadSigner,
  signIn:s=>new Promise((resolve,reject)=>{
   // No emailed code for this account: the button already said where the trade finishes (pageMode), so the tap
   // goes straight on. The trade is made and the page opens; nothing moves until the press and hold there.
   if(viaPageAccount()){resolve('page');return}
   signin={stage:'email',email:'',code:'',error:null,wait:false,s,resolve,reject};render()}),
  openPage,
  pageUrl:id=>signerCfg.page?`${signerCfg.page}${signerCfg.page.includes('?')?'&':'?'}trade_id=${encodeURIComponent(id)}`:null,
  now,sleep:ms=>new Promise(r=>window.setTimeout(r,ms)),
  update:s=>onRun(s,p),
 });
 let out;activeRun=run;
 try{out=await run.run({proposal_id:c.proposal_id,revision:c.revision,confirm:c.code})}
 catch{trading=null;signin=null;note='No answer yet. Ask in the chat for your trade status before you try again.';setTrade('failed',key);return}
 finally{if(activeRun===run)activeRun=null}
 signin=null;
 if(out.kind==='answer'){
  trading=null;const u=out.result;
  if(kindOf(u.data)==='error'){TRADE.phase='idle';TRADE.key=null;busy=false;tellRefused(key,u.data.error,u.data.message);current={kind:'error',data:u.data,proposal_id:p.proposal_id};render();return}
  if(u.data?.status==='requote_required')tellRefused(key,'REQUOTE_REQUIRED');
  TRADE.phase='done';busy=false;show(u.data,u.meta);return;
 }
 if(out.kind==='idle'){trading=null;TRADE.phase='idle';TRADE.key=null;busy=false;render();return}
 TRADE.phase=out.kind==='sending'?'sending':out.kind;busy=false;
 if(out.kind==='sending')note='Live updates paused. Ask in the chat for your trade status.';
 else if(out.kind==='failed'&&FAIL_NOTE[out.reason]){note=FAIL_NOTE[out.reason];tellRefused(key,out.reason)}
 if(out.data&&kindOf(out.data)==='receipt')show(out.data,null);else render();
}
/** Each step of the signing machine. Once the trade exists the card shows it as a receipt: one row per coin. */
function onRun(s,p){
 trading=s;TRADE.phase=s.phase==='idle'?'idle':s.phase;busy=IN_FLIGHT.has(TRADE.phase);
 if(!s.trade_id){render();return}
 if(s.via==='account'){
  if(s.step==='page')tell('signin',`page:${s.trade_id}`,PAGE_TOLD);
  // The trade left the page approved: this device has done the hand-off once.
  else if(s.step==='settle'&&typeof s.status==='string'&&s.status!=='signing'&&s.status!=='failed')markPageDevice();
 }
 if(s.answer&&s.answer.trade_id===s.trade_id){if(s.step==='settle'||s.answer.status!=='signing'){show(s.answer,null);return}}
 // Before the first trade_status: the execute_trade answer's coins, with the amounts from the quote.
 if(current?.kind!=='receipt'||current.data.trade_id!==s.trade_id){
  const quoted=new Map((p?.legs??[]).map(l=>[l.symbol,l.amount_in]));
  show({trade_id:s.trade_id,direction:s.first?.direction??p?.direction,status:'signing',received:[],xp_award:null,
   legs:(s.first?.legs??[]).map(l=>({symbol:l.symbol,status:'PENDING_DEPOSIT',amount_in:quoted.get(l.symbol)??null,amount_out:null,origin_tx:null,destination_tx:null,refund_reason:null}))},null);
  return;
 }
 render();
}
async function signinSend(){
 const g=signin;if(!g||g.wait)return;const email=g.email.trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){g.error='Type the email of your YEET account.';render();return}
 g.wait=true;g.error=null;render();
 try{await g.s.sendCode(email);g.stage='code';g.email=email}catch{g.error='The code couldn’t be sent. Check the email and try again.'}
 g.wait=false;render();
}
async function signinCode(){
 const g=signin;if(!g||g.wait)return;const code=g.code.trim();
 if(!/^[0-9]{6}$/.test(code)){g.error='Enter the 6-digit code from the email.';render();return}
 g.wait=true;g.error=null;render();
 try{const u=await g.s.login(g.email,code);
  if(!(await sameAccount(g.s,u))){try{await g.s.logout?.()}catch{/* the session is not used either way */}
   g.stage='email';g.code='';g.error=otherAccount();g.wait=false;
   tell('signin','mismatch','device_trusted: false. The code was for a different YEET account than the one connected to ChatGPT. The card dropped that session and asks for the connected account, or the YEET page.');render();return}
  signin=null;note='Confirmed. Your trade is on its way.';tell('signin','unlocked-trade','device_trusted: true. The person added this device to their trusted devices with the emailed code, and their trade is continuing in the card.');g.resolve();return}
 catch{g.error='That didn’t work. Check the code, or use a different email.'}
 g.wait=false;render();
}
function signinCancel(){const g=signin;signin=null;g?.reject(Error('cancelled'))}
/** The one press of the hand-off: the trade goes on, and finishes on the YEET page. */
function signinPage(){const g=signin;if(!g)return;signin=null;g.resolve('page')}
// Back in the chat (the page's sheet or tab was closed, or the app came forward): look at the trade at once.
const backInChat=()=>{if(!document.hidden)activeRun?.poke()};
document.addEventListener('visibilitychange',backInChat);window.addEventListener('focus',backInChat);
// The person's tap opens the page: openPage runs inside the tap (iOS keeps an open only then). If the host has no way
// to open it, or the open throws, the card says so and shows the link as text to copy; the error is never swallowed.
let pageErr=null;          // the page link that could not be opened here
//#if trade
async function reopenPage(url){
 pageErr=null;
 try{await openPage(url)}catch{try{await openLink(url)}catch{pageErr=url}}
 render();
}
// The page path ran out: a fresh quote for the same basket, the old trade left behind.
function freshQuote(id){if(!id)return;trading=null;pageErr=null;note=null;saveState({trade_id:undefined});refresh(id)}
const HINT='place'+'holder';   // the input's hint attribute
/** How the person would name what they hold: the host says the device type (window.openai.userAgent.device.type). */
function thisSurface(){
 const t=window.openai?.userAgent?.device?.type;
 return t==='mobile'?'This phone':t==='tablet'?'This tablet':t==='desktop'?'This computer':'This ChatGPT';
}
/** The trusted-devices step, only ever at a YEET or SKEET press: one question, one button, one code. The YEET page is
 *  always offered beside it, so nothing here says "not yet" without a button that gets the trade done. */
function signinBox(){
 const g=signin,b=mark(el('div','signin'),`signin:${g.stage}`);b.dataset.role='signin';
 const code=g.stage==='code',known=!!account?.email,shown=known?(account.masked??'your email'):g.email;
 if(known)g.email=account.email;
 const offer=`${thisSurface()} needs a one-time check to trade right here.`;
 const acts=el('div','acts-row');
 // The other way, under the primary "Email me a code": a text action, plainly second.
 const page=()=>{if(signerCfg.page){const o=el('button','tx signin-alt','Trade on the YEET page instead');o.type='button';o.onclick=signinPage;o.dataset.role='signin-other';b.append(o)}};
 const cancel=()=>{const x=button('ghost xs','Cancel',signinCancel);x.dataset.role='signin-cancel';acts.append(x)};
 const fail=()=>{if(g.error){const e=el('p','reason',g.error);e.setAttribute('role','alert');b.append(e)}};
 b.append(el('strong',null,'Trade right here'));
 // An account without an email (Google or Apple only): no code can be emailed here. The page trades, and trusts the device.
 if(!code&&account&&!known){
  b.append(mark(el('p','next','Finish this trade on the YEET page.'),'no-email'));
  if(signerCfg.page){const go=button('ink sm','Continue on the YEET page',signinPage);go.dataset.role='signin-page';const row=el('div','signin-row');row.append(go);b.append(row)}
  cancel();b.append(acts);return b}
 b.append(mark(el('p','next',code?`Enter the code we emailed to ${shown}.`:known?`${offer} We email you a code.`:`${offer} Use the email of your YEET account.`),'unlock-lead'));
 if(!code&&known){
  const go=button('ink sm',g.wait?'Sending…':'Email me a code',signinSend);go.disabled=g.wait;go.dataset.role='signin-send';const row=el('div','signin-row');row.append(go);b.append(row);
  fail();page();cancel();b.append(acts);return b}
 const f=el('input');f.id=code?'yc-device-code':'yc-device-email';
 const lab=el('label','signin-label',code?'6-digit code':'Your email');lab.htmlFor=f.id;b.append(lab);
 if(code){f.type='text';f.inputMode='numeric';f.maxLength=6;f.autocomplete='one-time-code';f.setAttribute(HINT,'123456');f.value=g.code;f.oninput=()=>{g.code=f.value}}
 else{f.type='email';f.inputMode='email';f.autocomplete='email';f.setAttribute(HINT,'you@example.com');f.value=g.email;f.oninput=()=>{g.email=f.value}}
 f.dataset.role=code?'signin-code':'signin-email';f.disabled=g.wait;
 f.onkeydown=e=>{if(e.key==='Enter')code?signinCode():signinSend()};
 const go=button('ink sm',g.wait?(code?'Checking…':'Sending…'):(code?'Confirm':'Email me a code'),code?signinCode:signinSend);go.disabled=g.wait;go.dataset.role=code?'signin-go':'signin-send';
 const row=el('div','signin-row');row.append(f,go);b.append(row);
 fail();
 if(code){const again=button('ghost xs','Send again',async()=>{if(g.wait)return;g.wait=true;g.error=null;render();try{await g.s.sendCode(g.email);note='We sent a new code.'}catch{g.error='The code couldn’t be sent. Try again.'}g.wait=false;render()});again.dataset.role='signin-again';again.disabled=g.wait;acts.append(again)}
 page();cancel();b.append(acts);
 return b;
}
//#end
async function requestQuote(args){
 if(quoting){queuedQuote=args;render();return}
 quoting=true;inlineError=null;render();
 let u;
 try{u=unwrap(await callTool('yeet_quote',args))}catch{u={data:{error:'TEMPORARILY_UNAVAILABLE'},meta:null}}
 quoting=false;
 if(queuedQuote){const next=queuedQuote;queuedQuote=null;requestQuote(next);return}
 if(kindOf(u.data)==='basket'){note=null;show(u.data,u.meta);return}
 if(current?.kind==='basket'){inlineError=typeof u.data?.error==='string'?u.data.error:'TEMPORARILY_UNAVAILABLE';inlineMessage=typeof u.data?.message==='string'?u.data.message:null;render();return}
 current={kind:'error',data:u.data,proposal_id:args.proposal_id};render();
}
function refresh(proposal_id){confirm=null;draft=null;amountDraft=null;hold=null;note=null;if(current?.kind!=='basket')current={kind:'waiting'};requestQuote({proposal_id})}
// Stepper rule: parts are a free ratio of whole numbers, 0 to 99 per coin; a coin's share is parts / sum(parts).
// "+" and "−" only change their own coin. A coin at 0 is dimmed and left out of the trade, and stays on the card.
function step(parts,i,delta){const p=parts.slice();const v=(p[i]??0)+delta;if(v<0||v>MAX_PARTS)return null;p[i]=v;return p}
function keepRoster(p){
 if(p.direction!=='yeet'){roster=null;return}
 const syms=p.legs.map(l=>safeSymbol(l.symbol)).filter(Boolean).slice(0,5);
 if(!roster||roster.proposal_id!==p.proposal_id){roster={proposal_id:p.proposal_id,symbols:syms};draft=null;amountDraft=null;hold=null;return}
 // Every coin in the new quote is on the card. Coins at 0 parts keep their place while there is room (5 rows),
 // the oldest first; a new coin takes the place of one at 0 parts, never of a coin in the trade.
 let room=5-syms.length;const was=roster.symbols,next=[];
 for(const s of was)if(syms.includes(s))next.push(s);else if(room>0){next.push(s);room-=1}
 for(const s of syms)if(!next.includes(s))next.push(s);
 if(draft){const at=new Map(was.map((s,k)=>[s,draft[k]]));draft=next.map(s=>at.has(s)?at.get(s):(p.legs.find(l=>l.symbol===s)?.parts??0))}
 roster.symbols=next;
}
const legOf=(p,sym)=>p.legs.find(l=>l.symbol===sym)||null;
function partsOf(p){return draft||(roster?roster.symbols.map(s=>legOf(p,s)?.parts??0):p.legs.map(l=>l.parts))}
// Money math in USDC micro-units, the same split the server makes: floor(total*parts/sum), remainder to the largest leg.
function micro(v){const m=typeof v==='string'?/^(0|[1-9][0-9]*)(?:\.([0-9]{1,6}))?$/.exec(v):null;return m?BigInt(m[1])*1000000n+BigInt((m[2]??'').padEnd(6,'0')):null}
function split(total,parts){
 const sum=parts.reduce((a,b)=>a+b,0);if(total===null||sum<=0)return null;
 const shares=parts.map(x=>total*BigInt(x)/BigInt(sum));let rest=total-shares.reduce((a,b)=>a+b,0n);
 let big=0;parts.forEach((x,k)=>{if(x>parts[big])big=k});shares[big]+=rest;return shares;
}
const usdMicro=raw=>usdFmt.format(Number(raw)/1e6);
// Rounded down to the cent, so a share just under the minimum never shows as the minimum itself.
const usdFloor=raw=>usdFmt.format(Number(raw/10000n)/100);
const listOf=a=>a.length<2?a.join(''):`${a.slice(0,-1).join(', ')} and ${a.at(-1)}`;
/** Why these parts can't be quoted, in words that say what to change; null when they can. */
function holdFor(p,parts,symbols,usdc=p.amount_usdc){
 const sum=parts.reduce((a,b)=>a+b,0);
 if(sum<=0)return {title:ERRORS.PARTS_EMPTY?.[0]??'Pick at least one coin',text:'Every coin is at 0 parts. Tap + on a coin to put it back in the basket.'};
 const min=micro(p.min_leg_usdc),total=micro(usdc),shares=split(total,parts);
 if(min===null||!shares)return null;
 const low=parts.map((x,k)=>k).filter(k=>parts[k]>0&&shares[k]<min);
 if(!low.length)return null;
 const fewest=Math.min(...low.map(k=>parts[k]));
 let need=(min*BigInt(sum)+BigInt(fewest)-1n)/BigInt(fewest);need=(need+9999n)/10000n*10000n;
 const names=low.map(k=>symbols[k]??'?');const one=names.length===1;
 const said=listOf(low.map(k=>`${symbols[k]??'?'} (${usdFloor(shares[k])})`));
 // An amount is only offered when one trade may hold it; above the per-trade limit, only the parts can fix it.
 const most=BigInt(Math.floor(capOf(p)*100))*10000n;
 const fix=need<=most?`, or raise the amount to at least ${usdMicro(need)}.`:` or set ${one?'it':'them'} to 0.`;
 return {title:ERRORS.AMOUNT_TOO_SMALL?.[0]??'A coin gets too little',
  text:`${said} ${one?'is':'are'} under the ${usdMicro(min)} minimum per coin. Give ${one?names[0]:'them'} more parts${need<=most?`, set ${one?'it':'them'} to 0`:''}${fix}`};
}
// What to ask yeet_quote for: the stepped parts and the new amount, each only when it was changed on the card.
function quoteArgs(p){return {proposal_id:p.proposal_id,...(draft?{legs:roster.symbols.map((s,k)=>({symbol:s,parts:draft[k]}))}:{}),...(amountDraft!==null?{amount_usdc:amountDraft}:{})}}
function onStep(i,delta){
 const p=current?.data;if(current?.kind!=='basket'||busy||!roster)return;
 const next=step(partsOf(p),i,delta);if(!next)return;
 draft=next;confirm=null;window.clearTimeout(expiryTimer);inlineError=null;
 hold=holdFor(p,next,roster.symbols,amountOf(p));
 if(hold){queuedQuote=null;render();return}
 requestQuote(quoteArgs(p));
}
// ---- Amount: chips and a field, 3 USDC per coin up to 25. ----------------------------------------------------
const amountOf=p=>amountDraft??p.amount_usdc;
/** The estimates at the amount and parts on the card. Until the new quote comes back, each coin's quoted estimate is
 *  scaled by its new USDC over its quoted USDC; a coin that had no USDC in the quote shows a dash. */
function estimates(p,parts){
 const qParts=roster?roster.symbols.map(s=>legOf(p,s)?.parts??0):p.legs.map(l=>l.parts);
 const same=amountDraft===null&&!draft;
 const was=split(micro(p.amount_usdc),qParts),now=same?was:split(micro(amountOf(p)),parts);
 const t=p.totals||{};let sum=0,known=true;
 const rows=(roster?roster.symbols.map(s=>legOf(p,s)):p.legs).map((l,k)=>{
  if(!l||!(parts[k]>0))return null;
  const f=same?1:was&&now&&was[k]>0n?Number(now[k])/Number(was[k]):NaN;
  const out=Number(l.est_out),usd=Number(l.est_out_usd);
  if(!Number.isFinite(f)||!DECIMAL.test(l.est_out??'')||!DECIMAL.test(l.est_out_usd??'')){known=false;return {amt:same?amount(l.est_out):null,usd:same?money(l.est_out_usd):null}}
  sum+=usd*f;return {amt:same?amount(l.est_out):amountNum(out*f),usd:same?money(l.est_out_usd):usdFmt.format(usd*f)};
 });
 const get=same?money(t.out_usd):known&&rows.some(Boolean)?usdFmt.format(sum):null;
 return {rows,get};
}
const trimAmount=n=>String(Math.round(n*100)/100);
/** The person's per-trade limit from the server (25, 100 or 500); 25 when the data carries none. */
function perTrade(p){const n=Number(p?.limits?.per_trade_usdc);return typeof p?.limits?.per_trade_usdc==='string'&&Number.isFinite(n)&&n>0?n:AMOUNT_MAX}
/** The most one buy may be: the per-trade limit, and never more than is left today. */
function capOf(p){const per=perTrade(p),raw=p?.limits?.left_today_usdc,left=Number(raw);return typeof raw==='string'&&Number.isFinite(left)&&left>=0?Math.min(per,Math.floor(left*100)/100):per}
/** The amount chips of a tier: Noob 10/15/20/25, Winner 25/50/75/100, VIP 50/100/250/500. */
const presetsOf=per=>per>=500?[50,100,250,500]:per>=100?[25,50,75,100]:[10,15,20,25];
function amountBounds(p,parts){
 const coins=Math.max(1,parts.filter(x=>x>0).length),leg=Number(p.min_leg_usdc)||3,cur=Number(p.amount_usdc)||0;
 let min=Math.ceil(leg*coins);if(cur>0&&cur<min)min=Math.max(1,Math.floor(cur));
 const cap=capOf(p);
 return {min,max:Math.max(cap,min),cap};
}
function touchAmount(){confirm=null;window.clearTimeout(expiryTimer);inlineError=null;note=null}
/** While digits are typed in the amount chip: repaint each coin's dollars, the total and what you get, in place. No quote yet. */
function onAmountInput(raw){
 const p=current?.data,ui=basketUi;if(current?.kind!=='basket'||p.direction==='skeet'||busy||!ui||!roster)return;
 const n=Number(raw);if(raw===''||!Number.isFinite(n))return;
 const v=Math.min(ui.bounds.max,Math.max(ui.bounds.min,Math.round(n*100)/100));
 touchAmount();amountDraft=trimAmount(v);if(ui.trade)ui.trade.disabled=true;if(ui.preview)ui.preview.disabled=true;
 for(const [c,x] of ui.chips)x.setAttribute('aria-pressed','false');ui.label?.classList.add('on');
 if(v!==n){if(ui.note)ui.note.textContent=`Pick an amount from ${ui.bounds.min} to ${ui.bounds.max} USDC.`;return}
 const parts=partsOf(p),shares=split(micro(amountDraft),parts),dir=Math.sign(v-(numIn(ui.total?.textContent)||0));
 const set=(node,text)=>{if(node&&node.textContent!==text){node.textContent=text;pulse(node,dir)}};
 ui.rows.forEach((r,i)=>{if(r&&parts[i]>0)set(r.usd,shares?usdMicro(shares[i]):'—')});
 set(ui.total,usdFmt.format(v));set(ui.pay,`${v.toFixed(2)} USDC`);
 const e=estimates(p,parts),syms=roster.symbols;
 for(const g of ui.gets?.children??[]){const k=g.dataset.k?.slice(4);const i=syms.indexOf(k);if(i>=0&&e.rows[i])set(g,`≈ ${e.rows[i].amt??'—'} ${k}`)}
 if(ui.mins)ui.mins.replaceChildren(el('span','num','—'));
 if(ui.note)ui.note.textContent='New amount. The quote updates when you leave the field.';
}
/** The field was left, or a chip was picked: ask for a quote at the new amount. */
function onAmountCommit(raw){
 const p=current?.data,ui=basketUi;if(current?.kind!=='basket'||p.direction==='skeet'||busy||!ui||!roster)return;
 if(raw!==undefined){const n=Number(raw);if(raw===''||!Number.isFinite(n)){amountDraft=null;render();return}
  touchAmount();amountDraft=trimAmount(Math.min(ui.bounds.max,Math.max(ui.bounds.min,n)))}
 if(amountDraft===null)return;
 hold=holdFor(p,partsOf(p),roster.symbols,amountDraft);
 if(hold){queuedQuote=null;render();return}
 requestQuote(quoteArgs(p));
}
function onAmountPick(v){if(current?.kind!=='basket'||busy)return;if(String(v)===String(amountOf(current.data))&&amountDraft===null)return;onAmountCommit(String(v))}
function poll(delay){
 window.clearTimeout(pollTimer);
 const id=state.trade_id;if(!id||!canCall()||polls>=POLL_MAX)return;
 if(trading?.trade_id===id&&IN_FLIGHT.has(TRADE.phase))return;   // the signing machine follows its own trade
 pollTimer=window.setTimeout(async()=>{
  polls+=1;let u;
  try{u=unwrap(await callTool('trade_status',{trade_id:id}))}catch{u=null}
  if(state.trade_id!==id)return;
  if(!u||kindOf(u.data)!=='receipt'){pollFailures+=1;if(pollFailures<3)poll(POLL_MS);else{note='Live updates paused. Ask in the chat for your trade status.';render()}return}
  pollFailures=0;note=null;show(u.data,u.meta);
 },delay);
}
// Holdings: SKEET sells the whole coin; YEET more opens a buy for that coin, and the slider on the basket sets how much.
async function fromHolding(tool,args,button){
 for(const b of button.parentElement?.querySelectorAll('button')??[button])b.disabled=true;
 button.classList.add('wait');const from=current;
 let u;try{u=unwrap(await callTool(tool,{request_id:newId(),...args}))}catch{u={data:{error:'TEMPORARILY_UNAVAILABLE'}}}
 back=from?.kind==='portfolio'?from:null;
 show(u.data,u.meta);
}
const skeet=(symbol,button)=>fromHolding('skeet_propose',{legs:[{symbol,percent:100}]},button);
const yeetMore=(symbol,button)=>fromHolding('yeet_propose',{amount_usdc:MORE_USDC,legs:[{symbol,parts:1}]},button);
function goBack(){if(!back||busy)return;current=back;back=null;peek=null;previewing=null;draft=null;amountDraft=null;hold=null;note=null;inlineError=null;window.clearTimeout(expiryTimer);render()}
// ---- Daily spin: the wheel card (src/wheel-card.js). It starts on the tap of its hub, the server draws, it lands on the coin it names ----
const BASE_XP=Number.isInteger(SPIN?.base_xp)?SPIN.base_xp:0;
/** The catalog's coins, for a wheel drawn before the server has named one (an older home block without stamps). */
// The wheel's coins before the server names them: meme coins only (no USDC, no SOL).
const CATALOG=Object.keys(COINS).filter(s=>s!=='USDC'&&s!=='SOL');
let wcard=null;
const spinsLeft=x=>Number.isInteger(x?.spins_available)?x.spins_available:x?.spin_available===true?1:0;
function wheelCard(){
 if(wcard)return wcard;
 wcard=WheelCard.createWheelCard({el,svg,cv,button,use,coinName,REDUCED,fair:Fair,logo:s=>s&&Object.hasOwn(LOGOS,s)?LOGOS[s]:null},{
  canCall,holdable,fairSent:id=>Object.hasOwn(fairSent,id)?fairSent[id]:null,
  busy(on){spinBusy=on;if(on)note=null;render()},
  async spin(mode){
   const lucky=mode==='lucky';
   const args=lucky?{lucky_id:luckyData?.lucky?.lucky_id}:fairArgs();
   let u;try{u=unwrap(await callTool(lucky?'lucky_spin':'daily_spin',args))}catch{u={data:{error:'TEMPORARILY_UNAVAILABLE'}}}
   const k=kindOf(u.data);
   if(k===(lucky?'lucky':'spin'))return {data:u.data};
   // A refused fair spin: the commitment this card holds is stale (used from the chat, or a new day). Drop it so the
   // next tap spins without one (the server then commits, picks the seed and says so) instead of failing again.
   if(!lucky&&args.spin_id){fairNext=null;fairFromSpin=true}
   return {error:typeof u.data?.error==='string'&&Object.hasOwn(ERRORS,u.data.error)?u.data.error:'TEMPORARILY_UNAVAILABLE'};
  },
  landed(data){spinBusy=false;tellSpin(data);show(data,null)},
  failed(code){spinBusy=false;note=ERRORS[code]?.[0]??ERRORS.TEMPORARILY_UNAVAILABLE[0];render()},
  // The lucky wheel's offer opens a normal YEET quote for the landed coin; the trade itself is the basket's tap.
  yeet(offer,b){fromHolding('yeet_propose',{amount_usdc:offer.amount_usdc,legs:[{symbol:offer.coin,parts:1}],lucky_id:offer.lucky_id},b)},
 });
 return wcard;
}
// The fair wheel (docs/FAIR-WHEEL.md): the commitment of the next spin, from the xp block until a spin in this card
// names the next one; the card's own seed for it, kept so the Verify disclosure can check what came back.
let fairNext=null,fairFromSpin=false;const fairSent={};
// Only the views with the daily wheel (PARTS.daily) spin it, so only they carry its arguments.
//#if daily
function fairSeed(){
 const c=window.crypto;if(!c||typeof c.getRandomValues!=='function')return null;
 const b=new Uint8Array(16);c.getRandomValues(b);return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
}
/** daily_spin's arguments: {spin_id, client_seed} when a commitment was published, else none (an older server). */
function fairArgs(){
 const f=WheelCard.logic.cleanFairNext(fairNext);if(!f)return {};
 const seed=Object.hasOwn(fairSent,f.spin_id)?fairSent[f.spin_id].client_seed:fairSeed();if(!seed)return {};
 fairSent[f.spin_id]={commitment:f.commitment,client_seed:seed};
 return {spin_id:f.spin_id,client_seed:seed};
}
//#end
/** A spin the person just made, for the model: the coin, the XP, the stamp count, the streak, an extra spin. */
//#if wheel
//#end
function tellSpin(d){
 const L=WheelCard.logic.normalizeLucky(d);
 if(L){if(L.coin)tell('lucky',`lucky:${L.lucky_id}`,`The lucky wheel landed on ${L.coin}. The offer on the card: YEET ${L.amount_usdc} USDC into ${L.coin} for a bonus daily spin and a ${L.coin} stamp.`);return}
 if(!Number.isInteger(d?.xp_won))return;
 const s=d.stamp&&safeSymbol(d.stamp.coin)?d.stamp:null,left=Number.isInteger(d.spins_available)?d.spins_available:0;
 const stamp=s?` and a ${s.coin} stamp, ${s.filled} of ${s.slots} on their ${s.coin} card${s.set_completed?` (the set is complete${d.set_bonus_xp>0?`, ${d.set_bonus_xp} bonus XP`:''})`:''}`:'';
 const extra=left>0?`${left} extra spin${left===1?'':'s'} earned and waiting${d.extra_spin_reason==='streak_milestone'?' (streak milestone)':d.extra_spin_reason==='trade_bonus'?' (bonus from their YEET)':''}`:'no extra spin';
 // A spin that landed and today's spins done: the report says so.
 const remind=Number.isInteger(d.streak_days)&&left===0?` Today's spins are done.`:'';
 tell('spin',`spin:${d.next_spin_at}:${d.total}`,`Daily check-in done. The wheel${s?` landed on ${s.coin}:`:' paid'} ${d.xp_won} XP${stamp}. Streak: ${d.streak_days} day${d.streak_days===1?'':'s'}; ${extra}; ${Number(d.total).toLocaleString('en-US')} XP in all.${remind}`);
}
/** The wheel card for what the card holds now: the home xp block, today's last spin, a lucky wheel. */
function wheelSection(xp){
 const w=wheelCard();
 if(!fairFromSpin)fairNext=xp&&typeof xp==='object'?xp.fair_next??null:null;
 w.sync(WheelCard.logic.modelOf({xp,spin:spinWon,lucky:luckyData,busy:spinBusy,base:BASE_XP,streakBonus:SPIN?.streak_bonus_xp,fallbackCoins:CATALOG,note}));
 return w.node;
}
// A reopened home card whose spins are used up: the server returns today's latest spin again, shown at rest.
// With a spin left, daily_spin would use it, so it is only called on a deliberate spin.
async function recallSpin(){
 if(spinRecalled||spinWon||!canCall())return;spinRecalled=true;
 let u;try{u=unwrap(await callTool('daily_spin',{}))}catch{return}
 if(kindOf(u.data)==='spin'&&!spinWon)show(u.data,null);
}

// ---- Formatting: amounts arrive as decimal strings and are only displayed --------------------------
const usdFmt=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2});
function money(v){if(typeof v!=='string'||!DECIMAL.test(v))return null;const n=Number(v);return Number.isFinite(n)?usdFmt.format(n):null}
function amount(v){
 if(typeof v!=='string'||!DECIMAL.test(v))return null;return amountNum(Number(v));
}
function amountNum(n){
 if(!Number.isFinite(n))return null;
 const a=Math.abs(n);const opts=a>=1000?{maximumFractionDigits:0}:a>=1?{maximumFractionDigits:2}:{maximumSignificantDigits:4};
 return new Intl.NumberFormat('en-US',opts).format(n);
}
function pct(n){return typeof n==='number'&&Number.isFinite(n)?`${n.toFixed(n<10?1:0)}%`:null}
/** The buy caps of the person's XP tier, quietly: "Winner · $320.00 left today". Sells are never capped. */
const TIERS=new Set(['Noob','Winner','VIP']);
function limitsLine(l){const left=money(l?.left_today_usdc);return l&&TIERS.has(l.tier)&&left?`${l.tier} · ${left} left today`:null}
function clock(iso){const t=new Date(iso);return Number.isFinite(t.getTime())?new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'}).format(t):null}
function safeSymbol(s){return typeof s==='string'&&SYMBOL.test(s)?s:null}
function coinName(s){return s&&Object.hasOwn(COINS,s)?COINS[s]:null}
function txUrl(hash,chain){if(chain==='base'&&EVM_TX.test(hash))return `https://basescan.org/tx/${hash}`;if(chain==='solana'&&SOL_TX.test(hash))return `https://solscan.io/tx/${hash}`;return null}
function safeUrl(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&EXPLORERS.has(u.hostname)?u.href:null}catch{return null}}
// Where to add funds: any https page without credentials (the server names it; the card only opens it on a tap).
function fundUrl(v){if(typeof v!=='string'||v.length>2048||/\s/.test(v))return null;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}}

// ---- Brand parts, lifted from apps/landing/ui.js and brand/kit.html: outlines, icons, coin chips, living buttons ----
// ---- Parts: the markup of the round-3 Marlin cards (yeet-brand3-marlin, "In ChatGPT"), built as DOM -----------
const use=(id,cls)=>{const s=svg('svg',{'aria-hidden':'true',focusable:'false'},[svg('use',{href:`#${id}`})]);if(cls)s.setAttribute('class',cls);return s};
const MARK_OF={yeet:'i-bolt',skeet:'i-target'};
function brandMark(which,cls){const b=BRAND[which];const s=svg('svg',{viewBox:b.box,'aria-hidden':'true',focusable:'false'},[svg('path',{d:b.d})]);s.setAttribute('class',cls);return s}
// Display type outlines (Archivo), used by the share picture only.
function shift(d,dx){return d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g,(m,x,y)=>`${Math.round((+x+dx)*10)/10} ${y}`)}
function setLine(set,text,track,kern){
 let x=0,d='',prev='';
 for(const ch of text){const g=set[ch];if(!g){x+=TYPE.space;prev='';continue}
  if(kern&&prev&&TYPE.kern[prev+ch])x+=TYPE.kern[prev+ch];
  d+=shift(g[1],x);x+=g[0]+track;prev=ch}
 return {d,w:x-track};
}
const COIN_FILL=['#FFB238','#F27BB3','#9C84FF','#38D1C0','#E3A86B'];
function coinFill(symbol){let h=0;for(const ch of symbol||'?')h=(h*31+ch.charCodeAt(0))>>>0;return COIN_FILL[h%5]}
/** A coin's own logo (src/coin-logos.json); a coin without one gets its first letter on a disc. */
function cv(symbol){
 const s=el('span','cv');s.setAttribute('aria-hidden','true');const src=symbol&&Object.hasOwn(LOGOS,symbol)?LOGOS[symbol]:null;
 if(src){const i=el('img');i.src=src;i.alt='';i.decoding='async';s.append(i)}
 else{s.classList.add('nologo');s.textContent=symbol?symbol.slice(0,1):'?';s.style.background=coinFill(symbol)}
 return s;
}
/** Marlin's button: <button class="btn …"><span class="bl"><span>text</span><svg class="ic"/></span></button>. */
function button(cls,text,onclick,iconId){
 const b=el('button',`btn ${cls}`);b.type='button';const bl=el('span','bl');bl.append(el('span',null,text));if(iconId)bl.append(use(iconId,'ic'));b.append(bl);
 if(onclick)b.onclick=e=>{b.classList.remove('again');void b.offsetWidth;b.classList.add('again');onclick(e)};
 return b;
}
// Add funds: the host opens it (ui/open-link, then window.openai.openExternal); with neither, it is a plain link.
function fundButton(url){
 const a=el('a','btn yeet md wide run cta');const bl=el('span','bl');bl.append(el('span',null,'Add funds'));a.append(bl);
 a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.dataset.role='fund';
 a.onclick=async e=>{if(!host.canOpen&&typeof window.openai?.openExternal!=='function')return;e.preventDefault();try{await openLink(url)}catch{note='This link couldn’t open here.';render()}};
 const box=el('div','acts-row');box.append(a);return mark(box,'fund');
}
function link(text,url){const a=el('a','tx',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.onclick=async e=>{e.preventDefault();try{await openLink(url)}catch{note='This link couldn’t open here.';render()}};return a}
/** A card: <section class="yc"> with Marlin's head (title left, the mono meta right). */
function card(cls,title,meta){
 const c=el('section',`yc${cls?` ${cls}`:''}`);
 if(title||meta){const h=el('div','yc-h');if(title)h.append(el('span','tt',title));if(meta)h.append(el('span','meta',meta));c.append(mark(h,'head',true))}
 return c;
}
/** The small line a card from an older build carries: where to refresh the app in ChatGPT, opened through the host. */
function refreshLine(){
 const p=mark(el('p','fine refresh'),'refresh-app');p.dataset.role='refresh-app';
 const a=link(APP.refresh_label,APP.manage_url);a.dataset.role='refresh-link';a.setAttribute('title',APP.refresh_steps);
 p.append(document.createTextNode('YEET was updated. '),a);return p;
}
function noteLine(text){const n=el('p','next note',text);n.setAttribute('role','status');return mark(n,'note',true)}
/** The footnote on every card that talks about winning (the wheel, XP, the boards, the win code, a win). Small type. */
const NO_GUARANTEE='*winning is not guaranteed.';
function noGuarantee(){const p=mark(el('p','fine no-guarantee',NO_GUARANTEE),'no-guarantee',true);p.dataset.role='no-guarantee';return p}
function alertBox(title,text,key){const b=mark(el('div','yc-alert'),key);b.setAttribute('role','alert');b.append(el('strong',null,title),el('span',null,text));return b}
/** A number that pulses when it changes (Marlin's .num). */
const num=(cls,text,k)=>{const n=el('span',`num${cls?` ${cls}`:''}`,text);if(k)mark(n,k,true);return n};
function kvRow(dt,...dd){const d=el('div');const v=el('dd');v.append(...dd);d.append(el('dt',null,dt),v);return d}
/** Marlin's split of the parts into whole percent that add up to 100 (largest remainder). */
function lr(vals,total){const tot=vals.reduce((a,b)=>a+b,0)||1;const raw=vals.map(v=>v/tot*total),fl=raw.map(Math.floor);let rem=total-fl.reduce((a,b)=>a+b,0);
 raw.map((r,i)=>[r-fl[i],i]).sort((a,b)=>b[0]-a[0]).forEach(([,i])=>{if(rem>0&&vals[i]>0){fl[i]++;rem--}});return fl}
const pctOf=(parts,i)=>`${parts.some(x=>x>0)?lr(parts,100)[i]:0}%`;
// Marlin's pulse and count-up.
function pulse(n,dir){n.classList.remove('pu','pd','pz');void n.offsetWidth;n.classList.add(dir>0?'pu':dir<0?'pd':'pz')}
const numIn=t=>{const m=/-?[0-9][0-9,]*(?:\.[0-9]+)?/.exec(String(t).replace(/−/g,'-'));return m?Number(m[0].replaceAll(',','')):NaN};
function windup(n,to,o={}){
 if(REDUCED||typeof window.requestAnimationFrame!=='function')return;
 const dur=o.dur||1100,pre=o.pre??'+',suf=o.suf||'',final=n.textContent;
 n.classList.remove('land','pu','pd','pz');n.classList.add('winding');const t0=window.performance?.now?.()??0;
 const f=t=>{if(!n.isConnected)return;const k=Math.min(1,((t??t0+dur)-t0)/dur);const e=k<1?1-Math.pow(2,-9*k):1;
  n.textContent=k<1?pre+Math.round(to*e).toLocaleString('en-US')+suf:final;
  if(k<1)window.requestAnimationFrame(f);else{n.classList.remove('winding');void n.offsetWidth;n.classList.add('land')}};
 window.requestAnimationFrame(f);
}

// ---- The trade button: one small state drives its label and look ---------------------------------------------
// idle → preparing (sign-in when needed, execute_trade) → signing (the person's wallet, in the card or on the YEET page)
// → sending (submit_trade_signature, then trade_status until every coin is final) → done | failed. src/trade-signing.js
// runs the steps; the button shows them until the trade exists, then the receipt shows each coin.
// The person never reads the word for what their wallet does in between (owner, voice 39611: "They just press the yeet
// button"): the phases read Sending and On its way.
//
// Press and hold: nothing that moves funds runs on a single tap. The fill runs HOLD_MS; letting go early, leaving the
// button, moving more than HOLD_MOVE px or a scroll (pointercancel) cancels. Space or Enter held down works the same.
// An activation with no pointer and no key behind it (a screen reader) arms the button; a second one within ARM_MS runs it.
const HOLD_MS=800,HOLD_MOVE=12,ARM_MS=6000;
function holdable(b,run,what){
 const fill=el('span','hold-fill');fill.setAttribute('aria-hidden','true');b.prepend(fill);b.classList.add('hold');b.style.setProperty('--hold',`${HOLD_MS}ms`);
 const hint=el('p','hold-hint',`Press and hold to ${what}`);hint.dataset.role='hold-hint';b.hint=hint;
 const label=`Press and hold to ${what}`;b.setAttribute('aria-label',label);
 let timer=null,at=null,armed=0,fired=0;
 const stop=()=>{window.clearTimeout(timer);timer=null;at=null;b.classList.remove('holding')};
 const fire=()=>{stop();fired=now();armed=0;run()};
 const start=p=>{if(b.disabled||timer!==null)return;at=p;hint.classList.remove('nudge');b.classList.add('holding');timer=window.setTimeout(fire,HOLD_MS)};
 b.addEventListener('pointerdown',e=>{if(e.button>0)return;start({x:e.clientX||0,y:e.clientY||0})});
 b.addEventListener('pointermove',e=>{if(at&&Math.hypot((e.clientX||0)-at.x,(e.clientY||0)-at.y)>HOLD_MOVE)stop()});
 for(const ev of ['pointerup','pointercancel','pointerleave','blur'])b.addEventListener(ev,stop);
 b.addEventListener('contextmenu',e=>e.preventDefault());
 b.addEventListener('keydown',e=>{if(e.key!==' '&&e.key!=='Enter')return;e.preventDefault();if(!e.repeat)start(null)});
 b.addEventListener('keyup',e=>{if(e.key!==' '&&e.key!=='Enter')return;e.preventDefault();stop()});
 b.onclick=e=>{
  e.preventDefault();if(b.disabled||now()-fired<1000)return;
  // A short tap or click: say what to do. No pointer and no key: arm, then run on the second activation.
  if(e.detail>0){hint.classList.remove('nudge');void hint.offsetWidth;hint.classList.add('nudge');return}
  if(now()-armed<ARM_MS){fire();return}
  armed=now();hint.textContent=`Activate again to ${what}`;b.setAttribute('aria-label',`Activate again to ${what}`);hint.setAttribute('role','status');
  window.setTimeout(()=>{if(now()-armed>=ARM_MS){hint.textContent=label;b.setAttribute('aria-label',label)}},ARM_MS);
 };
 return b;
}
const TRADE={phase:'idle',key:null};
const TRADE_LABEL={preparing:'Getting it ready…',signing:'Sending…',sending:'On its way…',done:'Sent',failed:'No answer yet'};
const IN_FLIGHT=new Set(['preparing','signing','sending']);
function setTrade(phase,key=TRADE.key){TRADE.phase=phase;TRADE.key=key;busy=IN_FLIGHT.has(phase);render()}
function tradeButton(p,live){
 const skeet=p.direction==='skeet',ph=TRADE.phase;
 const look={preparing:' charging',sending:' charging',signing:' signing',done:' okb',failed:' spent'}[ph]??'';
 const label=ph==='idle'?(skeet?'SKEET':'YEET'):ph==="failed"&&trading?.reason?'Didn’t go through':TRADE_LABEL[ph];
 const b=button(`${skeet?'skeet':'yeet'} lg wide run cta${look}`,label,null,ph==='done'?'i-check':MARK_OF[skeet?'skeet':'yeet']);
 if(look===' charging')b.prepend(el('span','chgbar'));
 b.disabled=ph==='idle'?!live:true;b.dataset.role='trade';b.dataset.phase=ph;
 if(ph!=='idle')return b;
 // Two modes, decided before the person touches it. The card can finish the trade itself (the wallet is unlocked
 // here, or unlocks with the emailed code): press and hold. The trade finishes on the YEET page (pageMode): the
 // same button, a plain tap that only makes the trade and opens the page; the press and hold is there.
 if(pageMode()){
  b.dataset.mode='page';
  b.setAttribute('aria-label',`${skeet?'SKEET':'YEET'}. ${PAGE_HINT}`);
  const hint=el('p','hold-hint',PAGE_HINT);hint.dataset.role='page-hint';b.hint=hint;
  b.onclick=e=>{e.preventDefault();if(!b.disabled)tap()};
  return b}
 b.dataset.mode='hold';holdable(b,()=>tap(),skeet?'SKEET':'YEET');
 return b;
}

// ---- Share: a 1200 x 630 picture drawn on a canvas. The logo, the coins and yeet.win; never an address or a balance. ----
function shareScene(){
 const c=current;if(!c||typeof document.createElement('canvas').getContext!=='function')return null;
 if(c.kind==='receipt'&&(c.data.status==='success'||c.data.status==='partial')){
  const t=c.data,skeet=t.direction==='skeet';
  const coins=skeet?(Array.isArray(t.legs)?t.legs:[]).filter(l=>l?.status==='SUCCESS').map(l=>safeSymbol(l.symbol)).filter(Boolean)
   :(Array.isArray(t.received)?t.received:[]).map(r=>safeSymbol(r?.symbol)).filter(Boolean);
  return coins.length?{lines:skeet?['Cashed','out.']:['I got a','win.'],coins,fine:!skeet}:null;
 }
 if(c.kind==='portfolio'){
  const coins=(Array.isArray(c.data.solana?.holdings)?c.data.solana.holdings:[]).map(h=>safeSymbol(h?.symbol)).filter(Boolean);
  return coins.length?{lines:['My','coins.'],coins}:null;
 }
 return null;
}
function paintShare(cv,scene){
 let ctx=null;try{ctx=cv.getContext('2d')}catch{/* no canvas here */}
 if(!ctx||typeof window.Path2D!=='function'||!TYPE)return false;
 const W=1200,H=630,TAU=Math.PI*2,RAD=Math.PI/180;cv.width=W;cv.height=H;
 const outline=(d,x,y,k,fill)=>{ctx.save();ctx.translate(x,y);ctx.scale(k,k);ctx.fillStyle=fill;ctx.fill(new window.Path2D(d));ctx.restore()};
 const disc=(x,y,r,fill)=>{ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fillStyle=fill;ctx.fill()};
 let g=ctx.createLinearGradient(0,0,W,0);g.addColorStop(.2,'#06071C');g.addColorStop(.7,'#1820C4');g.addColorStop(1,'#2430FF');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 // The wheel, cut off at the right edge, under the dark side of the ground.
 const cx=1152,cy=269,r=408;disc(cx,cy,r+26,'#FFE03A');disc(cx,cy,r+19,'#0F1240');
 ['#FFE03A','#2430FF','#EEF0FF','#1820C4','#FF4D8D','#4A55FF','#FFE03A','#2430FF','#EEF0FF','#1820C4','#22E27A','#4A55FF'].forEach((c,i)=>{
  ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,r,(i*30-98)*RAD,(i*30-68)*RAD);ctx.closePath();ctx.fillStyle=c;ctx.fill()});
 disc(cx,cy,74,'#FFE03A');disc(cx,cy,64,'#0F1240');outline(BRAND.mark.d,cx-40,cy-40,2.5,'#FFE03A');
 ctx.save();ctx.beginPath();ctx.arc(cx,cy,r+27,0,TAU);ctx.clip();
 g=ctx.createLinearGradient(700,0,1060,0);g.addColorStop(0,'rgba(6,7,28,.9)');g.addColorStop(1,'rgba(6,7,28,0)');ctx.fillStyle=g;ctx.fillRect(690,0,380,H);ctx.restore();
 for(const [x,y,s,c] of [[628,92,15,'#FFFFFF'],[548,214,10,'#FFE03A'],[664,402,13,'#FFFFFF'],[452,84,9,'#FFFFFF'],[600,566,11,'#FFE03A']]){
  ctx.beginPath();[[0,-1],[.2,-.2],[1,0],[.2,.2],[0,1],[-.2,.2],[-1,0],[-.2,-.2]].forEach(([a,b],i)=>ctx[i?'lineTo':'moveTo'](x+a*s,y+b*s));ctx.closePath();ctx.fillStyle=c;ctx.fill()}
 // The wordmark.
 const [lx,ly,,lh]=BRAND.logo.box.split(/[ ,]+/).map(Number),lk=66/lh;outline(BRAND.logo.d,72-lx*lk,60-ly*lk,lk,'#FFFFFF');
 // Two lines of display type, the last one yellow.
 const set=scene.lines.map(t=>setLine(TYPE.wide,t,-34,true));const k=Math.min(.144,600/Math.max(...set.map(L=>L.w)));
 set.forEach((L,i)=>outline(L.d,72,184+i*124*(k/.144)+(.144-k)*500,k,i===set.length-1?'#FFE03A':'#FFFFFF'));
 // The coins, then the address of the site.
 const coins=scene.coins.slice(0,5);
 coins.forEach((sym,i)=>{const x=114+i*98,y=520;disc(x,y,44,'#0F1240');disc(x,y,38,coinFill(sym));
  ctx.fillStyle='#0F1240';ctx.font='italic 900 25px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(sym.slice(0,3),x,y+1)});
 if(scene.coins.length>coins.length){ctx.fillStyle='#F4F5FF';ctx.font='800 30px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(`+${scene.coins.length-coins.length}`,114+coins.length*98-34,521)}
 const U=setLine(TYPE.wide,'yeet.win',-34,true),uk=.034,pw=U.w*uk+52,px=W-72-pw,py=488,ph=64;
 const pill=(x,y,w,h,fill)=>{const q=h/2;ctx.beginPath();ctx.moveTo(x+q,y);ctx.lineTo(x+w-q,y);ctx.arc(x+w-q,y+q,q,-Math.PI/2,Math.PI/2);ctx.lineTo(x+q,y+h);ctx.arc(x+q,y+q,q,Math.PI/2,Math.PI*1.5);ctx.closePath();ctx.fillStyle=fill;ctx.fill()};
 pill(px-5,py-5,pw+10,ph+10,'#0F1240');pill(px,py,pw,ph,'#FFE03A');outline(U.d,px+26,py+ph/2-TYPE.em*uk*.56,uk,'#0F1240');
 // A picture that says "win" carries the footnote, in small type.
 if(scene.fine){ctx.fillStyle='rgba(244,245,255,.72)';ctx.font='600 20px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif';ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.fillText(NO_GUARANTEE,72,606)}
 return true;
}
async function sendPicture(mode,cv){
 let blob=null;try{blob=await new Promise(done=>cv.toBlob(done,'image/png'))}catch{/* handled below */}
 if(!blob){shareSay='This picture can’t be saved here. Take a screenshot of it.';render();return}
 const nav=window.navigator;
 if(mode==='share'){
  try{const file=new window.File([blob],'yeet-win.png',{type:'image/png'});const data={files:[file],title:'YEET',text:'yeet.win'};
   if(typeof nav.canShare==='function'&&!nav.canShare(data))throw Error('unsupported');
   await nav.share(data);return}
  catch(e){if(e?.name==='AbortError')return}
 }
 try{const url=window.URL.createObjectURL(blob);const a=el('a');a.href=url;a.download='yeet-win.png';a.rel='noopener';document.body.append(a);a.click();a.remove();
  window.setTimeout(()=>window.URL.revokeObjectURL(url),60000);shareSay='Saved as yeet-win.png. If no download starts, take a screenshot of it.'}
 catch{shareSay='This picture can’t be saved here. Take a screenshot of it.'}
 render();
}
function shareButton(){const b=button('ghost sm',shareOpen?'Close':'Share',()=>{shareOpen=!shareOpen;shareSay=null;render()},null);b.dataset.role='share';b.setAttribute('aria-expanded',String(shareOpen));return b}
function sharePanel(scene){
 const box=mark(el('div','share-panel'),'share');const cv=el('canvas');cv.setAttribute('role','img');cv.setAttribute('aria-label',`YEET share picture: ${scene.lines.join(' ')} ${listOf(scene.coins.slice(0,5))}`);
 box.append(cv);
 if(!paintShare(cv,scene)){cv.remove();box.append(el('p','next','A picture can’t be made in this window.'));return box}
 const acts=el('div','acts-row');
 if(typeof window.navigator?.share==='function'){const s=button('ink sm','Share picture',()=>sendPicture('share',cv));s.dataset.role='share-send';acts.append(s)}
 const save=button('ink sm','Save picture',()=>sendPicture('save',cv));save.dataset.role='share-save';acts.append(save);
 box.append(acts);if(shareSay)box.append(el('p','next',shareSay));
 return box;
}

// ---- Views -------------------------------------------------------------------------------------
const WARN={COST_HIGH:'Cost is above 3%',LEG_SMALL:'One coin is near the minimum',BALANCE_LOW:'Not enough funds yet',SIGNER_MISSING:'Wallet needs set-up'};
/** Marlin's route: USDC, the swap, the coins (the other way for a SKEET). No network and no wallet is named: the middle
 *  says how far the trade is (`say`: Quote, On its way, Swapping, Landed, Refunded ...). The dashes run while a trade runs. */
function route(direction,symbols,state,say){
 const skeet=direction==='skeet';const box=mark(el('div','route'),'route');box.dataset.state=state;box.dataset.direction=skeet?'skeet':'yeet';
 const n=symbols.length,what=n===1?symbols[0]:`${n} coins`;box.setAttribute('aria-label',`${skeet?`${what} to USDC`:`USDC to ${what}`}: ${say}`);
 const node=(ic,title,sub)=>{const d=el('div','node');d.append(ic,el('b',null,title),document.createTextNode(sub));return d};
 const logo=sym=>{const i=el('i','cvi');i.append(cv(sym));return i};
 const wire=()=>{const w=el('div','wire');w.append(el('i'));return w};
 const swap=el('i');swap.append(use('c-swap'));const mid=node(swap,'Swap',say);
 const usdc=()=>node(logo('USDC'),'USDC',skeet?'You get':'You pay'),coins=()=>node(logo(symbols[0]),what,skeet?'You sell':'You get');
 box.append(skeet?coins():usdc(),wire(),mid,wire(),skeet?usdc():coins());
 return box;
}
// Measured trades land in 2 to 3 minutes. A server estimate is never shown as seconds; only a longer one changes the words.
const landsIn=s=>Number.isInteger(s)&&s>=240?`About ${Math.round(s/60)} minutes`:'Usually 2 to 3 minutes';
// One card that changes in place. Edit: the amount, the coins with their share (a stepper per coin when there are
// several), and "Preview YEET". Preview YEET locks the shares: each stepper gives way to that coin's estimated output,
// and the button becomes the press-and-hold YEET button. "Change" unlocks them and drops the quote. A quote that ran
// out is fetched again first; the card locks when it comes back, and stays in edit if it does not.
function openPreview(p){
 if(busy||quoting||draft||amountDraft!==null||hold)return;note=null;inlineError=null;
 if(canTap(p)||!canCall()){peek=p.proposal_id;render();return}
 previewing=p.proposal_id;refresh(p.proposal_id);
}
function closePreview(){if(busy)return;peek=null;previewing=null;confirm=null;window.clearTimeout(expiryTimer);note=null;render()}
function renderBasket(p){
 const skeet=p.direction==='skeet';
 if(!skeet&&(!roster||roster.proposal_id!==p.proposal_id))keepRoster(p);
 if(previewing&&!quoting)previewing=null;
 const parts=skeet?[]:partsOf(p);
 const rows=skeet?p.legs.slice(0,5).map(l=>({sym:safeSymbol(l.symbol),leg:l})):roster.symbols.map(s=>({sym:s,leg:legOf(p,s)}));
 const traded=rows.filter((r,i)=>skeet||parts[i]>0).map(r=>r.sym).filter(Boolean);
 const sum=parts.reduce((a,b)=>a+b,0),amt=amountOf(p),shares=skeet?null:split(micro(amt),parts);
 const t=p.totals||{},key=`${p.proposal_id}:${p.revision}`;
 // Locked: Preview YEET was tapped, or a trade runs, asks for a sign-in, or shows its outcome on the button.
 const locked=peek===p.proposal_id||busy||(!!signin||TRADE.phase!=='idle')&&TRADE.key===key;
 const multi=!skeet&&rows.length>1;
 const n=traded.length,verb=skeet?'SKEET':'YEET';
 const c=card(locked?'basket locked':'basket',skeet?'SKEET to USDC':'Your basket',`${n} coin${n===1?'':'s'}`);
 c.dataset.direction=skeet?'skeet':'yeet';c.dataset.step=locked?'preview':'edit';
 const ui={rows:[],gets:null,pay:null,total:null,trade:null,preview:null,note:null,field:null,chips:[],bounds:null,mins:null};
 const short=!skeet&&(Array.isArray(p.warnings)?p.warnings:[]).includes('BALANCE_LOW');
 // What you spend (a SKEET: what you get), large and labelled.
 {const s=mark(el('div','spend'),'spend');s.dataset.role='spend';
  const v=skeet?mark(el('b','num',`≈ ${money(t.out_usd)??'—'}`),'total',true):mark(el('b','num',usdFmt.format(Number(amt)||0)),'total',true);
  s.append(el('span','lbl',skeet?'You get':'You spend'),v);if(!skeet)ui.total=v;c.append(s)}
 if(!skeet&&!locked){
  // Amount: three of Marlin's chips, the fourth one takes any amount. The parts stay; the quote follows.
  const b=amountBounds(p,parts),cur=Number(amt)||0;ui.bounds=b;
  const box=mark(el('div','amts'),'amts');box.setAttribute('role','group');box.setAttribute('aria-label','Amount');
  // The chips follow the person's tier and never offer more than is left today; with four, the one beside the quoted amount gives way.
  const presets=presetsOf(perTrade(p)).filter(v=>v>=b.min&&v<=b.cap);if(presets.length>3)presets.splice(cur===presets[2]?1:2,1);
  const off=busy||!canCall();
  for(const v of presets){const x=el('button',null,`$${v}`);x.type='button';x.setAttribute('aria-pressed',String(v===cur));x.disabled=off;x.onclick=()=>onAmountPick(v);box.append(x);ui.chips.push([v,x])}
  const lab=el('label',presets.includes(cur)?null:'on');lab.append(el('span',null,'$'));
  const f=el('input');f.type='number';f.inputMode='decimal';f.min=String(b.min);f.max=String(b.max);f.step='0.5';f.value=presets.includes(cur)?'':trimAmount(cur);
  const hint=el('span','hint','Other');hint.setAttribute('aria-hidden','true');lab.classList.toggle('empty',f.value==='');
  f.setAttribute('aria-label','Amount in USDC');f.dataset.role='amount';f.disabled=off;
  f.oninput=()=>{lab.classList.toggle('empty',f.value==='');onAmountInput(f.value)};f.onchange=()=>onAmountCommit(f.value);
  lab.append(f,hint);box.append(lab);ui.field=f;ui.label=lab;c.append(box);
  const cap=limitsLine(p.limits);if(cap)c.append(mark(el('p','fine caps',cap),'caps',true));
 }
 const ests=!skeet&&locked?estimates(p,parts):null;
 const head=el('div','rows-h');head.append(el('span',null,'Coins'),el('span',null,skeet?'You sell':locked?'You get':multi?'Parts':'Share'));c.append(head);
 const list=el('div','rows');
 rows.forEach(({sym,leg:l},i)=>{
  const zero=!skeet&&parts[i]===0;if(locked&&zero)return;
  const r=mark(el('div',zero?'row zero':'row'),`row:${sym}`);r.append(cv(sym));
  const nm=el('div','nm');nm.append(el('div','tk',sym??'?'));const sub=el('div','sub');
  if(skeet){const name=coinName(sym);if(name&&name!==sym)sub.append(el('span','cn',name))}
  else{const pc=num('pc',pctOf(parts,i),`pc:${sym}`),usd=num('usd',shares?usdMicro(shares[i]):'$0.00',`usd:${sym}`);pc.dataset.role='share';sub.append(pc,usd);ui.rows[i]={pc,usd}}
  nm.append(sub);r.append(nm);
  if(skeet){const e=el('div','est');e.append(el('b',null,`${amount(l.amount_in)??'—'} ${sym??''}`.trim()),num(null,money(l.est_out_usd)?`≈ ${money(l.est_out_usd)}`:'—'));r.append(e)}
  else if(locked){
   // The stepper gives way to what this coin is expected to bring, and the floor the trade keeps to.
   const e=el('div','est');e.dataset.role='get';e.append(mark(el('b','num',`≈ ${ests.rows[i]?.amt??'—'} ${sym}`),`get:${sym}`,true));
   if(typeof l?.min_out==='string'&&DECIMAL.test(l.min_out)&&Number(l.min_out)>0){const m=el('span','min',`at least ${amount(l.min_out)}`);m.dataset.role='min';e.append(m)}
   r.append(e);
  }else if(multi&&Number.isInteger(parts[i])){
   const s=el('div','stp');s.setAttribute('role','group');s.setAttribute('aria-label',`${sym} parts`);
   const minus=el('button');minus.type='button';minus.append(use('i-minus'));minus.setAttribute('aria-label',`Less ${sym}`);minus.onclick=()=>onStep(i,-1);minus.disabled=busy||!step(parts,i,-1);
   const plus=el('button');plus.type='button';plus.append(use('i-plus'));plus.setAttribute('aria-label',`More ${sym}`);plus.onclick=()=>onStep(i,1);plus.disabled=busy||!step(parts,i,1);
   const v=num('v',String(parts[i]),`v:${sym}`);v.dataset.role='parts';v.setAttribute('aria-label',`${parts[i]} of ${sum} parts`);
   s.append(minus,v,plus);r.append(s);
  }
  list.append(r);
 });
 c.append(list);
 if(hold){const h=alertBox(hold.title,hold.text,'hold');h.dataset.role='hold';c.append(h)}
 else if(inlineError){const e=ERRORS[inlineError]||ERRORS.TEMPORARILY_UNAVAILABLE;c.append(alertBox(e[0],OWN_MESSAGE.has(inlineError)&&inlineMessage?inlineMessage.slice(0,500):e[1],'problem'))}
 const acts=el('div','acts-row');let said=null,expired=false;
 if(!locked){
  const wait=!!previewing&&quoting;
  const pv=button(`${skeet?'skeet':'yeet'} lg wide run cta`,wait?'Getting your quote…':`Preview ${verb}`,()=>openPreview(p));pv.dataset.role='preview';
  pv.disabled=busy||quoting||!!draft||amountDraft!==null||!!hold;ui.preview=pv;c.append(mark(pv,'preview'));
  if(note)said=noteLine(note);
  else if(hold)said=noteLine(skeet?'Change the coins to get a new quote.':'Change the parts or the amount to get a new quote.');
  else if(!wait&&(quoting||draft||amountDraft!==null))said=noteLine('Updating quote…');
  else if(!canCall())said=noteLine('Open this card in the chat to trade.');
 }else{
  const warns=(Array.isArray(p.warnings)?p.warnings:[]).filter(w=>Object.hasOwn(WARN,w)&&w!=='COST_HIGH'&&w!=='BALANCE_LOW');
  if(warns.length){const box=mark(el('div','chips'),'warns');for(const w of warns)box.append(el('span','chip plain',WARN[w]));c.append(box)}
  // One compact line: the cost, when it lands, and (a SKEET) the least it pays. The ≈ marks every estimate.
  {const bits=[];
   if(skeet){const legs=p.legs.slice(0,5);if(legs.length&&legs.every(l=>typeof l?.min_out==='string'&&DECIMAL.test(l.min_out)&&Number(l.min_out)>0))bits.push(`At least ${usdFmt.format(legs.reduce((a,l)=>a+Number(l.min_out),0))}`)}
   bits.push(`Cost ${pct(t.cost_pct)??'—'}`,`Lands in ${landsIn(t.time_estimate_s).replace(/^Usually/,'usually').replace(/^About/,'about')}`);
   const q=mark(el('p','fine qline',bits.join(' · ')),'quote',true);q.dataset.role='quote';if((p.warnings||[]).includes('COST_HIGH'))q.classList.add('high');c.append(q)}
  const check=TRADE.phase==='idle'&&!signin?checkPanel(key):null;if(check)c.append(check);
  const live=canTap(p)&&!short;
  if(signin&&TRADE.key===key)c.append(signinBox());
  // The signer loads while the quote is up, so a tap goes straight to signing.
  else if(live&&canCall()&&signerCfg.script&&!signerP)loadSigner().then(s=>s?.session()).catch(()=>{});
  const primary=tradeButton(p,live);ui.trade=primary;if(!signin){c.append(primary);if(short&&TRADE.phase==='idle'){const w=mark(el('p','hold-hint warn','Not enough USDC for this basket. Deposit USDC or pick a smaller amount.'),'short',true);w.dataset.role='short';w.setAttribute('role','status');c.append(w)}else if(primary.hint&&live)c.append(primary.hint)}
  expired=!busy&&!quoting&&!draft&&amountDraft===null&&!live&&!short&&TRADE.phase==='idle';
  if(expired&&canCall()){const r=button('ghost sm','Refresh quote',()=>refresh(p.proposal_id));r.dataset.role='refresh';acts.append(r)}
  if(!busy&&!signin&&TRADE.phase==='idle'){const x=el('button','tx change','Change');x.type='button';x.onclick=closePreview;x.dataset.role='change';c.append(x)}
  if(note)said=noteLine(note);
  else if(quoting)said=noteLine('Updating quote…');
  else if(signin)said=null;
  else if(busy)said=noteLine(TRADE.phase==='preparing'?'Getting your trade ready…':'Sending your trade…');
  else if(!canCall())said=noteLine('Open this card in the chat to trade.');
  else if(expired)said=noteLine('This quote ran out.');
 }
 if(back&&!busy){const r=button('ghost sm','Back',goBack);r.dataset.role='back';acts.append(r)}
 if(acts.childElementCount)c.append(mark(acts,'actions'));
 if(said){ui.note=said;c.append(said)}
 if(!skeet)c.append(mark(el('p','fine risk','Memecoins can go to zero.'),'risk',true));
 c.append(noGuarantee());
 basketUi=skeet?null:ui;
 return c;
}
const TRADE_TITLE={signing:'Not sent yet',submitted:'Sent',settling:'Swapping',success:'YEETED.',partial:'Partly done',refunded:'Refunded',failed:'Didn’t go through',requote_required:'Price moved'};
/** Where a leg's funds are at each status: [YEET, SKEET]. FAILED has no line; the refund reason covers it. */
const FUNDS_AT={not_sent:['still in your wallet','still in your wallet'],sent:['on the way to the 1Click deposit address','on the way to the 1Click deposit address'],PENDING_DEPOSIT:['on the way to the 1Click deposit address','on the way to the 1Click deposit address'],KNOWN_DEPOSIT_TX:['at the 1Click deposit address','at the 1Click deposit address'],INCOMPLETE_DEPOSIT:['at the 1Click deposit address, short of the quote','at the 1Click deposit address, short of the quote'],PROCESSING:['being swapped','being swapped'],SUCCESS:['in your wallet','in your wallet'],REFUNDED:['refunded to your wallet','refunded to your wallet']};
const ROUTE_STATE={success:'done',partial:'done',refunded:'off',failed:'off'};
/** The route's middle word for a trade, in the words of the per-coin rows. */
const ROUTE_SAY={signing:'On its way',submitted:'On its way',settling:'Swapping',success:'Landed',partial:'Done',refunded:'Refunded',failed:'Stopped',requote_required:'Price moved'};
const SETTLE_MS=240000;
/** One coin, in the person's words: [label, tone, state]. From trade_status legs[i].status (1Click) and, while this card
 *  runs the trade, the send_status submit_trade_signature answered for leg i. state: sign, send, sent, swap, done, refunded, failed. */
function legState(t,l,i){
 const s=trading?.trade_id===t.trade_id?trading.send[i]:undefined;
 switch(l.status){
  case 'SUCCESS':return ['Landed','ok','done'];
  case 'REFUNDED':return ['Refunded','bad','refunded'];
  case 'FAILED':return [l.origin_tx?'Didn’t go through':'Not sent','bad','failed'];
  case 'PROCESSING':case 'KNOWN_DEPOSIT_TX':return ['Swapping','wait','swap'];
  case 'INCOMPLETE_DEPOSIT':return ['Deposit short','wait','swap'];
 }
 if(s==='expired'||s==='not_sent'||s==='failed')return ['Not sent','bad','failed'];
 if(s==='awaiting_signature')return [trading.step==='wallet'&&(trading.legs?.includes(i)??trading.leg===i)?'Sending…':'Waiting to send','wait','sign'];
 if(s==='awaiting_gas')return ['Network fee on its way','wait','send'];
 if(s==='signing')return ['Sending','wait','send'];
 if(s===undefined&&!l.origin_tx&&t.status==='signing')return ['Waiting to send','wait','sign'];
 return ['Sent','wait','sent'];
}
function legRows(t){
 const skeet=t.direction==='skeet';const list=el('div','rows legs');
 (Array.isArray(t.legs)?t.legs.slice(0,5):[]).forEach((l,i)=>{
  const sym=safeSymbol(l.symbol);const [label,tone,at]=legState(t,l,i);
  const r=mark(el('div','row'),`row:${sym}`);r.dataset.state=at;r.append(cv(sym));
  const nm=el('div','nm');nm.append(el('div','tk',sym??'?'));const sub=el('div','sub');
  sub.append(mark(el('span',`stat ${tone}`,label),`status:${sym}`,true));nm.append(sub);r.append(nm);
  const right=el('div','est');
  if(has(l,'amount_out')&&amount(l.amount_out))right.append(mark(el('b','num',`+${amount(l.amount_out)} ${skeet?'USDC':sym??''}`.trim()),`out:${sym}`,true));
  else if(amount(l.amount_in))right.append(el('span',null,`${amount(l.amount_in)} ${skeet?sym??'':'USDC'}`.trim()));
  const origin=skeet?'solana':'base',dest=skeet?'base':'solana';
  const u1=l.explorer_url?safeUrl(l.explorer_url):(l.tx_hash?txUrl(l.tx_hash,origin):(l.origin_tx?txUrl(l.origin_tx,origin):null));
  const u2=l.destination_tx?txUrl(l.destination_tx,dest):null;
  const links=el('span','links');if(u1)links.append(link('Deposit',u1));if(u2)links.append(link('Swap',u2));if(links.childElementCount)right.append(links);
  r.append(right);
  // A coin not sent yet still sits in the person's wallet; after that, where 1Click has it.
  const key=at==='sign'||at==='send'||(at==='failed'&&l.status!=='FAILED')?'not_sent':l.status;
  // The line names no network: funded_from and lands_on stay data.
  const where=Object.hasOwn(FUNDS_AT,key)?FUNDS_AT[key][skeet?1:0]:null;
  if(where)r.append(mark(el('p','where',`Funds ${where}`),`where:${sym}`,true));
  if(typeof l.refund_reason==='string'&&l.refund_reason)r.append(el('p','reason',l.refund_reason.slice(0,200)));
  list.append(r);
 });
 return list;
}
function xpLine(t,cls){
 // Marlin's XP plate: the points count up on arrival; the total rides beside the flame.
 const x=mark(el('div',cls||'done-xp'),'xp');const big=el('span','xp-big');const n=el('span','num',`+${t.xp_award.points}`);n.dataset.countTo=String(t.xp_award.points);
 big.append(n,el('small',null,'XP'));const st=el('span','st');st.append(use('i-flame'),document.createTextNode(`${Number(t.xp_award.total).toLocaleString('en-US')} total`));x.append(big,st);return x;
}
/** Since when this trade runs, as far as this card knows: the tap, or the moment the card first showed it. */
function sinceOf(t){
 if(trading?.trade_id===t.trade_id)return {from:trading.t0,to:trading.ended};
 if(!firstSeen.has(t.trade_id))firstSeen.set(t.trade_id,now());
 return {from:firstSeen.get(t.trade_id),to:null};
}
const mmss=ms=>{const s=Math.max(0,Math.floor(ms/1000));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`};
let settleUi=null;         // {meta,bar,say,n,total,since}: repainted every second while a trade runs
function paintSettle(u){
 if(!u)return;const ms=(u.since.to??now())-u.since.from;
 u.meta.textContent=`${u.n} of ${u.total} landed · ${mmss(ms)}`;
 if(u.bar)u.bar.style.transform=`scaleX(${(0.04+0.92*Math.min(1,ms/SETTLE_MS)).toFixed(3)})`;
 if(u.say)u.say.textContent=ms<SETTLE_MS?'Each coin is its own swap. Usually 2 to 3 minutes.':'Taking longer than usual. It keeps going, and this card follows it.';
}
function renderReceipt(t){
 const skeet=t.direction==='skeet';const final=FINAL.has(t.status);const legs=Array.isArray(t.legs)?t.legs.slice(0,5):[];
 const syms=legs.map(l=>safeSymbol(l.symbol)).filter(Boolean);
 const got=(Array.isArray(t.received)?t.received:[]).filter(r=>safeSymbol(r?.symbol)&&amount(r?.amount));
 const xp=t.xp_award&&Number.isInteger(t.xp_award.points);
 const landed=legs.filter(l=>l.status==='SUCCESS').length;
 const mine=trading?.trade_id===t.trade_id?trading:null;
 let c;settleUi=null;
 if(t.status==='success'){
  // Marlin's YEETED card: the word, the coins popping in, the XP.
  const when=clock(t.updated_at);c=card('receipt done',null,`Landed${when?` · ${when}`:''}`);c.querySelector('.meta').style.marginLeft='0';
  const h=mark(el('div','done-h'),'done',true);h.append(el('span','shim',skeet?'SKEETED.':'YEETED.'));c.append(h);
  const coins=el('div','done-coins go');coins.setAttribute('aria-hidden','true');
  (skeet?['USDC']:got.map(r=>r.symbol)).slice(0,6).forEach((s,i)=>{const sp=el('span');sp.style.animationDelay=`${(i*.08).toFixed(2)}s`;sp.append(cv(s));coins.append(sp)});
  c.append(coins);
  if(got.length){const kv=mark(el('dl','kv'),'got');const g=el('dd','gets');for(const r of got)g.append(el('span','num',`${amount(r.amount)} ${r.symbol}`));const d=el('div');d.append(el('dt',null,'You got'),g);kv.append(d);c.append(kv)}
  if(xp)c.append(xpLine(t));
  c.append(legRows(t));
 }else{
  const stopped=mine?.phase==='failed',page=!stopped&&mine?.step==='page';
  // Nothing is called sending before it went out: on the page path the trade waits for the person there.
  const title=stopped?(mine.reason==='page_cancelled'?'Stopped':mine.reason==='page_expired'?'Time ran out':TRADE_TITLE.failed):page?'Waiting on the YEET page':t.status==='partial'?`${landed} of ${legs.length} landed`:mine&&t.status==='signing'?(mine.phase==='sending'?'On its way':'Getting it ready'):TRADE_TITLE[t.status]??'Your trade';
  c=card('receipt',title,skeet?'SKEET':'YEET');
  if(!final&&!stopped&&legs.length){
   // The trade's clock: n of N landed and the time since the start; a bar fills over the usual 4 minutes.
   const m=c.querySelector('.meta');const bar=el('div','settle');bar.setAttribute('aria-hidden','true');const fill=el('i');bar.append(fill);
   const say=el('p','next settle-say');say.setAttribute('role','status');
   settleUi={meta:m,bar:fill,say:page?null:say,n:landed,total:legs.length,since:sinceOf(t),page};
   c.append(bar);paintSettle(settleUi);
   // The hand-off: the page is open (or was closed without finishing). One button opens it again, one stops here.
   if(page&&mine.page){const again=mine.back>0;const box=mark(el('div','yc-alert pagebox'),again?'page-back':'page');box.setAttribute('role','status');
    box.append(el('strong',null,again?'Not finished yet':'Finish on the YEET page'),el('span',null,again?'Nothing has moved. Open the YEET page again to finish, or cancel.':'This trade waits for you on the YEET page. Nothing is sent until you press and hold there.'));
    const url=mine.page;
    const a=button(`${skeet?'skeet':'yeet'} lg wide cta`,'Open the YEET page',()=>reopenPage(url));a.dataset.role='sign-page';box.append(a);
    if(pageErr===url){const e=el('p','reason','The YEET page couldn’t open here. Open this link in your browser:');e.setAttribute('role','alert');e.dataset.role='page-error';
     const l=el('code','page-link',url);l.dataset.role='page-link';box.append(e,l)}
    const acts=el('div','acts-row page-acts');const x=button('ghost xs','Cancel',()=>activeRun?.cancelPage());x.dataset.role='page-cancel';
    acts.append(x);box.append(acts);c.append(box)}
  }
  if(syms.length)c.append(route(t.direction,syms,stopped?'off':ROUTE_STATE[t.status]??'run',stopped?'Stopped':page?'Waiting':ROUTE_SAY[t.status]??'On its way'));
  if(legs.length)c.append(legRows(t));
  if(settleUi?.say)c.append(settleUi.say);
  // The page path ran out: nothing was sent, and one tap asks for a fresh quote of the same basket.
  if(stopped&&mine.reason==='page_expired'){const pid=mine.first?.proposal_id??state.proposal_id;
   if(pid&&canCall()){const acts=mark(el('div','acts-row'),'expired');const f=button('yeet lg wide cta','Get a fresh quote',()=>freshQuote(pid));f.dataset.role='fresh-quote';acts.append(f);c.append(acts)}}
  if(got.length){const kv=mark(el('dl','kv'),'got');kv.style.marginTop='12px';const g=el('dd','gets');for(const r of got)g.append(el('span','num',`${amount(r.amount)} ${r.symbol}`));const d=el('div');d.append(el('dt',null,'You got'),g);kv.append(d);c.append(kv)}
  if(xp)c.append(xpLine(t));
 }
 c.dataset.status=t.status??'';
 const scene=final?shareScene():null;
 if(scene){const acts=mark(el('div','acts-row'),'actions');acts.append(shareButton());c.append(acts);if(shareOpen)c.append(sharePanel(scene))}
 if(mine?.reason==='wallet'){const acts=el('div','acts-row');acts.append(button('ghost sm','Sign out of this wallet',()=>{loadSigner().then(s=>s?.logout()).catch(()=>{});note='Signed out. Ask in the chat for a new quote.';trading=null;render()}));c.append(acts)}
 if(note)c.append(noteLine(note));
 else if(!final&&!canCall())c.append(noteLine('Ask in the chat for your trade status.'));
 const when=clock(t.updated_at);if(when&&t.status!=='success')c.append(el('p','fine',`Updated ${when}`));
 return c;
}
//#if overview
// ---- Overview: the welcome card. The name, large, under "Welcome back," ("Welcome," before the terms are accepted),
// then the same numbers for everyone. It never checks the device and never says anything about it: that step exists
// only at the first YEET press, in the trade card. ----
/** The entrance: the mark strikes in behind the name with a ring and a few sparks, then keeps breathing. Decoration only. */
function welcomeFx(){
 const fx=el('div','wel-fx');fx.setAttribute('aria-hidden','true');
 fx.append(el('i','wel-glow'),el('i','wel-ring'),brandMark('mark','wel-mark'));
 for(let i=0;i<6;i++){const sp=el('i','wel-spark');sp.style.setProperty('--i',String(i));fx.append(sp)}
 return fx;
}
function renderOverview(d){
 const c=card('overview wel',null,null);const tier=TIERS.has(d.tier)?d.tier:null;
 c.append(welcomeFx());
 const hd=mark(el('div','yc-h'),'head',true);const logo=el('h1','home-logo');logo.append(el('span','sr','YEET'),brandMark('logo','wordmark'));
 hd.append(logo);c.append(hd);
 const name=typeof d.username==='string'?d.username.slice(0,32):'';
 c.append(mark(el('p','ov-wel',d.terms?.accepted===false?'Welcome,':'Welcome back,'),'hi',true),mark(el('p','ov-hi',name),'name',true));
 const grid=mark(el('dl','ov'),'ov');
 const cell=(dt,v,k,sub)=>{const b=el('div'),dd=el('dd');dd.append(num(null,v,k));if(sub)dd.append(el('small',null,sub));b.append(el('dt',null,dt),dd);return b};
 const days=Number.isInteger(d.streak_days)?d.streak_days:null;
 grid.append(cell('USDC',money(d.usdc)??'—','usdc'),cell('XP',Number.isInteger(d.xp)?d.xp.toLocaleString('en-US'):'—','xp',tier),cell('Streak',days===null?'—':String(days),'streak',days===null?null:days===1?'day':'days'));
 c.append(grid);
 const chips=mark(el('div','chips'),'chips'),w=d.top_winner;
 if(d.trading==='paused')chips.append(el('span','chip plain','Trading paused'));
 if(d.checkin_open===true){const x=el('span','chip plain checkin shine','Daily check-in ready');x.dataset.role='checkin';chips.append(x)}
 else if(d.checkin_open===false){const x=el('span','chip plain checkin','Checked in today');x.dataset.role='checkin';chips.append(x)}
 if(w&&safeSymbol(w.symbol)&&typeof w.pct==='number'&&w.pct>0){const x=el('span','chip up');x.append(cv(w.symbol),document.createTextNode(`Your top coin: ${w.symbol} +${pct(w.pct)}`));x.dataset.role='top-coin';x.setAttribute('aria-label',`Your top coin: ${w.symbol} is up ${pct(w.pct)} on your average YEET price`);chips.append(x)}
 if(chips.childElementCount)c.append(chips);
 if(note)c.append(noteLine(note));
 c.append(noGuarantee());
 return c;
}
//#end
//#if terms,overview
// ---- The terms card (yeet_terms; the welcome card shows it too while the current terms are not accepted in the chat).
// One row per statement, in the server's order and words. The person ticks each one: the whole row is the checkbox,
// and there is no control that ticks several. Read opens that statement's own document. Optional statements sit in
// their own group and never hold the button back. Accept and start calls yeet_accept_terms with the version shown
// and exactly the ticked ids; the card reports the acceptance once (`told` survives a reload, so a reopened card shows
// it accepted). ----
WAITING.terms='Getting the YEET terms…';SAY.add('accepted');
let tick=new Set(),tickV=null,consent=null;   // consent: null, 'busy', 'done' or 'error'
const T_DATE=/^(\d{4})-(\d{2})-(\d{2})/;
const dayOf=v=>{const m=T_DATE.exec(typeof v==='string'?v:'');return m?new Date(Date.UTC(+m[1],m[2]-1,+m[3])).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):null};
function termsOf(d){const t=d?.terms;return t&&typeof t==='object'&&T_DATE.test(t.version??'')&&Array.isArray(t.statements)&&t.statements.length?t:null}
function pendingTerms(d){const t=termsOf(d);return !!t&&t.accepted===false&&t.mode!=='page'}
const acceptedKey=v=>`accepted:${v}`;
// A refusal's own JSON text: with TERMS_REQUIRED it names the current terms (errorEnvelope keeps only where to accept).
function refusalBody(r){try{return JSON.parse(r.content.find(c=>c?.type==='text').text)}catch{return null}}
async function acceptTerms(t){
 if(consent==='busy'||!canCall())return;
 consent='busy';note=null;render();
 const confirmed=t.statements.filter(s=>tick.has(s.id)).map(s=>s.id),args={version:t.version,confirmed};
 let r=null;
 try{r=await callHost('yeet_accept_terms',BUILD?{...args,card_build:BUILD}:args,20000);takeBuild(r?._meta)}catch(e){if(unknownTool(e))markStale()}
 const d=r&&r.isError!==true?unwrap(r).data:null;
 if(termsOf(d)?.accepted===true){
  consent='done';
  const extra=t.statements.filter(s=>!s.required&&tick.has(s.id)).map(s=>s.text);
  tell('accepted',acceptedKey(t.version),`The person ticked every required statement and accepted the YEET terms, version ${t.version}, in the card. Optional statements ticked: ${extra.length?extra.map(x=>`"${x}"`).join(', '):'none'}. The acceptance is recorded.`);
  // The welcome card goes on as the welcome card, with the overview the acceptance answers with.
  if(VIEW==='overview'&&d.overview&&typeof d.overview==='object'&&typeof d.overview.username==='string'){show(d.overview,null);note='You’re in.';render();return}
  current={kind:'terms',data:d};render();return;
 }
 // The terms changed since this card opened: the refusal names the current ones, and the rows start again.
 const v=r?.isError===true?refusalBody(r):null;
 if(v?.error==='TERMS_REQUIRED'&&termsOf(v)&&v.terms.version!==t.version){consent=null;current={kind:'terms',data:{terms:v.terms}};note='The rules changed. Tick them again.';render();return}
 consent='error';render();
}
function renderConsent(d){
 const t=termsOf(d);if(!t)return renderError({error:'TEMPORARILY_UNAVAILABLE'});
 if(tickV!==t.version){tickV=t.version;tick=new Set();if(consent!=='busy')consent=null}
 const day=dayOf(t.version),c=card('consent','The yeet rules',day?`Version ${day}`:null);c.dataset.version=t.version;
 const before=t.accepted===true&&consent!=='done'||t.accepted===false&&told.has(acceptedKey(t.version));
 if(consent==='done'||before){
  c.dataset.state=before?'accepted':'done';
  if(!before){const h=mark(el('p','ct-done'),'done',true);h.append(el('span','shim','You’re in.'));c.append(h)}
  const at=dayOf(t.accepted_at);
  c.append(el('p','ct-intro',before?(at?`You accepted these rules on ${at}.`:'You accepted these rules.'):'Accepted. You can start now.'));
  const g=el('div','ct-rows');for(const s of t.statements.filter(s=>s.required))g.append(consentRow(s,null));c.append(g);
  if(note)c.append(noteLine(note));
  c.append(noGuarantee());return c;
 }
 const req=t.statements.filter(s=>s.required),opt=t.statements.filter(s=>!s.required),busyNow=consent==='busy';
 c.dataset.state=busyNow?'accepting':consent==='error'?'error':'open';
 c.append(el('p','ct-intro','Tick each rule to start. Read opens the full text.'));
 const prog=mark(el('p','ct-prog'),'progress');prog.setAttribute('aria-live','polite');
 const bar=el('div','settle ct-bar'),fill=el('i');bar.append(fill);bar.setAttribute('aria-hidden','true');
 const go=button(`yeet md wide run cta${busyNow?' signing':''}`,busyNow?'Accepting…':consent==='error'?'Try again':'Accept and start',()=>acceptTerms(t));
 go.dataset.role=consent==='error'?'terms-retry':'terms-accept';if(busyNow)go.setAttribute('aria-busy','true');
 const sync=()=>{
  const n=req.filter(s=>tick.has(s.id)).length;prog.textContent=`${n} of ${req.length} ticked`;
  fill.style.transform=`scaleX(${req.length?Math.max(.04,n/req.length):1})`;go.disabled=busyNow||n<req.length||!canCall();
 };
 const group=(items,label)=>{const g=el('div','ct-rows');g.setAttribute('role','group');g.setAttribute('aria-label',label);for(const s of items)g.append(consentRow(s,sync,busyNow));return g};
 c.append(group(req,'Required'));
 if(opt.length){c.append(el('p','ct-l','Optional'),group(opt,'Optional'))}
 if(consent==='error')c.append(alertBox('That didn’t go through','Nothing was recorded. Your ticks are still here.','terms-error'));
 c.append(prog,bar);sync();
 const box=mark(el('div','acts-row'),'actions');box.append(go);c.append(box);
 const page=t.page_url?fundUrl(t.page_url):null;
 if(!canCall()&&page){const a=link('Open the YEET terms page',page);a.dataset.role='terms-link';c.append(a)}
 if(note)c.append(noteLine(note));
 c.append(noGuarantee());
 return c;
}
/** One statement: the whole row toggles its checkbox; Read opens the statement's document. sync null: read only. */
function consentRow(s,sync,off){
 const r=el('div','ct-row'),b=el('button','ct-tick'),box=el('i','ct-box');r.dataset.id=s.id;
 const set=on=>{r.dataset.on=String(on);b.setAttribute('aria-checked',String(on));box.replaceChildren(...(on?[use('i-check')]:[]))};
 b.type='button';b.setAttribute('role','checkbox');b.append(box,el('span','ct-tx',s.text));
 if(sync){set(tick.has(s.id));b.disabled=!!off;b.onclick=()=>{if(tick.has(s.id))tick.delete(s.id);else tick.add(s.id);set(tick.has(s.id));if(consent==='error'){consent=null;render();return}sync()}}
 else{set(true);b.disabled=true}
 r.append(b);
 const u=fundUrl(s.url);if(u){const a=link('Read',u);a.classList.add('ct-read');a.setAttribute('aria-label',`Read: ${s.text}`);r.append(a)}
 return r;
}
//#end
//#if fund
// ---- Add funds: two ways. "Send USDC" shows the person's own YEET deposit address in full (card-only
// _meta['yeet/deposit'], never in what the model reads), a Copy button, a QR code and the one network to send on.
// "Pay by card" has the amount presets and one action that opens the YEET funding page. While the address is up, and
// after the page was opened, the card reads the balance again every FUND_POLL_MS for a while and whenever the person
// comes back, and tells the model once new USDC is there.
// When the server follows the deposit itself (result `watch`), the card draws its stages under the address, reads for
// 30 minutes, and then says it is still waiting. `methods` names the ways this account can use: a way that is not
// listed is never offered, and with none the card says adding funds is not available yet. ----
const QR=__QR__;           // src/vendor/qr.mjs: {qrCode,qrPath}
const FUND_POLL_MS=10000,FUND_POLLS=30,FUND_POLLS_SEND=60,FUND_POLLS_TRACK=180,DEPOSIT_KEY='yeet/deposit';
const TRACK_STEPS={waiting:'Waiting for your deposit',detected:'Detected',found:'Deposit found',preparing:'Getting it ready to trade',ready:'Ready'};
const DETECTED_SAID='Deposit detected. It will be ready to trade shortly.';
const FUND_WAYS=['crypto','card'];
const DEPOSIT_NETS={solana:['Solana',/^[1-9A-HJ-NP-Za-km-z]{32,44}$/],base:['Base',/^0x[0-9a-fA-F]{40}$/]};
let fundPick=null,fundWatch=0,fundTimer=null,fundBusy=false,fundGot=null,fundFloor=null;
let fundView,fundDeposit=null,fundNet=null,fundCopied=null,fundCopyTimer=null,fundSeen=null,fundLate=false,fundOther=null;
/** The ways to add money this account can use: `methods` when the server names them, else both. */
const fundWays=d=>Array.isArray(d?.methods)?FUND_WAYS.filter(m=>d.methods.includes(m)):FUND_WAYS;
/** The deposit the server follows: {steps, stage, other, coin, arrived, detected}, or null when it follows none (or the block is unsound). */
function watchOf(d){
 const w=d?.watch;if(!w||typeof w!=='object'||!Array.isArray(w.steps))return null;
 const steps=[];for(const x of w.steps.slice(0,5))if(typeof x==='string'&&Object.hasOwn(TRACK_STEPS,x)&&!steps.includes(x))steps.push(x);
 if(steps.length<2||steps[0]!=='waiting'||steps.at(-1)!=='ready')return null;
 const other=w.stage==='other_coin';
 return {steps,stage:steps.includes(w.stage)?w.stage:'waiting',other,coin:other&&typeof w.coin==='string'&&/^[A-Za-z0-9$.]{1,16}$/.test(w.coin)?w.coin:null,arrived:micro(w.arrived_usdc),detected:w.stage==='detected'?micro(w.detected_usdc):null};
}
const sendPolls=()=>watchOf(current?.data)?FUND_POLLS_TRACK:FUND_POLLS_SEND;
/** The account's own deposit addresses, from the server: [{network,address}], the network a first YEET spends from first. */
function takeDeposit(meta){
 const v=meta?.[DEPOSIT_KEY];if(!v||typeof v!=='object'||!Array.isArray(v.networks))return;
 const list=[];
 for(const n of v.networks.slice(0,2)){const k=n?.network;if(typeof k==='string'&&Object.hasOwn(DEPOSIT_NETS,k)&&typeof n.address==='string'&&DEPOSIT_NETS[k][1].test(n.address)&&!list.some(x=>x.network===k))list.push({network:k,address:n.address})}
 if(!list.length)return;
 fundDeposit={networks:list,first:list.some(x=>x.network===v.default)?v.default:list[0].network};
}
function fundHref(url,pick){try{const u=new URL(url);if(pick)u.searchParams.set('amount',pick);return u.href}catch{return url}}
async function fundRefresh(){
 if(fundBusy||!canCall()||current?.kind!=='fund')return;fundBusy=true;
 let u;try{u=unwrap(await callTool('yeet_fund',{}))}catch{u=null}
 fundBusy=false;
 if(!u||kindOf(u.data)!=='fund'||current?.kind!=='fund')return;
 takeDeposit(u.meta);
 const was=micro(current.data.usdc),is=micro(u.data.usdc),before=watchOf(current.data),w=watchOf(u.data);
 current={kind:'fund',data:u.data};
 const up=was!==null&&is!==null&&is>was,ready=w?.stage==='ready'&&before?.stage!=='ready'&&fundGot===null;
 if(up||ready){
  // What arrived: the server's own number when it follows the deposit, else the rise this card saw (0: not known).
  fundGot=(w?.stage==='ready'?w.arrived:null)??(up?is-was:0n);fundWatch=0;fundLate=false;fundOther=null;window.clearTimeout(fundTimer);
  // The watch can report the arrival before the balance read in the same answer has it: the header shows at least
  // what was shown before plus what arrived, in this same update, never "$0.00" beside "$100.00 arrived".
  fundFloor=fundGot>0n?(was??0n)+fundGot:null;
  const now=fundShown(u.data);
  tell('funds',`funds:${u.data.usdc}`,`${fundGot>0n?`${usdMicro(fundGot)} of USDC`:'Their USDC'} arrived in their YEET account.${now!==null?` They now have ${usdMicro(now)} to YEET with.`:''}`);
 }else if(w?.other&&fundGot===null){
  const coin=w.coin??'another coin';
  if(fundOther!==coin)tell('funds',`other:${coin}`,`They sent ${coin}, not USDC. It is in their YEET account, but YEET trades from USDC, so they still need to send USDC to trade.`);
  fundOther=coin;
 }
 render();
}
function fundTick(){
 window.clearTimeout(fundTimer);if(fundWatch<=0)return;
 fundTimer=window.setTimeout(async()=>{
  fundWatch-=1;if(!document.hidden)await fundRefresh();
  // A followed deposit that did not come in the whole time: the card says so and stops reading on its own.
  if(fundWatch===0&&fundGot===null&&fundView==='crypto'&&watchOf(current?.data)){fundLate=true;render()}
  fundTick()},FUND_POLL_MS);
}
// The balance the header shows, in micro-USDC: the server's, raised to the floor an arrival set (null: not known).
function fundShown(d){const v=micro(d?.usdc);return fundFloor!==null&&(v===null||v<fundFloor)?fundFloor:v}
function fundWatchFor(polls){fundGot=null;fundFloor=null;fundLate=false;fundWatch=polls;fundTick()}
function fundOpened(){note=null;fundWatchFor(FUND_POLLS);render()}
function fundGo(view){fundView=view;note=null;fundCopied=null;if(view==='crypto'&&fundDeposit&&fundGot===null)fundWatchFor(sendPolls());render()}
const fundBack=()=>{if((fundWatch>0||(fundView==='crypto'&&fundDeposit&&fundGot===null))&&!document.hidden)fundRefresh()};
if(VIEW==='fund'){window.addEventListener('focus',fundBack);document.addEventListener('visibilitychange',fundBack)}
async function copyText(text){
 try{if(typeof window.navigator?.clipboard?.writeText==='function'){await window.navigator.clipboard.writeText(text);return true}}catch{/* the frame may not be allowed to; the older way follows */}
 try{const t=el('textarea');t.value=text;t.setAttribute('readonly','');t.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.append(t);t.select();const ok=document.execCommand('copy');t.remove();return ok===true}catch{return false}
}
async function fundCopy(address){
 const ok=await copyText(address);
 fundCopied=ok?'ok':'no';window.clearTimeout(fundCopyTimer);fundCopyTimer=window.setTimeout(()=>{fundCopied=null;render()},ok?2000:6000);
 if(fundGot===null)fundWatchFor(sendPolls());
 render();
}
function qrFigure(text){
 try{
  const code=QR.qrCode(text),box=code.size+8;
  const s=svg('svg',{viewBox:`0 0 ${box} ${box}`,role:'img','aria-label':'QR code of your YEET deposit address','shape-rendering':'crispEdges'},[svg('rect',{width:box,height:box,fill:'#fff'}),svg('path',{d:QR.qrPath(code,4),fill:'#06071C'})]);
  s.setAttribute('class','dep-qr');return s;
 }catch{return null}
}
/** The stages of a followed deposit, in the trade card's rows: done, now, or still to come. */
function trackSteps(w,d){
 const list=mark(el('div','rows steps'),'steps');list.setAttribute('role','list');list.setAttribute('aria-label','Your deposit');
 const at=fundGot!==null?'ready':w.stage,n=w.steps.indexOf(at);
 w.steps.forEach((x,i)=>{
  const state=at==='ready'||i<n?'done':i===n?'now':'todo';
  const r=el('div','row');r.setAttribute('role','listitem');r.dataset.step=x;r.dataset.state=state;
  const dot=el('i','step-dot');if(state==='done')dot.append(use('i-check'));
  const nm=el('div','nm');nm.append(el('div','tk',TRACK_STEPS[x]));
  const tone=state==='done'?'ok':'wait',say=x==='ready'&&state==='done'&&fundShown(d)!==null?`${usdMicro(fundShown(d))} USDC`:x==='detected'&&state==='now'&&w.detected>0n?`${usdMicro(w.detected)} USDC`:state==='done'?'Done':state==='now'?'Now':'';
  if(say){const sub=el('div','sub');sub.append(el('span',`stat ${tone}`,say));nm.append(sub)}
  r.append(dot,nm);list.append(r);
 });
 return list;
}
const fundSwap=(text,view)=>{const b=el('button','tx dep-swap',text);b.type='button';b.dataset.role=`to-${view}`;b.onclick=()=>fundGo(view);return b};
function renderFund(d){
 const c=card('fund',fundView==='card'?null:'Add funds',null);
 // The view the tool was called for (method), once; after that the person's own choice in the card.
 const ways=fundWays(d),w=watchOf(d);
 const first=fundView===undefined;
 if(first)fundView=d.method==='crypto'||d.method==='card'?d.method:null;
 // A way this account cannot use is never shown; with one way left there is nothing to choose.
 if(ways.length===1||(fundView&&!ways.includes(fundView)))fundView=ways.length===1?ways[0]:null;
 if(first&&fundView==='crypto'&&fundDeposit&&w?.stage!=='ready')fundWatchFor(sendPolls());
 if(w?.other&&fundOther===null&&fundGot===null)fundOther=w.coin??'another coin';
 c.append(el('p','dep-l bal-l','Your balance'));
 const bal=fundShown(d);
 const tot=el('div','bag-tot');tot.append(mark(el('span','v num',bal!==null?usdMicro(bal):money(d.usdc)??'—'),'usdc',true),el('span','next','USDC'));c.append(tot);
 const url=fundUrl(d.fund_url);
 if(!ways.length){c.append(mark(el('p','msg','Adding funds isn’t available here yet.'),'fund-none'));return c}
 let said=null;
 if(fundGot!==null)said=fundGot>0n?`${usdMicro(fundGot)} arrived. You’re ready to YEET.`:'Your USDC arrived. You’re ready to YEET.';
 else if(w?.stage==='ready')said='Your USDC is here. You’re ready to YEET.';
 else if(note)said=note;
 else if(fundView==='crypto'&&fundOther)said=`We received ${fundOther}. It is in your account, but YEET trades from USDC.`;
 else if(fundView==='crypto'&&fundLate&&w?.stage!=='detected')said='Still waiting. This card will update when your USDC arrives; you can come back later.';
 const sayNote=()=>{if(said){const n=noteLine(said);if(fundGot!==null||w?.stage==='ready')n.dataset.role='arrived';else if(fundOther&&fundView==='crypto'&&!note)n.dataset.role='other-coin';else if(fundLate&&fundView==='crypto'&&!note)n.dataset.role='late';c.append(n)}};
 if(fundView==='crypto'){
  const nets=fundDeposit?.networks??[];
  if(!nets.some(n=>n.network===fundNet))fundNet=fundDeposit?.first??null;
 }
 // The entrance runs once per view and network, not on every repaint (a copy, a balance read).
 const seen=`${fundView}:${fundNet}`,fresh=fundSeen!==seen&&!REDUCED;fundSeen=seen;
 if(fundView==='crypto'){
  const nets=fundDeposit?.networks??[],at=nets.find(n=>n.network===fundNet)??null;
  if(!at)c.append(mark(el('p','msg','Your YEET deposit address isn’t available right now. Ask in the chat to try again.'),'dep-none'));
  else{
   const name=DEPOSIT_NETS[at.network][0];
   if(nets.length>1){
    const tabs=mark(el('div','tabs'),'nets');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Network to send on');
    for(const n of nets){const x=el('button',null,DEPOSIT_NETS[n.network][0]);x.type='button';x.dataset.network=n.network;x.setAttribute('aria-pressed',String(n.network===at.network));x.onclick=()=>{fundNet=n.network;fundCopied=null;render()};tabs.append(x)}
    c.append(tabs);
   }
   const box=mark(el('div',`dep${fresh?' in':''}`),'dep');box.dataset.network=at.network;
   const qr=qrFigure(at.address);if(qr)box.append(qr);
   const side=el('div','dep-side'),a=el('code','dep-a',at.address);a.dataset.role='address';a.setAttribute('aria-label',`Your YEET deposit address on ${name}`);
   side.append(el('span','dep-l','Your YEET deposit address'),a);box.append(side);c.append(box);
   const copy=button('yeet lg wide run cta',fundCopied==='ok'?'Copied':'Copy address',()=>fundCopy(at.address),fundCopied==='ok'?'i-check':null);copy.dataset.role='copy';c.append(copy);
   const live=el('span','sr',fundCopied==='ok'?'Address copied':'');live.setAttribute('role','status');c.append(live);
   if(fundCopied==='no')c.append(mark(el('p','hold-hint warn','Copying isn’t allowed here. Press and hold the address to copy it.'),'copy-no',true));
   const only=mark(el('p','dep-only'),'only',true);only.dataset.role='network-line';
   // A followed address keeps what it receives in the person's account, so nothing sent to it is lost; only USDC trades.
   // The least to send in one deposit, when the server names one (a smaller deposit is still credited: no warning).
   const least=micro(d.min_deposit_usdc);
   only.append(el('strong',null,least>0n?`Send at least ${String(d.min_deposit_usdc)} USDC on ${name} to this address.`:`Send USDC on ${name} only.`),document.createTextNode(w?' YEET trades from USDC.':' Other networks or coins sent here are lost.'));c.append(only);
   if(w)c.append(trackSteps(w,d));
   if(!said)said=w?.stage==='detected'&&fundGot===null?DETECTED_SAID:'This card updates when your USDC arrives.';
  }
  sayNote();
  if(ways.includes('card'))c.append(fundSwap('Pay by card instead','card'));
 }else if(fundView==='card'){
  const presets=(Array.isArray(d.presets)?d.presets:[]).filter(v=>typeof v==='string'&&micro(v)!==null).slice(0,6);
  if(fundPick===null||!presets.includes(fundPick))fundPick=presets.includes('25')?'25':presets[0]??null;
  c.append(el('h2','fund-h','Add funds'));
  if(presets.length){const box=mark(el('div','amts'),'amts');box.setAttribute('role','group');box.setAttribute('aria-label','Amount to add');
   for(const v of presets){const x=el('button',null,`$${v}`);x.type='button';x.dataset.preset=v;x.setAttribute('aria-pressed',String(v===fundPick));x.onclick=()=>{fundPick=v;render()};box.append(x)}c.append(box)}
  if(url){
   const a=el('a','btn yeet lg wide run cta');const bl=el('span','bl');bl.append(el('span',null,fundPick?`Pay $${fundPick} by card`:'Pay by card'));a.append(bl);
   a.href=fundHref(url,fundPick);a.target='_blank';a.rel='noopener noreferrer';a.dataset.role='fund';
   a.onclick=async e=>{if(host.canOpen||typeof window.openai?.openExternal==='function'){e.preventDefault();try{await openLink(a.href)}catch{note='This link couldn’t open here.';render();return}}fundOpened()};
   c.append(a,el('p','fine','Opens a page where you add funds through a third-party service.'));
  }
  if(!said&&fundWatch>0)said='Finish on the YEET page, then come back. This card updates when your USDC arrives.';
  else if(!said&&!url)said='Ask in the chat for the funding page.';
  sayNote();
  if(ways.includes('crypto'))c.append(fundSwap('Deposit USDC','crypto'));
 }else{
  const pick=mark(el('div',`fund-pick${fresh?' in':''}`),'pick');
  const send=button('yeet lg wide run cta','Deposit USDC',()=>fundGo('crypto'));send.dataset.role='pick-crypto';
  const pay=button('skeet lg wide','Pay by card',()=>fundGo('card'));pay.dataset.role='pick-card';
  pick.append(send,pay);c.append(pick);
  sayNote();
  c.append(el('p','fine','Deposit USDC to your YEET deposit address, or pay by card.'));
 }
 return c;
}
//#end
//#if referral
// ---- The win code: one input that starts with WIN, Apply and Skip. apply_referral is a card-only tool. ----
let refDraft=null,refBusy=false;
const REF_CODE=/^[A-Za-z0-9]{1,6}$/;
async function referralSend(args,key){
 if(refBusy||!canCall())return;refBusy=true;note=null;render();
 let u;try{u=unwrap(await callTool('apply_referral',args))}catch{u={data:{error:'TEMPORARILY_UNAVAILABLE'}}}
 refBusy=false;
 if(kindOf(u.data)!=='referral'){if(u.data?.error!=='TERMS_REQUIRED')note=u.data?.error==='INVALID_ARGUMENT'?'Use up to 6 letters or numbers.':'That didn’t go through. Try again.';render();return}
 if(u.data.status==='applied')tell('referral',`referral:${key}`,`The person applied the win code ${u.data.code}.`);
 else if(u.data.status==='skipped')tell('referral',`referral:${key}`,'The person skipped the win code.');
 show(u.data,u.meta);
}
function renderReferral(d){
 const c=card('referral','Got a win code?',null);
 if(d.status==='applied'){c.append(mark(el('p','msg',`Win code ${d.code} is on your account.`),'ref-done'),noGuarantee());return c}
 const start=typeof d.default_code==='string'?d.default_code:'WIN';
 if(refDraft===null)refDraft=start;
 c.append(el('p','msg',d.status==='skipped'?'No win code yet. Type one any time.':'Type a friend’s code, or keep WIN.'));
 const row=el('div','ref-row');const inp=el('input');inp.type='text';inp.value=refDraft;inp.maxLength=6;inp.autocomplete='off';inp.autocapitalize='characters';inp.spellcheck=false;
 inp.setAttribute('aria-label','Win code');inp.dataset.role='ref-code';inp.disabled=refBusy;inp.oninput=()=>{refDraft=inp.value.toUpperCase();inp.value=refDraft};
 const apply=button('yeet sm',refBusy?'Applying…':'Apply',()=>{const v=(refDraft??'').trim();if(!REF_CODE.test(v)){note='Use up to 6 letters or numbers.';render();return}referralSend({code:v.toUpperCase()},'applied')});apply.dataset.role='ref-apply';apply.disabled=refBusy||!canCall();
 row.append(inp,apply);c.append(row);
 if(d.status==='open'){const skip=button('ghost sm','Skip',()=>referralSend({skip:true},'skipped'));skip.dataset.role='ref-skip';skip.disabled=refBusy||!canCall();const box=el('div','acts-row');box.append(skip);c.append(box)}
 if(note)c.append(noteLine(note));
 c.append(noGuarantee());
 return c;
}
//#end
/** The daily check-in card: the wheel card alone (XP, streak, stamps, the spin). */
function renderCheckin(d){
 const xp=d.checkin;
 if(spinsLeft(xp)===0&&!spinWon&&!spinBusy)recallSpin();
 return wheelSection(xp);
}
//#if home
const READY={ready:['Ready to YEET','ok'],needs_signer:['Finish wallet set-up','wait'],needs_funds:['Add USDC','wait'],paused:['Trading paused','bad']};
function renderHome(h){
 const c=card('home',null,null);const [label,tone]=READY[h.ready]??['Checking…','wait'];
 const hd=mark(el('div','yc-h'),'head',true);const logo=el('h1','home-logo');logo.append(el('span','sr','YEET'),brandMark('logo','wordmark'));hd.append(logo,el('span',`meta stat ${tone}`,label));c.append(hd);
 // One USDC number: everything the person can trade with (funding, both of its balances summed). No network, no wallet
 // and no address is shown; the funding page is where a person sees where to send USDC.
 const f=h.funding&&typeof h.funding==='object'?h.funding:null,fb=money(f?.base_usdc),fs=money(f?.solana_usdc);
 const all=f?(fb||fs?usdFmt.format((fb?Number(f.base_usdc):0)+(fs?Number(f.solana_usdc):0)):null):money(h.usdc);
 const tot=el('div','bag-tot');tot.append(mark(el('span','v num',all??'—'),'usdc',true),el('span','next','USDC'));c.append(tot);
 const fund=h.ready==='needs_funds'?fundUrl(h.fund_url):null;
 if(fund)c.append(fundButton(fund));
 const wins=(Array.isArray(h.recent_wins)?h.recent_wins:[]).filter(w=>safeSymbol(w?.symbol)&&typeof w.pct==='number').slice(0,3);
 if(wins.length){const box=mark(el('div','chips'),'wins');for(const w of wins){const x=el('span',`chip ${w.pct>=0?'up':'dn'}`);x.append(cv(w.symbol),document.createTextNode(`${w.symbol} ${w.pct>=0?'+':'−'}${pct(Math.abs(w.pct))}`));box.append(x)}c.append(box)}
 const say=el('p','fine','You can type anything to ChatGPT at any time.');say.dataset.role='say';c.append(say,noGuarantee());
 // XP, streak, stamps and the daily spin live on the wheel card under the home card.
 const xp=h.xp&&Number.isInteger(h.xp.total)?h.xp:null;
 if(!xp){if(note)c.append(noteLine(note));return c}
 if(spinsLeft(xp)===0&&!spinWon&&!spinBusy)recallSpin();
 // One stack across renders: the home card is swapped, the wheel card stays put, so its motion never restarts.
 const w=wheelSection(xp);if(!homeStack)homeStack=el('div','stack');
 if(homeStack.firstChild&&homeStack.firstChild!==w)homeStack.firstChild.replaceWith(c);else homeStack.prepend(c);
 if(w.parentNode!==homeStack)homeStack.append(w);
 return homeStack;
}
//#end
function renderSpin(){return wheelSection(null)}
function renderLucky(){return wheelSection(null)}
//#if coin
// ---- The coin card (yeet_coin): one coin. Its logo, name and ticker, the price, a small chart of the last 24 hours,
// the change over 1 hour, 6 hours and 24 hours (a window the server has no number for is not drawn), what the person
// holds, and one button that asks the chat for a basket of it. Nothing here moves money. What the coin's project says
// about itself (description, website) is for the chat to tell, never drawn here. The chart's points are card-only
// (_meta['yeet/chart']); with none, no chart.
const CHART_KEY='yeet/chart',COIN_WINDOWS=[['h1','1H','1 hour'],['h6','6H','6 hours'],['h24','24H','24 hours']];
let coinChart=null,coinAsked=null;
function takeChart(meta){
 const p=meta?.[CHART_KEY]?.points;
 const ok=Array.isArray(p)&&p.length>=2&&p.length<=48&&p.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0);
 coinChart=ok?p.slice():null;
}
function coinPrice(v){if(typeof v!=='string'||!DECIMAL.test(v))return null;const n=Number(v);return !Number.isFinite(n)||n<0?null:n>=1?usdFmt.format(n):`$${v}`}
function coinChange(n){if(typeof n!=='number'||!Number.isFinite(n))return null;const a=Math.abs(n),t=a.toFixed(a<10?2:a<100?1:0);return Number(t)===0?['0%','']:[`${n<0?'−':'+'}${t}%`,n<0?'dn':'up']}
/** The 24 hour line: green when the coin is up over the window, red when down (the server's 24 h number, else the line's own ends). */
function sparkline(points,h24){
 const W=300,H=56,PAD=4,lo=Math.min(...points),hi=Math.max(...points),span=hi-lo||1;
 const xy=points.map((v,i)=>[Math.round(i/(points.length-1)*W*10)/10,Math.round((PAD+(1-(v-lo)/span)*(H-2*PAD))*10)/10]);
 const line=xy.map(([x,y],i)=>`${i?'L':'M'}${x} ${y}`).join(' ');
 const dir=typeof h24==='number'&&Number.isFinite(h24)&&h24!==0?h24:points.at(-1)-points[0];
 const box=mark(el('div',`coin-chart ${dir<0?'dn':'up'}`),'chart');box.dataset.points=String(points.length);
 const s=svg('svg',{viewBox:`0 0 ${W} ${H}`,preserveAspectRatio:'none',role:'img','aria-label':`Price over the last 24 hours: ${dir<0?'down':'up'}`},[
  svg('path',{class:'area',d:`${line} L${W} ${H} L0 ${H} Z`}),svg('path',{class:'line',d:line})]);
 const [ex,ey]=xy.at(-1);const dot=el('i','dot');dot.style.left=`${ex/W*100}%`;dot.style.top=`${ey/H*100}%`;
 box.append(s,dot);return box;
}
function renderCoin(d){
 const sym=safeSymbol(d.symbol);if(!sym)return renderError({error:'TEMPORARILY_UNAVAILABLE'});
 const name=typeof d.name==='string'&&d.name?d.name.slice(0,64):sym,price=coinPrice(d.price_usd),when=price?clock(d.as_of):null;
 const c=card('coin',null,null);
 const hd=mark(el('div','coin-h'),'head',true);const logo=el('div','coin-logo');logo.append(cv(sym));
 const nm=el('div','coin-nm');nm.append(el('h1','coin-sym',sym),el('span','coin-name',name));
 hd.append(logo,nm);c.append(hd);
 const tot=el('div','bag-tot coin-px');tot.append(mark(el('span','v num',price??'—'),'price',true),el('span','next',price?(when?`Price ${when}`:'Price'):'No price right now'));c.append(tot);
 if(coinChart&&price)c.append(sparkline(coinChart,d.change_pct?.h24));
 const chips=mark(el('div','chips coin-chg'),'changes');
 for(const [k,label,words] of COIN_WINDOWS){const v=coinChange(d.change_pct?.[k]);if(!v)continue;
  const ch=el('span',`chip plain${v[1]?` ${v[1]}`:''}`);ch.dataset.window=k;ch.append(el('b',null,label),mark(el('span','num',v[0]),`chg:${k}`,true));
  ch.setAttribute('aria-label',`${words}: ${v[0]}`);chips.append(ch)}
 if(chips.childElementCount)c.append(chips);
 const h=d.holding&&typeof d.holding==='object'?d.holding:null,held=h?amount(h.amount):null;
 if(held&&Number(h.amount)>0){const line=mark(el('p','coin-held'),'held',true);const usd=money(h.usd);line.append(document.createTextNode('You hold '),el('b','num',`${held} ${sym}`));if(usd)line.append(document.createTextNode(` · ${usd}`));c.append(line)}
 const say=`YEET ${sym}`;
 if(coinAsked===sym)c.append(noteLine('Asked in the chat. Your basket is coming up there.'));
 else if(canAsk()){
  const b=button('yeet lg wide run cta',say,()=>{if(ask(say)){coinAsked=sym;render()}},'i-bolt');b.dataset.role='coin-yeet';b.setAttribute('aria-label',`${say}: ask the chat for a basket`);
  const box=mark(el('div','acts-row'),'actions');box.append(b);c.append(box);
 }
 if(d.kind==='meme')c.append(mark(el('p','fine coin-foot','Memecoins can go to zero.'),'risk',true));
 if(note)c.append(noteLine(note));
 return c;
}
//#end
//#if portfolio
function renderPortfolio(d){
 const when=clock(d.priced_at);const c=card('portfolio','Your bag',when?`Prices ${when}`:'Live');
 const tot=el('div','bag-tot');tot.append(mark(el('span','v num',money(d.total_usd)??'—'),'total',true));c.append(tot);
 const list=el('div','rows');
 const base=mark(el('div','prow usdc'),'row:usdc');base.append(cv('USDC'));{const nm=el('div','nm');nm.append(el('div','tk','USDC'));const v=el('div','vline');v.append(mark(el('span','val num',money(d.base?.usdc)??'—'),'val:usdc',true));nm.append(v);base.append(nm,el('span'))}
 list.append(base);
 const rows=(Array.isArray(d.solana?.holdings)?d.solana.holdings:[]).filter(h=>safeSymbol(h?.symbol)).slice(0,25);
 rows.sort((a,b)=>(Number(b.usd)||0)-(Number(a.usd)||0));
 for(const h of rows){
  const r=mark(el('div','prow'),`row:${h.symbol}`);r.append(cv(h.symbol));
  const nm=el('div','nm');nm.append(el('div','tk',h.symbol));const v=el('div','vline');v.append(mark(el('span','val num',money(h.usd)??'—'),`val:${h.symbol}`,true),el('span','pct',amount(h.amount)??'—'));nm.append(v);r.append(nm);
  const acts=el('div','acts');
  if(canCall()){
   const more=button('yeet xs','YEET more',null,'i-bolt');more.onclick=()=>yeetMore(h.symbol,more);more.setAttribute('aria-label',`YEET more ${h.symbol}`);
   const sell=button('skeet xs','SKEET',null,'i-target');sell.onclick=()=>skeet(h.symbol,sell);sell.setAttribute('aria-label',`SKEET ${h.symbol}`);
   acts.append(more,sell);
  }
  r.append(acts);list.append(r);
 }
 c.append(list);
 if(!rows.length)c.append(noteLine('No coins yet.'));
 const scene=shareScene();
 if(scene){const acts=mark(el('div','acts-row'),'actions');acts.append(shareButton());c.append(acts);if(shareOpen)c.append(sharePanel(scene))}
 if(note)c.append(noteLine(note));
 return c;
}
//#end
//#if leaderboard
// Boards and windows as the server names them (contract yeet_leaderboard). The tabs ask the server for another board;
// the measure under the rows is the server's own sentence.
const BOARDS=[['xp','XP'],['winners','Winners'],['best_trade','Best %'],['losers','Losers'],['coins','Coins']];
const WINDOWS=[['today','Today'],['7d','7 days'],['all','All time']];
const BOARD_UNIT={xp:'XP',winners:'USDC made',best_trade:'One SKEET',losers:'USDC lost',coins:'USDC yeeted'};
const BOARD_EMPTY={xp:'No XP on this board yet. A daily check-in puts you on it.',winners:'No winning SKEET in this window yet. The first one takes the top spot.',
 best_trade:'No winning SKEET in this window yet. The first one takes the top spot.',losers:'Nobody has lost on a SKEET in this window.',coins:'No YEET has landed in this window yet.'};
let lbBusy=false;
const signedUsd=v=>{const m=money(typeof v==='string'?v.replace(/^-/,''):null);return m?`${v.startsWith('-')?'−':'+'}${m}`:null};
const signedPct=n=>typeof n==='number'&&Number.isFinite(n)?`${n<0?'−':'+'}${pct(Math.abs(n))}`:null;
async function pickBoard(board,win){
 if(lbBusy||!canCall())return;lbBusy=true;note=null;render();
 let u;try{u=unwrap(await callTool('yeet_leaderboard',{board,window:win}))}catch{u={data:{error:'TEMPORARILY_UNAVAILABLE'}}}
 lbBusy=false;
 if(kindOf(u.data)==='leaderboard')show(u.data,null);else{note='That board couldn’t load. Try again in a minute.';render()}
}
function renderLeaderboard(d){
 const c=el('section','yc leaderboard');
 const board=BOARDS.some(([k])=>k===d.board)?d.board:'xp',win=WINDOWS.some(([k])=>k===d.window)?d.window:'all',unit=d.unit==='usd'||d.unit==='pct'?d.unit:'xp';
 c.dataset.board=board;c.dataset.window=win;
 const hd=mark(el('div','yc-h'),'head',true);const crown=use('i-crown');crown.style.cssText='width:24px;height:24px;color:var(--ember)';hd.append(crown,el('span','tt','Leaderboard'),el('span','meta',BOARD_UNIT[board]));c.append(hd);
 if(canCall()){
  const tabs=(items,cur,label,go)=>{const t=mark(el('div','tabs'),`tabs:${label}`);t.setAttribute('role','group');t.setAttribute('aria-label',label);
   for(const [k,text] of items){const b=el('button',null,text);b.type='button';b.dataset.tab=k;b.setAttribute('aria-pressed',String(k===cur));b.disabled=lbBusy;b.onclick=()=>{if(k!==cur)go(k)};t.append(b)}return t};
  // XP has an all-time board; the others are today or the last 7 days.
  c.append(tabs(BOARDS,board,'Board',k=>pickBoard(k,k==='xp'?(win==='today'?'all':win):win==='all'?'today':win)),tabs(WINDOWS.filter(([k])=>k!=='all'||board==='xp'),win,'Window',k=>pickBoard(board,k)));
 }
 const value=r=>board==='coins'?money(r.usd):unit==='usd'?signedUsd(r.usd):unit==='pct'?signedPct(r.pct):Number.isInteger(r.xp)?r.xp.toLocaleString('en-US'):null;
 const list=el('ol','lb');if(lbBusy)list.setAttribute('aria-busy','true');
 (Array.isArray(d.rows)?d.rows:[]).slice(0,50).forEach((r,i)=>{
  const name=typeof r.name==='string'?r.name.slice(0,32):'—';
  const li=mark(el('li','stag'),`lr:${i}`);const coin=board==='coins'?safeSymbol(r.symbol):null;
  let av;if(coin){av=el('span','av');av.append(cv(coin))}else{av=el('span','av ltr',name.slice(0,1).toUpperCase());av.style.background=coinFill(name)}av.setAttribute('aria-hidden','true');
  const xp=el('span',`xp num${unit!=='xp'&&(r.usd??'').startsWith('-')?' dn':''}`,value(r)??'—');if(unit==='xp'&&Number.isInteger(r.xp))xp.dataset.countTo=String(r.xp);
  const hn=el('span','hn',name);
  // Best trade names its coin; the coins board says how many people yeeted it.
  if(board==='best_trade'&&safeSymbol(r.symbol))hn.append(el('small',null,` ${r.symbol}`));
  if(board==='coins'&&Number.isInteger(r.people))hn.append(el('small',null,` ${r.people} ${r.people===1?'person':'people'}`));
  li.append(el('span','rk',Number.isInteger(r.rank)?String(r.rank):'—'),av,hn,xp);list.append(li);
 });
 const rows=list.childElementCount;
 const me=d.me||{};
 if(board!=='coins'){
  const li=mark(el('li','me stag'),'me');const av=el('span','av');av.append(use('c-volt'));
  const mine=unit==='xp'?(Number.isInteger(me.xp)?me.xp.toLocaleString('en-US'):'0'):value(me)??'—';
  const xp=el('span','xp num',mine);if(unit==='xp'&&Number.isInteger(me.xp))xp.dataset.countTo=String(me.xp);
  li.append(el('span','rk',Number.isInteger(me.rank)?String(me.rank):'—'),av,el('span','hn',Number.isInteger(me.rank)?'you':'you · not ranked yet'),xp);list.append(li);
 }
 if(!rows){const e=mark(el('p','lb-empty',BOARD_EMPTY[board]),'empty',true);e.dataset.role='empty';c.append(e)}
 c.append(list);
 if(typeof d.measure==='string'&&d.measure){const m=mark(el('p','fine',d.measure.slice(0,240)),'measure',true);m.dataset.role='measure';c.append(m)}
 if(note)c.append(noteLine(note));
 c.append(noGuarantee());
 return c;
}
//#end
const REFRESHABLE=new Set(['REQUOTE_REQUIRED','CONFIRMATION_REQUIRED','COST_TOO_HIGH','TEMPORARILY_UNAVAILABLE']);
// ---- APP_OUTDATED: ChatGPT holds an older YEET tool list than the server runs (the entry tool was called with an
// older `app_version`). Nothing of the account was loaded. The card is one title, one sentence and the button that
// opens the page where apps are managed, through the host; the page is the card's own constant, never the result's. ----
function renderUpdate(){
 const [title,body]=ERRORS.APP_OUTDATED;
 const c=card('problem update',title,null);c.dataset.code='APP_OUTDATED';c.dataset.role='app-update';c.setAttribute('role','status');
 c.append(el('p','msg',body));
 const a=el('a','btn yeet md wide run cta');const bl=el('span','bl');bl.append(el('span',null,APP.refresh_label));a.append(bl);
 a.href=APP.manage_url;a.target='_blank';a.rel='noopener noreferrer';a.dataset.role='refresh-link';a.setAttribute('title',APP.refresh_steps);
 a.onclick=async e=>{if(!host.canOpen&&typeof window.openai?.openExternal!=='function')return;e.preventDefault();try{await openLink(APP.manage_url)}catch{note='This link couldn’t open here.';render()}};
 // data-role refresh-app: a card that is also from an older build adds no second refresh line under the button.
 const box=mark(el('div','acts-row'),'refresh-app');box.dataset.role='refresh-app';box.append(a);c.append(box);
 if(note)c.append(noteLine(note));
 return c;
}
function renderError(d,proposal_id){
 if(d?.error==='APP_OUTDATED'&&Object.hasOwn(ERRORS,'APP_OUTDATED'))return renderUpdate();
 const code=typeof d?.error==='string'&&Object.hasOwn(ERRORS,d.error)?d.error:'TEMPORARILY_UNAVAILABLE';const [title,body,retryable]=ERRORS[code];
 const c=card('problem',title,null);c.dataset.code=code;c.setAttribute('role','alert');
 c.append(el('p','msg',OWN_MESSAGE.has(code)&&typeof d?.message==='string'&&d.message?d.message.slice(0,500):body));
 const fund=code==='BALANCE_LOW'?fundUrl(d.fund_url):null;
 if(fund)c.append(fundButton(fund));
 const pid=proposal_id||state.proposal_id;
 if(retryable&&REFRESHABLE.has(code)&&pid&&canCall()){const box=el('div','acts-row');box.append(button('ghost sm','Refresh quote',()=>refresh(pid)));c.append(box)}
 if(note)c.append(noteLine(note));
 return c;
}
// ---- Render: a new card arrives from the left, then up (Marlin); numbers that change pulse; XP counts up ---------
function copyOf(node,cls){
 const g=node.cloneNode(true);g.classList.remove('in');g.classList.add(cls);g.setAttribute('aria-hidden','true');g.inert=true;
 for(const n of [g,...g.querySelectorAll('[data-role],[data-k],[id]')]){n.removeAttribute('data-role');n.removeAttribute('data-k');n.removeAttribute('id')}
 return g;
}
function fadeOut(node,frames,after){
 let a=null;try{a=node.animate(frames,{duration:340,easing:'cubic-bezier(.5,0,.75,0)',fill:'forwards'})}catch{/* no animation here */}
 const done=()=>{node.remove();after?.()};
 if(a&&typeof a.finished?.then==='function')a.finished.then(done,done);else done();
}
function entrance(node){
 // Leaderboard rows: Marlin's stagger, then each count runs up. The YEETED card's XP counts up too.
 node.querySelectorAll('.stag').forEach((li,i)=>{try{li.animate([{opacity:0,transform:'translate(-60px,16px)'},{opacity:1,transform:'translate(0,16px)',offset:.55},{opacity:1,transform:'none'}],{duration:800,delay:300+i*70,easing:'cubic-bezier(.16,1,.3,1)',fill:'backwards'})}catch{/* no animation here */}});
 node.querySelectorAll('[data-count-to]').forEach((n,i)=>{const to=Number(n.dataset.countTo);const pre=n.textContent.startsWith('+')?'+':'';window.setTimeout(()=>windup(n,to,{pre,dur:900}),500+i*70)});
}
let lockTimer=null;
const WHEEL_KINDS=new Set(['spin','lucky','checkin']);
function render(){
 let node;const kind=!current||current.kind==='waiting'?'waiting':current.kind;
 if(kind==='waiting')node=el('div','yc waiting',WAITING[VIEW]??'Loading…');
 else try{
//#if terms,overview
  if(current.kind==='terms')node=renderConsent(current.data);else
//#end
  node=current.kind==='overview'?renderOverview(current.data):current.kind==='coin'?renderCoin(current.data):current.kind==='fund'?renderFund(current.data):current.kind==='referral'?renderReferral(current.data):current.kind==='basket'?renderBasket(current.data):current.kind==='receipt'?renderReceipt(current.data):current.kind==='home'?renderHome(current.data)
   :current.kind==='portfolio'?renderPortfolio(current.data):current.kind==='leaderboard'?renderLeaderboard(current.data):current.kind==='spin'?renderSpin(current.data)
   :current.kind==='lucky'?renderLucky(current.data):current.kind==='checkin'?renderCheckin(current.data):renderError(current.data,current.proposal_id);
 }catch{node=renderError({error:'TEMPORARILY_UNAVAILABLE'})}
 if(termsDue&&kind!=='waiting')node=renderTerms();
 if(kind!=='basket')basketUi=null;
 if(kind!=='receipt')settleUi=null;
 if(stale&&kind!=='waiting'){const host=node.matches('.yc')?node:[...node.children].filter(n=>n.matches('.yc')).at(-1);if(host&&!host.querySelector('[data-role=refresh-app]'))host.append(refreshLine())}
 const old=[...root.children].find(c=>!c.classList.contains('outgoing'))??null;
 const ghosts=[...root.children].filter(c=>c.classList.contains('outgoing'));
 const moving=!REDUCED&&!!old&&old.getBoundingClientRect().height>0;
 const keys=new Map([...node.querySelectorAll('[data-k]')].map(n=>[n.dataset.k,n.textContent]));
 const cards=node.matches('.yc')?[node]:[...node.children].filter(n=>n.matches('.yc'));
 // The wheel card is one node across renders: from the lucky wheel to its bonus spin it stays, it does not arrive again.
 const entering=kind!==lastKind&&!(WHEEL_KINDS.has(kind)&&WHEEL_KINDS.has(lastKind));
 if(entering){
  cards.forEach((c,i)=>{c.classList.add('ar','in');c.style.setProperty('--d',`${i*85}ms`)});
  if(moving){const g=copyOf(old,'outgoing');ghosts.push(g);fadeOut(g,[{opacity:1,transform:'none'},{opacity:0,transform:'translate3d(56px,-16px,0)'}])}
 }else{
  cards.forEach(c=>c.classList.add('ar','shown'));
  for(const n of node.querySelectorAll('.legs .stat[data-k]'))if(prevKeys.has(n.dataset.k)&&prevKeys.get(n.dataset.k)!==n.textContent)n.classList.add('flip');
  for(const n of node.querySelectorAll('.num[data-k]')){const k=n.dataset.k;if(prevKeys.has(k)&&prevKeys.get(k)!==n.textContent){const a=numIn(prevKeys.get(k)),b=numIn(n.textContent);pulse(n,Number.isFinite(a)&&Number.isFinite(b)?Math.sign(b-a):0)}}
 }
 lastKind=kind;prevKeys=keys;
 // A node that is already in place stays in place (re-inserting it would restart its CSS animations).
 if(node.parentNode===root){for(const ch of [...root.children])if(ch!==node&&!ghosts.includes(ch))ch.remove();for(const g of ghosts)if(g.parentNode!==root)root.append(g)}
 else root.replaceChildren(node,...ghosts);
 reportHeight();
 if(entering)entrance(node);
 window.clearInterval(lockTimer);lockTimer=null;
 if(settleUi)lockTimer=window.setInterval(()=>{if(!settleUi?.meta.isConnected){window.clearInterval(lockTimer);return}paintSettle(settleUi)},1000);
 if(shareOpen&&moving){const p=node.querySelector('.share-panel');p?.scrollIntoView?.({block:'nearest',behavior:'smooth'})}
}


// ---- Wiring ------------------------------------------------------------------------------------
window.addEventListener('message',event=>{
 if(event.source!==window.parent)return;const msg=event.data;if(!msg||msg.jsonrpc!=='2.0')return;
 if(!has(msg,'method')&&(has(msg,'result')||has(msg,'error'))&&pending.has(msg.id)){const p=pending.get(msg.id);pending.delete(msg.id);window.clearTimeout(p.timer);msg.error?p.reject(msg.error):p.resolve(msg.result);return}
 if(msg.method==='ping'&&has(msg,'id'))window.parent.postMessage({jsonrpc:'2.0',id:msg.id,result:{}},'*');
 if(msg.method==='ui/notifications/tool-result'){const p=msg.params||{};receive(p.structuredContent,p._meta,p.isError===true,p)}
 if(msg.method==='ui/notifications/host-context-changed'&&msg.params?.safeAreaInsets)applyInsets(msg.params.safeAreaInsets);
 if(msg.method==='ui/notifications/host-context-changed'&&has(msg.params,'theme'))applyTheme(msg.params.theme);
 if(msg.method==='ui/notifications/tool-cancelled'&&!current){lastKind='cancelled';root.replaceChildren(el('p','note','Cancelled.'));reportHeight()}
});
window.addEventListener('openai:set_globals',event=>{
 const g=event.detail?.globals;if(!g)return;if(g.safeArea)applyInsets(g.safeArea.insets);if(has(g,'theme'))applyTheme(g.theme);
 const meta=g.toolResponseMetadata??window.openai?.toolResponseMetadata;
 if(has(g,'toolOutput')&&g.toolOutput!==null&&g.toolOutput!==undefined)receive(g.toolOutput,meta,false);
 else if(has(g,'toolOutput')||has(g,'toolResponseMetadata')){const raw=metaFailure(meta);if(raw)receive(undefined,meta,true,raw);else if(has(g,'toolOutput'))receive(g.toolOutput,meta,false)}
});
if(typeof window.ResizeObserver==='function')new window.ResizeObserver(reportHeight).observe(root);
applyTheme(window.openai?.theme);
if(window.openai){if(window.openai.safeArea)applyInsets(window.openai.safeArea.insets);if(window.openai.toolOutput!==undefined&&window.openai.toolOutput!==null)receive(window.openai.toolOutput,window.openai.toolResponseMetadata,false);else{const raw=metaFailure(window.openai.toolResponseMetadata);if(raw)receive(undefined,window.openai.toolResponseMetadata,true,raw)}}
if(!current&&state.trade_id&&VIEW==='receipt'&&canCall()){current={kind:'receipt',data:{trade_id:state.trade_id,status:'submitted',legs:[]}};poll(0)}
render();
if(window.parent!==window)request('ui/initialize',{appInfo:{name:'YEET',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline']},protocolVersion:'2026-01-26'}).then(r=>{
 host.ready=true;const caps=r?.hostCapabilities;host.canOpen=!!caps?.openLinks;host.canCallTools=!!caps?.serverTools;
 if(r?.hostContext?.safeAreaInsets)applyInsets(r.hostContext.safeAreaInsets);
 if(has(r?.hostContext,'theme'))applyTheme(r.hostContext.theme);
 notify('ui/notifications/initialized');lastHeight=-1;
 if(current?.kind==='receipt'&&!FINAL.has(current.data.status))poll(POLL_MS);
 render();
}).catch(()=>{/* window.openai, when present, still serves the card. */});
})(window);
