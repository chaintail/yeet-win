/* Built from packages/widget/src by packages/widget/build.mjs. Edit the source, then run npm run build. */
window.YeetWheel = (function yeetWheelFactory(window){
'use strict';
// The XP wheel: a sprung flapper over rim pegs, a slow end with a zoom, a heartbeat and a held breath,
// a snap to the slice's centre, then the slice lit and a fanfare sized to the prize.
// The server draws; this only moves to the slice it was given. Plain DOM, canvas and Web Audio: no
// libraries, no files, no network. This file is one function expression, called with a window.
const document=window.document;
const rad=d=>d*Math.PI/180;

// ================= landing math, no DOM =================
// R is the wheel's clockwise rotation in degrees; the pointer is at 12 o'clock.
// Slice k spans [k * SLICE_DEG, (k + 1) * SLICE_DEG) clockwise from the top of the unturned wheel.
/** Before the snap the pointer stops inside the drawn slice, this many degrees from one of its lines. */
const BAND=Object.freeze({min:0.6,max:2.4});
/** Deceleration: position = 1 - (1 - t)^p. */
const EASE_POWER=3.2;
/** Overshoot of the final snap to the slice's centre. */
const SNAP_BACK=1.25;
const MIN_TURNS=4;
const mod=(a,n)=>{const r=a%n;return r<0?r+n:r};
const ease=t=>t<=0?0:t>=1?1:1-Math.pow(1-t,EASE_POWER);
const easeVelocity=t=>t<=0?EASE_POWER:t>=1?0:EASE_POWER*Math.pow(1-t,EASE_POWER-1);
function snapEase(t){if(t<=0)return 0;if(t>=1)return 1;const u=t-1;return 1+(SNAP_BACK+1)*u*u*u+SNAP_BACK*u*u}
/** Which side of the line and how far from it, from a uniform source in [0, 1). 'crossed': the pointer has just
 *  slipped over the line into the slice. 'shy': it stops just before the line out of it. */
function landingFor(unit){return {side:unit()<0.5?'crossed':'shy',distance:BAND.min+unit()*(BAND.max-BAND.min)}}
const rotationAt=(plan,seconds)=>plan.R0+plan.theta*ease(seconds/plan.duration);
/** p in [0, 1] through the snap. */
const snapAt=(plan,p)=>plan.Rstop+(plan.Rrest-plan.Rstop)*snapEase(p);

/** The geometry for a wheel of `count` equal slices. */
function geometry(count){
 if(!Number.isInteger(count)||count<2)throw Error('slice count');
 const SLICE_DEG=360/count;
 const pointerAngle=R=>mod(-R,360);
 const sliceAt=R=>Math.floor(pointerAngle(R)/SLICE_DEG)%count;
 /** Signed offset of the nearest line (peg) from the pointer; negative is still approaching. */
 const lineOffset=R=>mod(R+SLICE_DEG/2,SLICE_DEG)-SLICE_DEG/2;
 /** A rotation that rests with `slice` centred under the pointer. */
 const restRotation=slice=>-(slice*SLICE_DEG+SLICE_DEG/2);
 /** From rotation R0 at launch speed v0 (deg/s), at least four whole turns, to just inside `slice`, in about `targetDuration` seconds. */
 function planSpin({R0,slice,side,distance,v0,targetDuration}){
  const aStop=side==='crossed'?(slice+1)*SLICE_DEG-distance:slice*SLICE_DEG+distance;
  const aCenter=slice*SLICE_DEG+SLICE_DEG/2;
  const base=mod(mod(-aStop,360)-mod(R0,360),360);
  const turns=Math.max(MIN_TURNS,Math.round((v0*targetDuration/EASE_POWER-base)/360));
  const theta=base+360*turns;
  const Rstop=R0+theta;
  return {slice,side,distance,R0,theta,duration:EASE_POWER*theta/v0,v0,Rstop,Rrest:Rstop+(aStop-aCenter)};
 }
 return {count,SLICE_DEG,pointerAngle,sliceAt,lineOffset,restRotation,planSpin};
}

/** The end zoom. The stage is sized from it so the zoomed wheel never leaves the stage. */
const WHEEL_ZOOM=1.12;
/** The zoom's origin, as a fraction of the wheel box from the top: near the flapper, so the pointer stays put. */
const ZOOM_ORIGIN_Y=0.07;
/** How far the halo reaches past the wheel box, as a fraction of it; the flapper's overhang is inside this. */
const HALO=0.04;
/** The wheel box for a stage of w by h: its side, and where it sits, so that at full zoom the wheel, flapper and halo still fit, centred. */
function wheelFit(w,h,zoom=WHEEL_ZOOM){
 const width=(1+2*HALO)*zoom;
 const top=ZOOM_ORIGIN_Y-(ZOOM_ORIGIN_Y+HALO)*zoom;
 const bottom=ZOOM_ORIGIN_Y+(1+HALO-ZOOM_ORIGIN_Y)*zoom;
 const size=Math.max(0,Math.floor(Math.min(w/width,h/(bottom-top))));
 return {size,left:(w-size)/2,top:(h-(bottom-top)*size)/2-top*size,extent:{width:width*size,top,bottom}};
}

const DEFAULT_V0=1080;
const TARGET_S=10.5;
const WINDUP_MS=520;
const WINDUP_DEG=16;
const HOLD_MS=950;
const SNAP_MS=720;
const TENSE_S=3.6;
const BULBS=24;
const FONT='ui-rounded, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, Arial, sans-serif';

// ================= sound =================
const SOUND_KEY='yeet.wheel.sound';
function readSoundSetting(){try{return window.localStorage?.getItem(SOUND_KEY)!=='false'}catch{return true}}
/** The fanfare's rising notes, C5 up to E7: three for the smallest prize, one more per tier, eight for the top (tier 5). */
const FANFARE=[523.25,659.25,783.99,1046.5,1318.5,1567.98,2093,2637.02];
function fanfareNotes(tier){const n=Math.max(0,Math.min(FANFARE.length,3+Math.floor(Number.isFinite(tier)?tier:0)));return FANFARE.slice(0,n)}

/** Web Audio only: every sound is synthesised, so there are no files to load. One per window. */
let soundSingleton=null;
function createSound(){
 let ctx=null,out=null,noise=null,on=readSoundSetting(),lastTick=0;
 function ensure(){
  if(!on)return null;
  try{
   const session=window.navigator?.audioSession;if(session)session.type='playback';
   if(!ctx){
    const AC=window.AudioContext??window.webkitAudioContext;if(!AC)return null;
    ctx=new AC();
    const comp=ctx.createDynamicsCompressor();comp.threshold.value=-14;comp.ratio.value=6;
    out=ctx.createGain();out.gain.value=0.9;out.connect(comp);comp.connect(ctx.destination);
    noise=ctx.createBuffer(1,44100,44100);const data=noise.getChannelData(0);for(let i=0;i<data.length;i+=1)data[i]=Math.random()*2-1;
    // A silent buffer unlocks audio on iOS from inside the gesture.
    const unlock=ctx.createBufferSource();unlock.buffer=ctx.createBuffer(1,1,22050);unlock.connect(ctx.destination);unlock.start(0);
   }
   if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  }catch{return null}
  return ctx;
 }
 function env(g,t,peak,attack,decay){g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+attack);g.gain.exponentialRampToValueAtTime(0.0001,t+attack+decay)}
 function tone(type,f0,f1,t,peak,attack,decay){
  const o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.setValueAtTime(f0,t);
  if(f1)o.frequency.exponentialRampToValueAtTime(f1,t+attack+decay);
  env(g,t,peak,attack,decay);o.connect(g);g.connect(out);o.start(t);o.stop(t+attack+decay+0.05);
 }
 function burst(t,freq,q,peak,decay,type='bandpass'){
  const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();
  s.buffer=noise;f.type=type;f.frequency.value=freq;f.Q.value=q;env(g,t,peak,0.002,decay);
  s.connect(f);f.connect(g);g.connect(out);s.start(t,Math.random()*0.8,decay+0.05);
 }
 const ready=()=>on&&ctx!==null&&ctx.state==='running';
 return {
  ensure,
  get on(){return on},
  set(value){on=value;try{window.localStorage?.setItem(SOUND_KEY,String(value))}catch{/* private mode: this session only */}if(value)ensure();else if(ctx)ctx.suspend().catch(()=>{})},
  /** slow: 0 flying past, 1 crawling. Each peg gets a woody clack. */
  tick(slow){
   if(!ready())return;const now=ctx.currentTime;if(now-lastTick<0.018)return;lastTick=now;
   const t=now+0.001,j=Math.random()*0.12-0.06;
   burst(t,(2900-1300*slow)*(1+j),3.5,0.18+0.5*slow,0.025+0.05*slow);
   tone('triangle',(1150-450*slow)*(1+j),240,t,0.06+0.22*slow,0.002,0.04+0.06*slow);
  },
  whoosh(){
   if(!ensure()||!ctx||!out||!noise)return;const t=ctx.currentTime;
   const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();
   s.buffer=noise;s.loop=true;f.type='bandpass';f.Q.value=1.2;
   f.frequency.setValueAtTime(300,t);f.frequency.exponentialRampToValueAtTime(2600,t+0.35);f.frequency.exponentialRampToValueAtTime(500,t+1.4);
   g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.5,t+0.25);g.gain.exponentialRampToValueAtTime(0.0001,t+1.5);
   s.connect(f);f.connect(g);g.connect(out);s.start(t);s.stop(t+1.6);
  },
  windup(){if(!ensure()||!ctx)return;const t=ctx.currentTime;tone('sine',160,90,t,0.25,0.04,0.4);burst(t,600,2,0.12,0.35,'lowpass')},
  heartbeat(strength){if(!ready())return;const t=ctx.currentTime+0.01;tone('sine',72,38,t,0.55*strength,0.01,0.2);tone('sine',66,36,t+0.17,0.38*strength,0.01,0.22)},
  snap(){if(!ready())return;const t=ctx.currentTime+0.005;burst(t,1800,2,0.5,0.05);tone('triangle',240,110,t,0.45,0.004,0.16)},
  /** tier 0..5: more notes, a bigger chord and a shower of chimes for the top prizes. */
  win(tier){
   if(!ready())return;const t=ctx.currentTime+0.02;const notes=fanfareNotes(tier);const n=notes.length;const step=0.085;
   for(let i=0;i<n;i+=1){tone('triangle',notes[i],0,t+i*step,0.28,0.01,0.35);tone('sine',notes[i]*2,0,t+i*step,0.06,0.01,0.25)}
   const tc=t+n*step+0.02;
   for(const f of tier>=3?[523.25,659.25,783.99,1046.5]:[523.25,659.25,783.99]){tone('triangle',f,0,tc,0.2,0.02,1.4);tone('sine',f/2,0,tc,0.12,0.02,1.2)}
   if(tier>=4)for(let k=0;k<22+tier*6;k+=1)tone('sine',2200+Math.random()*2600,0,tc+0.05+k*0.045,0.05,0.005,0.18);
  },
 };
}
const SILENT={ensure(){return null},get on(){return false},set(){},tick(){},whoosh(){},windup(){},heartbeat(){},snap(){},win(){}};
const sound=()=>soundSingleton??(soundSingleton=createSound());

