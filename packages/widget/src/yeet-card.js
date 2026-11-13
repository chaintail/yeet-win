(function yeetCard(window){
'use strict';
// One runtime for every YEET card. build.mjs stamps the view, the error copy and the coin names per template.
// Rendering uses textContent only. The one-time confirm code lives in one closure variable and nowhere else.
const document=window.document;
const VIEW=__VIEW__;
const ERRORS=__ERRORS__;
const COINS=__COINS__;
const SPIN=__SPIN__;
const Wheel=__WHEEL__(window);
const CONFIRM_KEY='yeet/confirm';
const POLL_MS=5000,POLL_MAX=360,SKEW_MS=2000,MAX_PARTS=99;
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
let roster=null;           // {proposal_id,symbols}: every coin of the YEET basket, also those stepped to 0 parts
let hold=null;             // {title,text}: why the stepped parts can't be quoted yet (a coin under the minimum, or no parts)
let wheel=null,wheelBox=null,spinBusy=false,spinLanding=null,spinRecalled=false;
spinWon=VIEW==='home'&&state.spin?state.spin:null;
let expiryTimer=null,pollTimer=null,polls=0,pollFailures=0,lastKey=null,lastHeight=-1,heightFrame=null;

const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined&&text!==null)n.textContent=String(text);return n};
const has=(o,k)=>o!==null&&typeof o==='object'&&Object.hasOwn(o,k);
const now=()=>Date.now();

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
  takeConfirm(data,meta);keepRoster(data);if(!hold)draft=null;inlineError=null;
 }
 if(kind==='receipt'&&data.status==='requote_required'&&data.requote){note='The price moved. Check the new quote, then tap again.';return show(data.requote,meta)}
 if(kind==='receipt'&&TRADE_ID.test(data.trade_id)){if(state.trade_id!==data.trade_id){polls=0;pollFailures=0}saveState({trade_id:data.trade_id,...(PROPOSAL_ID.test(data.proposal_id??'')?{proposal_id:data.proposal_id}:{})});if(!FINAL.has(data.status))poll(POLL_MS);else window.clearTimeout(pollTimer)}
 if(kind==='spin'){spinWon=data;saveState({spin:spinToday(data)??undefined});if(current?.kind==='home'){const x=current.data.xp||{};const m=x.next_streak_milestone&&x.next_streak_milestone.days>data.streak_days?x.next_streak_milestone:null;current.data={...current.data,xp:{...x,total:data.total,streak_days:data.streak_days,spin_available:false,next_streak_milestone:m}};render();return}}
 if(kind!=='basket'&&kind!=='receipt'){confirm=null;window.clearTimeout(expiryTimer)}
 if(kind!=='receipt')note=kind==='basket'?note:null;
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
function canTap(p){return !!confirm&&confirm.proposal_id===p.proposal_id&&confirm.revision===p.revision&&now()<confirm.expires-SKEW_MS&&!busy&&!quoting&&!draft&&canCall()}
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
function refresh(proposal_id){confirm=null;draft=null;hold=null;note=null;if(current?.kind!=='basket')current={kind:'waiting'};requestQuote({proposal_id})}
// Stepper rule: parts are a free ratio of whole numbers, 0 to 99 per coin; a coin's share is parts / sum(parts).
// "+" and "−" only change their own coin. A coin at 0 is dimmed and left out of the trade, and stays on the card.
function step(parts,i,delta){const p=parts.slice();const v=(p[i]??0)+delta;if(v<0||v>MAX_PARTS)return null;p[i]=v;return p}
function keepRoster(p){
 if(p.direction!=='yeet'){roster=null;return}
 const syms=p.legs.map(l=>safeSymbol(l.symbol)).filter(Boolean).slice(0,5);
 if(!roster||roster.proposal_id!==p.proposal_id){roster={proposal_id:p.proposal_id,symbols:syms};draft=null;hold=null;return}
 for(const s of syms)if(!roster.symbols.includes(s)&&roster.symbols.length<5){roster.symbols.push(s);if(draft)draft.push(p.legs.find(l=>l.symbol===s)?.parts??0)}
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
const listOf=a=>a.length<2?a.join(''):`${a.slice(0,-1).join(', ')} and ${a.at(-1)}`;
/** Why these parts can't be quoted, in words that say what to change; null when they can. */
function holdFor(p,parts,symbols){
 const sum=parts.reduce((a,b)=>a+b,0);
 if(sum<=0)return {title:ERRORS.PARTS_EMPTY?.[0]??'Pick at least one coin',text:'Every coin is at 0 parts. Tap + on a coin to put it back in the basket.'};
 const min=micro(p.min_leg_usdc),total=micro(p.amount_usdc),shares=split(total,parts);
 if(min===null||!shares)return null;
 const low=parts.map((x,k)=>k).filter(k=>parts[k]>0&&shares[k]<min);
 if(!low.length)return null;
 const fewest=Math.min(...low.map(k=>parts[k]));
 let need=(min*BigInt(sum)+BigInt(fewest)-1n)/BigInt(fewest);need=(need+9999n)/10000n*10000n;
 const names=low.map(k=>symbols[k]??'?');const one=names.length===1;
 const said=listOf(low.map(k=>`${symbols[k]??'?'} (${usdMicro(shares[k])})`));
 return {title:ERRORS.AMOUNT_TOO_SMALL?.[0]??'A coin gets too little',
  text:`${said} ${one?'is':'are'} under the ${usdMicro(min)} minimum per coin. Give ${one?names[0]:'them'} more parts, set ${one?'it':'them'} to 0, or ask in the chat for at least ${usdMicro(need)} in total.`};
}
function onStep(i,delta){
 const p=current?.data;if(current?.kind!=='basket'||busy||!roster)return;
 const next=step(partsOf(p),i,delta);if(!next)return;
 draft=next;confirm=null;window.clearTimeout(expiryTimer);inlineError=null;
 hold=holdFor(p,next,roster.symbols);
 if(hold){queuedQuote=null;render();return}
 requestQuote({proposal_id:p.proposal_id,legs:roster.symbols.map((s,k)=>({symbol:s,parts:next[k]}))});
}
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
async function skeet(symbol,button){
 button.disabled=true;
 const id=typeof window.crypto?.randomUUID==='function'?window.crypto.randomUUID():`r${now()}${Math.random().toString(36).slice(2)}`;
 let u;try{u=unwrap(await callTool('skeet_propose',{request_id:id,legs:[{symbol,percent:100}]}))}catch{u={data:{error:'TEMPORARILY_UNAVAILABLE'}}}
 show(u.data,u.meta);
}
// ---- Daily spin: the wheel starts on the tap, the server draws, the wheel lands on the slice it names --------
const WHEEL_COLORS=[{color:'#ff3d8b',deep:'#8a0f4f',ink:'#ffffff'},{color:'#3ee8ff',deep:'#0a6378',ink:'#0b0814'},{color:'#9dff4f',deep:'#2f6b08',ink:'#0b0814'},
 {color:'#8b5cf6',deep:'#3f1f99',ink:'#ffffff'},{color:'#ff8a2e',deep:'#9a3a06',ink:'#0b0814'}];
const WHEEL_TOP={color:'#ffe14d',deep:'#a87a05',ink:'#3b2500'};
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
  try{wheel=Wheel.createWheel(wheelBox,{slices:SLICES,restSlice:at,won:!!won,canSpin:()=>canCall()&&!spinBusy&&!spinWon,onSpin:startSpin,onStopped:wheelStopped})}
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
 const top=el('div','spin-head');top.append(el('h2',null,'Daily spin'));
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
 if(typeof v!=='string'||!DECIMAL.test(v))return null;const n=Number(v);if(!Number.isFinite(n))return null;
 const a=Math.abs(n);const opts=a>=1000?{maximumFractionDigits:0}:a>=1?{maximumFractionDigits:2}:{maximumSignificantDigits:4};
 return new Intl.NumberFormat('en-US',opts).format(n);
}
function pct(n){return typeof n==='number'&&Number.isFinite(n)?`${n.toFixed(n<10?1:0)}%`:null}
function shortAddr(a){return typeof a==='string'&&a.length>12?`${a.slice(0,6)}…${a.slice(-4)}`:a??''}
function clock(iso){const t=new Date(iso);return Number.isFinite(t.getTime())?new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'}).format(t):null}
function safeSymbol(s){return typeof s==='string'&&SYMBOL.test(s)?s:null}
function coinName(s){return s&&Object.hasOwn(COINS,s)?COINS[s]:null}
function avatar(symbol){
 const a=el('span','avatar',symbol?symbol[0]:'?');a.setAttribute('aria-hidden','true');
 let h=0;for(const ch of symbol||'?')h=(h*31+ch.charCodeAt(0))>>>0;a.dataset.tone=String(h%6);return a;
}
function txUrl(hash,chain){if(chain==='base'&&EVM_TX.test(hash))return `https://basescan.org/tx/${hash}`;if(chain==='solana'&&SOL_TX.test(hash))return `https://solscan.io/tx/${hash}`;return null}
function safeUrl(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&EXPLORERS.has(u.hostname)?u.href:null}catch{return null}}
// Where to add funds: any https page without credentials (the server names it; the card only opens it on a tap).
function fundUrl(v){if(typeof v!=='string'||v.length>2048||/\s/.test(v))return null;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}}
// Add funds: the host opens it (ui/open-link, then window.openai.openExternal); with neither, it is a plain link.
function fundButton(url){const a=el('a','btn primary fund','Add funds');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.dataset.role='fund';
 a.onclick=async e=>{if(!host.canOpen&&typeof window.openai?.openExternal!=='function')return;e.preventDefault();try{await openLink(url)}catch{note='This link couldn’t open here.';render()}};
 const box=el('div','actions');box.append(a);return box}
