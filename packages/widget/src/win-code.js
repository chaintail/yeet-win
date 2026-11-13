/* The six-slot code box (brand/kit.html, "Win code"). Turns <input data-win-code> into six slots, filled from the left;
   the rest stay empty. The input stays the form field: it lies over the slots, see-through, and keeps the keyboard,
   paste and autofill. A value already in the input (WIN) stays. No libraries. */
(function winCode(window){
'use strict';
const document=window.document;
const SLOTS=6;
const clean=v=>String(v??'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,SLOTS);
function mount(input){
 if(!input||input.dataset.winCodeReady)return null;input.dataset.winCodeReady='1';
 const box=document.createElement('span');box.className='win-code';
 const slots=[];
 for(let i=0;i<SLOTS;i+=1){const s=document.createElement('span');s.setAttribute('aria-hidden','true');s.style.setProperty('--n',String(i));box.append(s);slots.push(s)}
 input.maxLength=SLOTS;input.setAttribute('autocapitalize','characters');input.setAttribute('autocomplete','off');input.spellcheck=false;
 input.parentNode.insertBefore(box,input);box.append(input);
 const paint=()=>{
  const v=clean(input.value);if(v!==input.value)input.value=v;
  slots.forEach((s,i)=>{
   const ch=v[i]??'',was=s.textContent;
   if(was!==ch||!s.className){s.textContent=ch;s.className=ch?'f':was?'e out':'e'}
   s.classList.toggle('at',!ch&&i===v.length&&document.activeElement===input);
  });
 };
 for(const type of ['input','change','focus','blur'])input.addEventListener(type,paint);
 paint();
 return box;
}
function all(root){for(const input of (root||document).querySelectorAll('input[data-win-code]'))mount(input)}
window.YeetWinCode={mount,all,clean,slots:SLOTS};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>all());else all();
})(window);