// ================= drawing =================
function mix(a,b,t){
 const pa=parseInt(a.slice(1),16),pb=parseInt(b.slice(1),16);
 const ch=shift=>Math.round(((pa>>shift)&255)*(1-t)+((pb>>shift)&255)*t);
 return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
function sparkles(ctx,slice,rimIn,SLICE_DEG){
 for(const [r0,a0] of [[0.5,0.3],[0.78,0.62],[0.62,0.82],[0.35,0.55],[0.86,0.36]]){
  const a=rad(slice*SLICE_DEG+SLICE_DEG*(4+a0*22)/30-90);const r=rimIn*(0.3+r0*0.6);
  const x=Math.cos(a)*r,y=Math.sin(a)*r,s=rimIn*0.018;
  ctx.fillStyle='rgba(255,255,255,.85)';ctx.beginPath();ctx.moveTo(x,y-s*2);
  ctx.quadraticCurveTo(x,y,x+s*2,y);ctx.quadraticCurveTo(x,y,x,y+s*2);ctx.quadraticCurveTo(x,y,x-s*2,y);ctx.quadraticCurveTo(x,y,x,y-s*2);ctx.fill();
 }
}
/** Labels across the slice ('across'): which slices sit on the lower half at rotation R, so their text turns over to stay upright. */
function lowerHalf(slices,SLICE_DEG,R){return slices.map((c,s)=>{const a=mod(s*SLICE_DEG+SLICE_DEG/2+R,360);return a>=90&&a<270})}
/** One label across its slice, upright: the number, then its unit ("+17 XP") in the same ink, the unit at 2/3 size. */
function acrossLabel(ctx,Rw,c,s,SLICE_DEG,lower,topTier){
 const half=rad(SLICE_DEG/2),r=Rw*0.69;
 ctx.save();ctx.rotate(rad(s*SLICE_DEG+SLICE_DEG/2+(lower?180:0)));
 const main=String(c.label),unit=c.sub?String(c.sub):'';
 let fs=Rw*0.118;
 const widths=f=>{ctx.font=`900 ${f}px ${FONT}`;const a=ctx.measureText(main).width;let b=0;if(unit){ctx.font=`800 ${f*0.68}px ${FONT}`;b=ctx.measureText(unit).width+f*0.16}return {a,b,w:a+b}};
 let m=widths(fs);const maxW=2*(r-fs*0.5)*Math.sin(half)*0.86;
 if(m.w>maxW){fs*=maxW/m.w;m=widths(fs)}
 const y=(lower?r:-r)+fs*0.36,x0=-m.w/2;
 ctx.textAlign='left';ctx.textBaseline='alphabetic';
 ctx.shadowColor=c.tier===topTier?'rgba(255,255,255,.55)':'rgba(0,0,0,.4)';ctx.shadowBlur=Rw*0.01;ctx.shadowOffsetY=Rw*0.004;
 ctx.fillStyle=c.ink;ctx.font=`900 ${fs}px ${FONT}`;ctx.fillText(main,x0,y);
 if(unit){ctx.font=`800 ${fs*0.68}px ${FONT}`;ctx.fillText(unit,x0+m.a+fs*0.16,y)}
 ctx.restore();
}
/**
 * Labels for 'level' (the landing page), per slice at rotation R, so every label sits within 45 degrees of level on screen:
 * 0 top quarter (across, upright), 1 bottom quarter (across, turned over), 2 right quarter (along the radius, hub to rim),
 * 3 left quarter (along the radius, rim to hub). Redrawn like 'across': when a slice changes quarter and the wheel is slow.
 */
function levelModes(slices,SLICE_DEG,R){return slices.map((c,s)=>{const a=mod(s*SLICE_DEG+SLICE_DEG/2+R+45,360);return a<90?0:a<180?2:a<270?1:3})}
function inkText(ctx,t,x,y){ctx.strokeText(t,x,y);ctx.fillText(t,x,y)}
/** One label per slice, large and level: across the slice as the number over its unit, or along the radius as "+17 XP". */
function levelLabel(ctx,Rw,c,s,SLICE_DEG,mode,topTier){
 const half=rad(SLICE_DEG/2);
 const main=String(c.label),unit=c.sub?String(c.sub):'';
 const light=/^#f/i.test(c.ink);
 ctx.save();
 // a thin outline and a halo in the opposite tone keep the ink readable on every slice colour
 ctx.shadowColor=c.tier===topTier?'rgba(255,255,255,.6)':light?'rgba(0,0,30,.55)':'rgba(255,255,255,.45)';
 ctx.shadowBlur=Rw*0.012;ctx.shadowOffsetY=light?Rw*0.004:0;
 ctx.lineJoin='round';ctx.strokeStyle=light?'rgba(6,8,48,.45)':'rgba(255,255,255,.35)';ctx.fillStyle=c.ink;
 if(mode===0||mode===1){
  // across: the number, its unit under it at half size; the block centred at 0.66 of the radius
  ctx.rotate(rad(s*SLICE_DEG+SLICE_DEG/2+(mode===1?180:0)));
  let fs=Rw*0.16;
  const fit=()=>{ctx.font=`900 ${fs}px ${FONT}`;const a=ctx.measureText(main).width;const bh=fs*0.74+(unit?fs*0.52:0);const rIn=Rw*0.66-bh/2;return {a,bh,ok:a<=2*rIn*Math.sin(half)*0.9}};
  let m=fit();while(!m.ok&&fs>Rw*0.05){fs*=0.96;m=fit()}
  ctx.lineWidth=Math.max(1,fs*0.08);
  const top=(mode===1?Rw*0.66:-Rw*0.66)-m.bh/2;
  ctx.textAlign='center';ctx.textBaseline='alphabetic';
  ctx.font=`900 ${fs}px ${FONT}`;inkText(ctx,main,0,top+fs*0.74);
  if(unit){ctx.font=`800 ${fs*0.5}px ${FONT}`;inkText(ctx,unit,0,top+m.bh)}
 }else{
  // along the radius: one line, the outer end near the rim, the text level on screen
  ctx.rotate(rad(s*SLICE_DEG+SLICE_DEG/2-90+(mode===3?180:0)));
  let fs=Rw*0.15;
  const fit=()=>{ctx.font=`900 ${fs}px ${FONT}`;const a=ctx.measureText(main).width;let b=0;if(unit){ctx.font=`800 ${fs*0.62}px ${FONT}`;b=ctx.measureText(unit).width+fs*0.14}const w=a+b,rIn=Rw*0.86-w;return {a,w,ok:rIn>=Rw*0.22&&fs*0.8<=2*rIn*Math.sin(half)*0.92}};
  let m=fit();while(!m.ok&&fs>Rw*0.05){fs*=0.96;m=fit()}
  ctx.lineWidth=Math.max(1,fs*0.08);
  const rc=Rw*0.86-m.w/2,x0=(mode===3?-rc:rc)-m.w/2,y=fs*0.36;
  ctx.textAlign='left';ctx.textBaseline='alphabetic';
  ctx.font=`900 ${fs}px ${FONT}`;inkText(ctx,main,x0,y);
  if(unit){ctx.font=`800 ${fs*0.62}px ${FONT}`;inkText(ctx,unit,x0+m.a+fs*0.14,y)}
 }
 ctx.restore();
}
function drawWheel(ctx,Rw,slices,SLICE_DEG,topTier,flipLabels,lower,level){
 const n=slices.length,rimIn=0.915*Rw;
 ctx.save();ctx.translate(Rw,Rw);
 // gold rim
 const g=ctx.createLinearGradient(-Rw,-Rw,Rw,Rw);
 g.addColorStop(0,'#fff2b8');g.addColorStop(0.18,'#e0a92e');g.addColorStop(0.42,'#7a4a0c');g.addColorStop(0.58,'#f7d774');g.addColorStop(0.75,'#a8730f');g.addColorStop(1,'#ffe9a0');
 ctx.beginPath();ctx.arc(0,0,Rw,0,Math.PI*2);ctx.fillStyle=g;ctx.fill();
 ctx.beginPath();ctx.arc(0,0,Rw*0.985,0,Math.PI*2);ctx.strokeStyle='rgba(255,255,255,.35)';ctx.lineWidth=Rw*0.006;ctx.stroke();
 ctx.beginPath();ctx.arc(0,0,rimIn+Rw*0.012,0,Math.PI*2);ctx.fillStyle='#3a2405';ctx.fill();
 // slices
 for(let i=0;i<n;i+=1){
  const c=slices[i];const a0=rad(i*SLICE_DEG-90),a1=rad((i+1)*SLICE_DEG-90);
  ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,rimIn,a0,a1);ctx.closePath();
  const sg=ctx.createRadialGradient(0,0,Rw*0.12,0,0,rimIn);
  sg.addColorStop(0,c.deep);sg.addColorStop(0.62,c.color);sg.addColorStop(1,mix(c.color,'#ffffff',0.22));
  ctx.fillStyle=sg;ctx.fill();
  ctx.save();ctx.clip();
  const mid=rad(i*SLICE_DEG+SLICE_DEG/2-90);
  const lg=ctx.createLinearGradient(Math.cos(a0)*rimIn*0.5,Math.sin(a0)*rimIn*0.5,Math.cos(mid)*rimIn*0.5,Math.sin(mid)*rimIn*0.5);
  lg.addColorStop(0,'rgba(0,0,0,.28)');lg.addColorStop(0.35,'rgba(0,0,0,0)');
  ctx.fillStyle=lg;ctx.fillRect(-Rw,-Rw,Rw*2,Rw*2);
  if(c.tier===topTier)sparkles(ctx,i,rimIn,SLICE_DEG);
  ctx.restore();
 }
 // lines
 for(let k=0;k<n;k+=1){
  const a=rad(k*SLICE_DEG-90);
  ctx.beginPath();ctx.moveTo(Math.cos(a)*Rw*0.14,Math.sin(a)*Rw*0.14);ctx.lineTo(Math.cos(a)*rimIn,Math.sin(a)*rimIn);
  ctx.strokeStyle='rgba(40,20,0,.55)';ctx.lineWidth=Rw*0.016;ctx.stroke();ctx.strokeStyle='#f6d77a';ctx.lineWidth=Rw*0.007;ctx.stroke();
 }
 // labels
 if(lower)for(let s=0;s<n;s+=1)(level?levelLabel:acrossLabel)(ctx,Rw,slices[s],s,SLICE_DEG,lower[s],topTier);
 else for(let s=0;s<n;s+=1){
  const c=slices[s];
  // flipLabels: the text reads hub-to-rim, upright on the wheel's left half (where a page cut-off shows it).
  ctx.save();ctx.rotate(rad(s*SLICE_DEG+SLICE_DEG/2-90+(flipLabels?180:0)));ctx.textAlign=flipLabels?'left':'right';ctx.textBaseline='middle';
  const lx=flipLabels?-Rw*0.865:Rw*0.865;
  const text=String(c.label);let fs=Rw*0.098;
  ctx.font=`800 ${fs}px ${FONT}`;const w=ctx.measureText(text).width;const maxW=Rw*0.54;
  if(w>maxW){fs*=maxW/w;ctx.font=`800 ${fs}px ${FONT}`}
  ctx.shadowColor=c.tier===topTier?'rgba(255,255,255,.55)':'rgba(0,0,0,.45)';ctx.shadowBlur=Rw*0.012;ctx.shadowOffsetY=Rw*0.004;
  ctx.fillStyle=c.ink;ctx.fillText(text,lx,c.sub?-Rw*0.022:0);
  if(c.sub){ctx.font=`700 ${Rw*0.044}px ${FONT}`;ctx.globalAlpha=0.9;ctx.fillText(String(c.sub),lx,Rw*0.068)}
  ctx.restore();
 }
 // pegs on the rim, one per line
 for(let p=0;p<n;p+=1){
  const pa=rad(p*SLICE_DEG-90);const px=Math.cos(pa)*Rw*0.958,py=Math.sin(pa)*Rw*0.958,r=Rw*0.024;
  ctx.beginPath();ctx.arc(px+r*0.15,py+r*0.3,r*1.05,0,Math.PI*2);ctx.fillStyle='rgba(0,0,0,.45)';ctx.fill();
  const pg=ctx.createRadialGradient(px-r*0.35,py-r*0.35,r*0.1,px,py,r);
  pg.addColorStop(0,'#ffffff');pg.addColorStop(0.35,'#f2f2f2');pg.addColorStop(1,'#8b8b8b');
  ctx.beginPath();ctx.arc(px,py,r,0,Math.PI*2);ctx.fillStyle=pg;ctx.fill();
 }
 // glass sheen
 const gl=ctx.createRadialGradient(-Rw*0.35,-Rw*0.45,Rw*0.05,-Rw*0.2,-Rw*0.3,Rw*1.1);
 gl.addColorStop(0,'rgba(255,255,255,.22)');gl.addColorStop(0.45,'rgba(255,255,255,.04)');gl.addColorStop(1,'rgba(255,255,255,0)');
 ctx.beginPath();ctx.arc(0,0,rimIn,0,Math.PI*2);ctx.fillStyle=gl;ctx.fill();
 ctx.restore();
}
function wedgePath(ri,ro,half){
 const pt=(r,deg)=>`${(r*Math.sin(rad(deg))).toFixed(4)} ${(-r*Math.cos(rad(deg))).toFixed(4)}`;
 return `M${pt(ri,-half)} L${pt(ro,-half)} A${ro} ${ro} 0 0 1 ${pt(ro,half)} L${pt(ri,half)} A${ri} ${ri} 0 0 0 ${pt(ri,-half)}Z`;
}