function link(text,url){const a=el('a','tx',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.onclick=async e=>{e.preventDefault();try{await openLink(url)}catch{note='This link couldn’t open here.';render()}};return a}
function button(cls,text,onclick){const b=el('button',`btn ${cls}`,text);b.type='button';if(onclick)b.onclick=onclick;return b}
function head(title,sub){const h=el('div','head');h.append(el('h1',null,title));if(sub)h.append(el('span','sub',sub));return h}
function noteLine(text,cls='note'){const n=el('p',cls,text);n.setAttribute('role','status');return n}

// ---- Views -------------------------------------------------------------------------------------
const WARN={COST_HIGH:'Cost is above 3%',LEG_SMALL:'One coin is near the minimum',BALANCE_LOW:'Not enough funds yet',SIGNER_MISSING:'Wallet needs set-up'};
function renderBasket(p){
 const skeet=p.direction==='skeet';
 if(!skeet&&(!roster||roster.proposal_id!==p.proposal_id))keepRoster(p);
 const parts=skeet?[]:partsOf(p);
 const rows=skeet?p.legs.slice(0,5).map(l=>({sym:safeSymbol(l.symbol),leg:l})):roster.symbols.map(s=>({sym:s,leg:legOf(p,s)}));
 const inTrade=skeet?rows.length:parts.filter(x=>x>0).length;
 const sum=parts.reduce((a,b)=>a+b,0);const shares=skeet?null:split(micro(p.amount_usdc),parts);
 const card=el('section','card basket');card.dataset.direction=skeet?'skeet':'yeet';
 card.append(head(skeet?'SKEET to USDC':'⚡ YEET basket',skeet?`${inTrade} coin${inTrade>1?'s':''} → USDC`:`${amount(p.amount_usdc)??"—"} USDC · ${inTrade} coin${inTrade===1?'':'s'}`));
 const list=el('ul','rows');
 rows.forEach(({sym,leg:l},i)=>{
  const off=!skeet&&parts[i]===0;
  const li=el('li',off?'row off':'row');li.append(avatar(sym));
  const who=el('div','who');who.append(el('span','sym',sym??'?'));
  if(!skeet){const share=el('span','share',off?'0% · not in this trade':`${pct(sum>0?parts[i]*100/sum:NaN)??'—'} · ${shares?usdMicro(shares[i]):'—'}`);share.dataset.role='share';who.append(share)}
  const name=coinName(sym);if(name)who.append(el('span','name',name));li.append(who);
  const est=el('div','est');
  if(skeet){est.append(el('span','amt',`${amount(l.amount_in)??'—'} ${sym??''}`.trim()),el('span','usd',`≈ ${money(l.est_out_usd)??'—'}`))}
  else if(off||!l){est.classList.add('muted');est.append(el('span','amt','—'))}
  else{est.append(el('span','amt',`≈ ${amount(l.est_out)??'—'}`),el('span','usd',money(l.est_out_usd)??'—'))}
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
 const t=p.totals||{};const totals=el('p','totals');
 totals.append(el('span',null,`${skeet?'Sell':'Spend'} ${money(t.in_usd)??'—'}`),el('span',null,`Get ≈ ${money(t.out_usd)??'—'}`),el('span',(p.warnings||[]).includes('COST_HIGH')?'cost high':'cost',`Cost ${pct(t.cost_pct)??'—'}`));
 card.append(totals);
 const warns=(Array.isArray(p.warnings)?p.warnings:[]).filter(w=>Object.hasOwn(WARN,w)&&w!=='COST_HIGH');
 if(warns.length){const box=el('div','chips');for(const w of warns)box.append(el('span','chip',WARN[w]));card.append(box)}
 if(hold){const box=el('div','inline-error');box.setAttribute('role','alert');box.dataset.role='hold';box.append(el('strong',null,hold.title),el('span',null,hold.text));card.append(box)}
 else if(inlineError){const e=ERRORS[inlineError]||ERRORS.TEMPORARILY_UNAVAILABLE;const box=el('div','inline-error');box.setAttribute('role','alert');box.append(el('strong',null,e[0]),el('span',null,e[1]));card.append(box)}
 const actions=el('div','actions');
 const live=canTap(p);
 const primary=button(`primary ${skeet?'skeet':'yeet'}`,busy?'Sending…':skeet?'SKEET':'⚡ YEET',()=>tap());primary.disabled=!live;primary.dataset.role='trade';
 actions.append(primary);
 const expired=!busy&&!quoting&&!draft&&!live;
 if(expired&&canCall()){const r=button('quiet','Refresh quote',()=>refresh(p.proposal_id));r.dataset.role='refresh';actions.append(r)}
 card.append(actions);
 if(note)card.append(noteLine(note));
 else if(hold)card.append(noteLine('Change the parts above to get a new quote.'));
 else if(quoting||draft)card.append(noteLine('Updating quote…'));
 else if(busy)card.append(noteLine('Sending your trade…'));
 else if(!canCall())card.append(noteLine('Open this card in the chat to trade.'));
 else if(expired)card.append(noteLine('Quote expired. Refresh for live numbers.'));
 else card.append(noteLine(`Ready${Number.isInteger(t.time_estimate_s)?` · about ${Math.max(1,Math.round(t.time_estimate_s/60))} min to land`:''}`));
 card.append(el('p','fine','Meme coins can go to zero. Only your tap trades.'));
 return card;
}
const TRADE_TITLE={signing:'Signing…',submitted:'Sent',settling:'Swapping…',success:'Done',partial:'Partly done',refunded:'Refunded',failed:'Didn’t go through',requote_required:'Price moved'};
/** Where a leg's funds are at each status: [YEET, SKEET]. FAILED has no line; the refund reason covers it. */
const FUNDS_AT={not_sent:['still in your Base wallet','still in your Solana wallet'],sent:['on the way to the 1Click deposit address','on the way to the 1Click deposit address'],PENDING_DEPOSIT:['on the way to the 1Click deposit address','on the way to the 1Click deposit address'],KNOWN_DEPOSIT_TX:['at the 1Click deposit address','at the 1Click deposit address'],INCOMPLETE_DEPOSIT:['at the 1Click deposit address, short of the quote','at the 1Click deposit address, short of the quote'],PROCESSING:['being swapped on NEAR Intents','being swapped on NEAR Intents'],SUCCESS:['in your Solana wallet','in your Base wallet'],REFUNDED:['refunded to your Base wallet','refunded to your Solana wallet']};
const LEG_STATUS={PENDING_DEPOSIT:['Waiting for deposit','wait'],KNOWN_DEPOSIT_TX:['Deposit seen','wait'],INCOMPLETE_DEPOSIT:['Deposit short','bad'],PROCESSING:['Swapping','wait'],SUCCESS:['Received','ok'],REFUNDED:['Refunded','bad'],FAILED:['Failed','bad'],sent:['Sent','wait'],failed:['Failed','bad'],not_sent:['Not sent','bad']};
function renderReceipt(t){
 const skeet=t.direction==='skeet';const final=FINAL.has(t.status);
 const card=el('section','card receipt');card.dataset.status=t.status??'';
 card.append(head(TRADE_TITLE[t.status]??'Your trade',skeet?'SKEET':'⚡ YEET'));
 const legs=Array.isArray(t.legs)?t.legs.slice(0,5):[];
 const list=el('ul','rows');
 for(const l of legs){
  const sym=safeSymbol(l.symbol);const li=el('li','row');li.append(avatar(sym));
  const who=el('div','who');who.append(el('span','sym',sym??'?'));
  const [label,tone]=LEG_STATUS[l.status]??['Pending','wait'];const badge=el('span',`status ${tone}`,label);who.append(badge);li.append(who);
  const right=el('div','est');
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
  if(at)li.append(el('p','where',`Funds ${at}`));
  if(typeof l.refund_reason==='string'&&l.refund_reason)li.append(el('p','reason',l.refund_reason.slice(0,200)));
  list.append(li);
 }
 if(legs.length)card.append(list);
 const got=(Array.isArray(t.received)?t.received:[]).filter(r=>safeSymbol(r?.symbol)&&amount(r?.amount));
 if(got.length){const p=el('p','got');p.append(el('span','label','You got'));for(const r of got)p.append(el('strong',null,`${amount(r.amount)} ${r.symbol}`));card.append(p)}
 if(t.xp_award&&Number.isInteger(t.xp_award.points))card.append(el('p','xp',`+${t.xp_award.points} XP · ${Number(t.xp_award.total).toLocaleString('en-US')} total`));
 if(note)card.append(noteLine(note));
 else if(!final)card.append(noteLine(canCall()?'Updating every 5 s…':'Ask in the chat for your trade status.'));
 const when=clock(t.updated_at);if(when)card.append(el('p','fine',`Updated ${when}`));
 return card;
}
const READY={ready:['Ready to YEET','ok'],needs_signer:['Finish wallet set-up','wait'],needs_funds:['Add USDC on Base','wait'],paused:['Trading paused','bad']};
function renderHome(h){
 const card=el('section','card home');const [label,tone]=READY[h.ready]??['Checking…','wait'];
 const top=head('YEET');top.append(el('span',`status ${tone}`,label));card.append(top);
 const list=el('ul','rows');
 const base=el('li','row');base.append(avatar('USDC'));const bw=el('div','who');bw.append(el('span','sym','USDC on Base'),el('span','name',shortAddr(h.wallets?.base?.address)));base.append(bw);
 const bal=el('div','est');bal.append(el('span','amt',money(h.wallets?.base?.usdc)??'—'));base.append(bal);list.append(base);
 const sol=el('li','row');sol.append(avatar('SOL'));const sw=el('div','who');sw.append(el('span','sym','Solana wallet'),el('span','name',shortAddr(h.wallets?.solana?.address)));sol.append(sw);
 sol.append(el('div','est muted','Coins land here'));list.append(sol);
 card.append(list);
 if(h.xp&&Number.isInteger(h.xp.total)){
  const xp=el('div','xpbox');const wheel=el('span','wheel');wheel.setAttribute('aria-hidden','true');
  const words=el('div','who');words.append(el('span','xpnum',`${h.xp.total.toLocaleString('en-US')} XP`));
  if(h.xp.streak_days>0)words.append(el('span','streak',`🔥 ${h.xp.streak_days}-day streak`));
  const m=h.xp.next_streak_milestone;
  if(m&&Number.isInteger(m.days)&&Number.isInteger(m.xp)&&m.days>h.xp.streak_days&&m.xp>0)words.append(el('span','streak next',`Day ${m.days}: +${m.xp} XP streak bonus`));
  xp.append(wheel,words);
  card.append(xp);
 }
 const fund=h.ready==='needs_funds'?fundUrl(h.fund_url):null;
 if(fund)card.append(fundButton(fund));
 let panel=null;
 if(h.xp&&Number.isInteger(h.xp.total)&&canWheel()&&(spinWon||spinBusy||(h.xp.spin_available&&canCall())))panel=spinPanel(h);
 if(panel)card.append(panel);else if(spinWon)card.append(el('p','xp',`+${spinWon.xp_won} XP from today’s spin`));
 if(h.xp&&h.xp.spin_available===false&&!spinWon&&canCall())recallSpin();
 const wins=(Array.isArray(h.recent_wins)?h.recent_wins:[]).filter(w=>safeSymbol(w?.symbol)&&typeof w.pct==='number').slice(0,3);
 if(wins.length){const box=el('div','chips');for(const w of wins)box.append(el('span',`chip ${w.pct>=0?'up':'down'}`,`${w.symbol} ${w.pct>=0?'+':'−'}${pct(Math.abs(w.pct))}`));card.append(box)}
 if(note)card.append(noteLine(note));
 card.append(el('p','fine','Say “yeet me a win” to start.'));
 return card;
}
function renderSpin(s){
 const card=el('section','card home');
 const panel=canWheel()?spinPanel(null):null;
 if(panel)card.append(panel);
 else{card.append(head('Daily spin'),el('p','big',`+${s.xp_won} XP`));const next=clock(s.next_spin_at);if(next)card.append(el('p','fine',`Next spin after ${next}`))}
 card.append(el('p','note',`${s.total.toLocaleString('en-US')} XP total · ${s.streak_days}-day streak`));
 return card;
}
function renderPortfolio(d){
 const card=el('section','card portfolio');card.append(head('Your coins',money(d.total_usd)?`${money(d.total_usd)} total`:null));
 const list=el('ul','rows');
 const base=el('li','row');base.append(avatar('USDC'));const bw=el('div','who');bw.append(el('span','sym','USDC'),el('span','name','On Base, ready to YEET'));base.append(bw);
 const bv=el('div','est');bv.append(el('span','amt',money(d.base?.usdc)??'—'));base.append(bv);list.append(base);
 const rows=(Array.isArray(d.solana?.holdings)?d.solana.holdings:[]).filter(h=>safeSymbol(h?.symbol)).slice(0,25);
 rows.sort((a,b)=>(Number(b.usd)||0)-(Number(a.usd)||0));
 for(const h of rows){
  const li=el('li','row');li.append(avatar(h.symbol));
  const who=el('div','who');who.append(el('span','sym',h.symbol));const n=coinName(h.symbol);if(n)who.append(el('span','name',n));li.append(who);
  const est=el('div','est');est.append(el('span','amt',amount(h.amount)??'—'),el('span','usd',money(h.usd)??'No price'));li.append(est);
  if(canCall()){const b=button('skeet small','SKEET',null);b.onclick=()=>skeet(h.symbol,b);b.setAttribute('aria-label',`SKEET ${h.symbol}`);li.append(b)}
  list.append(li);
 }
 card.append(list);
 if(!rows.length)card.append(el('p','note','No coins yet. Say “yeet me a win”.'));
 if(note)card.append(noteLine(note));
 const when=clock(d.priced_at);if(when)card.append(el('p','fine',`Prices as of ${when}`));
 return card;
}
function renderLeaderboard(d){
 const card=el('section','card leaderboard');card.append(head('Leaderboard','XP'));
 const list=el('ol','board');
 for(const r of (Array.isArray(d.rows)?d.rows:[]).slice(0,50)){
  const li=el('li','line');li.append(el('span','rank',Number.isInteger(r.rank)?`#${r.rank}`:'—'),el('span','who-name',typeof r.name==='string'?r.name.slice(0,32):'—'),el('span','pts',Number.isInteger(r.xp)?r.xp.toLocaleString('en-US'):'—'));list.append(li);
 }
 card.append(list);
 const me=d.me||{};card.append(el('p','me',`You: ${Number.isInteger(me.rank)?`#${me.rank}`:'not ranked yet'} · ${Number.isInteger(me.xp)?me.xp.toLocaleString('en-US'):0} XP`));
 return card;
}
const REFRESHABLE=new Set(['REQUOTE_REQUIRED','CONFIRMATION_REQUIRED','COST_TOO_HIGH','TEMPORARILY_UNAVAILABLE']);
function renderError(d,proposal_id){
 const code=typeof d?.error==='string'&&Object.hasOwn(ERRORS,d.error)?d.error:'TEMPORARILY_UNAVAILABLE';const [title,body,retryable]=ERRORS[code];
 const card=el('section','card problem');card.dataset.code=code;card.setAttribute('role','alert');
 card.append(el('h1',null,title),el('p',null,body));
 const fund=code==='BALANCE_LOW'?fundUrl(d.fund_url):null;
 if(fund)card.append(fundButton(fund));
 const pid=proposal_id||state.proposal_id;
 if(retryable&&REFRESHABLE.has(code)&&pid&&canCall())card.append(button('quiet','Refresh quote',()=>refresh(pid)));
 if(note)card.append(noteLine(note));
 return card;
}
function render(){
 let node;
 if(!current||current.kind==='waiting')node=el('p','waiting',WAITING[VIEW]??'Loading…');
 else try{
  node=current.kind==='basket'?renderBasket(current.data):current.kind==='receipt'?renderReceipt(current.data):current.kind==='home'?renderHome(current.data)
   :current.kind==='portfolio'?renderPortfolio(current.data):current.kind==='leaderboard'?renderLeaderboard(current.data):current.kind==='spin'?renderSpin(current.data)
   :renderError(current.data,current.proposal_id);
 }catch{node=renderError({error:'TEMPORARILY_UNAVAILABLE'})}
 root.replaceChildren(node);reportHeight();
}

// ---- Wiring ------------------------------------------------------------------------------------
window.addEventListener('message',event=>{
 if(event.source!==window.parent)return;const msg=event.data;if(!msg||msg.jsonrpc!=='2.0')return;
 if(!has(msg,'method')&&(has(msg,'result')||has(msg,'error'))&&pending.has(msg.id)){const p=pending.get(msg.id);pending.delete(msg.id);window.clearTimeout(p.timer);msg.error?p.reject(msg.error):p.resolve(msg.result);return}
 if(msg.method==='ping'&&has(msg,'id'))window.parent.postMessage({jsonrpc:'2.0',id:msg.id,result:{}},'*');
 if(msg.method==='ui/notifications/tool-result'){const p=msg.params||{};receive(p.structuredContent,p._meta,p.isError===true,p)}
 if(msg.method==='ui/notifications/host-context-changed'&&msg.params?.safeAreaInsets)applyInsets(msg.params.safeAreaInsets);
 if(msg.method==='ui/notifications/tool-cancelled'&&!current){root.replaceChildren(el('p','waiting','Cancelled.'));reportHeight()}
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
