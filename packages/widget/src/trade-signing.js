(function yeetTradeSigning(wr){
'use strict';
// The user-signed trade, as a small state machine the card drives (contract: GAS-SPONSORSHIP-STATUS section 5,
// src/vendor/wallet-request.mjs). wr = {privyRpcBody, signedFromWallet}. No DOM here: the card passes in
//   call(name,args,ms)  -> {data,meta}; data.error on a refusal; throws when the host never answers
//   signer()            -> the Privy signer (src/../signer/yeet-signer.js) or null when none is set up; throws if it can't load
//   signIn(signer)      -> resolves once the person is signed in inside the card (email code), rejects on cancel.
//                          Resolving 'page' (or rejecting with code 'no_email') means: this account has no emailed code
//                          (Google or Apple), the person finishes the trade on the YEET page (the hand-off).
//   openPage(url)       -> opens the first-party signing page (window.openai.openExternal); the card calls it on a tap only
//   pageUrl(trade_id)   -> that page for one trade, or null
//   now(), sleep(ms), update(state)
// The hand-off (step 'page'): `via` says why ('account': no emailed code for this account; 'inline': the wallet could
// not answer in the card). The card follows trade_status until the trade leaves `signing`. poke() looks at once (the
// person came back to the chat); when the trade is still open after a look, `back` counts it, so the card can offer
// to open the page again or to stop. cancelPage() stops following: nothing was approved, nothing moved.
// Phases: preparing -> signing -> sending -> done | failed. `step` says where inside a phase the trade is.
// The person's wallet signs only; YEET sends. Each request is signed once, and once more when it expired. On Solana one
// request may pay several legs (`legs`, one transaction): one signature and one submit move all its legs together.
// A Base basket (kind evm_7702) is one request too: the wallet signs the 7702 authorization when asked (`part`
// authorize), then the Calibur batch (`part` batch), and the card submits both as one `signed`. When the wallet refuses
// the 7702 method the card submits `unsupported` once and signs the per-leg evm_tx requests the answer carries.
// A ledger trade (kind near_intent) is one request for the whole basket and no transaction: the wallet approves the
// request's exact message bytes (privyRpcBodies answers the one `signMessage` body, after checkIntent found the message
// to be exactly the stated exchange), and `signed` is the base64 of the 64-byte signature. A message that is not the
// stated exchange is refused before any wallet call (BATCH_REFUSED): its legs read not sent.
const POLL_MS=5000,PAGE_POLL_MS=3000,POLL_FOR_MS=1800000,PAGE_FOR_MS=900000,SKEW_MS=1500;
const END={success:'done',partial:'done',refunded:'failed',failed:'failed'};
const OUT=new Set(['failed','not_sent']);
// A leg YEET already took from a signed request (the sign page's SENT): never signed again, never marked back.
const SENT=new Set(['signing','awaiting_gas','sent']);
const HEX64=/^[0-9a-f]{64}$/;
const sameAddress=(req,a)=>typeof a==='string'&&typeof req.wallet==='string'&&(req.chain==='base'||req.kind==='evm_tx'?a.toLowerCase()===req.wallet.toLowerCase():a===req.wallet);
const KINDS=new Set(['solana_tx','evm_tx','evm_7702','near_intent']);
// Refusals the card answers with one re-sign: the request ran out, or the 7702 authorization nonce went stale.
const RESIGN=new Set(['SIGN_EXPIRED','AUTH_NONCE_STALE']);
/** Every leg one request pays: `legs` (one Solana transaction for several coins), else just its own leg. */
const legsOf=r=>Array.isArray(r?.legs)?r.legs:[r?.leg];
const legOk=l=>Number.isInteger(l)&&l>=0&&l<=4;
// `legs`, when present: 1..5 legs, ascending, unique, legs[0] is the request's leg, one summary per leg.
const coverOk=r=>r.legs===undefined||(Array.isArray(r.legs)&&r.legs.length>=1&&r.legs.length<=5&&r.legs[0]===r.leg
 &&r.legs.every((l,i)=>legOk(l)&&(i===0||l>r.legs[i-1]))&&Array.isArray(r.leg_summaries)&&r.leg_summaries.length===r.legs.length);
/** The sign requests of one trade that the card can act on. A request paying a leg an earlier one already pays is dropped. */
function requestsOf(list,trade_id){
 const seen=new Set();
 return (Array.isArray(list)?list:[]).filter(r=>r&&r.trade_id===trade_id&&legOk(r.leg)&&HEX64.test(r.attempt_id??'')
  &&KINDS.has(r.kind)&&typeof r.wallet==='string'&&Number.isFinite(Date.parse(r.expires_at))&&coverOk(r))
  .filter(r=>{const ls=legsOf(r);if(ls.some(l=>seen.has(l)))return false;for(const l of ls)seen.add(l);return true}).slice(0,5);
}
const tagged=(code,e)=>Object.assign(e instanceof Error?e:Error(String(e?.message??e??code)),{code:e?.code??code});
function createTradeRun(d){
 const st={phase:'preparing',step:'session',part:null,trade_id:null,first:null,leg:null,legs:null,symbol:null,done_legs:0,total_legs:0,send:{},t0:d.now(),settle_t0:null,status:null,answer:null,page:null,via:null,back:0,reason:null,error:null,ended:null};
 // The hand-off's wait: a poll interval that poke() and cancelPage() end early.
 let wake=null,poked=false,cancelled=false;
 const nap=ms=>new Promise(r=>{let over=false;const go=()=>{if(over)return;over=true;if(wake===go)wake=null;r()};wake=go;Promise.resolve(d.sleep(ms)).then(go,go)});
 const up=p=>{Object.assign(st,p);try{d.update({...st,send:{...st.send}})}catch{/* the card repaints on the next update */}};
 const stop=(phase,reason,extra={})=>{up({phase,reason,ended:d.now(),...extra});return {kind:phase,reason,data:st.answer}};
 async function status(id){
  try{const r=await d.call('trade_status',{trade_id:id},20000);const t=r?.data;return t&&t.trade_id===id&&Array.isArray(t.legs)&&typeof t.status==='string'?t:null}
  catch{return null}
 }
 // Swapping on NEAR Intents takes minutes (one real trade: 166 s). The card stays live and shows the time: no error
 // while the trade is submitted or settling, and a failed poll is simply tried again.
 async function settle(id,first){
  up({phase:'sending',step:'settle',settle_t0:st.settle_t0??d.now()});
  let t=first??null;
  for(;;){
   if(t){up({answer:t,status:t.status});const end=END[t.status];if(end)return stop(end,end==='failed'?t.status:null)}
   if(d.now()-st.settle_t0>POLL_FOR_MS)return stop('sending','paused');
   await d.sleep(POLL_MS);t=await status(id);
  }
 }
 // Inline signing failed: the same request on YEET's own page, in the browser (SIGNING-SPIKE tab C). The card follows
 // the trade until it leaves `signing`.
 // Nothing opens the page from here: after the awaits that made the trade, iOS drops an open that is no longer part of
 // a tap. The card shows "Open the YEET page" and the person's tap opens it (d.openPage is the card's, for that tap).
 // The trade can be signed until its sign requests run out (expires_at); after that, or once trade_status shows every
 // coin failed with nothing sent, the card stops: time ran out, nothing was sent.
 async function viaPage(id,why,via='inline'){
  const url=d.pageUrl(id);
  if(!url)return stop('failed','inline',{error:why?.message??null});
  up({phase:'signing',step:'page',page:url,via,back:0,error:why?.message??null});
  const ends=requestsOf(st.first?.sign_requests,id).map(r=>Date.parse(r.expires_at));
  const until=ends.length?Math.max(...ends)+SKEW_MS:null;
  const unsent=t=>Array.isArray(t.legs)&&t.legs.length>0&&t.legs.every(l=>!l?.origin_tx);
  const expired=()=>stop('failed','page_expired',{send:Object.fromEntries(Object.entries(st.send).map(([l,v])=>[l,SENT.has(v)?v:'not_sent']))});
  const t0=d.now();
  while(d.now()-t0<PAGE_FOR_MS){
   await nap(PAGE_POLL_MS);
   const looked=poked;poked=false;
   // One look before a cancel is believed: a trade the person already approved on the page is followed, never
   // reported as stopped.
   const t=await status(id);
   if(t&&unsent(t)&&(t.status==='failed'||t.legs.every(l=>l?.status==='FAILED')))return expired();
   if(t&&t.status!=='signing')return settle(id,t);
   if(until!==null&&d.now()>until&&t&&unsent(t))return expired();
   // Stopped by the person: nothing was approved, so every coin of this trade reads not sent.
   if(cancelled)return stop('failed','page_cancelled',{send:Object.fromEntries(Object.entries(st.send).map(([l,v])=>[l,SENT.has(v)?v:'not_sent']))});
   // The person came back and the trade is still open: the page was closed, or is still waiting for them.
   if(looked&&t)up({back:st.back+1});
  }
  return stop('failed','page_timeout');
 }
 // One or two wallet calls (privyRpcBodies), then one `signed`. An evm_7702 batch that is not exactly the request's
 // transfers is refused before any call (BATCH_REFUSED), and so is a wallet answer for another authorization.
 async function sign(s,req){
  let bodies;
  try{bodies=wr.privyRpcBodies(req)}catch(e){throw req.kind==='evm_7702'?tagged('BATCH_REFUSED',e):e}
  const w=(await s.wallets()).find(x=>sameAddress(req,x?.address));
  if(!w)throw tagged('WALLET_MISMATCH',Error('No wallet of this sign-in matches the trade'));
  const answers=[];
  for(const b of bodies){
   const auth=b.method==='eth_sign7702Authorization';
   if(req.kind==='evm_7702')up({part:auth?'authorize':'batch'});
   try{answers.push(await s.rpc(w.id,b))}
   catch(e){
    // The wallet or SDK refusing the 7702 method itself (not a timeout, not the frame): this wallet goes per-leg.
    if(auth&&e?.code!=='TIMEOUT'&&!/^FRAME_/.test(String(e?.code??'')))throw Object.assign(tagged('WALLET_METHOD_REFUSED',e),{code:'WALLET_METHOD_REFUSED'});
    throw e;
   }
  }
  if(req.kind!=='evm_7702')return wr.signedFromWallets(req,answers);
  try{return wr.signedFromWallets(req,answers)}catch(e){throw tagged('ANSWER_REFUSED',e)}
 }
 async function run(args){
  let s=null,inline=null,via='inline';
  up({phase:'preparing',step:'session'});
  try{s=await d.signer()}catch(e){inline=tagged('SIGNER_LOAD',e)}
  if(s){
   let who=null;try{who=await s.session()}catch(e){inline=tagged('SIGNER_LOAD',e);s=null}
   if(s&&!who){
    up({step:'signin'});
    let how=null;
    try{how=await d.signIn(s)}catch(e){if(e?.code!=='no_email')return stop('idle','cancelled');how='page'}
    // No emailed code for this account: the wallet in the card stays locked, the trade finishes on the YEET page.
    if(how==='page'){s=null;inline=null;via='account'}
   }
  }
  up({phase:'preparing',step:'execute'});
  const first=await d.call('execute_trade',args,30000);
  const a=first?.data;
  const id=a?.trade_id;
  let reqs=id?requestsOf(a.sign_requests,id):[];
  if(a?.error||!id||!reqs.length)return {kind:'answer',result:first};
  const symbols=Array.isArray(a.legs)?a.legs.map(l=>l?.symbol??null):[];
  const legs=[...new Set(reqs.flatMap(legsOf))];
  up({trade_id:id,first:a,total_legs:legs.length,send:Object.fromEntries(legs.map(l=>[l,'awaiting_signature']))});
  if(!s)return viaPage(id,inline,via);
  // One request = one signature = one submit, however many legs it pays. `again` (keyed by the request's leg, its
  // anchor) lets each request be signed once more after it expired.
  const again=new Set();let replayed=false;
  const mark=(ls,v,extra={})=>{const send={...st.send};for(const l of ls)if(!SENT.has(send[l]))send[l]=v;up({send,...extra})};
  // The fresh requests that pay any of these legs (usually one, re-covering them all).
  const covering=(list,ls)=>requestsOf(list,id).filter(x=>legsOf(x).some(l=>ls.includes(l)));
  // New requests replace every queued one (after position i) that pays any of their legs: after a re-batch (per-leg
  // requests answered again as one basket) the old per-leg requests are ended and must not be signed or reported.
  const supersede=(i,n)=>{const ls=new Set(n.flatMap(legsOf));reqs=[...reqs.slice(0,i+1),...reqs.slice(i+1).filter(x=>!legsOf(x).some(l=>ls.has(l)))]};
  // A request already past its time: one more execute_trade with the same code answers the trade again, with fresh requests.
  const fresh=async ls=>{
   if(replayed)return [];replayed=true;
   try{const r=await d.call('execute_trade',args,30000);return covering(r?.data?.sign_requests,ls)}catch{return []}
  };
  // `unsupported` is answered once per trade; after it the card signs only per-leg requests.
  let no7702=false;
  const unsupported=async(i,req,ls)=>{
   no7702=true;
   up({phase:'sending',step:'submit',part:null});
   let b=null;
   try{b=(await d.call('submit_trade_signature',{trade_id:id,leg:req.leg,attempt_id:req.attempt_id,signed:'unsupported'},30000))?.data}catch{b=null}
   let next=[];
   if(b&&!b.error){
    const send={...st.send};for(const l of Array.isArray(b.legs)?b.legs:[])if(Number.isInteger(l?.leg)&&typeof l.send_status==='string'&&!SENT.has(send[l.leg]))send[l.leg]=l.send_status;
    up({send});next=covering(b.sign_requests,ls);
   }
   else if(!b)next=await fresh(ls);
   next=next.filter(x=>x.kind!=='evm_7702'&&!legsOf(x).every(l=>SENT.has(st.send[l])));
   if(!next.length){mark(ls,'not_sent',{error:b?.error??'WALLET_METHOD_REFUSED'});return}
   supersede(i,next);reqs.push(...next);
  };
  for(let i=0;i<reqs.length;i++){
   let req=reqs[i];
   if(legsOf(req).every(l=>SENT.has(st.send[l])))continue;
   if(no7702&&req.kind==='evm_7702'){mark(legsOf(req),'not_sent',{error:'WALLET_METHOD_REFUSED'});continue}
   if(d.now()>Date.parse(req.expires_at)-SKEW_MS){
    const n=(await fresh(legsOf(req))).filter(x=>!legsOf(x).every(l=>SENT.has(st.send[l])));
    if(!n.length){mark(legsOf(req),'expired');continue}
    supersede(i,n);req=n[0];reqs.push(...n.slice(1));
   }
   const ls=legsOf(req);
   up({phase:'signing',step:'wallet',part:null,leg:req.leg,legs:ls,symbol:symbols[req.leg]??null});
   let signed;
   try{signed=await sign(s,req)}
   catch(e){
    if(e?.code==='WALLET_MISMATCH')return stop('failed','wallet');
    // Refused in the card (a batch that is not the request's transfers, an answer for another authorization):
    // nothing is submitted, its legs read not sent.
    if(e?.code==='BATCH_REFUSED'||e?.code==='ANSWER_REFUSED'){mark(ls,'not_sent',{part:null,error:e.code});continue}
    if(e?.code==='WALLET_METHOD_REFUSED'&&req.kind==='evm_7702'){await unsupported(i,req,ls);continue}
    return viaPage(id,e);
   }
   up({phase:'sending',step:'submit',part:null});
   let r;
   try{r=await d.call('submit_trade_signature',{trade_id:id,leg:req.leg,attempt_id:req.attempt_id,signed},30000)}
   catch{return settle(id,null)}
   const b=r?.data;
   if(b?.error){
    if(RESIGN.has(b.error)&&!again.has(req.leg)){
     again.add(req.leg);const n=await fresh(ls);
     if(n.length){for(const x of n)again.add(x.leg);supersede(i,n);reqs.push(...n);continue}
    }
    mark(ls,RESIGN.has(b.error)?'expired':'not_sent',{error:b.error});continue;
   }
   const send={...st.send};for(const l of Array.isArray(b?.legs)?b.legs:[])if(Number.isInteger(l?.leg)&&typeof l.send_status==='string')send[l.leg]=l.send_status;
   up({send,done_legs:Object.values(send).filter(v=>v!=='awaiting_signature'&&v!=='expired').length});
   const next=covering(b?.sign_requests,ls);
   if(next.length){
    // SIGN_EXPIRED or AUTH_NONCE_STALE: the request ran out before it reached YEET. Sign the new one(s), once.
    if(!again.has(req.leg)){again.add(req.leg);for(const x of next)again.add(x.leg);supersede(i,next);reqs.push(...next)}
    else mark(next.flatMap(legsOf).filter(l=>ls.includes(l)),'expired');
   }
  }
  const left=Object.values(st.send);
  if(left.every(v=>OUT.has(v)||v==='expired'||v==='awaiting_signature'))return stop('failed',left.some(v=>v==='expired')?'expired':'not_sent');
  return settle(id,null);
 }
 /** The person is back in the chat: look at the trade now instead of at the next interval. Only during the hand-off. */
 const poke=()=>{if(st.step!=='page'||st.ended!==null)return;poked=true;wake?.()};
 /** Stop following the hand-off. Nothing was approved from this card; the open trade closes by itself. */
 const cancelPage=()=>{if(st.step!=='page'||st.ended!==null)return;cancelled=true;wake?.()};
 return {run,state:()=>({...st}),poke,cancelPage};
}
return {createTradeRun,requestsOf,legsOf,sameAddress};
})