// ================= markup =================
const SVG='http://www.w3.org/2000/svg';
function h(tag,cls,attrs){const n=document.createElement(tag);if(cls)n.className=cls;for(const [k,v] of Object.entries(attrs||{}))n.setAttribute(k,v);return n}
function s(tag,attrs,kids){const n=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs||{}))n.setAttribute(k,v);for(const kid of kids||[])n.append(kid);return n}
let uid=0;
function buildStage(slices,{hubLabel,ambient}){
 const id=`yw${++uid}`;
 const stage=h('div','wheel-stage st-ready',{'data-state':'ready'});
 if(ambient){const amb=h('div','wheel-ambient',{'aria-hidden':'true'});amb.append(h('div','wheel-rays'));stage.append(amb,h('div','wheel-vignette',{'aria-hidden':'true'}))}
 const wrap=h('div','wheel-wrap',{role:'img','aria-label':'XP wheel'});
 const bulbs=h('div','wheel-bulbs');for(let i=0;i<BULBS;i+=1)bulbs.append(h('span','wheel-bulb',{style:`--bi:${i}`}));
 const rotor=h('div','wheel-rotor');rotor.append(h('canvas','wheel-sharp'),h('canvas','wheel-blur'));
 const wedge=s('svg',{class:'wheel-wedge',viewBox:'-1 -1 2 2','aria-hidden':'true'},[s('path',{d:wedgePath(0.16,0.911,180/slices.length)})]);
 const stop=(offset,color)=>s('stop',{offset,'stop-color':color});
 const flapper=h('div','wheel-flapper',{'aria-hidden':'true'});
 flapper.append(s('svg',{viewBox:'0 0 100 200'},[
  s('defs',{},[
   s('linearGradient',{id:`${id}-blade`,x1:'0',x2:'1'},[stop('0','#8f0f22'),stop('.45','#ff4d5e'),stop('.6','#ff7a86'),stop('1','#9c1225')]),
   s('radialGradient',{id:`${id}-pivot`,cx:'.38',cy:'.35',r:'.7'},[stop('0','#fff8d6'),stop('.35','#f6cf5a'),stop('1','#7a4f0c')]),
  ]),
  s('path',{d:'M27 40 L73 40 L57 180 Q50 196 43 180 Z',fill:`url(#${id}-blade)`,stroke:'#f6cf5a','stroke-width':'4','stroke-linejoin':'round'}),
  s('path',{d:'M44 52 L50 172',stroke:'rgba(255,255,255,.45)','stroke-width':'3','stroke-linecap':'round'}),
  s('circle',{cx:'50',cy:'40',r:'25',fill:`url(#${id}-pivot)`,stroke:'#5c3a07','stroke-width':'2.5'}),
  s('circle',{cx:'50',cy:'40',r:'9',fill:'#3a2405'}),
  s('circle',{cx:'47',cy:'37',r:'3',fill:'rgba(255,255,255,.5)'}),
 ]));
 const hub=h('button','wheel-hub',{type:'button','aria-label':'Spin the wheel'});
 const hubMain=h('span','wheel-hub-main'),hubSub=h('span','wheel-hub-sub');hubMain.textContent=hubLabel;hub.append(hubMain,hubSub);
 wrap.append(h('div','wheel-halo'),bulbs,rotor,h('div','wheel-spot'),wedge,flapper,hub);
 // The slices in words, for screen readers: the drawing itself is a canvas.
 const list=h('ol','visually-hidden');for(const [i,c] of slices.entries()){const li=h('li',null,{'data-slice':String(i)});li.textContent=`${c.label}${c.sub?` ${c.sub}`:''}`;list.append(li)}
 stage.append(wrap,list);
 if(ambient)stage.append(h('div','wheel-flash',{'aria-hidden':'true'}),h('canvas','wheel-fx',{'aria-hidden':'true'}));
 return {stage,hub,hubMain,hubSub};
}

