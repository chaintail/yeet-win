(function checkPanel(window){
'use strict';
// CoinGecko's check, drawn the same way on the basket card (beside a quote) and on the check card (yeet_check).
// Every number and sentence comes from the server; this file only lays them out. textContent only. It never enables,
// disables or delays a button of the trade.
const document=window.document;
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined&&text!==null)n.textContent=String(text);return n};
const fin=v=>typeof v==='number'&&Number.isFinite(v);
const LEVEL={high:'High risk',caution:'Look closer',clear:'No red flag',unknown:'No verdict'};
const levelOf=v=>Object.hasOwn(LEVEL,v)?v:'unknown';
const short=n=>n>=1e9?`${+(n/1e9).toFixed(1)}B`:n>=1e6?`${+(n/1e6).toFixed(1)}M`:n>=1e3?`${+(n/1e3).toFixed(n<1e4?1:0)}K`:String(Math.round(n));
const usd=v=>fin(v)?`$${short(v)}`:null;
const pct=v=>!fin(v)?null:v>0&&v<0.01?'<0.01%':`${+v.toFixed(v<0.1?2:v<10?1:0)}%`;
const age=d=>!fin(d)?null:d<1?`${Math.max(1,Math.round(d*24))} h`:d<60?`${Math.floor(d)} day${Math.floor(d)===1?'':'s'}`:d<730?`${Math.floor(d/30.4)} months`:`${Math.floor(d/365)} years`;
const traders=n=>`${short(n)} trader${n===1?'':'s'} in 24 h`;
const price=v=>typeof v==='string'&&/^\d+(\.\d+)?$/.test(v)?`$${v}`:null;
const clock=iso=>{const t=typeof iso==='string'?new Date(iso):null;if(!t||Number.isNaN(t.getTime()))return null;try{return new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(t)}catch{return `${iso.slice(11,16)} UTC`}};
const pill=l=>{const p=el('span',`ck-pill ${levelOf(l)}`,LEVEL[levelOf(l)]);p.dataset.role='ck-level';return p};
/** CoinGecko's page for a coin, or its front page. Nothing else is ever linked. */
const page=v=>typeof v==='string'&&/^https:\/\/www\.coingecko\.com\/en\/coins\/[a-z0-9-]{1,80}$/.test(v)?v:'https://www.coingecko.com/';
function link(text,url,open){const a=el('a','ck-link',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';if(open)a.onclick=e=>open(e,url);return a}
/** The attribution and the time of the data, on every view that shows any. */
function source(asOf,{url=null,open=null,label='Data powered by CoinGecko'}={}){
 const p=el('p','ck-src');p.dataset.role='ck-source';p.append(link(label,page(url),open));
 const t=clock(asOf);if(t)p.append(el('span',null,`Read ${t}`));return p;
}
function flags(c){
 const list=el('ul','ck-flags');
 for(const f of (Array.isArray(c.flags)?c.flags:[]).slice(0,10)){if(typeof f?.text!=='string')continue;const li=el('li',levelOf(f.level),f.text);list.append(li)}
 const m=(Array.isArray(c.missing)?c.missing:[]).filter(x=>typeof x==='string');
 if(m.length)list.append(el('li','unknown',`Not available: ${m.join(', ')}.`));
 return list.childElementCount?list:null;
}
/** The numbers as a two-column list; a number CoinGecko does not have is left as a dash, never hidden. */
function facts(c,{quote=true,holders=true}={}){
 const d=el('dl','ck-facts'),add=(k,v)=>{const r=el('div');r.append(el('dt',null,k),el('dd',null,v??'—'));d.append(r)};
 const tr=t=>t&&fin(t.buys)&&fin(t.sells)?`${short(t.buys)} buys, ${short(t.sells)} sells`:null;
 if(quote)add('CoinGecko price',price(c.price_usd));
 if(quote)add('Your quote',!fin(c.quote_gap_pct)?null:Math.abs(c.quote_gap_pct)<0.3?'about the same':`${pct(Math.abs(c.quote_gap_pct))} ${c.quote_gap_pct>0?'worse':'better'}, costs included`);
 add('Deepest pool',usd(c.liquidity_usd));
 add('Oldest pool',age(c.pool_age_days));
 add('24 h volume',usd(c.volume_24h_usd));
 add('Trades, last hour',tr(c.trades_1h));
 add('Trades, 24 h',tr(c.trades_24h));
 add('Wallets trading, 24 h',fin(c.trades_24h?.traders)?short(c.trades_24h.traders):null);
 if(holders){add('Top 10 wallets hold',pct(c.top10_pct));add('Holders',fin(c.holders)?short(c.holders):null)}
 return d;
}
const METHOD='Your quote is the real one for this size, set against CoinGecko’s price: fees and price impact are already in it. Pool and trade numbers are for its deepest pool against USDC, USDT or SOL.',TOKEN_METHOD='Pool and trade numbers are for its deepest pool against USDC, USDT or SOL. What a trade costs shows on a quote, where it is compared with CoinGecko’s price.';
/** The basket card's section. `opened`: the Set of coins the person unfolded, kept across renders. */
function quote(v,{opened=new Set(),open=null,onToggle=null}={}){
 const s=el('section','ck');s.dataset.role='check';s.setAttribute('aria-label','Coin check');
 const coins=Array.isArray(v?.coins)?v.coins.filter(c=>typeof c?.symbol==='string').slice(0,5):[];
 if(!coins.length||!v.as_of){
  s.dataset.state='missing';const h=el('div','ck-h');h.append(el('span',null,'Coin check'));s.append(h,el('p','ck-none','CoinGecko didn’t answer in time, so this quote has no check. You can still trade.'));return s;
 }
 s.dataset.state=levelOf(v.level);
 const h=el('div','ck-h');h.append(el('span',null,'Coin check'));if(coins.length>1)h.append(el('span','ck-sub',`${coins.length} coins`));s.append(h);
 for(const c of coins){
  const d=el('details',`ck-coin ${levelOf(c.level)}`);d.dataset.symbol=c.symbol;d.open=opened.has(c.symbol);
  d.ontoggle=()=>{if(d.open)opened.add(c.symbol);else opened.delete(c.symbol);onToggle?.()};
  const sum=el('summary'),top=el('div','ck-top');top.append(el('b',null,c.symbol),pill(c.level));
  const first=(Array.isArray(c.flags)?c.flags:[]).find(f=>typeof f?.text==='string'),bits=[];
  if(!first){if(fin(c.liquidity_usd))bits.push(`${usd(c.liquidity_usd)} pool`);if(fin(c.quote_gap_pct))bits.push(Math.abs(c.quote_gap_pct)<0.3?'quote at market':`quote ${pct(Math.abs(c.quote_gap_pct))} ${c.quote_gap_pct>0?'worse':'better'}`);if(fin(c.trades_24h?.traders))bits.push(traders(c.trades_24h.traders))}
  sum.append(top,el('span','ck-line',first?`${first.text}${c.flags.length>1?` +${c.flags.length-1} more`:''}`:bits.length?bits.join(' · '):'CoinGecko has no numbers for this coin right now.'));
  d.append(sum);const f=flags(c);if(f)d.append(f);d.append(facts(c,{holders:c.symbol!=='SOL'}));
  if(c.page)d.append(link(`${c.symbol} on CoinGecko`,page(c.page),open));
  s.append(d);
 }
 const how=el('details','ck-how');how.append(el('summary',null,'How this is worked out'),el('p',null,METHOD));how.open=opened.has(':how');how.ontoggle=()=>{if(how.open)opened.add(':how');else opened.delete(':how');onToggle?.()};
 s.append(how,source(v.as_of,{open}));
 return s;
}
return {quote,facts,flags,pill,source,link,usd,pct,age,price,short,traders,TOKEN_METHOD,el,fin,levelOf};
})
