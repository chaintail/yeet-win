(function yeetCard(window){
'use strict';
// One runtime for every YEET card. build.mjs stamps the view, the error copy, the coin names and the brand's
// outlines per template. Rendering uses textContent and node-by-node SVG only. The one-time confirm code lives in one closure variable and nowhere else.
const document=window.document;
const VIEW=__VIEW__;
const ERRORS=__ERRORS__;
const COINS=__COINS__;
const SPIN=__SPIN__;
const TYPE=__TYPE__;       // display outlines: Archivo Italic, wide and narrow (brand/tools/outline.py)
const BRAND=__BRAND__;     // {logo,mark}: the wordmark and the mark as {box,d}
const Wheel=__WHEEL__(window);
const CONFIRM_KEY='yeet/confirm';
const POLL_MS=5000,POLL_MAX=360,SKEW_MS=2000,MAX_PARTS=99,AMOUNT_MAX=25,MORE_USDC='5';
const FINAL=new Set(['success','partial','refunded','failed']);
const SYMBOL=/^[A-Z0-9]{2,12}$/,DECIMAL=/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;
const PROPOSAL_ID=/^p_[a-z0-9]{20}$/,TRADE_ID=/^t_[a-z0-9]{20}$/,CODE=/^[A-Za-z0-9_-]{43}$/;
const EVM_TX=/^0x[0-9a-fA-F]{64}$/,SOL_TX=/^[1-9A-HJ-NP-Za-km-z]{43,90}$/;
const EXPLORERS=new Set(['basescan.org','solscan.io','explorer.near-intents.org','nearblocks.io']);
const WAITING={home:'Opening YEET…',basket:'Getting your quote…',receipt:'Checking your trade…',portfolio:'Reading your wallet…',leaderboard:'Loading the board…'};

const root=document.getElementById('root');
const pending=new Map();let sequence=0;
const host={ready:false,canOpen:false,canCallTools:false};
let state=readState();
let current=null;          // {kind,data}: what the card shows
let confirm=null;          // {proposal_id,revision,code,expires}: memory only, cleared on use or change
const spent=new Set();     // proposal revisions already tapped; their code is never accepted again
let draft=null,busy=false,quoting=false,queuedQuote=null,inlineError=null,note=null,spinWon=null;
let amountDraft=null;      // the USDC amount set on the slider or in the field, not yet quoted
let basketUi=null;         // the live basket's nodes, so the slider can repaint without a full render
let back=null;             // the holdings a basket was opened from, for the Back button
let shareOpen=false,shareSay=null,lastKind=null,prevKeys=new Map();
let roster=null;           // {proposal_id,symbols}: every coin of the YEET basket, also those stepped to 0 parts
let hold=null;             // {title,text}: why the stepped parts can't be quoted yet (a coin under the minimum, or no parts)
let wheel=null,wheelBox=null,spinBusy=false,spinLanding=null,spinRecalled=false;
spinWon=VIEW==='home'&&state.spin?state.spin:null;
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
async function callTool(name,args,timeoutMs=20000){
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
function readState(){const s=window.openai?.widgetState;return s&&s.version===1&&s.view===VIEW?{version:1,view:VIEW,...(typeof s.trade_id==='string'&&TRADE_ID.test(s.trade_id)?{trade_id:s.trade_id}:{}),...(typeof s.proposal_id==='string'&&PROPOSAL_ID.test(s.proposal_id)?{proposal_id:s.proposal_id}:{}),...(spinToday(s.spin)?{spin:spinToday(s.spin)}:{})}:{version:1,view:VIEW}}
// Today's spin, kept so a reopened card shows it at rest instead of offering another. Gone once next_spin_at passes.
function spinToday(v){return v&&Number.isInteger(v.xp_won)&&Number.isInteger(v.total)&&Number.isInteger(v.streak_days)&&typeof v.next_spin_at==='string'&&Date.parse(v.next_spin_at)>Date.now()?{xp_won:v.xp_won,total:v.total,streak_days:v.streak_days,next_spin_at:v.next_spin_at,
 ...(Number.isInteger(v.draw_xp)&&Number.isInteger(v.streak_xp)?{draw_xp:v.draw_xp,streak_xp:v.streak_xp}:{})}:null}
function saveState(patch){state={...state,...patch,version:1,view:VIEW};try{window.openai?.setWidgetState?.(state)}catch{/* The card still works without persistence. */}}
function reportHeight(){if(heightFrame!==null)return;heightFrame=window.requestAnimationFrame(()=>{heightFrame=null;const h=Math.ceil(root.getBoundingClientRect().height);if(h!==lastHeight){lastHeight=h;if(window.parent!==window)notify('ui/notifications/size-changed',{height:h});try{window.openai?.notifyIntrinsicHeight?.(h)}catch{/* optional */}}})}
function applyInsets(insets){if(!insets)return;for(const edge of ['top','right','bottom','left']){const v=insets[edge];document.documentElement.style.setProperty(`--host-${edge}`,`${typeof v==='number'&&Number.isFinite(v)&&v>=0?v:0}px`)}}

// ---- Results -----------------------------------------------------------------------------------
const ERROR_TEXT_MAX=4096;
function errorEnvelope(r){
 const text=Array.isArray(r?.content)?r.content.find(c=>c&&c.type==='text'&&typeof c.text==='string')?.text:undefined;
 if(typeof text!=='string'||text.length>ERROR_TEXT_MAX)return null;
 try{const v=JSON.parse(text);if(!v||typeof v!=='object'||typeof v.error!=='string'||!/^[A-Z_]{1,40}$/.test(v.error))return null;const fund=fundUrl(v.fund_url);return fund?{error:v.error,fund_url:fund}:{error:v.error}}catch{return null}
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
 if(typeof d.proposal_id==='string'&&Array.isArray(d.legs)&&d.totals)return 'basket';
 if(typeof d.trade_id==='string'&&Array.isArray(d.legs))return 'receipt';
 if(d.wallets&&typeof d.ready==='string')return 'home';
 if(d.solana&&d.base&&has(d,'priced_at'))return 'portfolio';
 if(Array.isArray(d.rows)&&d.me)return 'leaderboard';
 if(Number.isInteger(d.xp_won))return 'spin';
 return null;
}
function takeConfirm(p,meta){
 const c=meta?.[CONFIRM_KEY];const key=`${p.proposal_id}:${p.revision}`;
 const expires=typeof c?.expires_at==='string'?Date.parse(c.expires_at):NaN;
 if(c&&typeof c.code==='string'&&CODE.test(c.code)&&Number.isFinite(expires)&&!spent.has(key))confirm={proposal_id:p.proposal_id,revision:p.revision,code:c.code,expires};
 else if(confirm&&(confirm.proposal_id!==p.proposal_id||confirm.revision!==p.revision))confirm=null;
 window.clearTimeout(expiryTimer);
 if(confirm){const left=confirm.expires-SKEW_MS-now();if(left>0)expiryTimer=window.setTimeout(render,Math.min(left+50,2147483000))}
}
function show(data,meta){
 let kind=kindOf(data);
 if(kind==='basket'){
  const cur=current?.kind==='basket'?current.data:null;
  if(cur&&cur.proposal_id===data.proposal_id&&data.revision<cur.revision)return;
  if(state.trade_id&&state.proposal_id===data.proposal_id){current={kind:'receipt',data:{trade_id:state.trade_id,direction:data.direction,status:'submitted',legs:[]}};render();poll(0);return}
  takeConfirm(data,meta);keepRoster(data);if(!hold){draft=null;amountDraft=null}inlineError=null;
 }
 if(kind==='receipt'&&data.status==='requote_required'&&data.requote){note='The price moved. Check the new quote, then tap again.';return show(data.requote,meta)}
 if(kind==='receipt'&&TRADE_ID.test(data.trade_id)){if(state.trade_id!==data.trade_id){polls=0;pollFailures=0}saveState({trade_id:data.trade_id,...(PROPOSAL_ID.test(data.proposal_id??'')?{proposal_id:data.proposal_id}:{})});if(!FINAL.has(data.status))poll(POLL_MS);else window.clearTimeout(pollTimer)}
 if(kind==='spin'){spinWon=data;saveState({spin:spinToday(data)??undefined});if(current?.kind==='home'){const x=current.data.xp||{};const m=x.next_streak_milestone&&x.next_streak_milestone.days>data.streak_days?x.next_streak_milestone:null;current.data={...current.data,xp:{...x,total:data.total,streak_days:data.streak_days,spin_available:false,next_streak_milestone:m}};render();return}}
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
 const c=meta?.[CONFIRM_KEY];
 const key=JSON.stringify([data,typeof c?.expires_at==='string'?c.expires_at:null,!!isError]);
 if(key===lastKey)return;lastKey=key;
 if(data===null)return;
 show(data,meta);
}

// ---- Actions -----------------------------------------------------------------------------------
function canTap(p){return !!confirm&&confirm.proposal_id===p.proposal_id&&confirm.revision===p.revision&&now()<confirm.expires-SKEW_MS&&!busy&&!quoting&&!draft&&amountDraft===null&&canCall()}
async function tap(){
 const p=current?.data;if(current?.kind!=='basket'||!canTap(p))return;
 const c=confirm;confirm=null;window.clearTimeout(expiryTimer);spent.add(`${c.proposal_id}:${c.revision}`);
 busy=true;note=null;render();
 let r;
 try{r=await callTool('execute_trade',{proposal_id:c.proposal_id,revision:c.revision,confirm:c.code},30000)}
 catch{busy=false;note='No answer yet. Ask in the chat for your trade status before you try again.';render();return}
 busy=false;const u=unwrap(r);
 if(kindOf(u.data)==='error'){current={kind:'error',data:u.data,proposal_id:p.proposal_id};render();return}
 show(u.data,u.meta);
}
async function requestQuote(args){
 if(quoting){queuedQuote=args;render();return}
 quoting=true;inlineError=null;render();
 let u;
 try{u=unwrap(await callTool('yeet_quote',args))}catch{u={data:{error:'TEMPORARILY_UNAVAILABLE'},meta:null}}
 quoting=false;
 if(queuedQuote){const next=queuedQuote;queuedQuote=null;requestQuote(next);return}
 if(kindOf(u.data)==='basket'){note=null;show(u.data,u.meta);return}
 if(current?.kind==='basket'){inlineError=typeof u.data?.error==='string'?u.data.error:'TEMPORARILY_UNAVAILABLE';render();return}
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
 const most=BigInt(AMOUNT_MAX)*1000000n;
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
// ---- Amount: a field and a slider, 3 USDC per coin up to 25. The word on the button gets wider with the amount. ----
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
function amountBounds(p,parts){
 const coins=Math.max(1,parts.filter(x=>x>0).length),leg=Number(p.min_leg_usdc)||3,cur=Number(p.amount_usdc)||0;
 let min=Math.ceil(leg*coins);if(cur>0&&cur<min)min=Math.max(1,Math.floor(cur));
 return {min,max:Math.max(AMOUNT_MAX,Math.ceil(cur),min)};
}
const widthAt=(v,b)=>b.max>b.min?Math.min(1,Math.max(0,(v-b.min)/(b.max-b.min))):1;
function touchAmount(){confirm=null;window.clearTimeout(expiryTimer);inlineError=null;note=null}
/** While the slider moves or digits are typed: repaint the shares and the word in place. No quote yet. */
function onAmountInput(raw,from){
 const p=current?.data,ui=basketUi;if(current?.kind!=='basket'||p.direction==='skeet'||busy||!ui||!roster)return;
 const n=Number(raw);if(raw===''||!Number.isFinite(n))return;
 const v=Math.min(ui.bounds.max,Math.max(ui.bounds.min,Math.round(n*100)/100));
 touchAmount();amountDraft=trimAmount(v);
 if(from==='field'&&v!==n){ui.trade.disabled=true;return}
 if(from!=='field')ui.num.value=amountDraft;
 if(from!=='range')ui.range.value=String(Math.round(v));
 paintRange(ui.range,ui.bounds);ui.range.setAttribute('aria-valuetext',`${amountDraft} USDC`);
 const parts=partsOf(p),sum=parts.reduce((a,c)=>a+c,0),shares=split(micro(amountDraft),parts);
 ui.shares.forEach((node,i)=>{if(node&&parts[i]>0)node.textContent=`${pct(sum>0?parts[i]*100/sum:NaN)??'—'} · ${shares?usdMicro(shares[i]):'—'}`});
 const e=estimates(p,parts);ui.est.forEach((n,i)=>{if(n&&e.rows[i]){n.amt.textContent=`≈ ${e.rows[i].amt??'—'}`;n.usd.textContent=e.rows[i].usd??'—'}});
 ui.get.textContent=`Get ≈ ${e.get??'—'}`;
 ui.trade.disabled=true;ui.spend.textContent=`Spend ${usdFmt.format(v)}`;ui.totals.classList.add('stale');
 stretchTo(ui.word,widthAt(v,ui.bounds),from==='field');
 if(ui.note)ui.note.textContent='New amount. The quote updates when you let go.';
}
/** The slider was let go, or the field was left: ask for a quote at the new amount. */
function onAmountCommit(raw){
 const p=current?.data,ui=basketUi;if(current?.kind!=='basket'||p.direction==='skeet'||busy||!ui||!roster)return;
 if(raw!==undefined){const n=Number(raw);if(raw===''||!Number.isFinite(n)){amountDraft=null;render();return}
  touchAmount();amountDraft=trimAmount(Math.min(ui.bounds.max,Math.max(ui.bounds.min,n)))}
 if(amountDraft===null)return;
 hold=holdFor(p,partsOf(p),roster.symbols,amountDraft);
 if(hold){queuedQuote=null;render();return}
 requestQuote(quoteArgs(p));
}
function paintRange(range,b){const v=Number(range.value);range.style.setProperty('--fill',`${(widthAt(v,b)*100).toFixed(1)}%`)}
function poll(delay){
 window.clearTimeout(pollTimer);
 const id=state.trade_id;if(!id||!canCall()||polls>=POLL_MAX)return;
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
function goBack(){if(!back||busy)return;current=back;back=null;draft=null;amountDraft=null;hold=null;note=null;inlineError=null;window.clearTimeout(expiryTimer);render()}
// ---- Daily spin: the wheel starts on the tap, the server draws, the wheel lands on the slice it names --------
const WHEEL_COLORS=[{color:'#2430FF',deep:'#141A9E',ink:'#ffffff'},{color:'#EEF0FF',deep:'#AEB5F2',ink:'#0F1240'},{color:'#FF4D8D',deep:'#B3205A',ink:'#0F1240'},
 {color:'#4A55FF',deep:'#1820C4',ink:'#ffffff'},{color:'#22E27A',deep:'#0B8C47',ink:'#0F1240'}];
const WHEEL_TOP={color:'#FFE03A',deep:'#C79A00',ink:'#0F1240'};
/** One slice per base + bonus value from the contract, small and large alternating round the wheel; tier 0..5 by size. */
const SLICES=(()=>{
 const base=Number.isInteger(SPIN?.base_xp)?SPIN.base_xp:0;
 const xp=[...new Set((Array.isArray(SPIN?.bonus_xp)?SPIN.bonus_xp:[]).filter(Number.isInteger).map(b=>base+b))].sort((a,b)=>a-b);
 if(xp.length<2)return [];
 const order=[];for(let lo=0,hi=xp.length-1;lo<=hi;lo+=1,hi-=1){order.push(xp[lo]);if(hi!==lo)order.push(xp[hi])}
 let k=0;
 return order.map(v=>{const rank=xp.indexOf(v);const tier=Math.round(rank*5/(xp.length-1));const top=rank===xp.length-1;
  return {xp:v,label:`+${v}`,sub:'XP',tier,...(top?WHEEL_TOP:WHEEL_COLORS[k++%WHEEL_COLORS.length])}});
})();
/** The slice for a spin: the server's parts when present (base + draw_xp on the wheel, streak_xp shown apart);
 * otherwise base + bonus, or that plus the fixed streak bonus, else the nearest value. */
function sliceFor(spin){
 const xpWon=spin.xp_won;
 if(Number.isInteger(spin.draw_xp)&&Number.isInteger(spin.streak_xp)){
  const base=Number.isInteger(SPIN?.base_xp)?SPIN.base_xp:0;
  const i=SLICES.findIndex(c=>c.xp===base+spin.draw_xp);if(i>=0)return {slice:i,streak:spin.streak_xp};
 }
 let i=SLICES.findIndex(c=>c.xp===xpWon);if(i>=0)return {slice:i,streak:0};
 const bonus=Number.isInteger(SPIN?.streak_bonus_xp)?SPIN.streak_bonus_xp:0;
 i=SLICES.findIndex(c=>c.xp===xpWon-bonus);if(bonus&&i>=0)return {slice:i,streak:bonus};
 i=0;SLICES.forEach((c,k)=>{if(Math.abs(c.xp-xpWon)<Math.abs(SLICES[i].xp-xpWon))i=k});return {slice:i,streak:0};
}
const canWheel=()=>SLICES.length>=2&&typeof window.requestAnimationFrame==='function';
/** The wheel lives across renders: render() moves the same node, so the motion never restarts. */
function wheelNode(won){
 if(!wheel){
  wheelBox=el('div','spin-wheel');
  const at=won?sliceFor(won).slice:null;
  try{wheel=Wheel.createWheel(wheelBox,{slices:SLICES,labels:'across',restSlice:at,won:!!won,canSpin:()=>canCall()&&!spinBusy&&!spinWon,onSpin:startSpin,onStopped:wheelStopped})}
  catch{wheelBox=null;return null}
  if(won)wheel.setHub(`+${won.xp_won}`,'XP');
 }
 return wheelBox;
}
async function startSpin(v0,windup){
 if(spinBusy||spinWon||!canCall()||!wheel||!wheel.start(v0,windup))return;
 spinBusy=true;note=null;wheel.setEnabled(false);wheel.setHub('','');render();
 let u;try{u=unwrap(await callTool('daily_spin',{}))}catch{u={data:{error:'TEMPORARILY_UNAVAILABLE'}}}
 if(kindOf(u.data)==='spin'){spinLanding=u.data;wheel.land(sliceFor(u.data).slice);return}
 wheel.abort();spinBusy=false;wheel.setHub('SPIN','');wheel.setEnabled(true);
 note=ERRORS[u.data?.error]?.[0]??ERRORS.TEMPORARILY_UNAVAILABLE[0];render();
}
function wheelStopped(){
 const d=spinLanding;if(!d)return;spinLanding=null;spinBusy=false;
 wheel.setHub(`+${d.xp_won}`,'XP');show(d,null);
}
// A reopened home card whose spin is used up: the server returns today's spin again, shown at rest.
async function recallSpin(){
 if(spinRecalled||spinWon||!canCall())return;spinRecalled=true;
 let u;try{u=unwrap(await callTool('daily_spin',{}))}catch{return}
 if(kindOf(u.data)==='spin'&&!spinWon)show(u.data,null);
}
function spinPanel(h){
 const won=spinWon;const box=el('div','spin');
 const top=el('div','spin-head');top.append(display('h2','Daily spin','spin'));mark(box,'spin');
 box.append(top);
 const node=wheelNode(won);if(!node)return null;
 {const b=button('quiet small sound',wheel.sound.on?'Sound on':'Sound off',null);b.setAttribute('aria-pressed',String(wheel.sound.on));b.onclick=()=>{wheel.sound.set(!wheel.sound.on);render()};top.append(b)}
 wheel.setEnabled(!spinBusy);box.append(node);
 if(won){
  box.append(el('p','spin-line won',`+${won.xp_won} XP`));
  const s=sliceFor(won);if(s.streak)box.append(el('p','spin-line',`Includes a ${s.streak} XP streak bonus`));
  const next=clock(won.next_spin_at);if(next)box.append(el('p','fine',`Next spin after ${next}`));
 }else box.append(el('p','spin-line',spinBusy?'Spinning…':'Tap SPIN or swipe the wheel'));
 return box;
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
function shortAddr(a){return typeof a==='string'&&a.length>12?`${a.slice(0,6)}…${a.slice(-4)}`:a??''}
function clock(iso){const t=new Date(iso);return Number.isFinite(t.getTime())?new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'}).format(t):null}
function safeSymbol(s){return typeof s==='string'&&SYMBOL.test(s)?s:null}
function coinName(s){return s&&Object.hasOwn(COINS,s)?COINS[s]:null}
function txUrl(hash,chain){if(chain==='base'&&EVM_TX.test(hash))return `https://basescan.org/tx/${hash}`;if(chain==='solana'&&SOL_TX.test(hash))return `https://solscan.io/tx/${hash}`;return null}
function safeUrl(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&EXPLORERS.has(u.hostname)?u.href:null}catch{return null}}
// Where to add funds: any https page without credentials (the server names it; the card only opens it on a tap).
function fundUrl(v){if(typeof v!=='string'||v.length>2048||/\s/.test(v))return null;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}}

// ---- Brand parts, lifted from apps/landing/ui.js and brand/kit.html: outlines, icons, coin chips, living buttons ----
const ICONS={
 bolt:[['path',{d:'M14.2 1.5 4.5 13.6h6.1L9 22.5l10.5-12.7h-6.4z',fill:'currentColor',stroke:'currentColor','stroke-width':'1.2','stroke-linejoin':'round'}]],
 flame:[['path',{d:'M12 2c1 4 5 5.5 5 11a5 5 0 0 1-10 0c0-2.5 1.2-3.8 2.2-4.8.2 1.6.9 2.6 1.8 3.1C10.6 8.4 11 5 12 2z',fill:'currentColor'}]],
 crown:[['path',{d:'M3 18 2 7l5.5 4L12 4l4.5 7L22 7l-1 11z',fill:'currentColor'}]],
 check:[['path',{d:'m4 12.5 5 5L20 6',fill:'none',stroke:'currentColor','stroke-width':'3.2','stroke-linecap':'round','stroke-linejoin':'round'}]],
 share:[['path',{d:'M12 19V5M6 11l6-6 6 6',fill:'none',stroke:'currentColor','stroke-width':'2.8','stroke-linecap':'round','stroke-linejoin':'round'}]],
 // SKEET's own mark (brand/kit.html i-skeet): a target, never the bolt.
 skeet:[['circle',{cx:'12',cy:'12',r:'7.5',fill:'none',stroke:'currentColor','stroke-width':'2.4'}],['path',{d:'M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4',fill:'none',stroke:'currentColor','stroke-width':'2.4','stroke-linecap':'round'}],['circle',{cx:'12',cy:'12',r:'2.6',fill:'currentColor'}]],
};
// The brand's rule: the word YEET is always followed by the bolt, and SKEET by its own mark.
const SIGN={YEET:'bolt',SKEET:'skeet'};
const SIGNED=/\b(YEET|SKEET)\b/;
const sign=word=>icon(SIGN[word],`wm ${SIGN[word]}`);
/** Puts the mark after every YEET and SKEET in the text of a node. Leaves outlines, inputs, canvases and reader-only text alone. */
function signWords(node){
 for(const child of [...node.childNodes]){
  if(child.nodeType===1){if(!child.matches('svg,canvas,input,textarea,.sr,.wm'))signWords(child);continue}
  if(child.nodeType!==3||!SIGNED.test(child.nodeValue))continue;
  const parts=child.nodeValue.split(/\b(YEET|SKEET)\b/),frag=document.createDocumentFragment();
  parts.forEach((t,k)=>{if(!t)return;if(k%2){const w=el('span','sw');w.append(document.createTextNode(t),sign(t));frag.append(w)}else frag.append(document.createTextNode(t))});
  child.replaceWith(frag);
 }
}
function icon(name,cls){const s=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false'},ICONS[name].map(([t,a])=>svg(t,a)));if(cls)s.setAttribute('class',cls);return s}
function brandMark(which,cls){const b=BRAND[which];const s=svg('svg',{viewBox:b.box,'aria-hidden':'true',focusable:'false'},[svg('path',{d:b.d})]);s.setAttribute('class',cls);return s}
// Display type: Archivo outlines, one svg per word. The words stay in the page as hidden text for readers and tests.
const NUM=/-?\d+(?:\.\d+)?/g;
function shift(d,dx){return d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g,(m,x,y)=>`${Math.round((+x+dx)*10)/10} ${y}`)}
function setLine(set,text,track,kern){
 let x=0,d='',prev='';
 for(const ch of text){const g=set[ch];if(!g){x+=TYPE.space;prev='';continue}
  if(kern&&prev&&TYPE.kern[prev+ch])x+=TYPE.kern[prev+ch];
  d+=shift(g[1],x);x+=g[0]+track;prev=ch}
 return {d,w:x-track};
}
function canSet(text){if(!TYPE||!text)return false;for(const c of text)if(c!==' '&&!Object.hasOwn(TYPE.wide,c))return false;return true}
function display(tag,text,em){
 const h=el(tag,'display');if(!canSet(text)){h.textContent=text;return h}
 const vis=el('span','set');vis.setAttribute('aria-hidden','true');
 for(const w of text.split(' ').filter(Boolean)){
  const L=setLine(TYPE.wide,w,-34,true);const s=svg('svg',{viewBox:`0 0 ${Math.round(L.w)} ${TYPE.em}`,focusable:'false'},[svg('path',{d:L.d})]);
  s.style.width=`${(L.w/TYPE.em).toFixed(3)}em`;const span=el('span',em&&w.toLowerCase().replace(/[^a-z]/g,'')===em.toLowerCase()?'yw em':'yw');span.append(s);
  const bare=w.replace(/[^A-Za-z]/g,'');if(Object.hasOwn(SIGN,bare))span.append(sign(bare));
  vis.append(span);
 }
 h.append(el('span','sr',text),vis);return h;
}
// The word on a button: outlines that run between the narrow cut (0) and the wide cut (1). The button keeps its size.
const MORPH=new Map();
function morph(text){
 if(MORPH.has(text))return MORPH.get(text);
 let m=null;
 if(TYPE&&[...text].every(c=>Object.hasOwn(TYPE.wide,c)&&Object.hasOwn(TYPE.narrow,c))){
  const A=setLine(TYPE.wide,text,-6,true),B=setLine(TYPE.narrow,text,10,false);
  const dB=shift(B.d,Math.round((A.w-B.w)/2));
  const wide=A.d.match(NUM).map(Number),narrow=dB.match(NUM).map(Number),glue=A.d.split(NUM);
  if(wide.length===narrow.length&&dB.split(NUM).join()===glue.join())m={w:Math.round(A.w),nw:B.w,wideD:A.d,narrowD:dB,
   at:t=>{let d=glue[0];for(let i=0;i<wide.length;i+=1)d+=`${Math.round((narrow[i]+(wide[i]-narrow[i])*t)*10)/10}${glue[i+1]}`;return d}};
 }
 MORPH.set(text,m);return m;
}
/** Puts the word on a button as outlines at width t (0 narrow, 1 wide); with `idle` it runs between the two on its own. */
// The word's mark rides in the same drawing, just after the last letter, so it follows the word as it narrows.
const MARK_U=620,MARK_GAP=90;
const markXY=(m,t)=>`${Math.round((m.w+m.nw)/2*(1-t)+m.w*t+MARK_GAP)} ${TYPE.base-350-MARK_U/2}`;
const markAt=(m,t)=>`translate(${markXY(m,t)})`;
function wordLabel(b,text,t,idle){
 const m=morph(text);if(!m)return null;
 const path=svg('path',{d:m.at(t)});
 const kind=Object.hasOwn(SIGN,text)?SIGN[text]:null;
 const mk=kind?svg('g',{class:`wm-in ${kind}`,transform:markAt(m,t)},[svg('g',{transform:`scale(${MARK_U/24})`},ICONS[kind].map(([tag,a])=>svg(tag,a)))]):null;
 const w=m.w+(mk?MARK_GAP+MARK_U:0);
 const s=svg('svg',{viewBox:`0 ${TYPE.base-700} ${w} 720`,focusable:'false'},mk?[path,mk]:[path]);s.style.aspectRatio=`${w} / 720`;
 if(idle&&!REDUCED){
  path.append(svg('animate',{attributeName:'d',dur:'5.2s',begin:'-2.6s',repeatCount:'indefinite',calcMode:'spline',keyTimes:'0;0.5;1',keySplines:'.45 0 .2 1;.45 0 .2 1',values:`${m.wideD};${m.narrowD};${m.wideD}`}));
  if(mk)mk.append(svg('animateTransform',{attributeName:'transform',type:'translate',dur:'5.2s',begin:'-2.6s',repeatCount:'indefinite',additive:'replace',calcMode:'spline',keyTimes:'0;0.5;1',keySplines:'.45 0 .2 1;.45 0 .2 1',
   values:[1,0,1].map(k=>markXY(m,k)).join(';')}));
 }
 const wrap=el('span','lbl');wrap.setAttribute('aria-hidden','true');wrap.append(s);
 b.replaceChildren(el('span','sr',text),wrap);
 return {path,mk,m,t,frame:null};
}
function setWord(word,t){word.t=t;word.path.setAttribute('d',word.m.at(t));word.mk?.setAttribute('transform',markAt(word.m,t))}
function stretchTo(word,t,smooth){
 if(!word)return;
 if(word.frame!==null){window.cancelAnimationFrame?.(word.frame);word.frame=null}
 if(!smooth||REDUCED||typeof window.requestAnimationFrame!=='function'){setWord(word,t);return}
 const from=word.t,t0=window.performance?.now?.()??0,ms=220;
 const tick=()=>{const k=Math.min(1,((window.performance?.now?.()??t0+ms)-t0)/ms),e=1-(1-k)*(1-k);setWord(word,from+(t-from)*e);word.frame=k<1?window.requestAnimationFrame(tick):null};
 word.frame=window.requestAnimationFrame(tick);
}
/** The living button: breathing glow, a light that runs the border, a moving fill and a glint. All CSS. */
function liven(b){const fx=el('span','fx');fx.setAttribute('aria-hidden','true');const ring=el('i','fx-ring');ring.append(el('b'));const fill=el('i','fx-fill');fill.append(el('b','fx-flow'),el('b','fx-sheen'));fx.append(el('i','fx-glow'),ring,fill);b.classList.add('zap');b.prepend(fx);return b}
function coinChip(symbol,cls){
 const usd=symbol==='USDC';const a=el('span',`coin${usd?' usd':''}${cls?` ${cls}`:''}`,usd?'$':symbol?symbol.slice(0,3):'?');a.setAttribute('aria-hidden','true');
 if(!usd){let h=0;for(const ch of symbol||'?')h=(h*31+ch.charCodeAt(0))>>>0;if(h%5)a.classList.add(`c${h%5+1}`)}
 return a;
}
const COIN_FILL=['#FFB238','#F27BB3','#9C84FF','#38D1C0','#E3A86B'];
function coinFill(symbol){let h=0;for(const ch of symbol||'?')h=(h*31+ch.charCodeAt(0))>>>0;return COIN_FILL[h%5]}
// Add funds: the host opens it (ui/open-link, then window.openai.openExternal); with neither, it is a plain link.
function fundButton(url){const a=el('a','btn primary fund','Add funds');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.dataset.role='fund';liven(a);
 a.onclick=async e=>{if(!host.canOpen&&typeof window.openai?.openExternal!=='function')return;e.preventDefault();try{await openLink(url)}catch{note='This link couldn’t open here.';render()}};
 const box=el('div','actions');box.append(a);return mark(box,'fund')}
function link(text,url){const a=el('a','tx',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.onclick=async e=>{e.preventDefault();try{await openLink(url)}catch{note='This link couldn’t open here.';render()}};return a}
function button(cls,text,onclick){const b=el('button',`btn ${cls}`,text);b.type='button';if(onclick)b.onclick=onclick;return b}
function head(title,sub,em){const h=el('div','head');const t=el('div','title');if(!SIGNED.test(title))t.append(brandMark('mark','mark'));t.append(display('h1',title,em));h.append(t);if(sub)h.append(el('span','sub',sub));return mark(h,'head',true)}
function noteLine(text,cls='note'){const n=el('p',cls,text);n.setAttribute('role','status');return mark(n,'note',true)}
function xpChip(text){const x=el('p','xp');x.append(icon('bolt'),document.createTextNode(text));return mark(x,'xp',true)}

// ---- Share: a 1200 x 630 picture drawn on a canvas. The logo, the coins and yeet.win; never an address or a balance. ----
function shareScene(){
 const c=current;if(!c||typeof document.createElement('canvas').getContext!=='function')return null;
 if(c.kind==='receipt'&&(c.data.status==='success'||c.data.status==='partial')){
  const t=c.data,skeet=t.direction==='skeet';
  const coins=skeet?(Array.isArray(t.legs)?t.legs:[]).filter(l=>l?.status==='SUCCESS').map(l=>safeSymbol(l.symbol)).filter(Boolean)
   :(Array.isArray(t.received)?t.received:[]).map(r=>safeSymbol(r?.symbol)).filter(Boolean);
  return coins.length?{lines:skeet?['Cashed','out.']:['I got a','win.'],coins}:null;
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
function shareButton(){const b=button('quiet small',null,()=>{shareOpen=!shareOpen;shareSay=null;render()});if(!shareOpen)b.append(icon('share','ico'));b.append(document.createTextNode(shareOpen?'Close':'Share'));b.dataset.role='share';b.setAttribute('aria-expanded',String(shareOpen));return b}
function sharePanel(scene){
 const box=mark(el('div','share-panel'),'share');const cv=el('canvas');cv.setAttribute('role','img');cv.setAttribute('aria-label',`YEET share picture: ${scene.lines.join(' ')} ${listOf(scene.coins.slice(0,5))}`);
 box.append(cv);
 if(!paintShare(cv,scene)){cv.remove();box.append(el('p','note','A picture can’t be made in this window.'));return box}
 const acts=el('div','actions');
 if(typeof window.navigator?.share==='function'){const s=button('small','Share picture',()=>sendPicture('share',cv));s.dataset.role='share-send';acts.append(s)}
 const save=button('small','Save picture',()=>sendPicture('save',cv));save.dataset.role='share-save';acts.append(save);
 box.append(acts);if(shareSay)box.append(el('p','note',shareSay));
 return box;
}

// ---- Views -------------------------------------------------------------------------------------
const WARN={COST_HIGH:'Cost is above 3%',LEG_SMALL:'One coin is near the minimum',BALANCE_LOW:'Not enough funds yet',SIGNER_MISSING:'Wallet needs set-up'};
/** The trade wire: USDC on Base, through NEAR Intents, to the coins on Solana (the other way for a SKEET). */
function route(direction,symbols,state){
 const skeet=direction==='skeet';const box=mark(el('div','route'),'route');box.dataset.state=state;box.dataset.direction=skeet?'skeet':'yeet';box.setAttribute('aria-hidden','true');
 const node=(ic,title,sub)=>{const n=el('div','nd');n.append(ic,el('b',null,title),document.createTextNode(sub));return n};
 const usdc=()=>{const i=coinChip('USDC','ic');return node(i,'USDC','Base')};
 const coins=()=>{const i=coinChip(symbols[0]??null,'ic');return node(i,symbols.length===1?symbols[0]:`${symbols.length} coins`,'Solana')};
 const near=el('span','ic');near.style.background=state==='off'?'var(--line-strong)':'var(--yeet)';near.style.color='var(--ink)';near.append(icon(state==='done'?'check':'bolt'));
 box.append(skeet?coins():usdc(),el('div','wire'),node(near,'NEAR','Intents'),el('div','wire'),skeet?usdc():coins());
 return box;
}
function renderBasket(p){
 const skeet=p.direction==='skeet';
 if(!skeet&&(!roster||roster.proposal_id!==p.proposal_id))keepRoster(p);
 const parts=skeet?[]:partsOf(p);
 const rows=skeet?p.legs.slice(0,5).map(l=>({sym:safeSymbol(l.symbol),leg:l})):roster.symbols.map(s=>({sym:s,leg:legOf(p,s)}));
 const inTrade=skeet?rows.length:parts.filter(x=>x>0).length;
 const sum=parts.reduce((a,b)=>a+b,0);const shares=skeet?null:split(micro(amountOf(p)),parts);
 const ests=skeet?null:estimates(p,parts);
 const card=el('section','card basket');card.dataset.direction=skeet?'skeet':'yeet';
 card.append(head(skeet?'SKEET to USDC':'YEET basket',`${inTrade} coin${inTrade===1?'':'s'}`,skeet?'skeet':'yeet'));
 const ui={shares:[],est:[],bounds:null,num:null,range:null,trade:null,word:null,note:null,spend:null,get:null,totals:null};
 const list=el('ul','rows');
 rows.forEach(({sym,leg:l},i)=>{
  const off=!skeet&&parts[i]===0;
  const li=mark(el('li',off?'row off':'row'),`row:${sym}`);li.append(coinChip(sym));
  const who=el('div','who');who.append(el('span','sym',sym??'?'));
  if(!skeet){const share=el('span','share',off?'0% · not in this trade':`${pct(sum>0?parts[i]*100/sum:NaN)??'—'} · ${shares?usdMicro(shares[i]):'—'}`);share.dataset.role='share';who.append(share);ui.shares[i]=share}
  const name=coinName(sym);if(name)who.append(el('span','name',name));li.append(who);
  const est=el('div',skeet?'est end':'est');
  if(skeet){est.append(el('span','amt',`${amount(l.amount_in)??'—'} ${sym??''}`.trim()),el('span','usd',`≈ ${money(l.est_out_usd)??'—'}`))}
  else if(off||!l){est.classList.add('muted');est.append(el('span','amt','—'))}
  else{const e=ests.rows[i];const a=el('span','amt',`≈ ${e?.amt??'—'}`),u=el('span','usd',e?.usd??'—');est.append(a,u);ui.est[i]={amt:a,usd:u}}
  li.append(est);
  if(!skeet&&Number.isInteger(parts[i])){
   const s=el('div','stepper');s.setAttribute('role','group');s.setAttribute('aria-label',`${sym} parts`);
   const minus=button('step','−',()=>onStep(i,-1));minus.setAttribute('aria-label',`Less ${sym}`);minus.disabled=busy||!step(parts,i,-1);
   const plus=button('step','+',()=>onStep(i,1));plus.setAttribute('aria-label',`More ${sym}`);plus.disabled=busy||!step(parts,i,1);
   const v=el('output','parts',String(parts[i]));v.setAttribute('aria-label',`${parts[i]} of ${sum} parts`);
   s.append(minus,v,plus);li.append(s);
  }
  list.append(li);
 });
 card.append(list);
 if(!skeet){
  // Amount: the field and the slider set the same number. Parts stay as they are; the quote follows on release.
  const b=amountBounds(p,parts),cur=Number(amountOf(p))||0;ui.bounds=b;
  const box=mark(el('div','amount'),'amount');
  const field=el('label','field');const num=el('input');num.type='number';num.inputMode='decimal';num.min=String(b.min);num.max=String(b.max);num.step='0.5';num.value=trimAmount(cur);num.setAttribute('aria-label','Amount in USDC');
  field.append(num,el('span',null,'USDC'));
  const slide=el('div','slide');const range=el('input');range.type='range';range.min=String(b.min);range.max=String(b.max);range.step='1';range.value=String(Math.min(b.max,Math.max(b.min,Math.round(cur))));
  range.setAttribute('aria-label','Amount in USDC, slider');range.setAttribute('aria-valuetext',`${trimAmount(cur)} USDC`);range.dataset.role='amount';paintRange(range,b);
  const ends=el('div','ends');ends.setAttribute('aria-hidden','true');ends.append(el('span',null,String(b.min)),el('span',null,`${b.max} USDC`));
  slide.append(range,ends);box.append(field,slide);
  num.disabled=range.disabled=busy||!canCall();
  range.oninput=()=>onAmountInput(range.value,'range');range.onchange=()=>onAmountCommit();
  num.oninput=()=>onAmountInput(num.value,'field');num.onchange=()=>onAmountCommit(num.value);
  ui.num=num;ui.range=range;card.append(box);
 }
 const t=p.totals||{};const totals=mark(el('p','totals'),'totals');if(amountDraft!==null||draft)totals.classList.add('stale');
 const spend=el('span',null,`${skeet?'Sell':'Spend'} ${amountDraft!==null?usdFmt.format(Number(amountDraft)):money(t.in_usd)??'—'}`);
 const get=el('span',null,`Get ≈ ${(skeet?money(t.out_usd):ests.get)??'—'}`);
 totals.append(spend,get,el('span',(p.warnings||[]).includes('COST_HIGH')?'cost high':'cost',`Cost ${pct(t.cost_pct)??'—'}`));
 ui.spend=spend;ui.get=get;ui.totals=totals;card.append(totals);
 const warns=(Array.isArray(p.warnings)?p.warnings:[]).filter(w=>Object.hasOwn(WARN,w)&&w!=='COST_HIGH');
 if(warns.length){const box=mark(el('div','chips'),'warns');for(const w of warns)box.append(el('span','chip plain',WARN[w]));card.append(box)}
 if(hold){const box=mark(el('div','inline-error'),'hold');box.setAttribute('role','alert');box.dataset.role='hold';box.append(el('strong',null,hold.title),el('span',null,hold.text));card.append(box)}
 else if(inlineError){const e=ERRORS[inlineError]||ERRORS.TEMPORARILY_UNAVAILABLE;const box=mark(el('div','inline-error'),'problem');box.setAttribute('role','alert');box.append(el('strong',null,e[0]),el('span',null,e[1]));card.append(box)}
 if(busy)card.append(route(p.direction,rows.filter((r,i)=>skeet||parts[i]>0).map(r=>r.sym).filter(Boolean),'run'));
 const actions=mark(el('div','actions'),'actions');
 const live=canTap(p);
 const primary=button(`primary ${skeet?'skeet':'yeet'}`,busy?'Sending…':skeet?'SKEET':'YEET',()=>tap());primary.disabled=!live;primary.dataset.role='trade';
 if(!busy)ui.word=wordLabel(primary,skeet?'SKEET':'YEET',skeet?1:widthAt(Number(amountOf(p))||0,ui.bounds),skeet);
 liven(primary);ui.trade=primary;actions.append(primary);
 const expired=!busy&&!quoting&&!draft&&amountDraft===null&&!live;
 if(expired&&canCall()){const r=button('quiet','Refresh quote',()=>refresh(p.proposal_id));r.dataset.role='refresh';actions.append(r)}
 if(back&&!busy){const r=button('quiet','Back',goBack);r.dataset.role='back';actions.append(r)}
 card.append(actions);
 let said;
 if(note)said=noteLine(note);
 else if(hold)said=noteLine(skeet?'Change the coins to get a new quote.':'Change the parts or the amount to get a new quote.');
 else if(quoting||draft||amountDraft!==null)said=noteLine('Updating quote…');
 else if(busy)said=noteLine('Sending your trade…');
 else if(!canCall())said=noteLine('Open this card in the chat to trade.');
 else if(expired)said=noteLine('Quote expired. Refresh for live numbers.');
 else said=noteLine(`Ready${Number.isInteger(t.time_estimate_s)?` · about ${Math.max(1,Math.round(t.time_estimate_s/60))} min to land`:''}`);
 ui.note=said;card.append(said);
 card.append(el('p','fine','Meme coins can go to zero. Only your tap trades.'));
 basketUi=skeet?null:ui;
 return card;
}
const TRADE_TITLE={signing:'Signing',submitted:'Sent',settling:'Swapping',success:'Done',partial:'Partly done',refunded:'Refunded',failed:'Didn’t go through',requote_required:'Price moved'};
/** Where a leg's funds are at each status: [YEET, SKEET]. FAILED has no line; the refund reason covers it. */
const FUNDS_AT={not_sent:['still in your Base wallet','still in your Solana wallet'],sent:['on the way to the 1Click deposit address','on the way to the 1Click deposit address'],PENDING_DEPOSIT:['on the way to the 1Click deposit address','on the way to the 1Click deposit address'],KNOWN_DEPOSIT_TX:['at the 1Click deposit address','at the 1Click deposit address'],INCOMPLETE_DEPOSIT:['at the 1Click deposit address, short of the quote','at the 1Click deposit address, short of the quote'],PROCESSING:['being swapped on NEAR Intents','being swapped on NEAR Intents'],SUCCESS:['in your Solana wallet','in your Base wallet'],REFUNDED:['refunded to your Base wallet','refunded to your Solana wallet']};
const LEG_STATUS={PENDING_DEPOSIT:['Waiting for deposit','wait'],KNOWN_DEPOSIT_TX:['Deposit seen','wait'],INCOMPLETE_DEPOSIT:['Deposit short','bad'],PROCESSING:['Swapping','wait'],SUCCESS:['Received','ok'],REFUNDED:['Refunded','bad'],FAILED:['Failed','bad'],sent:['Sent','wait'],failed:['Failed','bad'],not_sent:['Not sent','bad']};
const ROUTE_STATE={success:'done',partial:'part',refunded:'off',failed:'off'};
function renderReceipt(t){
 const skeet=t.direction==='skeet';const final=FINAL.has(t.status);
 const card=el('section','card receipt');card.dataset.status=t.status??'';
 card.append(head(TRADE_TITLE[t.status]??'Your trade',skeet?'SKEET':'YEET'));
 const legs=Array.isArray(t.legs)?t.legs.slice(0,5):[];
 const syms=legs.map(l=>safeSymbol(l.symbol)).filter(Boolean);
 if(syms.length)card.append(route(t.direction,syms,ROUTE_STATE[t.status]??'run'));
 const list=el('ul','rows');
 for(const l of legs){
  const sym=safeSymbol(l.symbol);const li=mark(el('li','row'),`row:${sym}`);li.append(coinChip(sym));
  const who=el('div','who');who.append(el('span','sym',sym??'?'));
  const [label,tone]=LEG_STATUS[l.status]??['Pending','wait'];const badge=mark(el('span',`status ${tone}`,label),`status:${sym}`,true);who.append(badge);li.append(who);
  const right=el('div','est end');
  if(has(l,'amount_out')&&amount(l.amount_out))right.append(el('span','amt',`+${amount(l.amount_out)} ${skeet?'USDC':sym??''}`.trim()));
  else if(amount(l.amount_in))right.append(el('span','usd',`${amount(l.amount_in)} ${skeet?sym??'':'USDC'} in`.trim()));
  const links=el('span','links');
  const origin=skeet?'solana':'base',dest=skeet?'base':'solana';
  const u1=l.explorer_url?safeUrl(l.explorer_url):(l.tx_hash?txUrl(l.tx_hash,origin):(l.origin_tx?txUrl(l.origin_tx,origin):null));
  const u2=l.destination_tx?txUrl(l.destination_tx,dest):null;
  if(u1)links.append(link('Deposit',u1));if(u2)links.append(link('Swap',u2));
  if(links.childElementCount)right.append(links);
  li.append(right);
  const at=Object.hasOwn(FUNDS_AT,l.status)?FUNDS_AT[l.status][skeet?1:0]:null;
  if(at)li.append(mark(el('p','where',`Funds ${at}`),`where:${sym}`,true));
  if(typeof l.refund_reason==='string'&&l.refund_reason)li.append(el('p','reason',l.refund_reason.slice(0,200)));
  list.append(li);
 }
 if(legs.length)card.append(list);
 const got=(Array.isArray(t.received)?t.received:[]).filter(r=>safeSymbol(r?.symbol)&&amount(r?.amount));
 if(got.length){const p=mark(el('p','got'),'got');p.append(el('span','label','You got'));for(const r of got)p.append(el('strong',null,`${amount(r.amount)} ${r.symbol}`));card.append(p)}
 if(t.xp_award&&Number.isInteger(t.xp_award.points))card.append(xpChip(`+${t.xp_award.points} XP · ${Number(t.xp_award.total).toLocaleString('en-US')} total`));
 const scene=final?shareScene():null;
 if(scene){const acts=mark(el('div','actions'),'actions');acts.append(shareButton());card.append(acts);if(shareOpen)card.append(sharePanel(scene))}
 if(note)card.append(noteLine(note));
 else if(!final)card.append(noteLine(canCall()?'Updating every 5 s…':'Ask in the chat for your trade status.'));
 const when=clock(t.updated_at);if(when)card.append(el('p','fine',`Updated ${when}`));
 return card;
}
const READY={ready:['Ready to YEET','ok'],needs_signer:['Finish wallet set-up','wait'],needs_funds:['Add USDC on Base','wait'],paused:['Trading paused','bad']};
/** XP, the streak chip and one square per day up to the next streak bonus (seven days when none is ahead). */
function streakBox(xp){
 const box=mark(el('div','xpbox'),'xpbox');const top=el('div','top');
 top.append(mark(el('span','xpnum',`${xp.total.toLocaleString('en-US')} XP`),'xpnum',true));
 const days=Number.isInteger(xp.streak_days)?xp.streak_days:0;
 if(days>0){const chip=mark(el('span','stchip'),'stchip',true);chip.append(icon('flame'),document.createTextNode(`${days}-day streak`));top.append(chip)}
 box.append(top);
 const m=xp.next_streak_milestone;const ahead=m&&Number.isInteger(m.days)&&Number.isInteger(m.xp)&&m.days>days&&m.xp>0;
 const slots=ahead&&m.days<=10?m.days:7,first=ahead&&m.days<=10?1:Math.max(1,days-(xp.spin_available?5:6));
 const strip=el('div','days');strip.setAttribute('aria-hidden','true');
 for(let d=first;d<first+slots;d+=1){
  const on=d<=days,today=d===days+1&&xp.spin_available===true,goal=ahead&&d===m.days;
  const cell=el('div',`dd${on?' on':''}${today?' today':''}${goal?' goal':''}`);const sq=el('i');if(on)sq.append(icon('flame'));
  cell.append(sq,document.createTextNode(goal?`+${m.xp}`:String(d)));strip.append(cell);
 }
 box.append(strip);
 if(ahead)box.append(el('span','streak next',`Day ${m.days}: +${m.xp} XP streak bonus`));
 return box;
}
function renderHome(h){
 const card=el('section','card home');const [label,tone]=READY[h.ready]??['Checking…','wait'];
 const top=mark(el('div','head'),'head',true);const logo=el('h1','logo');logo.append(el('span','sr','YEET'),brandMark('logo','wordmark'));
 top.append(logo,el('span',`status ${tone}`,label));card.append(top);
 const list=el('ul','rows');
 const base=mark(el('li','row'),'row:base');base.append(coinChip('USDC'));const bw=el('div','who');bw.append(el('span','sym','USDC on Base'),el('span','name',shortAddr(h.wallets?.base?.address)));base.append(bw);
 const bal=el('div','est end');bal.append(el('span','amt',money(h.wallets?.base?.usdc)??'—'));base.append(bal);list.append(base);
 const sol=mark(el('li','row'),'row:sol');sol.append(coinChip('SOL'));const sw=el('div','who');sw.append(el('span','sym','Solana wallet'),el('span','name',shortAddr(h.wallets?.solana?.address)));sol.append(sw);
 sol.append(el('div','est end muted','Coins land here'));list.append(sol);
 card.append(list);
 if(h.xp&&Number.isInteger(h.xp.total))card.append(streakBox(h.xp));
 const fund=h.ready==='needs_funds'?fundUrl(h.fund_url):null;
 if(fund)card.append(fundButton(fund));
 let panel=null;
 if(h.xp&&Number.isInteger(h.xp.total)&&canWheel()&&(spinWon||spinBusy||(h.xp.spin_available&&canCall())))panel=spinPanel(h);
 if(panel){card.classList.add('wheel-card');card.append(panel)}else if(spinWon)card.append(xpChip(`+${spinWon.xp_won} XP from today’s spin`));
 if(h.xp&&h.xp.spin_available===false&&!spinWon&&canCall())recallSpin();
 const wins=(Array.isArray(h.recent_wins)?h.recent_wins:[]).filter(w=>safeSymbol(w?.symbol)&&typeof w.pct==='number').slice(0,3);
 if(wins.length){const box=mark(el('div','chips'),'wins');for(const w of wins){const c=el('span',`chip ${w.pct>=0?'up':'down'}`);c.append(coinChip(w.symbol,'mini'),document.createTextNode(`${w.symbol} ${w.pct>=0?'+':'−'}${pct(Math.abs(w.pct))}`));box.append(c)}card.append(box)}
 if(note)card.append(noteLine(note));
 const say=el('p','fine');say.append(document.createTextNode('Type '),el('span','mention','@yeet'),document.createTextNode(' me a win in the chat to start.'));card.append(say);
 return card;
}
function renderSpin(s){
 const card=el('section','card home');
 const panel=canWheel()?spinPanel(null):null;
 if(panel){card.classList.add('wheel-card');card.append(panel)}
 else{card.append(head('Daily spin',null,'spin'),el('p','big',`+${s.xp_won} XP`));const next=clock(s.next_spin_at);if(next)card.append(el('p','fine',`Next spin after ${next}`))}
 card.append(el('p','note',`${s.total.toLocaleString('en-US')} XP total · ${s.streak_days}-day streak`));
 return card;
}
function renderPortfolio(d){
 const card=el('section','card portfolio');card.append(head('Your coins',money(d.total_usd)?`${money(d.total_usd)} total`:null,'coins'));
 const list=el('ul','rows');
 const base=mark(el('li','row'),'row:usdc');base.append(coinChip('USDC'));const bw=el('div','who');bw.append(el('span','sym','USDC'),el('span','name','On Base, ready to YEET'));base.append(bw);
 const bv=el('div','est end');bv.append(el('span','amt',money(d.base?.usdc)??'—'));base.append(bv);list.append(base);
 const rows=(Array.isArray(d.solana?.holdings)?d.solana.holdings:[]).filter(h=>safeSymbol(h?.symbol)).slice(0,25);
 rows.sort((a,b)=>(Number(b.usd)||0)-(Number(a.usd)||0));
 for(const h of rows){
  const li=mark(el('li','row'),`row:${h.symbol}`);li.append(coinChip(h.symbol));
  const who=el('div','who');who.append(el('span','sym',h.symbol));const n=coinName(h.symbol);if(n)who.append(el('span','name',n));li.append(who);
  const est=el('div','est end');est.append(el('span','amt',amount(h.amount)??'—'),el('span','usd',money(h.usd)??'No price'));li.append(est);
  if(canCall()){
   // Two actions per coin, side by side: YEET more buys it again, SKEET sells it.
   const pair=el('div','pair');
   const more=button('yeet small','YEET more',null);more.onclick=()=>yeetMore(h.symbol,more);more.setAttribute('aria-label',`YEET more ${h.symbol}`);
   const sell=button('skeet small','SKEET',null);sell.onclick=()=>skeet(h.symbol,sell);sell.setAttribute('aria-label',`SKEET ${h.symbol}`);
   pair.append(more,sell);li.append(pair);
  }
  list.append(li);
 }
 card.append(list);
 if(!rows.length)card.append(el('p','note','No coins yet. Type @yeet me a win in the chat.'));
 const scene=shareScene();
 if(scene){const acts=mark(el('div','actions'),'actions');acts.append(shareButton());card.append(acts);if(shareOpen)card.append(sharePanel(scene))}
 if(note)card.append(noteLine(note));
 const when=clock(d.priced_at);if(when)card.append(el('p','fine',`Prices as of ${when}`));
 return card;
}
function renderLeaderboard(d){
 const card=el('section','card leaderboard');card.append(head('Leaderboard','XP'));
 const list=el('ol','lb');
 (Array.isArray(d.rows)?d.rows:[]).slice(0,50).forEach((r,i)=>{
  const top=Number.isInteger(r.rank)&&r.rank<=3;
  const li=mark(el('li',top?'lr top':'lr'),`lr:${i}`);const av=el('span',`av${i%6?` g${i%6}`:''}`);av.setAttribute('aria-hidden','true');if(r.rank===1)av.append(icon('crown'));
  li.append(el('span','rk',Number.isInteger(r.rank)?String(r.rank):'—'),av,el('span','nm',typeof r.name==='string'?r.name.slice(0,32):'—'),el('span','pts',Number.isInteger(r.xp)?`${r.xp.toLocaleString('en-US')} XP`:'—'));list.append(li);
 });
 card.append(list);
 const me=d.me||{};const mine=mark(el('div','lb'),'me');
 const row=el('div','lr me');const av=el('span','av');av.setAttribute('aria-hidden','true');av.append(icon('bolt'));
 row.append(el('span','rk',Number.isInteger(me.rank)?String(me.rank):'—'),av,el('span','nm',Number.isInteger(me.rank)?'You':'You · not ranked yet'),el('span','pts',`${Number.isInteger(me.xp)?me.xp.toLocaleString('en-US'):0} XP`));
 const gap=el('div','gap','· · ·');gap.setAttribute('aria-hidden','true');mine.append(gap,row);card.append(mine);
 return card;
}
const REFRESHABLE=new Set(['REQUOTE_REQUIRED','CONFIRMATION_REQUIRED','COST_TOO_HIGH','TEMPORARILY_UNAVAILABLE']);
function renderError(d,proposal_id){
 const code=typeof d?.error==='string'&&Object.hasOwn(ERRORS,d.error)?d.error:'TEMPORARILY_UNAVAILABLE';const [title,body,retryable]=ERRORS[code];
 const card=el('section','card problem');card.dataset.code=code;card.setAttribute('role','alert');
 card.append(display('h1',title),el('p',null,body));
 const fund=code==='BALANCE_LOW'?fundUrl(d.fund_url):null;
 if(fund)card.append(fundButton(fund));
 const pid=proposal_id||state.proposal_id;
 if(retryable&&REFRESHABLE.has(code)&&pid&&canCall())card.append(button('quiet','Refresh quote',()=>refresh(pid)));
 if(note)card.append(noteLine(note));
 return card;
}
// ---- Render: every card enters with an animation, changed parts tick, and what leaves fades out ------------------
const clockS=()=>(((window.performance?.now?.()??0)/1000)%3600).toFixed(2);
const STARS=[[14,50,9,5.2,-1.4,'#FFFFFF'],[46,45,7,4.4,-3.1,'#FFE03A'],[70,55,8,6.1,-.6,'#FFFFFF'],[92,48,7,5.6,-4.2,'#FFFFFF']];
/** Adds the card's trim (stars, the light on the top edge) and numbers its parts for the staggered entrance. */
function dress(card){
 const stars=el('div','stars');stars.setAttribute('aria-hidden','true');
 for(const [x,y,s,t,dl,c] of STARS){const i=el('i','tw');i.style.cssText=`--x:${x}%;--y:${y}%;--s:${s}px;--t:${t}s;--dl:${dl}s;--c:${c}`;stars.append(i)}
 const edge=el('div','edge-line');edge.setAttribute('aria-hidden','true');
 let i=0;for(const child of [...card.children]){child.style.setProperty('--i',String(i));i+=1;
  if(child.matches('.rows,.lb')){let j=0;for(const li of child.children){li.style.setProperty('--i',String(i-1));li.style.setProperty('--j',String(j));j+=1}i+=Math.min(j,4)}}
 card.prepend(stars,edge);
}
function fadeOut(node,frames,after){
 let a=null;try{a=node.animate(frames,{duration:260,easing:'cubic-bezier(.6,0,.9,.4)',fill:'forwards'})}catch{/* no animation here */}
 const done=()=>{node.remove();after?.()};
 if(a&&typeof a.finished?.then==='function')a.finished.then(done,done);else done();
}
/** A copy of something that just left the card, to animate out. Never a live control: no roles, keys, ids or focus. */
function copyOf(node,cls){
 const g=node.cloneNode(true);g.classList.remove('enter','in','tick');g.classList.add(cls);g.setAttribute('aria-hidden','true');g.inert=true;
 for(const n of [g,...g.querySelectorAll('[data-role],[data-k],[id]')]){n.removeAttribute('data-role');n.removeAttribute('data-k');n.removeAttribute('id')}
 return g;
}
function leavers(old,card){
 const keep=new Set([...card.querySelectorAll('[data-k]')].map(n=>n.dataset.k));
 for(const o of old.querySelectorAll('[data-k]')){
  if(keep.has(o.dataset.k))continue;
  const parent=o.parentElement,target=parent===old?card:parent?.matches?.('.rows')&&parent.parentElement===old?card.querySelector('.rows'):null;
  const h=o.getBoundingClientRect().height;if(!target||!(h>0))continue;
  let next=o.nextElementSibling,before=null;
  while(next&&!before){if(next.dataset?.k&&keep.has(next.dataset.k))before=[...target.children].find(n=>n.dataset.k===next.dataset.k)??null;next=next.nextElementSibling}
  const g=copyOf(o,'going');g.style.minHeight='0';target.insertBefore(g,before);
  const gap=parseFloat(window.getComputedStyle(target).rowGap)||0;
  fadeOut(g,[{opacity:1,height:`${h}px`,marginBottom:'0px'},{opacity:0,height:'0px',marginBottom:`${-gap}px`,paddingTop:'0px',paddingBottom:'0px'}],reportHeight);
 }
}
function render(){
 let node;const kind=!current||current.kind==='waiting'?'waiting':current.kind;
 if(kind==='waiting')node=el('p','waiting',WAITING[VIEW]??'Loading…');
 else try{
  node=current.kind==='basket'?renderBasket(current.data):current.kind==='receipt'?renderReceipt(current.data):current.kind==='home'?renderHome(current.data)
   :current.kind==='portfolio'?renderPortfolio(current.data):current.kind==='leaderboard'?renderLeaderboard(current.data):current.kind==='spin'?renderSpin(current.data)
   :renderError(current.data,current.proposal_id);
 }catch{node=renderError({error:'TEMPORARILY_UNAVAILABLE'})}
 if(kind!=='basket')basketUi=null;
 const old=[...root.children].find(c=>!c.classList.contains('ghost'))??null;
 const ghosts=[...root.children].filter(c=>c.classList.contains('ghost'));
 const moving=!REDUCED&&!!old&&old.getBoundingClientRect().height>0;
 const keys=new Map([...node.querySelectorAll('[data-k]')].map(n=>[n.dataset.k,n.textContent]));
 signWords(node);root.style.setProperty('--clk',clockS());
 if(node.matches('.card'))dress(node);
 if(kind!==lastKind){
  node.classList.add('enter');
  if(moving){const g=copyOf(old,'ghost');ghosts.push(g);fadeOut(g,[{opacity:1,transform:'none'},{opacity:0,transform:'translateX(16px) skewX(-4deg)'}])}
 }else{
  for(const n of node.querySelectorAll('[data-k]')){const k=n.dataset.k;if(!prevKeys.has(k))n.classList.add('in');else if(n.dataset.t&&prevKeys.get(k)!==n.textContent)n.classList.add('tick')}
  if(moving)leavers(old,node);
 }
 lastKind=kind;prevKeys=keys;
 root.replaceChildren(node,...ghosts);reportHeight();
 if(wheel&&wheelBox?.isConnected)wheel.relayout();
 if(shareOpen&&moving){const p=node.querySelector('.share-panel');p?.scrollIntoView?.({block:'nearest',behavior:'smooth'})}
}

// ---- Wiring ------------------------------------------------------------------------------------
window.addEventListener('message',event=>{
 if(event.source!==window.parent)return;const msg=event.data;if(!msg||msg.jsonrpc!=='2.0')return;
 if(!has(msg,'method')&&(has(msg,'result')||has(msg,'error'))&&pending.has(msg.id)){const p=pending.get(msg.id);pending.delete(msg.id);window.clearTimeout(p.timer);msg.error?p.reject(msg.error):p.resolve(msg.result);return}
 if(msg.method==='ping'&&has(msg,'id'))window.parent.postMessage({jsonrpc:'2.0',id:msg.id,result:{}},'*');
 if(msg.method==='ui/notifications/tool-result'){const p=msg.params||{};receive(p.structuredContent,p._meta,p.isError===true,p)}
 if(msg.method==='ui/notifications/host-context-changed'&&msg.params?.safeAreaInsets)applyInsets(msg.params.safeAreaInsets);
 if(msg.method==='ui/notifications/tool-cancelled'&&!current){lastKind='cancelled';root.replaceChildren(el('p','note','Cancelled.'));reportHeight()}
});
window.addEventListener('openai:set_globals',event=>{
 const g=event.detail?.globals;if(!g)return;if(g.safeArea)applyInsets(g.safeArea.insets);
 if(has(g,'toolOutput'))receive(g.toolOutput,g.toolResponseMetadata??window.openai?.toolResponseMetadata,false);
});
if(typeof window.ResizeObserver==='function')new window.ResizeObserver(reportHeight).observe(root);
if(window.openai){if(window.openai.safeArea)applyInsets(window.openai.safeArea.insets);if(window.openai.toolOutput!==undefined&&window.openai.toolOutput!==null)receive(window.openai.toolOutput,window.openai.toolResponseMetadata,false)}
if(!current&&state.trade_id&&VIEW==='receipt'&&canCall()){current={kind:'receipt',data:{trade_id:state.trade_id,status:'submitted',legs:[]}};poll(0)}
render();
if(window.parent!==window)request('ui/initialize',{appInfo:{name:'YEET',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline']},protocolVersion:'2026-01-26'}).then(r=>{
 host.ready=true;const caps=r?.hostCapabilities;host.canOpen=!!caps?.openLinks;host.canCallTools=!!caps?.serverTools;
 if(r?.hostContext?.safeAreaInsets)applyInsets(r.hostContext.safeAreaInsets);
 notify('ui/notifications/initialized');lastHeight=-1;
 if(current?.kind==='receipt'&&!FINAL.has(current.data.status))poll(POLL_MS);
 render();
}).catch(()=>{/* window.openai, when present, still serves the card. */});
})(window);
