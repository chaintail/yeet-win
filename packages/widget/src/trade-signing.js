(function yeetTradeSigning(wr){
'use strict';
// The user-signed trade, as a small state machine the card drives (contract: GAS-SPONSORSHIP-STATUS section 5,
// src/vendor/wallet-request.mjs). wr = {privyRpcBody, signedFromWallet}. No DOM here: the card passes in
//   call(name,args,ms)  -> {data,meta}; data.error on a refusal; throws when the host never answers
//   signer()            -> the Privy signer (src/../signer/yeet-signer.js) or null when none is set up; throws if it can't load
//   signIn(signer)      -> resolves once the person is signed in inside the card (email code), rejects on cancel
//   openPage(url)       -> opens the first-party signing page in the browser (window.openai.openExternal)
//   pageUrl(trade_id)   -> that page for one trade, or null
//   now(), sleep(ms), update(state)
// Phases: preparing -> signing -> sending -> done | failed. `step` says where inside a phase the trade is.
// The person's wallet signs only; YEET sends. Each leg is signed once, and once more when its request expired.
const POLL_MS=5000,PAGE_POLL_MS=3000,POLL_FOR_MS=1800000,PAGE_FOR_MS=900000,SKEW_MS=1500;
const END={success:'done',partial:'done',refunded:'failed',failed:'failed'};
const OUT=new Set(['failed','not_sent']);
const HEX64=/^[0-9a-f]{64}$/;
const sameAddress=(req,a)=>typeof a==='string'&&typeof req.wallet==='string'&&(req.kind==='evm_tx'?a.toLowerCase()===req.wallet.toLowerCase():a===req.wallet);
/** The sign requests of one trade that the card can act on. */
function requestsOf(list,trade_id){
 return (Array.isArray(list)?list:[]).filter(r=>r&&r.trade_id===trade_id&&Number.isInteger(r.leg)&&r.leg>=0&&r.leg<=4&&HEX64.test(r.attempt_id??'')
  &&(r.kind==='solana_tx'||r.kind==='evm_tx')&&typeof r.wallet==='string'&&Number.isFinite(Date.parse(r.expires_at))).slice(0,5);
}
const tagged=(code,e)=>Object.assign(e instanceof Error?e:Error(String(e?.message??e??code)),{code:e?.code??code});
function createTradeRun(d){
 const st={phase:'preparing',step:'session',trade_id:null,first:null,leg:null,symbol:null,done_legs:0,total_legs:0,send:{},t0:d.now(),settle_t0:null,status:null,answer:null,page:null,reason:null,error:null,ended:null};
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
 async function viaPage(id,why){
  const url=d.pageUrl(id);
  if(!url)return stop('failed','inline',{error:why?.message??null});
  up({phase:'signing',step:'page',page:url,error:why?.message??null});
  try{await d.openPage(url)}catch{/* the card shows the link as well */}
  const t0=d.now();
  while(d.now()-t0<PAGE_FOR_MS){
   await d.sleep(PAGE_POLL_MS);const t=await status(id);
   if(t&&t.status!=='signing')return settle(id,t);
  }
  return stop('failed','page_timeout');
 }
 async function sign(s,req){
  const w=(await s.wallets()).find(x=>sameAddress(req,x?.address));
  if(!w)throw tagged('WALLET_MISMATCH',Error('No wallet of this sign-in matches the trade'));
  return wr.signedFromWallet(req,await s.rpc(w.id,wr.privyRpcBody(req)));
 }
 async function run(args){
  let s=null,inline=null;
  up({phase:'preparing',step:'session'});
  try{s=await d.signer()}catch(e){inline=tagged('SIGNER_LOAD',e)}
  if(s){
   let who=null;try{who=await s.session()}catch(e){inline=tagged('SIGNER_LOAD',e);s=null}
   if(s&&!who){up({step:'signin'});try{await d.signIn(s)}catch(e){return stop('idle','cancelled')}}
  }
  up({phase:'preparing',step:'execute'});
  const first=await d.call('execute_trade',args,30000);
  const a=first?.data;
  const id=a?.trade_id;
  let reqs=id?requestsOf(a.sign_requests,id):[];
  if(a?.error||!id||!reqs.length)return {kind:'answer',result:first};
  const symbols=Array.isArray(a.legs)?a.legs.map(l=>l?.symbol??null):[];
  const legs=[...new Set(reqs.map(r=>r.leg))];
  up({trade_id:id,first:a,total_legs:legs.length,send:Object.fromEntries(legs.map(l=>[l,'awaiting_signature']))});
  if(!s)return viaPage(id,inline);
  const again=new Set();let replayed=false;
  // A request already past its time: one more execute_trade with the same code answers the trade again, with fresh requests.
  const fresh=async leg=>{
   if(replayed)return null;replayed=true;
   try{const r=await d.call('execute_trade',args,30000);return requestsOf(r?.data?.sign_requests,id).find(x=>x.leg===leg)??null}catch{return null}
  };
  for(let i=0;i<reqs.length;i++){
   let req=reqs[i];
   if(d.now()>Date.parse(req.expires_at)-SKEW_MS){req=await fresh(req.leg);if(!req){up({send:{...st.send,[reqs[i].leg]:'expired'}});continue}}
   up({phase:'signing',step:'wallet',leg:req.leg,symbol:symbols[req.leg]??null});
   let signed;
   try{signed=await sign(s,req)}
   catch(e){
    if(e?.code==='WALLET_MISMATCH')return stop('failed','wallet');
    return viaPage(id,e);
   }
   up({phase:'sending',step:'submit'});
   let r;
   try{r=await d.call('submit_trade_signature',{trade_id:id,leg:req.leg,attempt_id:req.attempt_id,signed},30000)}
   catch{return settle(id,null)}
   const b=r?.data;
   if(b?.error){
    if(b.error==='SIGN_EXPIRED'&&!again.has(req.leg)){again.add(req.leg);const n=await fresh(req.leg);if(n){reqs.push(n);continue}}
    up({send:{...st.send,[req.leg]:b.error==='SIGN_EXPIRED'?'expired':'not_sent'},error:b.error});continue;
   }
   const send={...st.send};for(const l of Array.isArray(b?.legs)?b.legs:[])if(Number.isInteger(l?.leg)&&typeof l.send_status==='string')send[l.leg]=l.send_status;
   up({send,done_legs:Object.values(send).filter(v=>v!=='awaiting_signature'&&v!=='expired').length});
   const next=requestsOf(b?.sign_requests,id).find(x=>x.leg===req.leg);
   if(next){
    // SIGN_EXPIRED: the request ran out before it reached YEET. Sign the new one, once.
    if(!again.has(req.leg)){again.add(req.leg);reqs.push(next)}
    else up({send:{...st.send,[req.leg]:'expired'}});
   }
  }
  const left=Object.values(st.send);
  if(left.every(v=>OUT.has(v)||v==='expired'||v==='awaiting_signature'))return stop('failed',left.some(v=>v==='expired')?'expired':'not_sent');
  return settle(id,null);
 }
 return {run,state:()=>({...st})};
}
return {createTradeRun,requestsOf,sameAddress};
})
