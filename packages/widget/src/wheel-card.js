(function yeetWheelCardFactory(window){
'use strict';
// The daily wheel card (a check-in): every slice is a coin; a spin lands on one, pays XP and adds a stamp of that coin.
// The lucky wheel card (a trading offer: five coins picked at random, YEET into the landed coin) is drawn by the same rotor in its
// own card, never inside the daily wheel: the lucky wheel spins only its own draw, and the bonus spin a lucky YEET
// earns is spun on the daily wheel.
// The server draws (daily_spin, docs/WHEEL-STAMPS.md); this only moves to the slice it names.
// Motion is transform and opacity only, and only while something moves: no frame loop at rest.

// ================= landing math, the same as src/wheel.js (test/wheel-card.test.mjs checks they agree) =================
// R is the wheel's clockwise rotation in degrees. Slice k spans [k*S, (k+1)*S) clockwise from the pointer.
// The spin stops just inside the landed slice, a hair from one of its lines (just over it, or just short of the
// next), holds, then snaps to the slice's centre: near misses and near wins happen on their own, nothing is rigged.
const BAND=Object.freeze({min:0.6,max:2.4});
const EASE_POWER=3.2,SNAP_BACK=1.25,MIN_TURNS=4;
const mod=(a,n)=>{const r=a%n;return r<0?r+n:r};
const ease=t=>t<=0?0:t>=1?1:1-Math.pow(1-t,EASE_POWER);
function snapEase(t){if(t<=0)return 0;if(t>=1)return 1;const u=t-1;return 1+(SNAP_BACK+1)*u*u*u+SNAP_BACK*u*u}
function landingFor(unit){return {side:unit()<0.5?'crossed':'shy',distance:BAND.min+unit()*(BAND.max-BAND.min)}}
const rotationAt=(plan,seconds)=>plan.R0+plan.theta*ease(seconds/plan.duration);
const snapAt=(plan,p)=>plan.Rstop+(plan.Rrest-plan.Rstop)*snapEase(p);
function geometry(count){
 if(!Number.isInteger(count)||count<2)throw Error('slice count');
 const SLICE_DEG=360/count;
 const pointerAngle=R=>mod(-R,360);
 const sliceAt=R=>Math.floor(pointerAngle(R)/SLICE_DEG)%count;
 const restRotation=slice=>-(slice*SLICE_DEG+SLICE_DEG/2);
 function planSpin({R0,slice,side,distance,v0,targetDuration}){
  const aStop=side==='crossed'?(slice+1)*SLICE_DEG-distance:slice*SLICE_DEG+distance;
  const aCenter=slice*SLICE_DEG+SLICE_DEG/2;
  const base=mod(mod(-aStop,360)-mod(R0,360),360);
  const turns=Math.max(MIN_TURNS,Math.round((v0*targetDuration/EASE_POWER-base)/360));
  const theta=base+360*turns;
  const Rstop=R0+theta;
  return {slice,side,distance,R0,theta,duration:EASE_POWER*theta/v0,v0,Rstop,Rrest:Rstop+(aStop-aCenter)};
 }
 return {count,SLICE_DEG,pointerAngle,sliceAt,restRotation,planSpin};
}
const Wheel={geometry,landingFor,rotationAt,snapAt};

// ================= state logic, no DOM =================
const SYMBOL=/^[A-Z0-9]{2,12}$/;
const isInt=v=>Number.isInteger(v);
const nat=v=>isInt(v)&&v>=0;
const REASONS=new Set(['streak_milestone','trade_bonus']);
/** Streak milestones fall on the 3rd and the 7th day of every 7-day block: 3, 7, 10, 14, 17, 21, ... */
const isMilestone=d=>isInt(d)&&d>0&&(d%7===3||d%7===0);
function nextMilestone(days){let d=Math.max(0,isInt(days)?days:0)+1;while(!isMilestone(d))d+=1;return d}
/**
 * The 7 cells of the streak block that holds today. `days` is the streak the server reports; `countedToday`
 * says whether it already includes today (today's daily spin is done). Each cell: {day, on, today, milestone}.
 */
function streakCells(days,countedToday){
 const n=nat(days)?days:0;
 const today=countedToday?Math.max(1,n):n+1;
 const first=Math.floor((today-1)/7)*7+1;
 const cells=[];
 for(let day=first;day<first+7;day+=1)cells.push({day,on:day<=n,today:day===today,milestone:isMilestone(day)});
 return cells;
}
function cleanReason(v){return REASONS.has(v)?v:null}
function cleanStamps(list){
 if(!Array.isArray(list))return [];
 return list.filter(s=>s&&SYMBOL.test(s.coin)&&nat(s.count)).slice(0,64).map(s=>{
  const slots=isInt(s.slots)&&s.slots>0?s.slots:7;
  return {coin:s.coin,count:s.count,slots,card:isInt(s.card)&&s.card>0?s.card:Math.floor(s.count/slots)+1,progress:nat(s.progress)?Math.min(s.progress,slots):s.count%slots,complete:s.complete===true||s.count>=slots};
 });
}
function cleanWheel(list){
 if(!Array.isArray(list)||list.length<2||list.length>26)return null;
 const out=list.map(w=>w&&SYMBOL.test(w.coin)?{coin:w.coin,xp:nat(w.xp)?w.xp:null}:null);
 return out.every(Boolean)?out:null;
}
/** A spin that names no slice lands on the one slice of the home block's wheel (yeet_home xp.wheel) showing its draw. */
function landOn(slices,drawXp){
 if(!Array.isArray(slices)||!nat(drawXp))return null;
 const hits=slices.reduce((a,w,i)=>(w&&w.xp===drawXp?[...a,i]:a),[]);
 return hits.length===1?hits[0]:null;
}
/** The fair wheel's reveal (docs/FAIR-WHEEL.md), checked: null when absent or malformed (an older server sends none). */
const HEX64=/^[0-9a-f]{64}$/,FAIR_SPIN=/^s_[0-9a-f]{24}$/,FAIR_SEED=/^[0-9A-Za-z_-]{8,64}$/;
function cleanFair(f){
 if(!f||typeof f!=='object'||!FAIR_SPIN.test(f.spin_id||'')||!HEX64.test(f.commitment||'')||!HEX64.test(f.server_seed||'')||!FAIR_SEED.test(f.client_seed||''))return null;
 if(!Array.isArray(f.coins)||!f.coins.length||f.coins.length>26||!f.coins.every(c=>SYMBOL.test(c))||!nat(f.draw_xp))return null;
 return {version:typeof f.version==='string'?f.version:null,spin_id:f.spin_id,commitment:f.commitment,server_seed:f.server_seed,client_seed:f.client_seed,
  client_seed_by:f.client_seed_by==='server'?'server':'card',coins:f.coins.slice(),draw_xp:f.draw_xp,streak_draw_xp:nat(f.streak_draw_xp)?f.streak_draw_xp:null};
}
/** The commitment of the next spin ({spin_id, commitment}), or null. */
function cleanFairNext(f){return f&&typeof f==='object'&&FAIR_SPIN.test(f.spin_id||'')&&HEX64.test(f.commitment||'')?{spin_id:f.spin_id,commitment:f.commitment}:null}
/** A daily_spin result, checked: null when it is not one. The stamp fields are optional (an older server omits them). */
function normalizeSpin(v){
 if(!v||typeof v!=='object'||!nat(v.xp_won)||!nat(v.total)||!nat(v.streak_days)||typeof v.next_spin_at!=='string')return null;
 const wheel=cleanWheel(v.wheel);
 const slice=wheel&&isInt(v.slice)&&v.slice>=0&&v.slice<wheel.length?v.slice:null;
 const st=v.stamp&&SYMBOL.test(v.stamp.coin)&&isInt(v.stamp.count_after)&&v.stamp.count_after>0?v.stamp:null;
 const slots=st&&isInt(st.slots)&&st.slots>0?st.slots:7;
 const stamp=st?{coin:st.coin,count_after:st.count_after,slots,card:isInt(st.card)&&st.card>0?st.card:Math.ceil(st.count_after/slots),
  filled:isInt(st.filled)&&st.filled>=1&&st.filled<=slots?st.filled:((st.count_after-1)%slots)+1,set_completed:st.set_completed===true}:null;
 return {xp_won:v.xp_won,draw_xp:nat(v.draw_xp)?v.draw_xp:null,streak_xp:nat(v.streak_xp)?v.streak_xp:0,total:v.total,streak_days:v.streak_days,next_spin_at:v.next_spin_at,
  wheel,slice,stamp,set_bonus_xp:nat(v.set_bonus_xp)?v.set_bonus_xp:0,stamps:cleanStamps(v.stamps),sets_completed:nat(v.sets_completed)?v.sets_completed:null,
  spin_kind:v.spin_kind==='extra'?'extra':'daily',spin_reason:cleanReason(v.spin_reason),spins_available:nat(v.spins_available)?v.spins_available:0,extra_spin_reason:cleanReason(v.extra_spin_reason),
  fair:cleanFair(v.fair),fair_next:cleanFairNext(v.fair_next)};
}
/** The lucky wheel (docs/WHEEL-CARD.md, "Server additions needed"): {lucky_id, wheel:[{coin}] x5, slice|null, amount_usdc, claimed}. */
function normalizeLucky(v){
 const l=v&&typeof v==='object'?v.lucky:null;
 if(!l||typeof l!=='object'||typeof l.lucky_id!=='string'||!/^l_[a-z0-9]{8,40}$/.test(l.lucky_id))return null;
 if(!Array.isArray(l.wheel)||l.wheel.length<2||l.wheel.length>8)return null;
 const wheel=l.wheel.map(w=>w&&SYMBOL.test(w.coin)?{coin:w.coin,xp:null}:null);if(!wheel.every(Boolean))return null;
 if(typeof l.amount_usdc!=='string'||!/^(0|[1-9][0-9]{0,5})(\.[0-9]{1,6})?$/.test(l.amount_usdc))return null;
 const slice=isInt(l.slice)&&l.slice>=0&&l.slice<wheel.length?l.slice:null;
 return {lucky_id:l.lucky_id,wheel,slice,coin:slice===null?null:wheel[slice].coin,amount_usdc:l.amount_usdc,claimed:l.claimed===true,expires_at:typeof l.expires_at==='string'?l.expires_at:null};
}
/** What the XP on a slice pays: base_xp plus the slice's bonus value (streak and set XP arrive on their own). */
const sliceXp=(xp,base)=>nat(xp)?xp+(nat(base)?base:0):null;
/** The parts of a spin's award as they fly to the total; they add up to xp_won + set_bonus_xp. */
function awardParts(spin,base){
 if(!spin)return [];
 const b=nat(base)?base:0;
 const draw=nat(spin.draw_xp)?spin.draw_xp:Math.max(0,spin.xp_won-b-spin.streak_xp);
 const parts=[{kind:'slice',xp:b+draw}];
 if(spin.streak_xp>0)parts.push({kind:'streak',xp:spin.streak_xp});
 if(spin.set_bonus_xp>0)parts.push({kind:'set',xp:spin.set_bonus_xp});
 return parts;
}
/** The 7 slots of one stamp card: filled up to `filled`, the newest one marked. */
function stampSlots(slots,filled,fresh){
 const n=isInt(slots)&&slots>0?Math.min(slots,50):7,f=Math.max(0,Math.min(n,isInt(filled)?filled:0));
 return Array.from({length:n},(_,i)=>({filled:i<f,fresh:!!fresh&&i===f-1}));
}
/**
 * One model from what the card knows: the home xp block, the last spin, a lucky wheel. busy: a spin is under way.
 * fallbackCoins: the catalog's coins, for a wheel before the server has named one.
 */
function modelOf({xp=null,spin=null,lucky=null,busy=false,base=0,streakBonus=null,fallbackCoins=[],note=null}={}){
 const x=xp&&typeof xp==='object'?xp:{};
 const s0=spin?normalizeSpin(spin):null,homeWheel=cleanWheel(x.wheel);
 const s=s0&&!s0.wheel&&homeWheel?{...s0,wheel:homeWheel,slice:landOn(homeWheel,s0.draw_xp)}:s0;
 const stamps=s&&s.stamps.length?s.stamps:cleanStamps(x.stamps);
 const left=s?s.spins_available:nat(x.spins_available)?x.spins_available:x.spin_available===true?1:0;
 // Whether streak_days already counts today: after a spin, or when the home block says the daily spin is used
 // (spin_available false, or an extra spin waiting, which only today's spins can grant).
 const counted=s?true:x.spin_available===false||cleanReason(x.extra_spin_reason)!==null;
 const coins=(stamps.length?stamps.map(t=>t.coin):fallbackCoins.filter(c=>SYMBOL.test(c))).slice(0,24);
 const slices=(s&&s.wheel)||homeWheel||coins.map(coin=>({coin,xp:null}));
 const L=lucky?normalizeLucky(lucky):null;
 return {
  mode:L&&!s?'lucky':'daily',
  total:s?s.total:nat(x.total)?x.total:0,
  days:s?s.streak_days:nat(x.streak_days)?x.streak_days:0,
  counted,left,reason:s?s.extra_spin_reason:cleanReason(x.extra_spin_reason),
  milestone:x.next_streak_milestone&&isInt(x.next_streak_milestone.days)&&nat(x.next_streak_milestone.xp)?x.next_streak_milestone:null,
  slices:L&&!s?L.wheel:slices,stamps,sets:s&&s.sets_completed!==null?s.sets_completed:nat(x.sets_completed)?x.sets_completed:0,
  last:s,lucky:L,busy:!!busy,base:nat(base)?base:0,streakBonus:isInt(streakBonus)&&streakBonus>0?streakBonus:null,next_spin_at:s?s.next_spin_at:null,note:typeof note==='string'&&note?note:null,
 };
}
/** ready | spinning | extra | spent | lucky-ready | lucky-landed | lucky-claimed */
function phaseOf(m){
 if(m.busy)return 'spinning';
 if(m.mode==='lucky'){if(m.lucky.claimed)return 'lucky-claimed';return m.lucky.slice===null?'lucky-ready':'lucky-landed'}
 if(m.left>0)return m.last?'extra':'ready';
 return 'spent';
}
/** "7h 12m", "12m", "under a minute" until `iso`; null when unknown or past. */
function timeLeft(iso,now){
 const t=Date.parse(iso);if(!Number.isFinite(t))return null;const ms=t-now;if(ms<=0)return null;
 const m=Math.floor(ms/60000);if(m<1)return 'under a minute';const h=Math.floor(m/60);return h?`${h}h ${m%60}m`:`${m}m`;
}
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
/** Words for the reason an extra spin is waiting. */
function extraLine(m){
 if(m.left<=0)return null;
 const n=m.left===1?'1 extra spin':`${m.left} extra spins`;
 if(m.reason==='streak_milestone')return `Day ${m.days} streak: ${n} today`;
 if(m.reason==='trade_bonus')return `Bonus spin from your YEET${m.left>1?` (${m.left})`:''}`;
 return null;
}
/** Everything the card says and shows for a model, as plain data (the DOM layer only paints it). */
function describe(m,now=Date.now()){
 const phase=phaseOf(m),last=m.last;
 const out={phase,hub:{main:'SPIN',sub:'',enabled:false},title:m.mode==='lucky'?'Lucky wheel':'Daily spin',say:[],award:null,rail:null,streak:null,offer:null,fair:null};
 if(phase==='ready'||phase==='extra'||phase==='lucky-ready')out.hub={main:'SPIN',sub:phase==='extra'?'AGAIN':'',enabled:true};
 else if(phase==='lucky-claimed')out.hub={main:m.lucky.coin??'',sub:'',enabled:false};
 else if(phase==='spinning')out.hub={main:'',sub:'',enabled:false};
 else if(phase==='spent')out.hub=last?{main:`+${last.xp_won+last.set_bonus_xp}`,sub:'XP',enabled:false}:{main:'SPIN',sub:'',enabled:false};
 else if(phase==='lucky-landed')out.hub={main:m.lucky.coin,sub:'',enabled:false};
 if(m.mode==='lucky'){
  const L=m.lucky;
  if(phase==='lucky-ready'){out.say.push(`Today’s ${m.slices.length} lucky coins: ${m.slices.map(s=>s.coin).join(', ')}.`);out.say.push('Tap the wheel to pick one.')}
  if(phase==='spinning')out.say.push('Spinning…');
  if(phase==='lucky-landed'){out.say.push(`The wheel picked ${L.coin}.`);out.offer={coin:L.coin,amount_usdc:L.amount_usdc,lucky_id:L.lucky_id,
   label:`YEET $${L.amount_usdc} into ${L.coin}`,line:`YEET $${L.amount_usdc} into ${L.coin} and get a bonus spin: more XP and another stamp.`}}
  if(phase==='lucky-claimed')out.say.push('Bonus spin earned. It is waiting on your daily wheel.');
  return out;
 }
 if(last){
  out.award=awardParts(last,m.base);
  // The fair wheel's Verify disclosure: only once the spin has landed (never while it turns).
  if(last.fair&&phase!=='spinning')out.fair=last.fair;
  if(last.stamp){
   const st=last.stamp;
   out.rail={coin:st.coin,slots:stampSlots(st.slots,st.filled,true),label:`${st.coin} stamp`,count:`${st.filled} of ${st.slots}`,card:st.card,
    set:st.set_completed?{xp:last.set_bonus_xp,line:last.set_bonus_xp>0?`${st.coin} set complete: +${last.set_bonus_xp} XP`:`${st.coin} set complete`}:null};
  }
 }
 if(phase==='ready')out.say.push(extraLine(m)??'Tap the wheel to spin.');
 else if(phase==='spinning')out.say.push('Spinning…');
 else if(phase==='extra')out.say.push(extraLine(m));
 else if(phase==='spent'){const t=last?timeLeft(last.next_spin_at,now):null;out.say.push(t?`Next spin in ${t}`:'Next spin tomorrow');}
 const cells=streakCells(m.days,m.counted),next=nextMilestone(m.counted?m.days:m.days);
 const xp=m.milestone&&m.milestone.days===next?m.milestone.xp:m.streakBonus;
 out.streak={days:m.days,cells,next,line:`Day ${next}: extra spin${xp?` + ${xp} XP`:''}`};
 return out;
}
/** Slice colours from the cards' wheel palette (volt, ultra, night, cloud), no two neighbours alike, also across the seam. */
const PALETTE=[{fill:'#6A48FF',ink:'#FFFFFF'},{fill:'#1D1947',ink:'#E5FF3C'},{fill:'#F4F2FF',ink:'#4A2BE0'},{fill:'#E5FF3C',ink:'#09071C'}];
function colorsFor(n){
 const out=[];
 for(let i=0;i<n;i+=1){let c=i%4;if(i===n-1&&n>1)while(c===out[0]||c===out[i-1])c=(c+1)%4;out.push(c)}
 return out.map(c=>PALETTE[c]);
}
/** The words of the Verify disclosure for one check result ({ok, checks, outcome}) or its absence (null: still checking). */
function fairLine(r){
 if(r===null)return {ok:null,text:'Checking…'};
 if(r&&r.unavailable)return {ok:null,text:'This browser cannot run the check. docs/FAIR-WHEEL.md shows how to run it anywhere.'};
 if(r&&r.ok)return {ok:true,text:`Match: these seeds draw ${r.outcome.coin} and +${r.outcome.draw_xp} XP, where the wheel landed.`};
 const bad=r&&Array.isArray(r.checks)?r.checks.filter(c=>!c.ok).map(c=>c.name):[];
 return {ok:false,text:`No match${bad.length?` (${bad.join(', ')})`:''}.`};
}
const logic={geometry,landingFor,rotationAt,snapAt,BAND,isMilestone,nextMilestone,streakCells,normalizeSpin,normalizeLucky,cleanFair,cleanFairNext,fairLine,landOn,sliceXp,awardParts,stampSlots,modelOf,phaseOf,timeLeft,describe,colorsFor,extraLine,plural};
if(!window||!window.document)return {logic};

// ================= the card =================
const document=window.document;
const NS='http://www.w3.org/2000/svg';
const rad=d=>d*Math.PI/180;
/** A point at angle phi (degrees clockwise from the pointer at 9 o'clock) and radius r, in the wheel's SVG units. */
const at=(phi,r)=>[-r*Math.cos(rad(phi)),-r*Math.sin(rad(phi))];
const f2=n=>n.toFixed(2);
function wedge(a0,a1,r0,r1){
 const [x0,y0]=at(a0,r1),[x1,y1]=at(a1,r1),[x2,y2]=at(a1,r0),[x3,y3]=at(a0,r0);const big=a1-a0>180?1:0;
 return r0>0?`M${f2(x0)} ${f2(y0)}A${r1} ${r1} 0 ${big} 1 ${f2(x1)} ${f2(y1)}L${f2(x2)} ${f2(y2)}A${r0} ${r0} 0 ${big} 0 ${f2(x3)} ${f2(y3)}Z`
  :`M0 0L${f2(x0)} ${f2(y0)}A${r1} ${r1} 0 ${big} 1 ${f2(x1)} ${f2(y1)}Z`;
}
const WINDUP_MS=300,WINDUP_DEG=10,V0=900,TARGET_S=5.2,HOLD_MS=520,SNAP_MS=640,TIMEOUT_TO_COAST=40;
let uid=0;

/**
 * deps: {el, svg, cv(symbol), button(cls,text,onclick,icon), use(id,cls), logo(symbol)->data URI|null, REDUCED, Wheel (geometry math),
 *        fair (packages/fair: verifySpin) or null}
 * cb:   {spin(mode)->Promise<{data}|{error}>, landed(data, mode), yeet(offer, button), canCall(), fairSent(spin_id)->{commitment, client_seed}|null}
 * Returns {node, sync(model), state(), rotation(), view(name)}.
 */
function createWheelCard(deps,cb){
 const {el,svg,cv,button,logo,REDUCED}=deps;
 const raf=window.requestAnimationFrame?window.requestAnimationFrame.bind(window):null;
 const perf=window.performance||{now:()=>Date.now()};
 const root=el('section','yc wheel-card wx');root.dataset.k='spin';
 const stage=el('div','wx-stage');
 // Left of the wheel: the title, the total XP (top left, where the XP flies), the streak chip, what is happening.
 const left=el('div','wx-left');const title=el('span','wx-title');const totalBox=el('div','wx-total');
 const totalNum=el('span','wx-total-n','0');const totalUnit=el('small',null,'XP');totalBox.append(totalNum,totalUnit);
 const chip=el('span','wx-chip');const say=el('p','wx-say');say.setAttribute('role','status');
 const big=el('div','wx-big');
 left.append(title,totalBox,chip,big,say);
 // The wheel: cut off on the right and at the top, right-aligned with the card.
 const wheelBox=el('div','wx-wheel');
 const rotor=el('div','wx-rotor');const face=svg('svg',{viewBox:'-100 -100 200 200','aria-hidden':'true',focusable:'false'});rotor.append(face);
 const lit=svg('svg',{class:'wx-lit',viewBox:'-100 -100 200 200','aria-hidden':'true',focusable:'false'});
 const dim=svg('path',{class:'wx-dim','fill-rule':'evenodd'}),edge=svg('path',{class:'wx-edge'});lit.append(dim,edge);
 const pointer=el('div','wx-pointer');pointer.setAttribute('aria-hidden','true');
 pointer.append(svg('svg',{viewBox:'0 0 40 32'},[svg('path',{d:'M2 4Q2 0 6 1L37 13Q40 16 37 19L6 31Q2 32 2 28Z'}),svg('circle',{cx:'10',cy:'16',r:'4'})]));
 const hub=el('button','wx-hub');hub.type='button';const hubMain=el('span','wx-hub-m'),hubSub=el('span','wx-hub-s');hub.append(hubMain,hubSub);
 const list=el('ol','sr');
 wheelBox.append(rotor,lit,pointer,hub);
 const fx=el('div','wx-fx');fx.setAttribute('aria-hidden','true');
 stage.append(wheelBox,left,fx,list);
 // Under the wheel: the stamp rail, the streak, the lucky offer, the stamps view.
 const rail=el('div','wx-rail');const streak=el('div','wx-streak');const offer=el('div','wx-offer');const foot=el('div','wx-foot');
 const book=el('div','wx-book');book.hidden=true;
 // The fair wheel's Verify disclosure (filled once a spin with a reveal lands), then the footnote every wheel carries
 // (the daily wheel and the lucky wheel), in small type.
 const fairBox=el('details','wx-fair');fairBox.hidden=true;
 const fine=el('p','fine no-guarantee','*winning is not guaranteed.');fine.dataset.role='no-guarantee';
 root.append(stage,rail,offer,streak,book,foot,fairBox,fine);

 let model=null,view='wheel',state='idle',R=0,plan=null,snap=null,pending=null,t0=0,windFrom=0,frame=0,slices=[],G=null,drawnKey='';
 let flap=0,flapV=0,counting=null,shownTotal=null,railKey='',fairKey='';
 /** The coins of the wheel as shown before each spin, by the spin_id its answer names (checked against the reveal). */
 const coinsBefore={};

 // ---- drawing (once per set of slices; the spin only turns it) ----
 function draw(next){
  const key=JSON.stringify(next.map(s=>[s.coin,s.xp]))+(model?.base??0);if(key===drawnKey)return;drawnKey=key;
  slices=next;G=Wheel.geometry(Math.max(2,slices.length));const S=G.SLICE_DEG,n=slices.length,cols=colorsFor(n),lucky=model?.mode==='lucky';
  const clipId=`wxc${++uid}`,ls0=lucky?40:24;
  const kids=[svg('defs',{},[svg('clipPath',{id:clipId},[svg('circle',{r:String(ls0/2)})])]),svg('circle',{class:'wx-rim',r:'100'})];
  slices.forEach((s,k)=>{
   const a0=k*S,a1=(k+1)*S,c=k*S+S/2,col=cols[k];
   kids.push(svg('path',{d:wedge(a0,a1,0,93),fill:col.fill}));
   const lr=lucky?60:75,ls=lucky?40:24;const [lx,ly]=at(c,lr);
   const g=svg('g',{transform:`translate(${f2(lx)} ${f2(ly)}) rotate(${f2(c)})`});
   g.append(svg('circle',{r:String(ls/2+1.6),fill:col.ink,opacity:'.9'}));
   const src=logo(s.coin);
   if(src){const im=svg('image',{href:src,x:String(-ls/2),y:String(-ls/2),width:String(ls),height:String(ls),preserveAspectRatio:'xMidYMid slice','clip-path':`url(#${clipId})`});g.append(im)}
   else{g.append(svg('circle',{r:String(ls/2),fill:col.fill}));const t=svg('text',{class:'wx-ltr',fill:col.ink,'font-size':String(ls*.5),'text-anchor':'middle','dominant-baseline':'central'});t.textContent=s.coin.slice(0,1);g.append(t)}
   kids.push(g);
   // The lucky wheel's big logos carry the slice; the coins are named in words beside the wheel.
   if(lucky)return;
   const [tx,ty]=at(c,44);const txt=svg('text',{class:'wx-lab',fill:col.ink,'text-anchor':'middle','dominant-baseline':'central',transform:`translate(${f2(tx)} ${f2(ty)}) rotate(${f2(c)})`});
   {const v=sliceXp(s.xp,model?.base);if(v!==null){const a=svg('tspan',{'font-size':'13'});a.textContent=`+${v}`;const b=svg('tspan',{'font-size':'8',dx:'1.5'});b.textContent='XP';txt.append(a,b)}else{txt.setAttribute('font-size',s.coin.length<=4?'10':s.coin.length<=6?'8.5':'7.2');txt.textContent=s.coin}}
   kids.push(txt);
  });
  for(let k=0;k<n;k+=1){const [x0,y0]=at(k*S,22),[x1,y1]=at(k*S,93);kids.push(svg('path',{class:'wx-line',d:`M${f2(x0)} ${f2(y0)}L${f2(x1)} ${f2(y1)}`}))}
  for(let k=0;k<n;k+=1){const [x,y]=at(k*S,96.5);kids.push(svg('circle',{class:'wx-peg',cx:f2(x),cy:f2(y),r:'2'}))}
  face.replaceChildren(...kids);
  const half=S/2;dim.setAttribute('d',`M-93 0A93 93 0 1 0 93 0A93 93 0 1 0 -93 0Z${wedge(-half,half,0,93)}`);edge.setAttribute('d',wedge(-half,half,20,93));
  list.replaceChildren(...slices.map((s,i)=>{const li=el('li',null,`${s.coin}${sliceXp(s.xp,model?.base)!==null?` +${sliceXp(s.xp,model.base)} XP`:''}`);li.dataset.slice=String(i);return li}));
 }
 const setRotation=()=>{rotor.style.transform=`rotate(${mod(R,360).toFixed(3)}deg)`};
 const setFlap=()=>{pointer.style.transform=`rotate(${f2(flap)}deg)`};
 const setState=s=>{state=s;root.dataset.state=s};
 const sliceNow=()=>G?G.sliceAt(R):0;

 // ---- the spin: windup, free run while the server draws, the planned slow end, a held breath, the snap ----
 function loop(now){
  frame=0;const dt=Math.min(.05,Math.max(.001,((now-(loop.last??now))/1000)));loop.last=now;const prev=R;
  if(state==='windup'){const p=Math.min(1,(now-t0)/WINDUP_MS);R=windFrom-WINDUP_DEG*Math.sin(Math.PI*p);if(p>=1){R=windFrom;setState('free');t0=now;if(pending)begin(now)}}
  else if(state==='free'){R+=V0*dt}
  else if(state==='spin'){const t=(now-t0)/1000;if(t>=plan.duration){R=plan.Rstop;setState('hold');t0=now}else R=Wheel.rotationAt(plan,t)}
  else if(state==='hold'){if(now-t0>=HOLD_MS){snap={Rstop:plan.Rstop,Rrest:plan.Rrest};setState('snap');t0=now}}
  else if(state==='snap'){const p=Math.min(1,(now-t0)/SNAP_MS);R=Wheel.snapAt(snap,p);if(p>=1){R=snap.Rrest;finish()}}
  else if(state==='coast'){coastV*=Math.exp(-3*dt);R+=coastV*dt;if(coastV<TIMEOUT_TO_COAST){const S=G.SLICE_DEG;const c=sliceNow()*S+S/2;snap={Rstop:R,Rrest:R+(G.pointerAngle(R)-c),coast:true};setState('snap');t0=now}}
  // The pointer: kicked by each peg, sprung back.
  if(G&&Math.floor(R/G.SLICE_DEG)!==Math.floor(prev/G.SLICE_DEG))flap=-Math.min(24,8+Math.abs(R-prev)*.9);
  flapV+=(-380*flap-22*flapV)*dt;flap+=flapV*dt;if(Math.abs(flap)<.05&&Math.abs(flapV)<.05){flap=0;flapV=0}
  setRotation();setFlap();
  if(state!=='idle'&&state!=='landed')frame=raf(loop);
 }
 let coastV=0;
 const go=()=>{if(raf&&!frame){loop.last=perf.now();frame=raf(loop)}};
 function begin(now){
  const d=pending;pending=null;
  if(d.slice===null){coastV=V0;setState('coast');return}
  plan=G.planSpin({R0:R,slice:d.slice,...Wheel.landingFor(Math.random),v0:V0,targetDuration:TARGET_S});t0=now;setState('spin');
 }
 let landing=null;
 async function spin(){
  if(!model||(state!=='idle'&&state!=='landed'))return;
  const d=describe(model);if(!d.hub.enabled||!cb.canCall())return;
  const mode=d.phase==='lucky-ready'?'lucky':'daily';
  clearLanded();setState(REDUCED||!raf?'wait':'windup');windFrom=R;t0=perf.now();if(state==='windup')go();
  cb.busy(true);
  const shown=slices.map(x=>x.coin);
  let r;try{r=await cb.spin(mode)}catch{r={error:'TEMPORARILY_UNAVAILABLE'}}
  if(r.error){cb.busy(false);if(state==='wait'){setState('idle')}else{coastV=V0;if(state==='windup'){R=windFrom}setState('coast');go()}cb.failed(r.error);return}
  const data=r.data;let target=null;
  if(mode==='lucky'){const L=normalizeLucky(data);target=L?L.slice:null}
  else{const s=normalizeSpin(data);if(s&&s.fair)coinsBefore[s.fair.spin_id]=shown;if(s&&s.wheel){model={...model,mode:'daily',slices:s.wheel};draw(s.wheel);target=s.slice}else if(s)target=landOn(slices,s.draw_xp)}
  landing={data,mode};
  if(state==='wait'){if(target!==null)R=G.restRotation(target);setRotation();finish();return}
  pending={slice:target};if(state==='free')begin(perf.now());
 }
 function finish(){
  const l=landing;landing=null;
  if(snap?.coast&&!l){setState('idle');snap=null;if(model)paint();return}
  snap=null;setState('landed');
  if(!l)return;
  const before=shownTotal,moving=!REDUCED&&!!raf;
  // The total holds at its old value until the flying XP reaches it; the rail slides in once.
  if(moving&&l.mode==='daily'&&normalizeSpin(l.data))counting={hold:true};
  slideNext=moving;root.classList.add('won');
  cb.landed(l.data,l.mode);
  slideNext=false;
  celebrate(l,before);
 }
 let slideNext=false;
 hub.addEventListener('click',()=>spin());

 // ---- the win: the coin bursts out of the hub, the XP flies off the slice to the total, the stamp rail slides in ----
 function clearLanded(){root.classList.remove('won');fx.replaceChildren()}
 const anim=(node,frames,opts)=>{try{return node.animate(frames,opts)}catch{return null}};
 function celebrate(l,before){
  root.classList.add('won');
  if(REDUCED||l.mode==='lucky'&&!normalizeLucky(l.data))return;
  const coin=l.mode==='lucky'?normalizeLucky(l.data).coin:normalizeSpin(l.data)?.stamp?.coin??slices[sliceNow()]?.coin;
  const sb=stage.getBoundingClientRect(),hb=hub.getBoundingClientRect(),tb=totalNum.getBoundingClientRect(),wb=wheelBox.getBoundingClientRect();
  const hx=hb.left-sb.left+hb.width/2,hy=hb.top-sb.top+hb.height/2;
  // The landed coin, big, out of the hub; then a shower of the same coin.
  if(coin){
   const pop=el('span','wx-pop');pop.append(cv(coin));pop.style.left=`${hx}px`;pop.style.top=`${hy}px`;fx.append(pop);
   anim(pop,[{transform:'translate(-50%,-50%) scale(.2)',opacity:0},{transform:'translate(-50%,-50%) scale(1.25)',opacity:1,offset:.35},{transform:'translate(-50%,-50%) scale(1)',opacity:1,offset:.6},{transform:'translate(-50%,-50%) scale(1.1)',opacity:0}],{duration:1500,easing:'cubic-bezier(.16,1,.3,1)',fill:'forwards'});
   for(let i=0;i<14;i+=1){
    const p=el('span','wx-bit');p.append(cv(coin));p.style.left=`${hx}px`;p.style.top=`${hy}px`;fx.append(p);
    const a=rad(i*(360/14)+Math.random()*18),d=70+Math.random()*90,x=Math.cos(a)*d,y=Math.sin(a)*d,s=.5+Math.random()*.5,rot=(Math.random()-.5)*540;
    anim(p,[{transform:'translate(-50%,-50%) scale(.3)',opacity:0},{transform:`translate(calc(-50% + ${f2(x)}px),calc(-50% + ${f2(y)}px)) scale(${f2(s)}) rotate(${f2(rot/2)}deg)`,opacity:1,offset:.4},
     {transform:`translate(calc(-50% + ${f2(x*1.2)}px),calc(-50% + ${f2(y+120)}px)) scale(${f2(s)}) rotate(${f2(rot)}deg)`,opacity:0}],{duration:1300+Math.random()*500,delay:120,easing:'cubic-bezier(.2,.7,.4,1)',fill:'both'});
   }
  }
  if(l.mode!=='daily')return;
  const s=normalizeSpin(l.data);if(!s){counting=null;return}
  // Each part of the award flies from the landed slice (at the pointer) into the total, which then ticks up.
  const fromX=wb.left-sb.left+wb.width*.27,fromY=hy,toX=tb.left-sb.left+tb.width/2,toY=tb.top-sb.top+tb.height/2;
  const parts=awardParts(s,model?.base);let run=Number.isInteger(before)?before:s.total-parts.reduce((a,p)=>a+p.xp,0);
  parts.forEach((p,i)=>{
   const chipEl=el('span',`wx-fly ${p.kind}`,`+${p.xp} XP`);chipEl.style.left=`${fromX}px`;chipEl.style.top=`${fromY}px`;fx.append(chipEl);
   const delay=700+i*650,dx=toX-fromX,dy=toY-fromY;
   anim(chipEl,[{transform:'translate(-50%,-50%) scale(.6)',opacity:0},{transform:'translate(-50%,-50%) scale(1.15)',opacity:1,offset:.25},{transform:`translate(calc(-50% + ${f2(dx*.5)}px),calc(-50% + ${f2(dy*.5-30)}px)) scale(1)`,opacity:1,offset:.6},{transform:`translate(calc(-50% + ${f2(dx)}px),calc(-50% + ${f2(dy)}px)) scale(.5)`,opacity:0}],{duration:900,delay,easing:'cubic-bezier(.45,0,.2,1)',fill:'both'});
   const from=run;run+=p.xp;const to=run,lastPart=i===parts.length-1;
   window.setTimeout(()=>countTo(from,to,500,lastPart),delay+820);
  });
  if(!parts.length)counting=null;
 }
 function countTo(from,to,dur,lastPart){
  const t0c=perf.now();counting={to};
  const step=now=>{const k=Math.min(1,(now-t0c)/dur);const v=Math.round(from+(to-from)*(1-Math.pow(1-k,3)));totalNum.textContent=v.toLocaleString('en-US');
   if(k<1){raf(step);return}
   shownTotal=to;bump(totalNum);
   if(lastPart){counting=null;if(model)paintTotal(Math.max(to,model.total))}else counting={hold:true}};
  raf(step);
 }
 function bump(n){anim(n,[{transform:'scale(1)'},{transform:'scale(1.14)'},{transform:'scale(1)'}],{duration:420,easing:'cubic-bezier(.34,1.56,.64,1)'})}
 function paintTotal(v){if(counting)return;shownTotal=v;totalNum.textContent=v.toLocaleString('en-US')}

 // ---- painting from the model ----
 function paintRail(d){
  if(model.mode==='lucky'){rail.hidden=true;railKey='';return}
  rail.hidden=false;
  const key=JSON.stringify(d.rail)+state;if(key===railKey)return;railKey=key;
  const kids=[];
  if(d.rail){
   const head=el('div','wx-rail-h');head.append(cv(d.rail.coin));const t=el('div','wx-rail-t');t.append(el('b',null,d.rail.label),el('span',null,d.rail.card>1?`${d.rail.count} · card ${d.rail.card}`:d.rail.count));head.append(t);
   const track=el('div','wx-track');track.setAttribute('aria-label',`${d.rail.label}, ${d.rail.count}`);
   d.rail.slots.forEach((s,i)=>{const c=el('span',`wx-slot${s.filled?' on':''}${s.fresh?' fresh':''}`);if(s.filled)c.append(cv(d.rail.coin));c.style.setProperty('--i',String(i));track.append(c)});
   kids.push(head,track);
   if(d.rail.set)kids.push(el('p','wx-set',d.rail.set.line));
  }else{
   const t=el('p','wx-hint','Every spin adds a stamp of the coin it lands on.');kids.push(t);
  }
  rail.replaceChildren(...kids);
  rail.classList.toggle('slide',!!d.rail&&slideNext);
 }
 function paintStreak(d){
  if(!d.streak){streak.hidden=true;return}
  streak.hidden=false;
  const row=el('div','wx-days');row.setAttribute('aria-label',`${d.streak.days}-day streak`);
  for(const c of d.streak.cells){
   const cell=el('div',`wx-day${c.on?' on':''}${c.today?' today':''}${c.milestone?' ms':''}`);const sq=el('i');
   if(c.milestone)sq.append(deps.use('i-wheel'));else if(c.on)sq.append(deps.use('i-flame'));
   cell.append(sq,el('span',null,String(c.day)));row.append(cell);
  }
  streak.replaceChildren(row,el('p','wx-next',d.streak.line));
 }
 function paintOffer(d){
  if(!d.offer){offer.hidden=true;offer.replaceChildren();return}
  offer.hidden=false;
  const b=button('yeet md wide run cta',d.offer.label,null,'i-bolt');b.dataset.role='lucky-yeet';b.disabled=!cb.canCall();
  // The lucky YEET is press and hold, like every button that leads to a trade (cb.holdable: yeet-card.js).
  if(typeof cb.holdable==='function')cb.holdable(b,()=>cb.yeet(d.offer,b),'YEET');else b.onclick=()=>cb.yeet(d.offer,b);
  offer.replaceChildren(el('p','wx-offer-l',d.offer.line),b,...(b.hint?[b.hint]:[]),el('p','fine','Meme coins can go to zero.'));
 }
 function paintFoot(){
  if(model.mode==='lucky'){foot.hidden=true;return}
  foot.hidden=false;
  const open=view==='stamps';
  const b=button('ghost xs',open?'Back to the wheel':`Stamps${model.sets?` · ${model.sets} ${model.sets===1?'set':'sets'}`:''}`,()=>setView(open?'wheel':'stamps'));b.dataset.role='stamps';b.setAttribute('aria-expanded',String(open));
  foot.replaceChildren(b);
 }
 function paintBook(){
  if(view!=='stamps'||model.mode==='lucky'){book.hidden=true;return}
  book.hidden=false;
  const head=el('div','wx-book-h');head.append(el('span','tt','Stamps'),el('span','meta',model.sets?`${model.sets} ${model.sets===1?'set':'sets'} complete`:'7 fill a card'));
  const rows=el('div','wx-book-rows');
  const newest=model.last?.stamp?.coin??null;
  for(const s of model.stamps){
   const r=el('div',`wx-book-r${s.count===0?' none':''}${s.coin===newest?' newest':''}`);r.append(cv(s.coin));
   const nm=el('div','wx-book-n');nm.append(el('b',null,s.coin),el('span',null,s.count===0?'not yet':`${s.progress}/${s.slots}${s.card>1?` · card ${s.card}`:''}`));
   const tr=el('div','wx-track sm');stampSlots(s.slots,s.progress,false).forEach(x=>{const c=el('span',`wx-slot${x.filled?' on':''}`);if(x.filled)c.append(cv(s.coin));tr.append(c)});
   r.append(nm,tr);
   const sets=Math.floor(s.count/s.slots);
   r.append(el('span',`wx-sets${sets?'':' zero'}`,sets?`${sets}×`:''));
   rows.append(r);
  }
  if(!model.stamps.length)rows.append(el('p','wx-hint','Spin the wheel to collect your first stamp.'));
  book.replaceChildren(head,rows);
 }
 // The Verify disclosure: the commitment shown before the spin, both seeds, and the draw recomputed here (WebCrypto).
 // Only the views that spin the daily wheel carry it (index.mjs forView); the lucky card has no reveal to check.
//#if daily
 function paintFair(d){
  if(!d.fair||model.mode==='lucky'||view==='stamps'){fairBox.hidden=true;return}
  fairBox.hidden=false;
  const f=d.fair;if(f.spin_id===fairKey)return;fairKey=f.spin_id;
  const sent=typeof cb.fairSent==='function'?cb.fairSent(f.spin_id):null;
  const row=(k,v)=>{const r=el('div','wx-fair-row');r.append(el('dt',null,k),el('dd',null,v));return r};
  const dl=el('dl','wx-fair-dl');
  dl.append(row('Commitment, shown before the spin',f.commitment),row('Server seed, revealed after',f.server_seed),
   row(f.client_seed_by==='server'?'Client seed (picked by the server)':'Client seed (from this card)',f.client_seed),row('Spin',f.spin_id));
  const res=el('p','wx-fair-res');res.setAttribute('role','status');
  const put=r=>{const l=fairLine(r);res.dataset.ok=l.ok===null?'':String(l.ok);
   res.replaceChildren(...(l.ok===true?[el('span','wx-tick','✓')]:l.ok===false?[el('span','wx-cross','✗')]:[]),document.createTextNode(l.text))};
  put(null);
  const sum=el('summary',null,'Verify');
  fairBox.replaceChildren(sum,dl,res);
  const F=deps.fair;
  if(!F||typeof F.verifySpin!=='function'||!window.crypto||!window.crypto.subtle){put({unavailable:true});return}
  const expect={...(sent&&sent.commitment?{commitment:sent.commitment}:{}),...(sent&&sent.client_seed?{client_seed:sent.client_seed}:{}),...(coinsBefore[f.spin_id]?{wheel_before:coinsBefore[f.spin_id].map(coin=>({coin}))}:{})};
  const key=f.spin_id;
  Promise.resolve().then(()=>F.verifySpin({fair:f,wheel:model.last.wheel,slice:model.last.slice,draw_xp:model.last.draw_xp},expect))
   .then(r=>{if(fairKey===key)put(r)},()=>{if(fairKey===key)put({ok:false,checks:[]})});
 }
//#end
 function setView(v){view=v;root.dataset.view=v;stage.hidden=v==='stamps';rail.hidden=v==='stamps'||model.mode==='lucky';streak.hidden=v==='stamps';paint();}
 function paint(){
  const d=describe(model);
  root.dataset.phase=d.phase;root.dataset.mode=model.mode;
  title.textContent=d.title;
  if(model.mode==='lucky'){totalBox.hidden=true;chip.hidden=true;big.hidden=d.phase!=='lucky-landed';if(!big.hidden){big.replaceChildren(el('b',null,model.lucky.coin),el('span',null,deps.coinName?.(model.lucky.coin)??''))}}
  else{totalBox.hidden=false;big.hidden=true;paintTotal(model.total);chip.hidden=model.days<=0;chip.replaceChildren(deps.use('i-flame'),document.createTextNode(`${model.days}-day streak`))}
  say.replaceChildren(...d.say.filter(Boolean).map((t,i)=>i?el('span',null,t):document.createTextNode(t)),...(model.note?[el('span','wx-err',model.note)]:[]));
  hubMain.textContent=d.hub.main;hubSub.textContent=d.hub.sub;
  const moving=state!=='idle'&&state!=='landed';
  hub.disabled=moving||!d.hub.enabled||!cb.canCall();hub.setAttribute('aria-label',d.hub.enabled?(model.mode==='lucky'&&d.phase==='lucky-ready'?'Spin the lucky wheel':'Spin the wheel'):d.hub.main?`${d.hub.main} ${d.hub.sub}`.trim():'Spinning');
  root.classList.toggle('can',!hub.disabled);
  if(typeof paintFair==='function')paintFair(d);else fairBox.hidden=true;
  if(view==='stamps'&&model.mode!=='lucky'){paintFoot();paintBook();return}
  stage.hidden=false;book.hidden=true;
  paintRail(d);paintOffer(d);
  if(model.mode==='lucky')streak.hidden=true;else paintStreak(d);
  paintFoot();
 }
 let first=true,restKey=null;
 function sync(next){
  const prev=model;model=next;
  const still=state==='idle'||state==='landed';
  if(still||!prev)draw(model.slices);
  // At rest: on the landed slice of the last spin or of the lucky wheel (also when it arrives later, as for a
  // reopened card); with none, anywhere. A spin under way is never moved.
  const s=model.mode==='lucky'?model.lucky.slice:model.last?.slice;
  const key=Number.isInteger(s)?`${model.mode}:${s}:${slices.map(x=>x.coin).join()}`:null;
  if((still||first)&&key!==restKey){
   restKey=key;
   if(key){R=G.restRotation(s);setRotation();setState('landed');root.classList.add('won')}
   else if(first){R=G.restRotation(Math.floor(Math.random()*Math.max(1,slices.length)));setRotation();setState('idle')}
  }
  first=false;
  if(model.mode==='lucky'&&prev&&prev.mode!=='lucky')view='wheel';
  paint();
 }
 setFlap();
 return {node:root,sync,state:()=>state,rotation:()=>R,slices:()=>slices,view:setView,spin};
}
return {logic,createWheelCard};
})
