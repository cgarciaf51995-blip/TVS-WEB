/* Client paperwork: explicit attachment targets, review before sending, confirmed saves. */
(function(){
'use strict';
const REQUESTS='gysFreelanceDocumentRequestsV2',FILES='gysFreelanceDocumentFilesV2';
const drafts=new Map();let busy=false;
const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'[]');}catch{return [];}};
const write=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id=()=>crypto.randomUUID();
const brand=()=>typeof activeBrand==='undefined'?'tvs':activeBrand;
function me(){const u=TVSBackend.user;const legacy=typeof currentFreelanceIdentity==='function'?currentFreelanceIdentity():{};return u?{...legacy,username:u.username,name:legacy.name||u.name}:{};}
function mine(r){const u=me();return r.brand===brand()&&(r.allFreelancers||[r.freelance,r.freelanceCode,r.freelanceName].some(v=>v&&[u.username,u.code,u.name].some(m=>m&&String(v).trim().toLowerCase()===String(m).trim().toLowerCase())));}
function fileMine(f){const u=me();return f.brand===brand()&&[u.username,u.code,u.name].some(v=>v&&String(f.freelance||'').toLowerCase()===String(v).toLowerCase());}
function ownedRequest(requestId){const r=read(REQUESTS).find(x=>String(x.id)===String(requestId)&&mine(x));if(!r)throw Error('La solicitud ya no está disponible.');return r;}
function draftKey(requestId){return [TVSBackend.user?.id,brand(),requestId].join(':');}
function selected(requestId){return drafts.get(draftKey(requestId))||[];}
function stage(requestId,file){const r=ownedRequest(requestId);if(r.status==='Completada')throw Error('Gerencia ya revisó este documento.');if(!file)return;
 if(file.size>15*1024*1024)throw Error('El archivo supera 15 MB.');
 if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Usa PDF o una imagen JPG, PNG o WebP.');
 const list=selected(requestId);list.push({key:id(),file,fileId:'docfile_'+id(),metaId:'meta_'+id()});drafts.set(draftKey(requestId),list);
}
function chip(f,requestId,draft){return `<span class="gys-file-chip">📄 <span>${escape(f.name)}</span>${draft?'<small>Sin enviar</small>':`<button type="button" data-download="${escape(f.fileId)}" data-name="${escape(f.name)}">Descargar</button>`}${requestId?`<button type="button" class="paper-remove" data-request="${escape(requestId)}" ${draft?`data-draft="${escape(f.key)}"`:`data-remove="${escape(f.id)}"`}>✕ Quitar</button>`:''}</span>`;}
function render(){
 const reqs=read(REQUESTS).filter(mine).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))),files=read(FILES).filter(fileMine),groups=new Map();
 for(const r of reqs){const key=String(r.clientId||r.clientTicket||r.clientName||'sin_cliente');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
 let html='<div id="paperworkEditor"><div class="gys-inline-note">Adjuntá cada archivo en su documento correspondiente. Podés quitarlo antes de enviar. Al terminar, pulsá <strong>Enviar documentos</strong> al final.</div>';
 for(const group of groups.values()){
 const c=group[0];html+=`<section class="gys-client-group"><div class="gys-client-head"><div><h3>${escape(c.clientName||'Cliente')}</h3><small>${escape([c.clientPhone,c.clientBike,c.clientTicket].filter(Boolean).join(' · '))}</small></div></div><div class="gys-client-body">`;
 for(const r of group){const editable=r.status!=='Completada';html+=`<article class="gys-doc-request ${editable?'':'done'}" data-paper-request="${escape(r.id)}"><h4>${escape(r.document)}</h4><div class="gys-meta">Estado: ${escape(r.status||'Pendiente')}</div><p>${escape(r.notes||'Adjuntá este documento.')}</p>`;
 html+=files.filter(f=>String(f.requestId)===String(r.id)).map(f=>chip(f,editable?r.id:null,false)).join('');
 html+=selected(r.id).map(d=>chip({name:d.file.name,key:d.key},r.id,true)).join('');
 html+=editable?`<div class="gys-actions"><button type="button" class="primary" data-attach="${escape(r.id)}">📎 Adjuntar archivo</button></div>`:'<p>✅ Revisado por Gerencia</p>';
 html+='</article>';}
 html+='</div></section>';}
 if(!reqs.length)html+='<p>No tenés documentos solicitados.</p>';
 html+=`<div class="paperwork-footer"><p id="paperworkStatus" role="status" aria-live="polite"></p><button type="button" class="portal-primary" id="sendPaperwork" ${!reqs.some(r=>r.status!=='Completada')?'disabled':''}>Enviar documentos</button></div></div>`;
 openWorkspace('📎 Papelería por cliente',html);
 const root=document.getElementById('paperworkEditor');
 root.querySelectorAll('[data-attach]').forEach(button=>button.onclick=()=>{
  if(busy)return;const requestId=button.dataset.attach;
  // One native picker per button. No invisible overlapping label/input hit targets.
  const input=document.createElement('input');input.type='file';input.accept='.pdf,.jpg,.jpeg,.png,.webp';input.hidden=true;document.body.append(input);
  input.onchange=()=>{try{stage(requestId,input.files?.[0]);const scroll=document.getElementById('workspaceModal')?.scrollTop||0;render();document.getElementById('workspaceModal').scrollTop=scroll;}catch(error){alert(error.message);}finally{input.remove();}};
  input.addEventListener('cancel',()=>input.remove(),{once:true});input.click();
 });
 root.querySelectorAll('[data-download]').forEach(b=>b.onclick=()=>gysDownloadStoredFile(b.dataset.download,b.dataset.name));
 root.querySelectorAll('[data-draft]').forEach(b=>b.onclick=()=>{if(busy)return;drafts.set(draftKey(b.dataset.request),selected(b.dataset.request).filter(d=>d.key!==b.dataset.draft));render();});
 root.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>remove(b.dataset.request,b.dataset.remove));
 root.querySelector('#sendPaperwork').onclick=send;
 lock(busy);
}
function lock(value){busy=value;document.querySelectorAll('#paperworkEditor button').forEach(b=>{b.disabled=value||b.id==='sendPaperwork'&&!read(REQUESTS).some(r=>mine(r)&&r.status!=='Completada');});}
function status(message){const e=document.getElementById('paperworkStatus');if(e)e.textContent=message;}
async function remove(requestId,metaId){
 if(busy)return;lock(true);
 try{const r=ownedRequest(requestId);if(r.status==='Completada')throw Error('Gerencia ya revisó este documento.');
 const files=read(FILES),f=files.find(f=>String(f.id)===String(metaId)&&String(f.requestId)===String(requestId)&&fileMine(f));if(!f)throw Error('Archivo no disponible.');
 write(FILES,files.filter(x=>x!==f));await TVSBackend.flush();
 // Remove metadata first so a failed binary deletion cannot leave a broken download.
 if(!read(FILES).some(x=>x.fileId===f.fileId))await TVSBackend.deleteFile(f.fileId);
 if(!read(FILES).some(x=>String(x.requestId)===String(requestId))){const reqs=read(REQUESTS),current=reqs.find(x=>String(x.id)===String(requestId));current.status='Pendiente';current.updatedAt=new Date().toISOString();write(REQUESTS,reqs);await TVSBackend.flush();}
 render();status('Archivo retirado. Podés adjuntar el correcto.');
 }catch(error){status(error.message);}finally{lock(false);}
}
async function send(){
 if(busy)return;lock(true);status('Enviando documentos…');
 try{
 await TVSBackend.flush();
 const reqs=read(REQUESTS).filter(r=>mine(r)&&r.status!=='Completada');
 if(!reqs.length)throw Error('No hay solicitudes pendientes.');
 if(!reqs.some(r=>selected(r.id).length||read(FILES).some(f=>fileMine(f)&&String(f.requestId)===String(r.id))))throw Error('Adjuntá al menos un documento antes de enviar.');
 for(const r of reqs){
  for(const draft of [...selected(r.id)]){
   ownedRequest(r.id);
   if(!draft.uploaded){await TVSBackend.putFile(draft.fileId,draft.file);draft.uploaded=true;}
   const rows=read(FILES);if(!rows.some(f=>f.id===draft.metaId)){
    const u=me();rows.push({id:draft.metaId,fileId:draft.fileId,requestId:r.id,name:draft.file.name,type:draft.file.type,size:draft.file.size,freelance:u.username,freelanceName:u.name,freelanceCode:u.code||u.username,clientId:r.clientId||'',clientName:r.clientName||'',clientPhone:r.clientPhone||'',clientBike:r.clientBike||'',clientTicket:r.clientTicket||'',brand:r.brand,createdAt:new Date().toISOString(),status:'Enviado'});write(FILES,rows);await TVSBackend.flush();
   }
   drafts.set(draftKey(r.id),selected(r.id).filter(d=>d.key!==draft.key));
  }
 }
 const all=read(REQUESTS);let sent=0,missing=0;
 for(const r of all.filter(r=>mine(r)&&r.status!=='Completada')){if(read(FILES).some(f=>fileMine(f)&&String(f.requestId)===String(r.id))){r.status='Enviado';r.updatedAt=new Date().toISOString();sent++;}else missing++;}
 write(REQUESTS,all);await TVSBackend.flush();render();status(`Documentos enviados correctamente (${sent} requisito(s)).${missing?' Quedan '+missing+' requisito(s) sin archivo.':''}`);
 }catch(error){status('No se confirmó el envío: '+error.message);}finally{lock(false);}
}
window.showFreelanceDocumentsV2=render;
window.addEventListener('beforeunload',event=>{if(busy||[...drafts.values()].some(v=>v.length)){event.preventDefault();event.returnValue='';}});
const css=document.createElement('style');css.textContent='#paperworkEditor .paper-remove{color:#aa2020;background:#ffe9e9;border-radius:8px;padding:8px;min-height:40px}#paperworkEditor .gys-file-chip{border-radius:12px;flex-wrap:wrap;max-width:100%;overflow-wrap:anywhere}#paperworkEditor .paperwork-footer{padding:18px 0;display:flex;justify-content:flex-end;align-items:center;gap:15px;flex-wrap:wrap}#paperworkStatus{flex:1;min-width:220px;color:#173961;font-weight:700}';document.head.append(css);
// The legacy page attempts to restore halfway through its inline declarations.
// Bootstrap remains the authority; restore only once all declarations are ready.
function restore(){const user=window.TVSBackend?.user;if(user){sessionStorage.setItem('tvsPortalSession',JSON.stringify({role:user.role,user:user.username}));if(typeof showPortal==='function'&&!document.querySelector('#portal.open'))showPortal(user.role,user.username);}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',restore,{once:true});else restore();
})();