// ================= engine =================
/**
 * The wheel has landed. Sound and confetti are decoration: whatever they throw, the caller is told it stopped,
 * since that is what turns the card's controls back on.
 */
function finishWin(tier,effects){
 try{effects.win(tier)}catch{/* No fanfare, the flow goes on. */}
 try{effects.celebrate(tier)}catch{/* No confetti, the flow goes on. */}
 effects.onStopped();
}

/**
 * Builds a wheel into `container`.
 *  slices   [{label, sub?, color, deep, ink, tier}], tier 0..5 sizes the fanfare and confetti; any count from 2.
 *  restSlice / won   where it rests when it opens, and whether that slice is lit as an earlier win.
 *  sound    false: never makes a sound.  ambient  false: no rays, darkening, flash or confetti outside the wheel.
 *  flipLabels  labels read upright on the left half instead of the right.
 *  labels   'across': each label runs across its slice, number then unit in one line, and stays upright as the wheel turns.
 *           'level': larger labels kept within 45 degrees of level: across the slice at the top and bottom, along it at the sides.
 *  idle     ms between decorative spins to random slices (landing page background); 0: none.
 *  cssBulbs true: the rim bulbs chase by CSS (opacity only, keyed on the stage state) and the frame loop sleeps while nothing moves.
 *  canSpin() / onSpin(v0, windup) / onStopped(slice)   the hub and a swipe call onSpin; the caller then calls start.
 * Returns {stage, start(v0, windup), land(slice), abort(), setHub(main, sub), setEnabled(on), sound, state(), destroy()}.
 */
