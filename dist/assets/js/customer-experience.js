/* Catalog labels and account-scoped notifications. Authorization stays on the server. */
(function(root){
'use strict';
const sources={tvsFreelanceAccounts:'applications',tvs_FreelanceReferrals:'referrals',gysFreelanceDocumentRequestsV2:'requests',gysFreelanceDocumentFilesV2:'filemeta',tvsGerenciaPaperwork:'paperwork',tvs_motoKommoLeads:'leads'};
const titles={applications:['Nueva solicitud de acceso Freelance','Solicitud de acceso actualizada'],referrals:['Nueva solicitud de cliente','Solicitud de cliente actualizada'],requests:['Nueva solicitud de papelería','Papelería actualizada'],filemeta:['Nuevo documento recibido','Documento actualizado'],paperwork:['Nueva gestión de papelería','Gestión de papelería actualizada'],leads:['Nuevo lead recibido','Nuevo mensaje recibido']};
function array(value){try{const a=typeof value==='string'?JSON.parse(value):value;return Array.isArray(a)?a:[];}catch{return [];}}
function snapshot(values){
 const out=new Map();
 for(const [key,kind] of Object.entries(sources))for(const row of array(values[key])){
  const id=String(row.id??row.code??row.username??'');if(!id)continue;
  const preview=row.whatsappPreview||{},messages=array(row.messages),incoming=messages.filter(m=>Array.isArray(m)?m[0]!=='out':m.direction!=='out');
  const signature=kind==='leads'?JSON.stringify([preview.at||'',incoming]):JSON.stringify(row);
  out.set(kind+':'+id,{id,kind,signature,at:preview.at||row.updatedAt||row.createdAt||'',hasMessage:!!preview.at||incoming.length>0});
 }
 return out;
}
function changes(previous,next){
 if(!previous)return [];
 const events=[];
 for(const [key,item] of next){const old=previous.get(key);if(!old||old.signature!==item.signature)events.push({...item,title:titles[item.kind][old?1:0]});}
 return events;
}
function hash(text){let h=2166136261;for(const c of String(text)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return (h>>>0).toString(36);}
const model={snapshot,changes,hash};root.TVSNotificationModel=model;
if(typeof module==='object'&&module.exports)module.exports=model;
if(typeof document==='undefined')return;
const bell='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M9 21h6M10 2h4"/></svg>';
let backend,scope='',previous=null,items=[],panel,button,badge,toaster,opened=false,audio,sound=false,interval,lastPoll=0,proxy=null;
const safeStorage={get(key){try{return localStorage.getItem(key);}catch{return null;}},set(key,value){try{localStorage.setItem(key,value);}catch{}}};
const storageKey=()=> 'tvs_notifications_v1:'+scope;
const unread=()=>items.filter(x=>!x.read).length;
function load(){const saved=array(safeStorage.get(storageKey()));items=saved.filter(x=>x&&typeof x.eventId==='string'&&titles[x.kind]&&typeof x.title==='string').slice(0,100);sound=safeStorage.get(storageKey()+':sound')==='1';}
function save(){safeStorage.set(storageKey(),JSON.stringify(items));}
function notifyPaint(){paint();window.dispatchEvent(new CustomEvent('tvs:notifications-updated',{detail:{count:unread()}}));}
function paint(){
 if(!button)return;const n=proxy?proxy.count():unread();badge.textContent=n>99?'99+':String(n);badge.hidden=!n;button.setAttribute('aria-label','Notificaciones'+(n?', '+n+' sin leer':''));button.setAttribute('aria-expanded',String(opened));
 const visible=!!backend?.user&&(!!document.querySelector('#portal.open')||!!document.querySelector('.topbar .top-actions'));
 button.hidden=!visible;if(!visible&&panel){panel.hidden=true;opened=false;}
 if(proxy||!panel)return;
 panel.querySelector('[data-notify-count]').textContent=n?n+' sin leer':'Al día';
 panel.querySelector('[data-notify-sound]').textContent=sound?'Sonido: activado':'Activar sonido';
 panel.querySelector('[data-notify-native]').textContent=typeof Notification==='undefined'?'Avisos del navegador no disponibles':Notification.permission==='granted'?'Avisos del navegador: activados':Notification.permission==='denied'?'Avisos bloqueados en el navegador':'Activar avisos del navegador';
 const list=panel.querySelector('.tvs-notify-list');list.replaceChildren();
 if(!items.length){const p=document.createElement('p');p.className='tvs-notify-empty';p.textContent='No hay novedades todavía. Las solicitudes y los mensajes nuevos aparecerán aquí.';list.append(p);}
 for(const item of items){const row=document.createElement('button');row.type='button';row.className='tvs-notify-item'+(item.read?'':' unread');const title=document.createElement('strong'),stamp=document.createElement('small');title.textContent=item.title;stamp.textContent=new Date(item.at).toLocaleString('es-GT')+' · Abrir';row.append(title,stamp);row.onclick=()=>{item.read=true;save();opened=false;panel.hidden=true;notifyPaint();void navigate(item);};list.append(row);}
}
function chime(){if(!sound||!audio||audio.state!=='running')return;const o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.setValueAtTime(880,audio.currentTime);g.gain.setValueAtTime(.06,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.24);o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.25);}
function announce(count){
 chime();toaster.textContent=count===1?'Tenés una nueva notificación':count+' novedades en solicitudes y mensajes';toaster.hidden=false;clearTimeout(announce.timer);announce.timer=setTimeout(()=>{toaster.hidden=true;},5500);
 if(document.visibilityState==='hidden'&&typeof Notification!=='undefined'&&Notification.permission==='granted')try{const n=new Notification('San Cristóbal TVS',{body:'Hay nuevas solicitudes o mensajes. Abrí tu portal para revisarlos.',icon:'/favicon-tvs.png',tag:'tvs-crm-novedades'});n.onclick=()=>{window.focus();toggle(true);n.close();};}catch{}
}
function readValues(){const values={};for(const key of Object.keys(sources))values[key]=backend.get(key);return values;}
function update(){
 if(proxy){paint();return;}backend=window.TVSBackend;const u=backend?.user,nextScope=u?u.id+':'+u.role:'';
 if(scope!==nextScope){scope=nextScope;previous=null;items=[];opened=false;if(panel)panel.hidden=true;if(scope)load();}
 if(!scope){paint();return;}
 const next=snapshot(readValues()),events=changes(previous,next);previous=next;
 if(events.length){load();let count=0;for(const e of events){const eventId=e.kind+':'+e.id+':'+hash(e.signature);if(items.some(x=>x.eventId===eventId))continue;items.unshift({eventId,id:e.id,kind:e.kind,title:e.title,at:new Date().toISOString(),read:false});count++;}items=items.slice(0,100);save();if(count)announce(count);}
 notifyPaint();
}
async function navigate(item){
 const u=backend?.user;if(!u)return;
 if(item.kind==='leads'){
  if(typeof window.openDrawer==='function'){window.setView?.('pipeline');window.openDrawer(item.id);return;}
  const frame=document.getElementById('sellerCRMFrame');if(frame?.contentWindow?.openDrawer){frame.contentWindow.setView?.('pipeline');frame.contentWindow.openDrawer(item.id);return;}
  if(['admin','gerencia'].includes(u.role)&&typeof window.openWorkspace==='function'){window.openWorkspace('WhatsApp CRM','<iframe title="Bandeja de WhatsApp" src="/whatsapp-admin.html" style="border:0;width:100%;height:75dvh"></iframe>');return;}
 }
 const manager=['admin','gerencia'].includes(u.role),fn=item.kind==='applications'?'showAdminRequests':item.kind==='referrals'?(manager?'showGmPrequalifications':'showReferralStatus'):manager?'showGmDocumentCenterV2':'showFreelanceDocumentsV2';
 if(typeof window[fn]==='function')window[fn]();else{toggle(true);panel.querySelector('.tvs-notify-help').textContent='La novedad quedó marcada como leída. Revisala en la sección correspondiente de tu portal.';}
}
function toggle(force){if(proxy){proxy.open();return;}if(!scope)return;opened=force??!opened;panel.hidden=!opened;paint();if(opened)panel.querySelector('[data-notify-close]').focus();}
function mount(){
 backend=window.TVSBackend;if(!backend)return;
 try{if(window.parent!==window&&window.parent.TVSNotifications)proxy=window.parent.TVSNotifications;}catch{}
 const existing=document.querySelector('.top-actions [title="Notificaciones"]');button=existing||document.createElement('button');button.type='button';button.classList.add('tvs-notify-bell');button.innerHTML=bell+'<span class="tvs-notify-badge" hidden></span>';badge=button.querySelector('span');button.setAttribute('aria-haspopup','dialog');button.onclick=()=>toggle();
 if(!existing){const host=document.querySelector('#portal .portal-user');if(host)host.prepend(button);else document.body.append(button);}
 if(proxy){window.parent.addEventListener('tvs:notifications-updated',paint);window.addEventListener('pagehide',()=>window.parent.removeEventListener('tvs:notifications-updated',paint),{once:true});paint();return;}
 panel=document.createElement('section');panel.className='tvs-notify-panel';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Notificaciones de tu portal');panel.innerHTML='<header><div><strong>Notificaciones</strong><small data-notify-count></small></div><button type="button" data-notify-close aria-label="Cerrar notificaciones">×</button></header><div class="tvs-notify-tools"><button type="button" data-notify-read>Marcar todas como leídas</button><button type="button" data-notify-sound>Activar sonido</button><button type="button" data-notify-native>Activar avisos del navegador</button></div><div class="tvs-notify-list"></div><p class="tvs-notify-help">Se actualizan automáticamente mientras tu portal está abierto.</p>';
 document.body.append(panel);toaster=document.createElement('button');toaster.type='button';toaster.className='tvs-notify-toast';toaster.hidden=true;toaster.setAttribute('role','status');toaster.setAttribute('aria-live','polite');toaster.onclick=()=>{toaster.hidden=true;toggle(true);};document.body.append(toaster);
 panel.querySelector('[data-notify-close]').onclick=()=>toggle(false);
 panel.querySelector('[data-notify-read]').onclick=()=>{items=items.map(x=>({...x,read:true}));save();notifyPaint();};
 panel.querySelector('[data-notify-sound]').onclick=async()=>{sound=!sound;if(sound){const Audio=root.AudioContext||root.webkitAudioContext;if(Audio){audio??=new Audio();try{await audio.resume();chime();}catch{sound=false;}}else sound=false;}safeStorage.set(storageKey()+':sound',sound?'1':'0');paint();};
 panel.querySelector('[data-notify-native]').onclick=async()=>{if(typeof Notification!=='undefined'&&Notification.permission==='default')try{await Notification.requestPermission();}catch{}paint();};
 window.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened){toggle(false);button.focus();}});
 window.addEventListener('storage',e=>{if(scope&&(e.key===storageKey()||e.key===storageKey()+':sound')){load();notifyPaint();}});
 window.addEventListener('tvs:state-updated',update);window.addEventListener('focus',()=>void backend.refresh().then(update));
 window.TVSNotifications={open:()=>toggle(true),count:unread};
 const portal=document.getElementById('portal');if(portal)new MutationObserver(update).observe(portal,{attributes:true,attributeFilter:['class']});
 update();interval=setInterval(()=>{paint();const now=Date.now();if(backend.user&&now-lastPoll>=(document.visibilityState==='visible'?4500:20000)){lastPoll=now;void backend.refresh().then(update);}},5000);
 window.addEventListener('pagehide',()=>clearInterval(interval),{once:true});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})(typeof window==='object'?window:globalThis);
