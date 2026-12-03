const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('seller Inbox displays a scannable QR and reconnect button, without management controls',async()=>{
 const elements=new Map(),buttons=['connect','disconnect','unlink'].map(op=>({dataset:{op},disabled:false}));
 const node=()=>({hidden:false,textContent:'',value:'',disabled:false,style:{},replaceChildren(){},append(){},removeAttribute(k){delete this[k];},setAttribute(){}});
 const root={classList:{add(){}},innerHTML:'',querySelector(s){if(!elements.has(s))elements.set(s,node());return elements.get(s);},querySelectorAll(){return buttons;}};
 const status={phase:'qr',manager:false,canReconnect:true,canClaim:true};
 const context={window:null,document:{readyState:'loading',getElementById(){return null;},addEventListener(){},createElement:node},fetch:async url=>({ok:true,json:async()=>url.includes('/status')?status:url.includes('/qr')?{image:'data:image/png;base64,TEST'}:url.includes('/users')?{users:[]}:{threads:[]}}),setInterval(){},clearInterval(){},addEventListener(){},console};context.window=context;
 vm.createContext(context);vm.runInContext(fs.readFileSync('public/assets/js/whatsapp-inbox.js','utf8').replace('function init(){','window.testMount=mount;function init(){'),context);
 context.testMount(root,false);await new Promise(r=>setImmediate(r));
 assert.equal(elements.get('.wa-connect').hidden,false);assert.equal(elements.get('.wa-manager-actions').hidden,true);assert.equal(elements.get('.wa-qr').hidden,false);assert.equal(elements.get('.wa-qr img').src,'data:image/png;base64,TEST');
 status.phase='connected';elements.get('.wa-refresh').onclick();await new Promise(r=>setImmediate(r));assert.equal(elements.get('.wa-connect').hidden,true);assert.equal(elements.get('.wa-qr').hidden,true);assert.equal(elements.get('.wa-qr img').src,undefined);
});
test('seller CRM never persists settings or navigates into their view',()=>{
 const html=fs.readFileSync('public/moto-crm.html','utf8'),calls=[];
 const context={crmCanManageSettings:()=>false,TVSBackend:{set:(k,v)=>calls.push(k)},crmKey:k=>k,leads:[],settings:{},stages:[],JSON};vm.createContext(context);
 vm.runInContext(html.match(/function persist\(\)\{[^\n]+/)[0],context);context.persist();assert.deepEqual(calls,['motoKommoLeads','motoKommoStages']);
 vm.runInContext(html.match(/function setView\(id\)\{[^\n]+/)[0],context);assert.doesNotThrow(()=>context.setView('settings'));
 assert.match(html,/if\(!crmCanManageSettings\(\)\)\{document.getElementById\('resetData'\).style.display='none';document.querySelector\('\[data-view="settings"\]'\).style.display='none'/);
 assert.match(html,/function renderSettings\(\)\{if\(!crmCanManageSettings\(\)\)return;/);
});

test('settings UI permits only the admin account, even when switching portals',()=>{const html=fs.readFileSync('public/moto-crm.html','utf8'),expr=html.match(/const crmCanManageSettings=([^;]+);/)[1];for(const [user,expected] of [[{role:'admin'},true],[{role:'gerencia'},false],[{role:'vendedor'},false],[{role:'admin',accountRole:'gerencia'},false],[{role:'vendedor',accountRole:'admin'},true]]){assert.equal(vm.runInNewContext('('+expr+')()',{TVSBackend:{user}}),expected);}});

test('freelance access requests use their separate receiver and retain the commercial fallback',()=>{const html=fs.readFileSync('public/portal-gys-v6.html','utf8');assert.match(html,/name="accessWhatsapp"/);assert.match(html,/wa=String\(c.accessWhatsapp\|\|c.whatsapp\|\|''\)/);assert.match(html,/n.length===8\?'502'\+n:n/);assert.match(html,/cfg.accessWhatsapp/);assert.match(html,/Solo Administración puede configurar el programa Freelance/);assert.match(html,/window.open\(`https:\/\/wa.me\//);});

test('lead cards show escaped inbound preview without changing click behavior',()=>{const html=fs.readFileSync('public/moto-crm.html','utf8');const escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const ctx={crmEscape:escape};vm.createContext(ctx);vm.runInContext(html.match(/function crmLeadPreview\(l\)\{[^\n]+/)[0],ctx);assert.equal(ctx.crmLeadPreview({}), '');const card=ctx.crmLeadPreview({whatsappPreview:{text:'<img src=x onerror=alert(1)> "precio"'}});assert.ok(card.includes('&lt;img'));assert.ok(!card.includes('<img'));assert.ok(card.includes('Último mensaje del cliente'));assert.match(html,/\$\{crmLeadPreview\(l\)\}/);assert.match(html,/c.onclick=\(\)=>openDrawer\(l.id\)/);});
