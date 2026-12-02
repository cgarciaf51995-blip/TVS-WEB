/* Per-year motorcycle prices. Existing base price remains the selected default. */
(function(root){
'use strict';
const YEARS=['2025','2026','2027'];
const amount=v=>{const n=Number(v);return Number.isFinite(n)&&n>0&&n<=9999999.99?Math.round(n*100)/100:0;};
function normalize(b){
 const out={};
 if(b&&Object.prototype.hasOwnProperty.call(b,'yearPrices')){for(const y of YEARS){const p=amount(b.yearPrices?.[y]);if(p)out[y]=p;}}
 else if(YEARS.includes(String(b?.year))&&amount(b?.price))out[String(b.year)]=amount(b.price);
 return out;
}
function entries(b){return Object.entries(normalize(b));}
function choice(b,year){const prices=normalize(b),y=prices[String(year)]?String(year):prices[String(b?.year)]?String(b.year):Object.keys(prices)[0]||'';return{year:y,price:y?prices[y]:0};}
function fromForm(f){const out={};for(const y of YEARS){const p=amount(f.get('yearPrice'+y));if(p)out[y]=p;}return out;}
const fmt=p=>'Q '+Number(p).toLocaleString('es-GT',{minimumFractionDigits:2,maximumFractionDigits:2});
function card(b){const rows=entries(b);if(!rows.length)return '<div class="price">Consultar precio</div>';return '<div class="year-card-prices">'+rows.map(([y,p])=>'<div><span>Modelo '+y+'</span><strong>'+fmt(p)+'</strong></div>').join('')+'</div>';}
function adminYears(b){return entries(b).map(([y])=>y).join(' / ')||'Sin precio';}
function adminPrices(b){return entries(b).map(([y,p])=>'<div>'+y+': <b>'+fmt(p)+'</b></div>').join('')||'Consultar precio';}
function options(b){const rows=entries(b),current=choice(b).year;return rows.length?rows.map(([y,p])=>'<option value="'+y+'" '+(y===current?'selected':'')+'>Modelo '+y+' · '+fmt(p)+'</option>').join(''):'<option value="">Sin precio definido</option>';}
function editor(b){const prices=normalize(b),current=choice(b);return '<fieldset class="portal-field full year-price-editor"><legend>Precios por año de modelo</legend><p>Ingresá el monto de cada año que aplique. Dejalo vacío o en 0 para ocultarlo.</p><div class="year-admin-grid">'+YEARS.map(y=>'<label>Modelo '+y+' (Q)<input name="yearPrice'+y+'" type="number" min="0" max="9999999.99" step="0.01" inputmode="decimal" placeholder="No aplica" value="'+(prices[y]||'')+'"></label>').join('')+'</div><label>Año mostrado por defecto<select name="year" data-year-default>'+options(b)+'</select></label><input type="hidden" name="price" value="'+current.price+'"></fieldset>';}
function selector(b){if(!entries(b).length)return '';return '<label class="year-public-selector">Elegí el año del modelo<select id="rbModelYear" onchange="TVSYearPrices.choose(this.value)">'+options(b)+'</select></label>';}
const api={YEARS,normalize,entries,choice,fromForm,card,adminYears,adminPrices,editor,selector};
root.TVSYearPrices=api;
if(typeof module==='object'&&module.exports)module.exports=api;
if(typeof document==='undefined')return;
let sourceBike=null;
function syncAdmin(form){
 const data=fromForm(new FormData(form)),year=form.elements.namedItem('year'),price=form.elements.namedItem('price');
 const old=year.value,keys=Object.keys(data);year.replaceChildren();
 for(const y of keys){const o=document.createElement('option');o.value=y;o.textContent='Modelo '+y+' · '+fmt(data[y]);year.append(o);}
 if(!keys.length){const o=document.createElement('option');o.value='';o.textContent='Sin precio definido';year.append(o);}
 year.value=data[old]?old:keys[0]||'';price.value=String(data[year.value]||0);
}
api.syncAdmin=syncAdmin;
api.choose=function(year){
 if(!sourceBike)return;const picked=choice(sourceBike,year);
 selected={...sourceBike,year:picked.year,price:picked.price,oldPrice:picked.year===String(sourceBike.year)?sourceBike.oldPrice:0};
 const control=document.getElementById('rbModelYear');if(control)control.value=picked.year;
 const summary=document.querySelector('#bikeModal .rb-summary-price strong');if(summary)summary.textContent=picked.price?fmt(picked.price):'Consultar precio';
 if(typeof window.rbChoosePayment==='function')window.rbChoosePayment(0);
};
function init(){
 const oldOpen=window.openBike;if(typeof oldOpen==='function')window.openBike=function(){oldOpen.apply(this,arguments);sourceBike=selected;api.choose(choice(sourceBike).year);};
 const oldWa=window.wa;if(typeof oldWa==='function')window.wa=function(text){
  if(document.getElementById('bikeModal')?.classList.contains('open')&&selected?.year&&String(text).includes(selected.name)&&!String(text).includes('modelo '+selected.year))text+=' Año del modelo: '+selected.year+'.';
  return oldWa(text);
 };
 document.addEventListener('input',e=>{if(e.target.name?.startsWith('yearPrice')&&e.target.form?.id==='bikeAdminForm')syncAdmin(e.target.form);});
 document.addEventListener('change',e=>{if(e.target.matches('[data-year-default]'))syncAdmin(e.target.form);});
 document.addEventListener('submit',e=>{if(e.target.id==='bikeAdminForm')syncAdmin(e.target);},true);
 if(typeof render==='function')render();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})(typeof window==='object'?window:globalThis);

/* Load the isolated PDF photo fix before running an export. */
(function(){
 if(typeof document==='undefined'||!document.head||typeof window.downloadTechnicalSheetPDF!=='function')return;
 const originalExport=window.downloadTechnicalSheetPDF;
 let ready;
 function ensurePdfImages(){
  if(window.TVSPdfImages)return Promise.resolve();
  if(!ready)ready=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='/assets/js/pdf-images.js?v=20261202';
   script.onload=resolve;script.onerror=()=>{ready=null;reject(new Error('No se pudo cargar el módulo de fotografías del PDF.'));};
   document.head.appendChild(script);
  });
  return ready;
 }
 window.downloadTechnicalSheetPDF=async function(button){
  try{await ensurePdfImages();}catch(error){alert(error.message);return;}
  return originalExport.call(this,button);
 };
})();

/* User profile editor and server-confirmed portal selection. */
(function(){if(typeof document==='undefined'||!document.head)return;const script=document.createElement('script');script.src='/assets/js/portal-access.js?v=20261202';script.defer=true;document.head.append(script);})();

/* Paperwork corrections and deferred authenticated portal restoration. */
(function(){if(typeof document==='undefined'||!document.head)return;const script=document.createElement('script');script.src='/assets/js/paperwork.js?v=20261202-1';script.defer=true;document.head.append(script);})();
