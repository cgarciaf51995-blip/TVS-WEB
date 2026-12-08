/* Short, non-blocking entrance on root links and direct public portal links. */
(function(){
'use strict';
if(window!==window.top){document.documentElement.classList.add('tvs-embedded');return;}
const start=performance.now();let done=false;
function close(){const splash=document.getElementById('tvsWelcome');if(!splash||done)return;done=true;splash.classList.add('is-leaving');splash.setAttribute('aria-hidden','true');splash.inert=true;setTimeout(()=>splash.remove(),300);}
function ready(){setTimeout(close,Math.max(0,1100-(performance.now()-start)));}
function init(){
 const splash=document.getElementById('tvsWelcome');if(!splash)return;
 splash.querySelector('button')?.addEventListener('click',close);
 const frame=document.getElementById('portal-frame');
 if(frame){frame.addEventListener('load',ready,{once:true});try{if(frame.contentDocument?.readyState==='complete')ready();}catch{}}
 else ready();
 setTimeout(close,2400);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
