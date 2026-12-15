(function checkCard(window){
'use strict';
// Yeet Check (the tool yeet_check): one verdict on a Solana token, the trending pools, or the tokens that share a name.
// Read only: its one tool call is yeet_check itself, and its YEET button asks the chat for a basket, the same way the coin
// card does. Two looks, one set of facts (__LOOK__): calm puts the verdict in a panel, bold floods the top of the card.
// Every sentence about a token comes from the server. Token names are third-party text and only ever set as text.
const document=window.document,root=document.getElementById('root');
const C=__CHECK__(window),BUILD=__BUILD__,LOOK=__LOOK__;
const {el,fin}=C;
const KEY='yeet/check',TOOL='yeet_check',MINT=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const pending=new Map();let seq=0,host={call:false,open:false,message:false};
let view=null,meta=null,back=null,busy=null,problem=null,asked=null,lastKey=null,lastHeight=-1;
const opened=new Set();
const post=msg=>window.parent.postMessage({jsonrpc:'2.0',...msg},'*');
function request(method,params,ms=20000){return new Promise((yes,no)=>{const id=++seq,timer=window.setTimeout(()=>{pending.delete(id);no(Error('timeout'))},ms);pending.set(id,{yes,no,timer});post({id,method,params})})}
const canCall=()=>host.call||typeof window.openai?.callTool==='function';
const call=args=>{const a=BUILD?{...args,card_build:BUILD}:args;return host.call?request('tools/call',{name:TOOL,arguments:a}):window.openai.callTool(TOOL,a)};
const canAsk=()=>host.message||typeof window.openai?.sendFollowUpMessage==='function';
const ask=text=>{if(typeof window.openai?.sendFollowUpMessage==='function')Promise.resolve(window.openai.sendFollowUpMessage({prompt:text})).catch(()=>{});else request('ui/message',{role:'user',content:{type:'text',text}}).catch(()=>{})};
function open(e,url){
 if(typeof window.openai?.openExternal==='function'){e.preventDefault();window.openai.openExternal({href:url})}
 else if(host.open){e.preventDefault();request('ui/open-link',{url}).catch(()=>{})}
}
const mint=x=>typeof x==='string'&&MINT.test(x)?x:null;
function take(structured,m){
 if(!structured||typeof structured!=='object'||typeof structured.mode!=='string')return false;
 view=structured;meta=m?.[KEY]&&typeof m[KEY]==='object'?m[KEY]:{};asked=null;return true;
}
const mints=()=>Array.isArray(meta?.mints)&&meta.mints.length===view.rows?.length?meta.mints.map(mint):null;
async function pick(id,address){
 if(!address||busy!==null||!canCall())return;
 busy=id;problem=null;render();const from={view,meta};
 try{const r=await call({query:address});if(r?.isError||!take(r?.structuredContent,r?._meta))throw Error('no answer');back=from;opened.clear()}
 catch{problem='That look-up didn’t go through. Try again in a moment.'}
 busy=null;render();
}
const PATHS={clear:'m5 12.5 4.5 4.5L19 7.5',caution:'M12 4 2.8 20h18.4L12 4Zm0 6v4.5m0 2.6v.1',high:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-3.2 5.8 6.4 6.4m0-6.4-6.4 6.4',unknown:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-2.3 6.6a2.4 2.4 0 1 1 3.5 2.1c-.8.4-1.2.9-1.2 1.6m0 2.9v.1',x:'m6 6 12 12M18 6 6 18',ask:'M8.4 8.2a3.6 3.6 0 1 1 5.3 3.2c-1.2.7-1.7 1.3-1.7 2.4m0 4.1v.1',info:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8.1v.1',down:'m6 9 6 6 6-6'};
const NS='http://www.w3.org/2000/svg';
const svg=(box,kids,cls)=>{const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox',box);s.setAttribute('aria-hidden','true');if(cls)s.setAttribute('class',cls);s.append(kids);return s};
const icon=(name,cls)=>{const p=document.createElementNS(NS,'path');for(const [k,v] of Object.entries({d:PATHS[name],fill:'none',stroke:'currentColor','stroke-width':'2.1','stroke-linecap':'round','stroke-linejoin':'round'}))p.setAttribute(k,v);return svg('0 0 24 24',p,cls)};
const bolt=cls=>{const u=document.createElementNS(NS,'use');u.setAttribute('href','#i-bolt');return svg('0 0 20 28',u,cls)};
const card=note=>{const c=el('section',`yc yk ${LOOK}`),h=el('div','yk-h'),b=el('b');b.append(bolt(),'Yeet Check');h.append(b,el('span',null,note??'Look before you yeet.'));c.append(h);return c};
const signed=v=>!fin(v)?null:`${v>0?'+':v<0?'−':''}${C.pct(Math.abs(v))}`;
const dollars=v=>`$${v>=1000?C.short(v):v.toFixed(Number.isInteger(v)?0:2)}`;
const list=(v,max)=>(Array.isArray(v)?v:[]).slice(0,max);
/** One check, opened: the question, the answer, and everything found behind it. */
function finding(id,level,question,answer,body){
 const k=C.levelOf(level),s=el('section',`yk-r ${k}`),t=el('div','yk-b');s.dataset.row=id;
 if(question)t.append(el('small',null,question));t.append(el('strong',null,answer),...body.filter(Boolean));s.append(icon(id==='sources'?'info':k),t);return s;
}
/** $100 in, what comes back: the one number of the card. */
function exit(x){
 const back=fin(x.back_usd)?dollars(x.back_usd):'No offer',lost=fin(x.back_usd)?1-x.back_usd/x.spent_usd:1,b=el('p','yk-x'),o=el('span','out');
 b.classList.add(lost>=.3?'high':lost>=.05?'caution':'clear');b.dataset.role='exit';b.style.setProperty('--len',String(Math.max(5,back.length)));
 o.append(el('b',null,back),fin(x.back_usd)?' back':'');b.append(el('span','in',`${dollars(x.spent_usd)} ${x.kind==='sell_only'?'sold':'in'}`),' ',o);return b;
}
function holders(v){
 const o=el('ol','yk-o');for(const h of list(v.top_holders,5)){if(!fin(h?.pct))continue;const li=el('li'),i=el('i');i.style.setProperty('--w',`${Math.min(100,h.pct)}%`);li.append(el('span',null,h.label??h.address_hint??''),i,el('em',null,C.pct(h.pct)));o.append(li)}
 return o.childElementCount?o:null;
}
function others(v){
 const real=v.identity?.real,out=[];
 if(real&&mint(meta.real)){const d=el('div','yk-c');d.append(el('span',null,`The ${real.name??real.symbol} CoinGecko lists:`),el('code',null,meta.real));out.push(d)}
 const twins=list(v.copies,3);
 if(twins.length){const d=el('div','yk-c');twins.forEach((t,i)=>{const p=el('div');p.append(el('b',null,t.name??t.symbol??'Token'),` ${fin(t.traders_24h)?C.traders(t.traders_24h):''}`);if(mint(meta.copies?.[i]))p.append(el('code',null,meta.copies[i]));d.append(p)});out.push(d)}
 return out;
}
/** On to the normal YEET flow, whatever the verdict: the button asks the chat for a basket. A copy has no button; the
 *  real coin has one when YEET sells it. */
function actions(v){
 const copy=v.identity?.state==='copy',real=v.identity?.real,symbol=copy?(real?.on_yeet?real.yeet_symbol:null):v.on_yeet?v.symbol:null;
 const a=el('div','yk-a');
 if(typeof symbol!=='string'||!/^[A-Z0-9]{1,12}$/.test(symbol)){a.append(el('p',null,copy?'YEET doesn’t sell this one, and won’t.':v.identity?.stock?'YEET only sells meme coins.':'Not on YEET’s menu. Just looking is free.'));return a}
 if(asked===symbol){a.append(el('p',null,'Asked in the chat. Your basket is coming up there.'));return a}
 if(!canAsk())return null;
 const text=`YEET ${symbol}`,b=el('button','btn yeet lg wide cta'),s=el('span','bl');b.type='button';b.dataset.role='check-yeet';
 s.append(bolt('ic'),copy?`YEET the real ${symbol}`:v.level==='high'?`YEET ${symbol} anyway`:text);b.append(s);b.onclick=()=>{asked=symbol;ask(text);render()};a.append(b);return a;
}
const clock=iso=>{const t=typeof iso==='string'?new Date(iso):null;if(!t||Number.isNaN(t.getTime()))return '';try{return new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit'}).format(t)}catch{return iso.slice(11,16)}};
function sources(v){
 const line=(name,at)=>{const p=el('div','yk-src');p.append(typeof name==='string'?el('span',null,name):name,el('time',null,clock(at)));return p};
 return finding('sources','unknown',null,'Sources and times',[line(C.link('CoinGecko',v.page??'',open),v.as_of),fin(v.exit?.spent_usd)?line('Jupiter, test quotes',v.exit.as_of):null,v.power?line('Solana, the token’s record',v.checked_at):null,
  el('p',null,'A test quote buys $100 of the coin and sells it straight back, on paper. Pools and exchanges count as wallets. The limit behind each flag is YEET’s own choice.')]);
}
// The server counts the other findings at the end of its summary. That count labels the button that opens them.
const MORE=/\s*((?:One more thing|\d+ more things) to look at) below\.$/;
function checks(v,more){
 const rows=list(v.rows,8).filter(r=>typeof r?.question==='string'),n=l=>rows.filter(r=>l.includes(C.levelOf(r.level))).length,flagged=n(['high','caution']),empty=n(['unknown']);
 const d=el('details','yk-d'),s=el('summary'),t=el('span');d.dataset.role='checks';d.open=opened.has('checks');d.ontoggle=()=>{if(d.open)opened.add('checks');else opened.delete('checks');height()};
 t.append(el('strong',null,rows.some(r=>r.id==='notice')?'CoinGecko’s note and all checks':'See all checks'),' ',el('small',null,more??(flagged?`${flagged} raised a flag`:empty?`${empty} came up empty`:'None raised a flag')));s.append(t,icon('down','ch'));
 const id=el('div','yk-t'),n1=el('div'),p=el('div','p'),price=C.price(v.price_usd);n1.append(el('strong',null,v.symbol??'Token'),v.name&&v.name!==v.symbol?` ${v.name}`:'');
 if(price)p.append(price);if(price&&fin(v.change_24h_pct))p.append(' ',el('span',v.change_24h_pct<0?'dn':'up',signed(v.change_24h_pct)));
 id.append(n1,p);if(mint(meta.address))id.append(el('code',null,meta.address));d.append(s,id);
 for(const r of rows)d.append(finding(r.id,r.level,r.question,r.answer,[list(r.details,8).length?el('p',null,list(r.details,8).join(' ')):null,...(r.id==='holders'?[holders(v)]:[]),...(r.id==='real'?others(v):[])]));
 d.append(sources(v));return d;
}
function token(v){
 const c=card(),level=C.levelOf(v.level),summary=typeof v.summary==='string'?v.summary:'',more=MORE.exec(summary)?.[1]??null;
 const top=el('div',`yk-v ${level}`),st=el('div','yk-s'),who=el('div','yk-n'),h=el('h1',null,v.headline??''),x=v.exit&&fin(v.exit.spent_usd)?exit(v.exit):null,say=summary.replace(MORE,'');
 st.append(icon(LOOK==='calm'?{high:'x',unknown:'ask'}[level]??level:level),el('span',null,v.status??''));st.dataset.role='status';who.append(el('b',null,v.symbol??'Token'),' ',el('span',null,v.address_hint??''));
 if((v.headline??'').length>56)h.classList.add('long');
 // When the headline is the exit itself, the number says it: the sentence stays for a screen reader.
 if(x&&/^Put in \$[\d.,]+, get back /.test(v.headline??'')){h.className='sr';x.classList.add('lead')}
 const p=say?el('p','yk-p',say):null,mark=el('div','yk-m');mark.append(st,who);
 if(LOOK==='bold'){top.append(c.firstChild,mark,h);if(x)top.append(x);c.append(top);if(p)c.append(p)}
 else{top.append(mark,h);if(p)top.append(p);if(x)top.append(x);c.append(top)}
 c.append(checks(v,more));const a=actions(v);if(a)c.append(a);
 const f=el('p','yk-f');f.append('This is what we found, not a promise. Meme coins can go to zero. ',C.link('Data powered by CoinGecko',v.page??'',open),'.');f.dataset.role='ck-source';c.append(f);return c;
}
function picks(v){
 const trend=v.mode==='trending',c=card(trend?'24 hours':null),top=el('div','yk-v'),at=mints();
 top.append(el('h1',null,trend?'Trending on Solana':v.exact?'Which one?':'Closest matches'),el('p',null,trend?'Traded a lot today. That says nothing about whether they are any good.':v.exact?`Several tokens are called ${v.query??'this'}. Copies are common, so look at the traders.`:`No token is called exactly ${v.query??'this'}.`));c.append(top);
 const ol=el('ol','yk-l');
 v.rows.forEach((r,i)=>{
  const li=el('li'),b=el('button');b.type='button';b.disabled=!at?.[i]||!canCall()||busy!==null;b.onclick=()=>pick(i,at[i]);
  const a=el('span','a');a.append(el('strong',null,r.symbol),el('span',null,busy===i?'Looking…':[r.name&&r.name!==r.symbol?r.name:null,trend?null:r.address_hint].filter(Boolean).join(' · ')));
  const z=el('span','z');z.append(el('b',null,C.price(r.price_usd)??'—'),el('span',!fin(r.change_24h_pct)?null:r.change_24h_pct<0?'dn':'up',signed(r.change_24h_pct)??''));
  const m=[fin(r.liquidity_usd)?`${C.usd(r.liquidity_usd)} pool`:null,C.age(r.pool_age_days)?`${C.age(r.pool_age_days)} old`:null,fin(r.trades_24h?.traders)?C.traders(r.trades_24h.traders):null].filter(Boolean).join(' · ');
  b.append(a,z,el('span','m',m));li.append(b);ol.append(li);
 });
 c.append(ol,C.source(v.as_of,{open}));return c;
}
const MISS={wallet:['That’s a wallet, not a coin.','Send the token’s address, or a link to it.'],missing:['Nothing lives there.','No account on Solana has that address. A character may have gone missing on the way.'],damaged:['That address has a hole in it.','A character is missing or changed. Copy it again from the start.'],
 other_chain:['Wrong planet.','That address is on another network. Yeet Check reads Solana.'],not_on_solana:['Not on Solana.','CoinGecko knows that coin, on another network. Yeet Check reads Solana.'],not_a_token:['That’s not a token.','It’s a program or an account. Send the token’s address, or a link to it.'],
 no_data:['No market. Not even a bad one.','The address is there, but CoinGecko has no trading for it.'],no_match:['Never heard of it.','CoinGecko lists no Solana token by that name. Try its address or a link.']};
function say(title,text){const c=card(),t=el('div','yk-v');t.append(el('h1',null,title),el('p',null,text));c.append(t);return c}
function render(){
 let c;
 if(!view)if(problem)c=say('No check right now.',problem);else{c=card();const w=el('div','yk-w');w.append(el('i'),el('span',null,'Looking before you yeet…'));c.append(w)}
 else if(view.mode==='token')c=token(view);
 else if((view.mode==='trending'||view.mode==='matches')&&Array.isArray(view.rows)&&view.rows.length)c=picks(view);
 else if(view.mode==='which')c=say('Which coin?','Send its address, a link to it or its ticker.');
 else if(view.mode==='not_found')c=say(...(MISS[view.reason]??MISS.no_match));
 else c=say('No check right now.','CoinGecko didn’t answer. Trading on YEET is not affected.');
 if(view&&problem){const p=el('p','yk-f',problem);p.setAttribute('role','alert');c.append(p)}
 if(back&&busy===null){const b=el('button','btn ghost sm','Back to the list');b.type='button';b.dataset.role='back';b.style.marginTop='12px';b.onclick=()=>{({view,meta}=back);back=null;problem=null;asked=null;render()};c.append(b)}
 root.replaceChildren(c);height();
}
function height(){window.requestAnimationFrame(()=>{const h=Math.ceil(root.getBoundingClientRect().height);if(h===lastHeight)return;lastHeight=h;if(window.parent!==window)post({method:'ui/notifications/size-changed',params:{height:h}});try{window.openai?.notifyIntrinsicHeight?.(h)}catch{/* optional */}})}
function receive(structured,meta,isError){
 const key=JSON.stringify([structured??null,!!isError]);if(key===lastKey)return;lastKey=key;
 if(isError){problem='Trading on YEET is not affected. Try again in a moment.';render();return}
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
 host={call:!!r?.hostCapabilities?.serverTools,open:!!r?.hostCapabilities?.openLinks,message:true};theme(r?.hostContext?.theme);post({method:'ui/notifications/initialized',params:{}});render();
}).catch(()=>{/* window.openai, when present, serves the card */});
})(window);