function createWheel(container,opts){
 const slices=opts.slices;const G=geometry(slices.length);const {SLICE_DEG,sliceAt,lineOffset,restRotation,planSpin,pointerAngle}=G;
 const topTier=Math.max(...slices.map(c=>c.tier));
 const S=opts.sound===false?SILENT:sound();
 const ambient=opts.ambient!==false;
 const callbacks={canSpin:opts.canSpin||(()=>false),onSpin:opts.onSpin||(()=>{}),onStopped:opts.onStopped||(()=>{})};
 const perf=window.performance;const raf=window.requestAnimationFrame.bind(window),caf=window.cancelAnimationFrame.bind(window);
 const built=buildStage(slices,{hubLabel:opts.hubLabel??'SPIN',ambient});
 const stage=built.stage;container.append(stage);if(opts.cssBulbs)stage.classList.add('css-bulbs');
 if(opts.idle>0){built.hub.tabIndex=-1;built.hub.setAttribute('aria-hidden','true')}
 stage.style.setProperty('--slice-deg',`${SLICE_DEG}deg`);
 const q=sel=>stage.querySelector(sel);
 const wrap=q('.wheel-wrap'),rotor=q('.wheel-rotor'),sharp=q('.wheel-sharp'),blurred=q('.wheel-blur'),spot=q('.wheel-spot'),wedge=q('.wheel-wedge');
 const flapper=q('.wheel-flapper'),hub=built.hub,flash=q('.wheel-flash'),fx=q('.wheel-fx'),layer=q('.wheel-ambient');
 const fctx=fx?.getContext?.('2d')??null;
 const bulbs=Array.from(stage.querySelectorAll('.wheel-bulb'));

 let state='ready';
 let R=opts.restSlice==null?restRotation(Math.floor(Math.random()*slices.length)):restRotation(opts.restSlice);
 let prevR=R,plan=null,snapTo=null,pending=null,v0=DEFAULT_V0,t0=0,windFrom=0,launchFrom=0,speed=0,nextBeat=0,wonAt=0,tense=false,frameId=0,geomRw=0,lastBlur=-1;
 let enabled=true,destroyed=false;

 const setState=next=>{stage.classList.remove(`st-${state}`);state=next;stage.classList.add(`st-${next}`);stage.dataset.state=next;syncHub()};
 const setTense=value=>{tense=value;stage.classList.toggle('tense',value)};
 const paintWin=slice=>{const c=slices[slice];stage.style.setProperty('--win',c.color);stage.style.setProperty('--winink',c.ink)};
 function syncHub(){hub.disabled=!(enabled&&state==='ready'&&callbacks.canSpin())}

 function layout(){
  const w=stage.clientWidth,hh=stage.clientHeight;if(!w||!hh)return;
  const fit=wheelFit(w,hh);const SZ=fit.size;const Rw=Math.floor(SZ/2/1.11);const box=stage.getBoundingClientRect();
  // The rays, darkening and flash are measured from their own layer: the window, or a card that holds them.
  const ref=layer?layer.getBoundingClientRect():{left:0,top:0};
  stage.style.setProperty('--wheel-x',`${box.left-ref.left+fit.left+SZ/2}px`);stage.style.setProperty('--wheel-y',`${box.top-ref.top+fit.top+SZ/2}px`);
  stage.style.setProperty('--wheel-size',`${SZ}px`);stage.style.setProperty('--wheel-zoom',String(WHEEL_ZOOM));
  wrap.style.width=wrap.style.height=`${SZ}px`;wrap.style.left=`${fit.left}px`;wrap.style.top=`${fit.top}px`;
  sizeFx();
  if(Rw===geomRw)return;geomRw=Rw;
  const c=SZ/2;
  for(const el of [rotor,spot,wedge]){el.style.width=el.style.height=`${Rw*2}px`;el.style.left=el.style.top=`${c-Rw}px`}
  // Flapper: pivot above the rim, tip reaching past the peg ring.
  const unit=(0.185*Rw)/150;const fw=100*unit,fh=200*unit;
  flapper.style.width=`${fw}px`;flapper.style.height=`${fh}px`;flapper.style.left=`${c-fw/2}px`;flapper.style.top=`${c-1.095*Rw-40*unit}px`;
  const hs=Rw*0.34;hub.style.width=hub.style.height=`${hs}px`;hub.style.left=hub.style.top=`${c-hs/2}px`;hub.style.setProperty('--hubfs',`${Math.round(Rw*0.085)}px`);
  const bs=Math.max(8,Rw*0.04),br=Rw*1.055;
  bulbs.forEach((bulb,i)=>{const a=rad((i+0.5)*(360/BULBS));bulb.style.width=bulb.style.height=`${bs}px`;bulb.style.left=`${c+Math.sin(a)*br-bs/2}px`;bulb.style.top=`${c-Math.cos(a)*br-bs/2}px`});
  paint();
 }
 // Labels across the slices are drawn for the wheel's angle: when a slice crosses to the other half, they are drawn again.
 const level=opts.labels==='level',across=level||opts.labels==='across';let drawnKey='';
 const modes=()=>level?levelModes(slices,SLICE_DEG,R):lowerHalf(slices,SLICE_DEG,R);
 const lowerKey=()=>across?modes().map(Number).join(''):'';
 function paintSharp(){
  const Rw=geomRw;const c1=sharp.getContext?.('2d');if(!Rw||!c1)return null;
  const dpr=Math.min(window.devicePixelRatio||1,2);c1.setTransform(1,0,0,1,0,0);c1.clearRect(0,0,sharp.width,sharp.height);c1.setTransform(dpr,0,0,dpr,0,0);
  drawnKey=lowerKey();drawWheel(c1,Rw,slices,SLICE_DEG,topTier,!!opts.flipLabels,across?modes():null,level);
  return c1;
 }
 function paint(){
  const Rw=geomRw;if(!Rw)return;
  const dpr=Math.min(window.devicePixelRatio||1,2);const px=Math.round(Rw*2*dpr);
  sharp.width=sharp.height=px;blurred.width=blurred.height=px;
  const c2=blurred.getContext?.('2d');if(!c2||!paintSharp())return;
  // Rotational motion blur, baked once: rotated copies averaged.
  const n=18,span=16;c2.clearRect(0,0,px,px);
  for(let j=0;j<n;j+=1){c2.save();c2.globalAlpha=1/(j+1);c2.translate(px/2,px/2);c2.rotate(rad((j/(n-1)-0.5)*span));c2.drawImage(sharp,-px/2,-px/2);c2.restore()}
 }

 // ---- flapper: a sprung blade the pegs push aside ----
 const FL={MAX:26,C:3.4,S:0.45,K:1100,D:15,a:0,v:0};
 const contactFor=rot=>{const phi=lineOffset(rot);return phi>=-FL.C&&phi<=FL.S?(FL.MAX*(phi+FL.C))/(FL.C+FL.S):0};
 function stepFlapper(pR,nR,dt,spd){
  const crossed=Math.floor((nR-FL.S)/SLICE_DEG)-Math.floor((pR-FL.S)/SLICE_DEG);const contact=contactFor(nR);
  if(crossed!==0){
   const slow=1-Math.min(1,Math.abs(spd)/520);S.tick(slow*slow);
   if(slow>0.85&&opts.sound!==false&&window.navigator?.vibrate){try{window.navigator.vibrate(6)}catch{/* not everywhere */}}
   if(contact===0){FL.a=Math.max(FL.a,FL.MAX*(0.72+0.28*Math.random()));FL.v=Math.max(FL.v,0)}
  }
  const steps=4,hstep=dt/steps;
  for(let i=0;i<steps;i+=1){const acc=-FL.K*FL.a-FL.D*FL.v;FL.v+=acc*hstep;FL.a+=FL.v*hstep}
  if(FL.a<contact){FL.a=contact;FL.v=0}
  if(FL.a<-FL.MAX*0.5){FL.a=-FL.MAX*0.5;FL.v=0}
  flapper.style.transform=`rotate(${(-FL.a).toFixed(2)}deg)`;
 }

 // ---- bulbs ----
 let bulbPhase=0;const lastLit=[];
 function stepBulbs(dt,now){
  if(opts.cssBulbs)return;
  const moving=state==='spin'||state==='free'||state==='windup'||state==='drag'||state==='coast';
  bulbPhase+=moving?dt*Math.min(28,3+Math.abs(speed)/28):dt*5;
  bulbs.forEach((bulb,i)=>{
   const k=(i+Math.floor(bulbPhase))%BULBS;let lit;
   if(state==='ready')lit=k%4===0||k%4===1;
   else if(state==='hold')lit=false;
   else if(state==='snap')lit=true;
   else if(state==='won'){const e=(now-wonAt)/1000;lit=e<2.2?(Math.floor(e*9)+i)%2===0:k%3===0}
   else lit=tense?k%6===0:k%3===0;
   if(lastLit[i]!==lit){bulb.classList.toggle('on',lit);lastLit[i]=lit}
  });
 }

 // ---- confetti and fanfare, sized to the prize ----
 let parts=[],fxW=0,fxH=0,fxDirty=false,coinTimer=0;
 function sizeFx(){
  if(!fx)return;const dpr=Math.min(window.devicePixelRatio||1,2);
  const r=fx.getBoundingClientRect(),W=Math.round(r.width)||window.innerWidth,H=Math.round(r.height)||window.innerHeight;
  if(fxW===W&&fxH===H)return;
  fxW=W;fxH=H;fx.width=fxW*dpr;fx.height=fxH*dpr;fctx?.setTransform(dpr,0,0,dpr,0,0);
 }
 const piece=(x,y,vx,vy,c,coin)=>({x,y,vx,vy,c,coin,rot:Math.random()*6.28,vr:(Math.random()-0.5)*14,flip:Math.random()*6.28,vf:6+Math.random()*10,
  w:coin?14+Math.random()*6:7+Math.random()*7,h:coin?0:10+Math.random()*8,life:0,max:3.2+Math.random()*1.8});
 function celebrate(tier,color){
  if(!fctx)return;
  const r=flapper.getBoundingClientRect(),o=fx.getBoundingClientRect();const x=r.left-o.left+r.width/2,y=r.top-o.top+r.height*0.85;
  const count=[90,120,160,230,320,460][Math.max(0,Math.min(5,tier))];
  const cols=[color,'#ffffff','#f6cf5a',mix(color,'#ffffff',0.4)];
  for(let i=0;i<count;i+=1){const a=-Math.PI/2+(Math.random()-0.5)*Math.PI*1.5;const sp=380+Math.random()*(520+tier*90);parts.push(piece(x,y,Math.cos(a)*sp,Math.sin(a)*sp,cols[i%cols.length],tier>=5&&i%3===0))}
  if(tier>=3){
   const side=Math.round(count*0.35);
   for(let j=0;j<side;j+=1){const left=j%2===0;const ang=left?-Math.PI/3-Math.random()*0.4:(-Math.PI*2)/3+Math.random()*0.4;const s2=700+Math.random()*600;
    parts.push(piece(left?0:fxW,fxH*0.9,Math.cos(ang)*s2,Math.sin(ang)*s2,cols[j%cols.length],tier>=5&&j%2===0))}
   if(flash){flash.classList.remove('go');void flash.offsetWidth;flash.classList.add('go')}
  }
  if(tier>=5)coinTimer=window.setTimeout(()=>{for(let k=0;k<140;k+=1)parts.push(piece(Math.random()*fxW,-20-Math.random()*200,(Math.random()-0.5)*80,60+Math.random()*120,'#f6cf5a',true))},500);
 }
 function stepFx(dt){
  if(!fctx)return;
  if(!parts.length){if(fxDirty){fctx.clearRect(0,0,fxW,fxH);fxDirty=false}return}
  fxDirty=true;fctx.clearRect(0,0,fxW,fxH);
  parts=parts.filter(p=>{
   p.life+=dt;p.vx*=Math.pow(0.18,dt);p.vy=p.vy*Math.pow(0.35,dt)+900*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.rot+=p.vr*dt;p.flip+=p.vf*dt;
   if(p.life>p.max||p.y>fxH+40)return false;
   fctx.save();fctx.globalAlpha=Math.min(1,(p.max-p.life)/0.6);fctx.translate(p.x,p.y);fctx.rotate(p.rot);fctx.scale(1,Math.cos(p.flip));
   if(p.coin){fctx.beginPath();fctx.arc(0,0,p.w/2,0,6.283);fctx.fillStyle='#e8b33a';fctx.fill();fctx.beginPath();fctx.arc(0,0,p.w/2-3,0,6.283);fctx.fillStyle='#ffe28f';fctx.fill()}
   else{fctx.fillStyle=p.c;fctx.fillRect(-p.w/2,-p.h/2,p.w,p.h)}
   fctx.restore();return true;
  });
 }

 // ---- states ----
 function launch(now){t0=now;S.whoosh();if(pending!==null)beginPlan(pending,now);else setState('free')}
 function beginPlan(slice,now){pending=null;plan=planSpin({R0:R,slice,...landingFor(Math.random),v0,targetDuration:TARGET_S+(v0-DEFAULT_V0)/800});t0=now;setState('spin')}
 function enterWon(){
  R=snapTo.Rrest;const slice=sliceAt(R);snapTo=null;plan=null;paintWin(slice);setState('won');wonAt=perf.now();
  const c=slices[slice];
  finishWin(c.tier,{win:tier=>S.win(tier),celebrate:tier=>{if(ambient)celebrate(tier,c.color)},onStopped:()=>callbacks.onStopped(slice)});
 }

 let last=perf.now();
 function frame(now){
  if(destroyed)return;
  const dt=Math.min(0.05,Math.max(0.0001,(now-last)/1000));last=now;prevR=R;
  if(state==='windup'){const p=Math.min(1,(now-t0)/WINDUP_MS);R=windFrom+(launchFrom-windFrom)*(0.5-0.5*Math.cos(Math.PI*p));if(p>=1){R=launchFrom;launch(now)}}
  else if(state==='free'){R+=v0*dt}
  else if(state==='spin'&&plan){
   const t=(now-t0)/1000;
   if(t>=plan.duration){R=plan.Rstop;t0=now;setState('hold')}
   else{R=rotationAt(plan,t);if(plan.duration-t<TENSE_S&&!tense){setTense(true);nextBeat=now}}
  }
  else if(state==='hold'&&plan){if(now-t0>=HOLD_MS){snapTo={Rstop:plan.Rstop,Rrest:plan.Rrest,won:true};t0=now;setState('snap');S.snap();setTense(false)}}
  else if(state==='coast'){
   speed*=Math.exp(-2.4*dt);R+=speed*dt;
   if(Math.abs(speed)<40){const centre=sliceAt(R)*SLICE_DEG+SLICE_DEG/2;snapTo={Rstop:R,Rrest:R+(pointerAngle(R)-centre),won:false};t0=now;setState('snap')}
  }
  else if(state==='snap'&&snapTo){
   const p=Math.min(1,(now-t0)/SNAP_MS);R=snapAt(snapTo,p);
   if(p>=1){if(snapTo.won)enterWon();else{R=snapTo.Rrest;snapTo=null;setState('ready')}}
  }
  if(tense&&now>=nextBeat){S.heartbeat(state==='hold'?1:0.75);nextBeat=now+(state==='hold'?820:900)}
  if(state==='spin'&&plan)speed=(plan.theta*easeVelocity((now-t0)/1000/plan.duration))/plan.duration;
  else if(state==='free')speed=v0;
  else if(state!=='coast')speed=(R-prevR)/dt;
  stepFlapper(prevR,R,dt,speed);
  if(across&&Math.abs(speed)<240&&lowerKey()!==drawnKey)paintSharp();
  rotor.style.transform=`rotate(${mod(R,360).toFixed(3)}deg)`;
  const blur=Math.max(0,Math.min(1,(Math.abs(speed)-160)/520));
  if(blur!==lastBlur){blurred.style.opacity=blur.toFixed(3);lastBlur=blur}
  stepBulbs(dt,now);stepFx(dt);
  if(opts.idle>0&&state==='won'&&now-wonAt>2500)setState('ready');
  if(opts.idle>0&&idleOn&&state==='ready'&&now-idleAt>opts.idle){idleAt=now;handle.start(DEFAULT_V0*(0.85+Math.random()*0.3),true);handle.land(Math.floor(Math.random()*slices.length))}
  if(opts.cssBulbs&&state==='ready'&&!drag&&!parts.length&&!fxDirty&&Math.abs(FL.a)<0.05&&Math.abs(FL.v)<0.05){sleep();return}
  frameId=raf(frame);
 }
 let idleAt=perf.now()-(opts.idle||0)+1200;
 // ---- sleep while nothing moves (cssBulbs): no frame work at rest; the next idle spin wakes it by timer ----
 let idleOn=true,idleTimer=0;
 function sleep(){frameId=0;window.clearTimeout(idleTimer);idleTimer=0;
  if(opts.idle>0&&idleOn)idleTimer=window.setTimeout(()=>{idleTimer=0;wake()},Math.max(0,idleAt+opts.idle-perf.now()+20))}
 function wake(){if(destroyed||frameId)return;window.clearTimeout(idleTimer);idleTimer=0;last=perf.now();frameId=raf(frame)}

 // ---- swipe to spin ----
 let drag=null;
 const angleAt=e=>{const r=wrap.getBoundingClientRect();return (Math.atan2(e.clientY-(r.top+r.height/2),e.clientX-(r.left+r.width/2))*180)/Math.PI};
 const onDown=e=>{
  if(state!=='ready'||!enabled||!callbacks.canSpin()||e.target?.closest?.('.wheel-hub'))return;
  S.ensure();drag={id:e.pointerId,a:angleAt(e),trail:[{t:perf.now(),R}]};
  try{wrap.setPointerCapture(e.pointerId)}catch{/* synthetic pointer */}
  wrap.classList.add('grabbing');setState('drag');wake();
 };
 const onMove=e=>{
  if(!drag||e.pointerId!==drag.id)return;const a=angleAt(e);let d=a-drag.a;if(d>180)d-=360;if(d<-180)d+=360;drag.a=a;R+=d;
  const now=perf.now();drag.trail.push({t:now,R});while(drag.trail.length>2&&now-drag.trail[0].t>110)drag.trail.shift();
 };
 const onUp=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const trail=drag.trail,now=perf.now(),first=trail[0],lastPoint=trail[trail.length-1];
  let v=now-first.t>8?(lastPoint.R-first.R)/((now-first.t)/1000):0;if(now-lastPoint.t>90)v=0;
  drag=null;wrap.classList.remove('grabbing');
  if(state==='drag')setState('ready');
  if(v>260&&enabled&&callbacks.canSpin())callbacks.onSpin(Math.max(DEFAULT_V0*0.8,v*1.1),false);
 };
 wrap.addEventListener('pointerdown',onDown);wrap.addEventListener('pointermove',onMove);wrap.addEventListener('pointerup',onUp);wrap.addEventListener('pointercancel',onUp);
 hub.addEventListener('click',()=>{if(state==='ready'&&enabled&&callbacks.canSpin())callbacks.onSpin(DEFAULT_V0,true)});

 const observer=typeof window.ResizeObserver==='function'?new window.ResizeObserver(()=>layout()):null;
 observer?.observe(stage);
 const onResize=()=>layout();window.addEventListener('resize',onResize);
 document.fonts?.ready?.then(()=>{if(!destroyed){geomRw=0;layout()}}).catch?.(()=>{});

 if(opts.won&&opts.restSlice!=null){setState('won');paintWin(opts.restSlice);wonAt=perf.now()-10000}else setState('ready');
 layout();
 frameId=raf(frame);

 const handle={
  stage,
  /** Starts moving at once, before the server answers; `land` then steers it to the slice. */
  start(speedAtLaunch,windup){
   if(state!=='ready'&&state!=='drag')return false;
   S.ensure();stage.classList.remove('st-won');
   v0=Math.max(700,Math.min(1500,speedAtLaunch));pending=null;plan=null;
   if(windup){windFrom=R;launchFrom=R-WINDUP_DEG;t0=perf.now();setState('windup');S.windup()}else launch(perf.now());
   wake();return true;
  },
  land(slice){if(!(Number.isInteger(slice)&&slice>=0&&slice<slices.length))return;if(state==='windup')pending=slice;else if(state==='free')beginPlan(slice,perf.now())},
  /** The draw failed: coast to a stop on the nearest centre, no prize. */
  abort(){if(state!=='windup'&&state!=='free')return;pending=null;speed=state==='free'?v0:0;setState('coast')},
  setHub(main,sub){built.hubMain.textContent=main??'';built.hubSub.textContent=sub??''},
  setEnabled(on){enabled=!!on;syncHub()},
  /** Decorative idle spins on or off (off while the wheel is off screen). */
  setIdle(on){idleOn=!!on;if(!idleOn){window.clearTimeout(idleTimer);idleTimer=0}else if(!frameId)sleep()},
  sound:S,
  state:()=>state,
  rotation:()=>R,
  relayout(){layout()},
  destroy(){destroyed=true;caf(frameId);window.clearTimeout(coinTimer);window.clearTimeout(idleTimer);observer?.disconnect();window.removeEventListener('resize',onResize);
   wrap.removeEventListener('pointerdown',onDown);wrap.removeEventListener('pointermove',onMove);wrap.removeEventListener('pointerup',onUp);wrap.removeEventListener('pointercancel',onUp);stage.remove()},
 };
 return handle;
}

return {createWheel,geometry,wheelFit,landingFor,rotationAt,snapAt,ease,easeVelocity,snapEase,fanfareNotes,finishWin,mod,
 BAND,EASE_POWER,SNAP_BACK,MIN_TURNS,WHEEL_ZOOM,DEFAULT_V0,TARGET_S,BULBS,SOUND_KEY};
})(window);
