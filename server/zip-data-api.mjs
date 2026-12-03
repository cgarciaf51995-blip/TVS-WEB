import {createHash,createHmac,randomBytes,scrypt as scryptCb,timingSafeEqual,createCipheriv,createDecipheriv} from 'node:crypto';
import {promisify} from 'node:util';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createChatService} from './ai-chat.mjs';
import {createWhatsApp,phone} from './whatsapp.mjs';

const scrypt=promisify(scryptCb);
const digest=x=>createHash('sha256').update(x).digest('hex');
export const portalRoles=Object.freeze(['admin','gerencia','vendedor','freelance']);
const roles=new Set(portalRoles);
export function assignedPortals(account){
 if(account.role==='admin')return [...portalRoles];
 return portalRoles.filter(role=>role===account.role||(Array.isArray(account.portal_roles)&&account.portal_roles.includes(role)));
}
export function portalIdentity(account,requested){
 const allowed=assignedPortals(account),role=requested||account.role;
 if(!roles.has(role)||!allowed.includes(role))return null;
 return {id:account.id,username:account.username,name:account.name,role,accountRole:account.role,portalRoles:allowed};
}
export function validatePortalAssignments(input,primary){
 if(input!==undefined&&(!Array.isArray(input)||input.length>4||input.some(role=>!roles.has(role))))throw problem('Revisa los portales asignados.');
 return assignedPortals({role:primary,portal_roles:input||[]});
}
const manager=u=>u&&['admin','gerencia'].includes(u.role);
const problem=(message,status=400)=>Object.assign(new Error(message),{status});
const publicKeys=new Set(['tvsCatalog','tvs_SiteSettings','tvsSiteSettings','tvs_DesignSettings','tvs_PrequalConfig','tvsWhatsapp','tvs_Whatsapp','freelanceProgramConfig']);
const privateKeys=new Set(['tvs_AIConfig','tvsFreelanceAnalyticsOverrides']);
const personalKeys=new Set(['tvs_motoKommoSettings']);
const stageKeys=new Set(['tvs_motoKommoStages']);
export const collections=Object.freeze({
 tvs_FreelanceReferrals:'referrals',tvsFreelanceReferrals:'referrals',
 tvsGerenciaPaperwork:'paperwork',tvsFreelanceAccounts:'applications',
 gysFreelanceDocumentRequestsV2:'requests',gysFreelanceDocumentFilesV2:'filemeta',
 gysPublishingMaterialsV2:'materials',tvs_motoKommoLeads:'leads',tvsPortalUsers:'users'
});
const canonical=Object.fromEntries(Object.entries(collections).filter(([k])=>k!=='tvsFreelanceReferrals').map(([k,v])=>[v,k]));
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});res.end(JSON.stringify(data));};
const cleanId=x=>{const s=String(x??'');if(!/^[\w.-]{1,150}$/.test(s))throw problem('Identificador inválido.');return s;};
const rowId=p=>cleanId(p.id??p.code??p.username);
const uuid=x=>{if(/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(x))return x;const h=digest('tvs-zip-user:'+x);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;};
const safePayload=p=>{if(!p||typeof p!=='object'||Array.isArray(p))throw problem('Registro inválido.');const r={...p};delete r.password;delete r.password_hash;delete r.secret_hash;return r;};
const text=(v,max=200)=>String(v??'').trim().slice(0,max);
export async function leadMessagePreviews(db,unseal,leadIds){
 const previews=new Map();if(!leadIds.length)return previews;
 const {rows}=await db.query("SELECT DISTINCT ON(w.lead_id) w.lead_id,m.id,m.encrypted_payload,m.created_at FROM crm.wa_threads w JOIN crm.wa_messages m ON m.thread_id=w.id WHERE w.lead_id=ANY($1::text[]) AND m.direction='in' ORDER BY w.lead_id,m.created_at DESC,m.id DESC",[leadIds]);
 for(const r of rows){const p=await unseal('wa-message',r.id,r.encrypted_payload);previews.set(r.lead_id,{text:p.deletedAt?'Mensaje eliminado por Administración':String(p.text||'').slice(0,500),at:r.created_at});}
 return previews;
}
export const internalCRM=u=>!!u&&['admin','gerencia','vendedor'].includes(u.role);
export function leadLifecycle(previous,next,user,now=new Date().toISOString()){
 if(!internalCRM(user))throw problem('No tienes permiso para gestionar el CRM.',403);
 const status=next.crmStatus||'active';if(!['active','rejected','deleted'].includes(status))throw problem('Estado de lead inválido.');
 const reason=status==='rejected'?text(next.rejectionReason,1000):text(previous?.rejectionReason,1000);
 if(status==='rejected'&&!reason)throw problem('Ingresa el motivo del rechazo.');
 const p={...next,crmStatus:status,rejectionReason:reason,crmHistory:previous?.crmHistory||[]};delete p.whatsappPreview;
 if(status!==(previous?.crmStatus||'active'))p.crmHistory=[...p.crmHistory,{status,reason:status==='rejected'?reason:'',by:user.name,username:user.username,at:now}].slice(-100);
 return p;
}
export function recordVisible(bucket,row,user){if(bucket==='leads')return internalCRM(user);return !!user&&(manager(user)||row.owner_id===user.id||bucket==='materials'||(bucket==='requests'&&row.owner_id===null&&row.payload.allFreelancers===true));}
export function validateOwnerEdit(bucket,previous,next,user){
 if(bucket==='leads'&&previous&&!canManageCRMSettings(user)){const before=Array.isArray(previous.messages)?previous.messages:[],after=Array.isArray(next.messages)?next.messages:[];if(after.length<before.length||before.some((message,i)=>JSON.stringify(message)!==JSON.stringify(after[i])))throw problem('Solo Administración puede eliminar o cambiar mensajes existentes.',403);}
 if(manager(user))return;
 if(bucket==='referrals'){
  if(!['Pendiente','En proceso','Contactado'].includes(next.status||'Pendiente'))throw problem('Este estado requiere validación de Gerencia.',403);
  const protectedKeys=['freelance','freelanceCode','freelanceName','owner','ownerUser','commission','commissionAmount','commissionPaid','saleAmount','approvedAt','paidAt'];
  for(const k of protectedKeys)if(previous&&JSON.stringify(previous[k])!==JSON.stringify(next[k]))throw problem('Este cambio requiere Gerencia.',403);
 }
 if(bucket==='requests'){
  if(!previous)throw problem('Solo Gerencia puede solicitar papelería.',403);
  if(JSON.stringify({...next,status:previous.status,updatedAt:previous.updatedAt})!==JSON.stringify(previous)||!['Enviado','Pendiente'].includes(next.status)||previous.status==='Completada')throw problem('Solo puedes enviar o corregir tu papelería pendiente.',403);
 }
 if(['paperwork','applications','materials'].includes(bucket))throw problem('Esta operación requiere Gerencia.',403);
}
export const canManageCRMSettings=u=>(u?.accountRole||u?.role)==='admin';
export const integrationSecretFields=new Set(['metaAppSecret','metaAccessToken','metaVerifyToken','pageAccessToken','openaiApiKey','databaseUrl']);
export function splitIntegrationSettings(value){
 const config=JSON.parse(value),secrets={};
 config.integrations={...(config.integrations||{})};
 for(const k of integrationSecretFields){if(config.integrations[k])secrets[k]=String(config.integrations[k]);delete config.integrations[k];}
 return {config,secrets};
}
async function rawBody(req,limit){let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>limit)throw problem('El archivo o formulario supera el tamaño permitido.',413);chunks.push(c);}return Buffer.concat(chunks);}
async function body(req){try{return JSON.parse((await rawBody(req,12*1024*1024)).toString('utf8'));}catch(e){if(e.status)throw e;throw problem('Formulario inválido.');}}
async function hashPassword(p){if(typeof p!=='string'||p.length<16||p.length>200)throw problem('La contraseña debe tener entre 16 y 200 caracteres.');const salt=randomBytes(16).toString('hex');const k=await scrypt(p,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});return `scrypt$${salt}$${k.toString('hex')}`;}
async function matchesPassword(p,hash){const [,salt,key]=String(hash).split('$');if(!/^[a-f0-9]{32}$/.test(salt||'')||!/^[a-f0-9]{128}$/.test(key||''))return false;const k=await scrypt(String(p).slice(0,201),salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});return timingSafeEqual(k,Buffer.from(key,'hex'));}

