(function checkCard(window){
'use strict';
// The check card (yeet_check): one Solana token, the trending pools, or the tokens that share a name. Read only: its
// one tool call is yeet_check itself. Token names are third-party text and are only ever set as text.
const document=window.document,root=document.getElementById('root');
const C=__CHECK__(window),BUILD=__BUILD__;
const {el,fin}=C;
const KEY='yeet/check',TOOL='yeet_check';
const pending=new Map();let seq=0,host={call:false,open:false};
let view=null,mints=null,back=null,busy=null,problem=null,lastKey=null,lastHeight=-1;
const opened=new Set();
const post=msg=>window.parent.postMessage({jsonrpc:'2.0',...msg},'*');
function request(method,params,ms=20000){return new Promise((yes,no)=>{const id=++seq,timer=window.setTimeout(()=>{pending.delete(id);no(Error('timeout'))},ms);pending.set(id,{yes,no,timer});post({id,method,params})})}
const canCall=()=>host.call||typeof window.openai?.callTool==='function';
const call=args=>{const a=BUILD?{...args,card_build:BUILD}:args;return host.call?request('tools/call',{name:TOOL,arguments:a}):window.openai.callTool(TOOL,a)};
function open(e,url){
 if(typeof window.openai?.openExternal==='function'){e.preventDefault();window.openai.openExternal({href:url})}
 else if(host.open){e.preventDefault();request('ui/open-link',{url}).catch(()=>{})}
}
function take(structured,meta){
 if(!structured||typeof structured!=='object'||typeof structured.mode!=='string')return false;
 view=structured;const m=meta?.[KEY]?.mints;
 mints=Array.isArray(m)&&m.length===view.rows?.length?m.map(x=>typeof x==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x)?x:null):null;
 return true;
}
async function pick(i){
 const mint=mints?.[i];if(!mint||busy!==null||!canCall())return;
 busy=i;problem=null;render();const from={view,mints};
 try{const r=await call({query:mint});if(r?.isError||!take(r?.structuredContent,r?._meta))throw Error('no answer');back=from}
 catch{problem='That look-up didn’t go through. Try again in a moment.'}
 busy=null;render();
}
const card=(title,meta)=>{const c=el('section','yc ckc'),h=el('div','yc-h');h.append(el('span','tt',title));if(meta)h.append(el('span','meta',meta));c.append(h);return c};
const signed=v=>!fin(v)?null:`${v>0?'+':v<0?'−':''}${C.pct(Math.abs(v))}`;
function token(v){
 const c=card('Coin check',v.on_yeet?'On YEET':'Not on YEET');
 const t=el('div','ckc-t'),n=el('div','ckc-n');n.append(el('strong',null,v.symbol??'Token'),el('span',null,[v.name&&v.name!==v.symbol?v.name:null,v.address_hint].filter(Boolean).join(' · ')));
 const p=el('div','ckc-p');p.append(el('b',null,C.price(v.price_usd)??'No price'));if(fin(v.change_24h_pct))p.append(el('span',v.change_24h_pct<0?'dn':'up',`${signed(v.change_24h_pct)} in 24 h`));
 t.append(n,p);c.append(t);
 const s=el('div','ck');s.append(C.pill(v.level));const f=C.flags(v);
 s.append(f??el('p','ck-none','None of these checks raised a flag. That doesn’t make it safe.'));c.append(s);
 const steps=(Array.isArray(v.impacts)?v.impacts:[]).filter(x=>fin(x?.usd));
 const sizes=fin(v.amount_usd)&&!steps.some(x=>x.usd===v.amount_usd)?[{usd:v.amount_usd,pct:v.impact_pct},...steps]:steps;
 if(sizes.length){const g=el('div','ckc-i');g.append(el('h3',null,'Estimated price impact'));const r=el('div','ckc-g');for(const x of sizes.sort((a,b)=>a.usd-b.usd).slice(0,4)){const b=el('div',x.usd===v.amount_usd?'on':null);b.append(el('span',null,`$${x.usd.toLocaleString('en-US')}`),el('b',null,C.pct(x.pct)??'—'));r.append(b)}g.append(r);c.append(g)}
 const facts=C.facts(v,{quote:false,holders:v.symbol!=='SOL'});
 if(v.recent&&fin(v.recent.largest_usd)){const d=el('div');d.append(el('dt',null,`Largest of last ${v.recent.count} trades`),el('dd',null,`${C.usd(v.recent.largest_usd)}${v.recent.largest_kind?` ${v.recent.largest_kind}`:''}`));facts.append(d)}
 c.append(facts);
 const how=el('details','ck-how');how.append(el('summary',null,'How this is worked out'),el('p',null,C.METHOD));how.open=opened.has('how');how.ontoggle=()=>{how.open?opened.add('how'):opened.delete('how');height()};
 c.append(how,C.source(v.as_of,{url:v.page,open}));return c;
}
function list(v){
 const top=v.mode==='trending',c=card(top?'Trending on Solana':v.exact?'Which one?':'Closest matches',top?'24 hours':null);
 c.append(el('p','ckc-say',top?'Traded a lot today. That says nothing about whether they are any good.':v.exact?`Several tokens are called ${v.query??'this'}. Copies are common, so check the trader count.`:`No token is called exactly ${v.query??'this'}.`));
 const ol=el('ol','ckc-l');
 v.rows.forEach((r,i)=>{
  const li=el('li'),b=el('button');b.type='button';b.disabled=!mints?.[i]||!canCall()||busy!==null;b.onclick=()=>pick(i);
  const a=el('span','a');a.append(el('strong',null,r.symbol),el('span',null,busy===i?'Looking it up…':[r.name&&r.name!==r.symbol?r.name:null,top?null:r.address_hint].filter(Boolean).join(' · ')));
  const z=el('span','z');z.append(el('b',null,C.price(r.price_usd)??'—'),el('span',!fin(r.change_24h_pct)?null:r.change_24h_pct<0?'dn':'up',signed(r.change_24h_pct)??''));
  const m=[fin(r.liquidity_usd)?`${C.usd(r.liquidity_usd)} pool`:null,C.age(r.pool_age_days)?`${C.age(r.pool_age_days)} old`:null,fin(r.trades_24h?.traders)?C.traders(r.trades_24h.traders):null].filter(Boolean).join(' · ');
  b.append(a,z,el('span','m',m));li.append(b);ol.append(li);
 });
 c.append(ol,C.source(v.as_of,{open}));return c;
}
function say(title,text){const c=card(title);c.append(el('p','ckc-say',text));return c}
function render(){
 let c;
 if(!view)c=problem?say('Coin check',problem):el('div','yc waiting','Checking with CoinGecko…');
 else if(view.mode==='token')c=token(view);
 else if(Array.isArray(view.rows)&&view.rows.length)c=list(view);
 else if(view.mode==='not_found')c=say('No such token',`CoinGecko knows no Solana token called ${view.query??'that'}. Try its address.`);
 else c=say('No check right now','CoinGecko didn’t answer. Trading on YEET is not affected.');
 if(view&&problem){const p=el('p','ckc-say',problem);p.setAttribute('role','alert');c.append(p)}
 if(back&&busy===null){const b=el('button','ckc-b','Back to the list');b.type='button';b.onclick=()=>{({view,mints}=back);back=null;problem=null;render()};c.append(b)}
 if(view)c.append(el('p','fine ckc-f','Information, not advice. Memecoins can go to zero.'));
 root.replaceChildren(c);height();
}
function height(){window.requestAnimationFrame(()=>{const h=Math.ceil(root.getBoundingClientRect().height);if(h===lastHeight)return;lastHeight=h;if(window.parent!==window)post({method:'ui/notifications/size-changed',params:{height:h}});try{window.openai?.notifyIntrinsicHeight?.(h)}catch{/* optional */}})}
function receive(structured,meta,isError){
 const key=JSON.stringify([structured??null,!!isError]);if(key===lastKey)return;lastKey=key;
 if(isError){problem='The check isn’t available right now. Trading on YEET is not affected.';render();return}
 if(take(structured,meta)){back=null;problem=null;render()}
}
let hostTheme=null;
function theme(t){if(t==='light'||t==='dark')hostTheme=t;const v=hostTheme??(window.matchMedia?.('(prefers-color-scheme: light)')?.matches?'light':'dark');document.documentElement.dataset.theme=v;document.body.dataset.theme=v;document.documentElement.style.colorScheme=v}
window.addEventListener('message',e=>{
 if(e.source!==window.parent)return;const m=e.data;if(!m||m.jsonrpc!=='2.0')return;
 if(!m.method&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);window.clearTimeout(p.timer);m.error?p.no(m.error):p.yes(m.result);return}
 if(m.method==='ping'&&m.id!==undefined)post({id:m.id,result:{}});
 if(m.method==='ui/notifications/tool-result')receive(m.params?.structuredContent,m.params?._meta,m.params?.isError===true);
 if(m.method==='ui/notifications/host-context-changed')theme(m.params?.theme);
});
window.addEventListener('openai:set_globals',e=>{const g=e.detail?.globals;if(!g)return;theme(g.theme);if(g.toolOutput)receive(g.toolOutput,g.toolResponseMetadata??window.openai?.toolResponseMetadata,false)});
if(typeof window.ResizeObserver==='function')new window.ResizeObserver(height).observe(root);
theme(window.openai?.theme);render();
if(window.openai?.toolOutput)receive(window.openai.toolOutput,window.openai.toolResponseMetadata,false);
if(window.parent!==window)request('ui/initialize',{appInfo:{name:'YEET',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline']},protocolVersion:'2026-01-26'}).then(r=>{
 host={call:!!r?.hostCapabilities?.serverTools,open:!!r?.hostCapabilities?.openLinks};theme(r?.hostContext?.theme);post({method:'ui/notifications/initialized',params:{}});render();
}).catch(()=>{/* window.openai, when present, serves the card */});
})(window);