export function createZipDataAPI(db,{env=process.env,verifyCaptcha}={}){
 const chat=createChatService(db,{env});
 let keyPromise;
 const receipts=new Map(),attempts=new Map();
 async function key(){if(!keyPromise)keyPromise=(async()=>{const dir=resolve(env.SECURITY_DATA_DIR||'private');await mkdir(dir,{recursive:true,mode:0o700});const p=resolve(dir,'zip-data.key');try{return await readFile(p);}catch(e){if(e.code!=='ENOENT')throw e;const b=randomBytes(32);try{await writeFile(p,b,{flag:'wx',mode:0o600});return b;}catch(e){if(e.code==='EEXIST')return readFile(p);throw e;}}})();const k=await keyPromise;if(k.length!==32)throw Error('Invalid data encryption key');return k;}
 async function seal(bucket,id,value){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',await key(),iv);c.setAAD(Buffer.from(bucket+':'+id));const b=Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value));const data=Buffer.concat([c.update(b),c.final()]);return Buffer.concat([iv,c.getAuthTag(),data]);}
 async function unseal(bucket,id,b,raw=false){const c=createDecipheriv('aes-256-gcm',await key(),b.subarray(0,12));c.setAAD(Buffer.from(bucket+':'+id));c.setAuthTag(b.subarray(12,28));const out=Buffer.concat([c.update(b.subarray(28)),c.final()]);return raw?out:JSON.parse(out.toString());}
 async function transaction(fn){const c=await db.pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 async function linkWhatsAppLead(c,thread,meta,owner){
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['wa-lead:'+meta.phone]);
  const rows=(await c.query("SELECT * FROM crm.zip_records WHERE bucket='leads' AND deleted_at IS NULL ORDER BY created_at")).rows;
  let found,payload;for(const r of rows){const p=await unseal('leads',r.record_id,r.encrypted_payload);if(r.record_id===thread.lead_id||phone(p.phone)===meta.phone){found=r;payload=p;break;}}
  const id=found?.record_id||'wa-'+thread.id.slice(0,40);
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['zip-record:leads:'+id]);
  const current=(await c.query("SELECT * FROM crm.zip_records WHERE bucket='leads' AND record_id=$1 FOR UPDATE",[id])).rows[0];
  if(current){found=current;payload=await unseal('leads',id,current.encrypted_payload);}
  const ownerId=owner?.id??found?.owner_id??thread.owner_id??null;
  if(found&&!owner&&payload.whatsappThread===thread.id)return {id,ownerId};
  let stage='NUEVO';if(!payload){const setting=(await c.query("SELECT value FROM crm.zip_settings WHERE key='tvs_motoKommoStages'")).rows[0];try{const list=JSON.parse(setting?.value||'[]');if(Array.isArray(list)&&typeof list[0]?.[0]==='string')stage=list[0][0];}catch{}}
  const p=payload?{...payload,...(owner?{owner:owner.name,ownerUser:owner.username}:{}),whatsappThread:thread.id}:{id,name:meta.name,phone:meta.phone,channel:'WhatsApp',moto:'Por definir',amount:0,stage,owner:owner?.name||'Sin asignar',ownerUser:owner?.username||'',days:0,intent:'Media',note:'Conversación recibida por WhatsApp.',messages:[],whatsappThread:thread.id};
  await c.query("INSERT INTO crm.zip_records(bucket,record_id,owner_id,encrypted_payload,dedupe_key) VALUES('leads',$1,$2,$3,$4) ON CONFLICT(bucket,record_id) DO UPDATE SET owner_id=EXCLUDED.owner_id,encrypted_payload=EXCLUDED.encrypted_payload,updated_at=now(),version=crm.zip_records.version+1",[id,ownerId,await seal('leads',id,p),found?.dedupe_key||'wa:'+meta.phone]);return {id,ownerId};
 }
 const whatsapp=createWhatsApp({db,seal,unseal,transaction,linkLead:linkWhatsAppLead,env});
 async function user(req){const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('tvsCRM='))?.slice(7);if(!/^[a-f0-9]{64}$/.test(token||''))return null;const {rows}=await db.query('SELECT u.id,u.username,u.name,u.role,u.portal_roles,s.portal_role FROM crm.sessions s JOIN crm.users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active',[digest(token)]);return rows[0]?portalIdentity(rows[0],rows[0].portal_role):null;}
 function cookie(res,token,age){res.setHeader('Set-Cookie',`tvsCRM=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${age}; Secure`);}
 function checkOrigin(req){const base=env.PUBLIC_ORIGIN||'https://tvssancris.com';if(req.headers.origin&&req.headers.origin!==base)throw problem('Origen no permitido.',403);if(req.headers['sec-fetch-site']==='cross-site')throw problem('Origen no permitido.',403);}
 const binding=req=>digest((req.socket?.remoteAddress||'')+'|'+(req.headers['user-agent']||''));
 function limited(req,kind,max){const now=Date.now(),k=binding(req)+':'+kind,v=attempts.get(k);if(attempts.size>5000)for(const [x,v] of attempts)if(v.until<now)attempts.delete(x);if(v&&v.until>now){if(v.count>=max)throw problem('Demasiados intentos. Intenta nuevamente en unos minutos.',429);v.count++;}else attempts.set(k,{count:1,until:now+15*60000});}
 async function proof(req,action,value){const p=receipts.get(value);receipts.delete(value);if(p&&p.action===action&&p.binding===binding(req)&&p.until>Date.now())return;await verifyCaptcha('',action);}
 async function targetOwner(c,p,u){if(!manager(u))return u.id;const values=[p.freelance,p.freelanceUser,p.freelanceUsername,p.freelanceCode,p.freelanceName,p.owner,p.ownerUser].filter(Boolean).map(String);if(!values.length)return null;const {rows}=await c.query('SELECT u.id FROM crm.users u LEFT JOIN crm.freelance_profiles f ON f.user_id=u.id WHERE u.username=ANY($1::text[]) OR u.name=ANY($1::text[]) OR f.referral_code=ANY($1::text[]) LIMIT 1',[values]);return rows[0]?.id||null;}
 async function state(u){
  const values={},versions={};
  const settings=await db.query('SELECT key,value,version FROM crm.zip_settings');
  for(const r of settings.rows){let k=r.key;if(k.startsWith('user:')){if(!canManageCRMSettings(u)||!k.startsWith('user:'+u.id+':'))continue;k=k.slice(('user:'+u.id+':').length);}else if(privateKeys.has(k)&&!manager(u))continue;else if(!publicKeys.has(k)&&!stageKeys.has(k)&&!privateKeys.has(k))continue;values[k]=r.value;versions[k]=Number(r.version);}
  if(u){
   for(const k of Object.values(canonical))values[k]='[]';
   const {rows}=await db.query('SELECT bucket,record_id,owner_id,encrypted_payload,version,deleted_at,EXISTS(SELECT 1 FROM crm.wa_threads w WHERE w.lead_id=record_id AND bucket=\'leads\') AS shared_whatsapp FROM crm.zip_records WHERE (deleted_at IS NULL OR (bucket=\'leads\' AND $3::boolean)) AND ($1::boolean OR owner_id=$2 OR bucket=\'materials\' OR ($3::boolean AND bucket=\'leads\') OR (bucket=\'requests\' AND owner_id IS NULL)) ORDER BY created_at DESC',[!!manager(u),u.id,internalCRM(u)]);
   const visible=[];for(const r of rows){const payload=await unseal(r.bucket,r.record_id,r.encrypted_payload);if(recordVisible(r.bucket,{...r,payload},u))visible.push({...r,payload});}
   const previews=await leadMessagePreviews(db,unseal,visible.filter(r=>r.bucket==='leads'&&r.shared_whatsapp).map(r=>r.record_id));
   const grouped={};for(const r of visible){const payload=r.payload;if(r.bucket==='leads'){if(r.deleted_at)payload.crmStatus='deleted';delete payload.whatsappPreview;const preview=previews.get(r.record_id);if(preview)payload.whatsappPreview=preview;}(grouped[r.bucket]??=[]).push(payload);versions[r.bucket+':'+r.record_id]=Number(r.version);}
   for(const [bucket,rows] of Object.entries(grouped))if(canonical[bucket])values[canonical[bucket]]=JSON.stringify(rows);
   if(u.role==='admin'){
    const {rows}=await db.query('SELECT id,username,name,role,active,updated_at,portal_roles FROM crm.users ORDER BY created_at');values.tvsPortalUsers=JSON.stringify(rows.map(r=>({id:r.id,username:r.username,name:r.name,role:r.role,portalRoles:assignedPortals(r),blocked:!r.active})));for(const r of rows)versions['users:'+r.id]=new Date(r.updated_at).getTime();
   }else values.tvsPortalUsers=JSON.stringify([{id:u.id,username:u.username,name:u.name,role:u.accountRole||u.role,portalRoles:u.portalRoles||[u.role],blocked:false}]);
  }
  values.tvsFreelanceReferrals=values.tvs_FreelanceReferrals||'[]';
  return {values,versions,user:u,project:'wvhzqukukzzwoevbgare'};
 }
 async function updateSetting(c,u,input){const {key:k,version}=input;let value=input.value;if(typeof value!=='string'||value.length>9*1024*1024)throw problem('Configuración inválida.');
  let stored=k;if(k==='freelanceProgramConfig'){if(!canManageCRMSettings(u))throw problem('Solo Administración puede configurar el programa Freelance.',403);let cfg;try{cfg=JSON.parse(value)}catch{throw problem('Configuración inválida.');}const n=String(cfg.accessWhatsapp||'').replace(/\D/g,'');if(n&&!/^[1-9]\d{7,14}$/.test(n))throw problem('Revisa el WhatsApp receptor de solicitudes freelance.');}
  if(personalKeys.has(k)){if(!canManageCRMSettings(u))throw problem('Solo Administración puede acceder a Ajustes.',403);stored='user:'+u.id+':'+k;}else if(stageKeys.has(k)){if(!manager(u)&&u.role!=='vendedor')throw problem('No tienes permiso para editar las etapas.',403);}else if((publicKeys.has(k)||privateKeys.has(k))&&manager(u)){}else throw problem('No tienes permiso para cambiar esta configuración.',403);
  if(stageKeys.has(k)){
   let rows;try{rows=JSON.parse(value)}catch{throw problem('Etapas inválidas.')}
   if(!Array.isArray(rows)||rows.length<1||rows.length>50||rows.some(r=>!Array.isArray(r)||!/^[A-Z0-9_]{1,100}$/.test(r[0]||'')||typeof r[1]!=='string'||!r[1].trim()||r[1].length>100||/[<>]/.test(r[1])||!/^#[a-f0-9]{6}$/i.test(r[2]||'')))throw problem('Revisa nombre, código y color de las etapas.');
  }
  if(k==='tvsCatalog'){let rows;try{rows=JSON.parse(value);}catch{throw problem('Catálogo inválido.');}if(!Array.isArray(rows)||rows.length<1||rows.length>500)throw problem('Catálogo inválido.');for(const row of rows)if(!text(row.name)||!Number.isFinite(Number(row.price))||Number(row.price)<0)throw problem('Revisa el nombre y precio de cada motocicleta.');}
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['zip-setting:'+stored]);
  if(personalKeys.has(k)){
   const {config,secrets}=splitIntegrationSettings(value),secretKey='secret:'+stored;
   const existing=(await c.query('SELECT value FROM crm.zip_settings WHERE key=$1',[secretKey])).rows[0];
   const saved=existing?await unseal('integration-secrets',stored,Buffer.from(existing.value,'base64')):{};
   Object.assign(saved,secrets);
   config.configuredSecrets=Object.fromEntries(Object.keys(saved).map(k=>[k,true]));
   if(Object.keys(secrets).length){const ciphertext=(await seal('integration-secrets',stored,saved)).toString('base64');await c.query('INSERT INTO crm.zip_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,version=crm.zip_settings.version+1,updated_at=now()',[secretKey,ciphertext]);}
   value=JSON.stringify(config);
  }
  const prev=(await c.query('SELECT version FROM crm.zip_settings WHERE key=$1 FOR UPDATE',[stored])).rows[0];if(Number(prev?.version||0)!==Number(version||0))throw problem('Otra persona actualizó estos datos. Recarga antes de guardar.',409);
  const result=await c.query('INSERT INTO crm.zip_settings(key,value,version) VALUES($1,$2,1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,version=crm.zip_settings.version+1,updated_at=now() RETURNING version',[stored,value]);
  if(k==='tvsCatalog'){
   const catalog=JSON.parse(value);
   for(const row of catalog){const found=await c.query('UPDATE crm.motorcycles SET details=$2::jsonb,active=true,updated_at=now() WHERE name=$1 RETURNING id',[row.name,JSON.stringify(row)]);if(!found.rowCount)await c.query("INSERT INTO crm.motorcycles(code,name,brand,details) VALUES($1,$2,'TVS',$3::jsonb)",['ZIP-'+digest(row.name).slice(0,16),row.name,JSON.stringify(row)]);}
   await c.query('UPDATE crm.motorcycles SET active=false,updated_at=now() WHERE NOT(name=ANY($1::text[]))',[catalog.map(r=>r.name)]);
  }
  return {key:k,version:Number(result.rows[0].version)};
 }
 async function updateUser(c,u,change){if(u.role!=='admin')throw problem('Solo Administración puede gestionar usuarios.',403);const id=uuid(cleanId(change.id)),prev=(await c.query('SELECT id,username,name,role,active,updated_at,portal_roles FROM crm.users WHERE id=$1 FOR UPDATE',[id])).rows[0];if(Number(prev?new Date(prev.updated_at).getTime():0)!==Number(change.version||0))throw problem('El usuario fue actualizado. Recarga la lista.',409);
  if(change.deleted){if(id===u.id)throw problem('No puedes eliminar tu propia cuenta.',403);await c.query('UPDATE crm.users SET active=false,updated_at=now() WHERE id=$1',[id]);await c.query('DELETE FROM crm.sessions WHERE user_id=$1',[id]);return {id:change.id,version:0};}
  const p=change.payload;if(!p||!roles.has(p.role)||!/^[\p{L}\p{N}_.@+-]{3,100}$/u.test(p.username||'')||!text(p.name))throw problem('Revisa los datos del usuario.');if(id===u.id&&(p.blocked||p.role!=='admin'))throw problem('No puedes bloquear o quitar el perfil de tu propia cuenta.',403);
  const allowed=validatePortalAssignments(p.portalRoles===undefined?prev?.portal_roles:p.portalRoles,p.role);
  const hash=p.password?await hashPassword(p.password):null;if(!prev&&!hash)throw problem('Ingresa una contraseña de al menos 16 caracteres.');
  const r=await c.query('INSERT INTO crm.users(id,username,name,role,password_hash,active,portal_roles) VALUES($1,$2,$3,$4,$5,$6,$8::text[]) ON CONFLICT(id) DO UPDATE SET username=EXCLUDED.username,name=EXCLUDED.name,role=EXCLUDED.role,password_hash=COALESCE($7,crm.users.password_hash),active=EXCLUDED.active,portal_roles=EXCLUDED.portal_roles,updated_at=now() RETURNING updated_at',[id,p.username,text(p.name),p.role,hash||'',!p.blocked,hash,allowed]);
  if(prev&&(hash||prev.role!==p.role||!p.blocked!==prev.active||JSON.stringify(assignedPortals(prev))!==JSON.stringify(allowed)))await c.query('DELETE FROM crm.sessions WHERE user_id=$1',[id]);
  if(allowed.includes('freelance'))await c.query('INSERT INTO crm.freelance_profiles(user_id,referral_code) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING',[id,'F-'+digest(id).slice(0,10).toUpperCase()]);
  return {id:change.id,version:new Date(r.rows[0].updated_at).getTime(),payload:{...safePayload(p),portalRoles:allowed,id:change.id}};
 }
 async function updateRecord(c,u,bucket,change){
  if(bucket==='users')return updateUser(c,u,change);
  const id=cleanId(change.id);await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['zip-record:'+bucket+':'+id]);const prev=(await c.query('SELECT * FROM crm.zip_records WHERE bucket=$1 AND record_id=$2 FOR UPDATE',[bucket,id])).rows[0];
  if(prev&&bucket==='leads')prev.shared_whatsapp=!!(await c.query('SELECT 1 FROM crm.wa_threads WHERE lead_id=$1 LIMIT 1',[id])).rows.length;
  const old=prev?await unseal(bucket,id,prev.encrypted_payload):null;
  if(prev&&!recordVisible(bucket,{...prev,payload:old},u))throw problem('Registro no disponible.',404);
  if(Number(prev?.version||0)!==Number(change.version||0))throw problem('Otra persona actualizó este registro. Recarga antes de guardar.',409);
  if(change.deleted&&bucket==='leads'&&internalCRM(u)&&old)change={...change,deleted:false,payload:{...old,crmStatus:'deleted'}};
  if(change.deleted){if(bucket==='leads'&&!canManageCRMSettings(u))throw problem('Solo Administración puede eliminar prospectos y sus mensajes.',403);if(!manager(u)&&(!prev||prev.owner_id!==u.id||!['referrals','leads','filemeta'].includes(bucket)))throw problem('No puedes eliminar este registro.',403);const r=await c.query('UPDATE crm.zip_records SET deleted_at=now(),version=version+1,updated_at=now() WHERE bucket=$1 AND record_id=$2 RETURNING version',[bucket,id]);return {id,version:Number(r.rows[0]?.version||0),deleted:true};}
  let p=safePayload(change.payload);if(bucket==='leads'){if(old?.whatsappThread)p.whatsappThread=old.whatsappThread;else delete p.whatsappThread;}if(rowId(p)!==id)throw problem('Identificador de registro inválido.');validateOwnerEdit(bucket,old,p,u);
  let owner=prev?.shared_whatsapp?prev.owner_id:(prev?.owner_id??await targetOwner(c,p,u)),secret=prev?.secret_hash||null;
  if(!manager(u)&&prev&&prev.owner_id!==u.id&&!(internalCRM(u)&&bucket==='leads')&&!(bucket==='requests'&&old.allFreelancers))throw problem('No puedes cambiar este registro.',403);
  if(['filemeta','materials'].includes(bucket)){
   const file=(await c.query('SELECT owner_id FROM crm.zip_files WHERE id=$1 AND deleted_at IS NULL',[String(p.fileId||'')])).rows[0];if(!file||(!manager(u)&&file.owner_id!==u.id))throw problem('Primero adjunta un archivo válido.',403);
  }
  if(bucket==='filemeta'&&!manager(u)){
   const ref=(await c.query('SELECT owner_id,encrypted_payload,record_id FROM crm.zip_records WHERE bucket=\'requests\' AND record_id=$1 AND deleted_at IS NULL',[String(p.requestId||'')])).rows[0];if(!ref||ref.owner_id!==u.id)throw problem('No tienes una solicitud de papelería para este archivo.',403);owner=u.id;
  }
  if(bucket==='referrals'&&!prev&&!manager(u)){p.freelance=u.username;p.freelanceUser=u.username;p.freelanceName=u.name;owner=u.id;}
  if(bucket==='leads'&&!manager(u)&&u.role!=='vendedor')throw problem('No tienes permiso para gestionar el CRM.',403);
  if(bucket==='leads'){
   p=leadLifecycle(old,p,u);
   if(!old||p.ownerUser!==old.ownerUser){
    if(p.ownerUser){const account=(await c.query("SELECT id,name,username FROM crm.users WHERE username=$1 AND active AND role IN ('admin','gerencia','vendedor')",[text(p.ownerUser,100)])).rows[0];if(!account)throw problem('Selecciona un responsable activo del CRM.');owner=account.id;p.owner=account.name;p.ownerUser=account.username;}
    else if(!old&&p.ownerUser===undefined){owner=u.id;p.owner=u.name;p.ownerUser=u.username;}
    else{owner=null;p.owner='Sin asignar';p.ownerUser='';}
   }else{owner=prev.owner_id;p.owner=old.owner;p.ownerUser=old.ownerUser||'';}
   if(old&&owner!==prev.owner_id)await c.query('UPDATE crm.wa_threads SET owner_id=$2 WHERE lead_id=$1',[id,owner]);
  }
  if(bucket==='applications'){
   if(u.role!=='admin'&&change.payload.password)throw problem('Solo Administración puede cambiar las credenciales.',403);
   if(change.payload.password)secret=await hashPassword(change.payload.password);
   if(p.status==='Aprobado'){
    if(!prev)throw problem('La solicitud debe existir antes de aprobarla.');
    let account=owner?(await c.query('SELECT id FROM crm.users WHERE id=$1',[owner])).rows[0]:null;
    if(!account){if(!secret)throw problem('Asigna una contraseña antes de aprobar esta solicitud.');const created=await c.query('INSERT INTO crm.users(username,name,role,password_hash,active) VALUES($1,$2,\'freelance\',$3,true) RETURNING id',[p.username,text(p.fullName||p.name||p.username),secret]);owner=created.rows[0].id;await c.query('INSERT INTO crm.freelance_profiles(user_id,referral_code) VALUES($1,$2)',[owner,p.code]);secret=null;}else await c.query('UPDATE crm.users SET active=true,updated_at=now() WHERE id=$1',[owner]);
   }else if(owner&&['Rechazado','Bloqueado'].includes(p.status)){await c.query('UPDATE crm.users SET active=false,updated_at=now() WHERE id=$1 AND role=\'freelance\'',[owner]);await c.query('DELETE FROM crm.sessions WHERE user_id=$1',[owner]);}
  }
  const enc=await seal(bucket,id,p);const r=await c.query('INSERT INTO crm.zip_records(bucket,record_id,owner_id,encrypted_payload,secret_hash,version) VALUES($1,$2,$3,$4,$5,1) ON CONFLICT(bucket,record_id) DO UPDATE SET encrypted_payload=EXCLUDED.encrypted_payload,owner_id=EXCLUDED.owner_id,secret_hash=EXCLUDED.secret_hash,version=crm.zip_records.version+1,deleted_at=NULL,updated_at=now() RETURNING version',[bucket,id,owner,enc,secret]);return {id,version:Number(r.rows[0].version),payload:p};
 }
 async function publicRecord(req,input){
  const bucket=input.bucket;if(!['applications','referrals'].includes(bucket))throw problem('Formulario desconocido.');limited(req,bucket,20);await proof(req,bucket==='applications'?'freelance':'prequalification',input.receipt);
  const p=safePayload(input.payload);const id=rowId(p);if(!text(p.fullName||p.name)||!/^\d{8}$/.test(String(p.phone||''))||!/^\d{13}$/.test(String(p.dpi||'')))throw problem('Revisa nombre, DPI y teléfono.');
  p.status='Pendiente';p.createdAt=new Date().toISOString();p.brand='tvs';p.blocked=false;
  const secret=bucket==='applications'?await hashPassword(input.payload.password):null;
  if(bucket==='applications'&&!/^[\p{L}\p{N}_.@+-]{3,100}$/u.test(p.username||''))throw problem('Usuario inválido.');
  return transaction(async c=>{
   if(bucket==='applications'&&(await c.query('SELECT 1 FROM crm.users WHERE username=$1',[p.username])).rowCount)throw problem('Ese usuario ya existe. Elige otro.',409);
   const code=text(p.freelanceCode||p.freelance,100);const profile=bucket==='referrals'?(await c.query('SELECT f.user_id,u.username,u.name,f.referral_code FROM crm.freelance_profiles f JOIN crm.users u ON u.id=f.user_id WHERE (f.referral_code=$1 OR u.username=$1) AND u.active',[code])).rows[0]:null;
   if(profile){p.freelance=profile.username;p.freelanceCode=profile.referral_code;p.freelanceName=profile.name;}else if(bucket==='referrals'){p.freelance='Web';p.freelanceCode='Web';p.freelanceName='Web';}
   const enc=await seal(bucket,id,p);const unique=bucket==='applications'?createHmac('sha256',await key()).update(p.dpi).digest('hex'):null;
   await c.query('INSERT INTO crm.zip_records(bucket,record_id,owner_id,encrypted_payload,secret_hash,dedupe_key) VALUES($1,$2,$3,$4,$5,$6)',[bucket,id,profile?.user_id||null,enc,secret,unique]);return {id,version:1,payload:p};
  });
 }
 async function files(req,res,u,path,method){
  if(!u)throw problem('Inicia sesión para acceder a tus documentos.',401);const id=cleanId(decodeURIComponent(path.slice('/api/zip/files/'.length)));
  if(method==='POST'){
   if(!manager(u)&&u.role!=='freelance')throw problem('No tienes permiso para subir documentos.',403);limited(req,'files',100);
   const data=await rawBody(req,31*1024*1024),mime=text(req.headers['content-type'],100).split(';')[0];if(!['application/pdf','image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','text/plain'].includes(mime))throw problem('Formato no permitido. Usa PDF, imagen, video o texto.');
   if(!data.length||(!manager(u)&&data.length>15*1024*1024))throw problem('Revisa el tamaño del archivo.');const encoded=await seal('files',id,data);
   await db.query('INSERT INTO crm.zip_files(id,owner_id,filename,mime_type,size_bytes,encrypted_data) VALUES($1,$2,$3,$4,$5,$6)',[id,u.id,text(decodeURIComponent(req.headers['x-file-name']||'archivo'),200),mime,data.length,encoded]);json(res,201,{ok:true,id});return;
  }
  const r=(await db.query('SELECT * FROM crm.zip_files WHERE id=$1 AND deleted_at IS NULL',[id])).rows[0];if(!r)throw problem('Archivo no encontrado.',404);
  let allowed=manager(u)||r.owner_id===u.id;
  if(!allowed&&method==='GET'){
   const rows=(await db.query('SELECT record_id,encrypted_payload FROM crm.zip_records WHERE bucket=\'materials\' AND deleted_at IS NULL')).rows;
   for(const m of rows){const p=await unseal('materials',m.record_id,m.encrypted_payload);if(p.fileId===id&&p.active!==false){allowed=true;break;}}
  }
  if(!allowed)throw problem('Archivo no encontrado.',404);
  if(method==='DELETE'){if(!manager(u)&&r.owner_id!==u.id)throw problem('No permitido.',403);await db.query('UPDATE crm.zip_files SET deleted_at=now() WHERE id=$1',[id]);return json(res,200,{ok:true});}
  if(method!=='GET')throw problem('Método no permitido.',405);
  const bytes=await unseal('files',id,r.encrypted_data,true);res.writeHead(200,{'Content-Type':r.mime_type,'Content-Length':bytes.length,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(r.filename)}`,'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'private, no-store'});res.end(bytes);
 }
 const handle=async function handle(req,res){const path=new URL(req.url,'http://localhost').pathname;if(!path.startsWith('/api/zip/'))return false;
  try{
   const method=req.method;if(method!=='GET')checkOrigin(req);
   if(path==='/api/zip/verify'&&method==='POST'){
    limited(req,'verify',100);const input=await body(req);if(!['login','prequalification','freelance','chat','referral','credit','finalize'].includes(input.action))throw problem('Formulario desconocido.');await verifyCaptcha(input.token,input.action);if(receipts.size>3000)for(const [k,v] of receipts)if(v.until<Date.now())receipts.delete(k);const receipt=randomBytes(32).toString('hex');receipts.set(receipt,{binding:binding(req),action:input.action,until:Date.now()+90000});json(res,200,{verified:true,receipt});return true;
   }
   if(path==='/api/zip/login'&&method==='POST'){
    const input=await body(req);limited(req,'login',8);await proof(req,'login',input.receipt);const name=text(input.username,100);const r=(await db.query('SELECT id,username,name,role,password_hash,active,portal_roles FROM crm.users WHERE username=$1',[name])).rows[0];const dummy='scrypt$'+'0'.repeat(32)+'$'+'0'.repeat(128);const valid=await matchesPassword(input.password,r?.password_hash||dummy);if(!r||!valid||!r.active||!portalIdentity(r,input.role)||!roles.has(input.role))throw problem('Usuario, contraseña o perfil incorrectos.',401);
    const token=randomBytes(32).toString('hex');await db.query('INSERT INTO crm.sessions(token_hash,user_id,expires_at,portal_role) VALUES($1,$2,now()+interval \'8 hours\',$3)',[digest(token),r.id,input.role]);cookie(res,token,28800);json(res,200,await state(portalIdentity(r,input.role)));return true;
   }
   if(path==='/api/zip/chat'&&method==='POST'){
    limited(req,'chat',40);let input;try{input=JSON.parse((await rawBody(req,24000)).toString('utf8'))}catch(e){if(e.status)throw e;throw problem('Consulta inválida.');}
    await proof(req,'chat',input?.receipt);json(res,200,await chat(input));return true;
   }
   const u=await user(req);
   if(path==='/api/zip/bootstrap.js'&&method==='GET'){
    const data=JSON.stringify(await state(u)).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});res.end('window.TVSBackend.initialize('+data+');');return true;
   }
   if(path==='/api/zip/state'&&method==='GET'){json(res,200,await state(u));return true;}
   if(path==='/api/zip/public'&&method==='POST'){json(res,201,await publicRecord(req,await body(req)));return true;}
   if(!u)throw problem('Inicia sesión nuevamente para guardar tus datos.',401);
   if(path==='/api/zip/portal'&&method==='POST'){
    const input=await body(req);if(!roles.has(input.role)||!u.portalRoles.includes(input.role))throw problem('No tienes acceso a este portal.',403);
    const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('tvsCRM='))?.slice(7)||'';
    await db.query('UPDATE crm.sessions SET portal_role=$2 WHERE token_hash=$1 AND user_id=$3',[digest(token),input.role,u.id]);
    json(res,200,await state({...u,role:input.role}));return true;
   }
   if(path==='/api/zip/logout'&&method==='POST'){const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('tvsCRM='))?.slice(7)||'';await db.query('DELETE FROM crm.sessions WHERE token_hash=$1',[digest(token)]);cookie(res,'',0);json(res,200,{ok:true});return true;}
   if(path.startsWith('/api/zip/whatsapp/')){if(method!=='GET')limited(req,'whatsapp',120);return await whatsapp.handle(req,res,u,path,method==='POST'?await body(req):{});}
   if(path.startsWith('/api/zip/files/')){await files(req,res,u,path,method);return true;}
   if(path==='/api/zip/save'&&method==='POST'){
    const input=await body(req);if(input.kind==='setting'){json(res,200,await transaction(c=>updateSetting(c,u,input)));return true;}
    if(!Object.values(collections).includes(input.bucket)||!Array.isArray(input.changes)||input.changes.length>200)throw problem('Solicitud inválida.');
    const result=await transaction(async c=>{const out=[];for(const change of [...input.changes].sort((a,b)=>String(a.id).localeCompare(String(b.id))))out.push(await updateRecord(c,u,input.bucket,change));return out;});json(res,200,{changes:result});return true;
   }
   throw problem('Ruta no encontrada.',404);
  }catch(e){const status=e.status||(e.code==='23505'?409:500);if(status===500)console.error('ZIP_DATA_ERROR',e.code||e.message);json(res,status,{error:status===500?'No se pudo guardar en el servidor. Tus cambios no han sido confirmados.':e.code==='23505'?'El registro ya existe. Revisa usuario, DPI o código.':e.message});return true;}
 };
 handle.whatsapp=whatsapp;return handle;
}
