import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createHash,scryptSync} from 'node:crypto';
import {createZipDataAPI,assignedPortals,portalIdentity,validatePortalAssignments} from '../server/zip-data-api.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const pass='Test-password-123456',salt='1'.repeat(32),password_hash=`scrypt$${salt}$${scryptSync(pass,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')}`;
const all=['admin','gerencia','vendedor','freelance'];
function fixture(){
 const accounts=new Map([
 ['admin',{id:'11111111-1111-4111-a111-111111111111',username:'admin',name:'Admin',role:'admin',active:true,password_hash,updated_at:new Date('2026-01-01')}],
 ['sales',{id:'22222222-2222-4222-a222-222222222222',username:'sales',name:'Sales',role:'vendedor',portal_roles:['vendedor','freelance'],active:true,password_hash,updated_at:new Date('2026-01-01')}]
 ]),sessions=new Map(),settings=new Map();
 const query=async(sql,v=[])=>{
  const out=rows=>({rows,rowCount:rows.length});
  if(/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)||sql.startsWith('SELECT pg_advisory'))return out([]);
  if(sql.startsWith('SELECT u.id,u.username')){const session=sessions.get(v[0]),a=session&&[...accounts.values()].find(a=>a.id===session.user_id);return out(a?.active?[{...a,portal_role:session.portal_role}]:[]);}
  if(sql.startsWith('SELECT id,username,name,role,password_hash'))return out(accounts.has(v[0])?[{...accounts.get(v[0])}]:[]);
  if(sql.startsWith('INSERT INTO crm.sessions')){sessions.set(v[0],{user_id:v[1],portal_role:v[2]});return out([]);}
  if(sql.startsWith('UPDATE crm.sessions SET portal_role')){const row=sessions.get(v[0]);if(row?.user_id===v[2])row.portal_role=v[1];return out([]);}
  if(sql.startsWith('DELETE FROM crm.sessions WHERE user_id=')){for(const [k,s] of sessions)if(s.user_id===v[0])sessions.delete(k);return out([]);}
  if(sql==='SELECT key,value,version FROM crm.zip_settings')return out([...settings.values()]);
  if(sql.startsWith('SELECT bucket,record_id'))return out([]);
  if(sql.startsWith('SELECT id,username,name,role,active,updated_at'))return out(sql.includes('WHERE id=')?[...accounts.values()].filter(a=>a.id===v[0]):[...accounts.values()]);
  if(sql.startsWith('INSERT INTO crm.users(id')){let a=[...accounts.values()].find(a=>a.id===v[0]);if(!a)throw Error('unexpected creation');a={...a,username:v[1],name:v[2],role:v[3],password_hash:v[6]||a.password_hash,active:v[5],portal_roles:v[7],updated_at:new Date(a.updated_at.getTime()+1000)};accounts.set(a.username,a);return out([a]);}
  if(sql.startsWith('INSERT INTO crm.freelance_profiles'))return out([]);
  throw Error('Unhandled test query '+sql);
 };
 const db={query,pool:{connect:async()=>({query,release(){}})}};
 const api=createZipDataAPI(db,{verifyCaptcha:async()=>{},env:{PUBLIC_ORIGIN:'http://localhost'}});
 async function request(path,body,token){const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=body?'POST':'GET';req.url='/api/zip/'+path;req.headers=token?{cookie:'tvsCRM='+token}:{};req.socket={remoteAddress:'127.0.0.1'};const res={writeHead(s){this.status=s},setHeader(k,v){(this.headers??={})[k]=v},end(v){this.data=JSON.parse(v)}};await api(req,res);return res;}
 async function login(username,role){const res=await request('login',{username,password:pass,role});return {...res,token:res.headers?.['Set-Cookie']?.match(/tvsCRM=([^;]+)/)?.[1]};}
 return{request,login,accounts,sessions};
}
test('legacy accounts retain only their primary portal; admins get all four',()=>{assert.deepEqual(assignedPortals({role:'vendedor'}),['vendedor']);assert.deepEqual(assignedPortals({role:'admin'}),all);assert.equal(portalIdentity({role:'freelance'},'admin'),null);assert.throws(()=>validatePortalAssignments(['invented'],'vendedor'));});
test('admin can authenticate through each portal without exposing password hashes',async()=>{const f=fixture();for(const role of all){const r=await f.login('admin',role);assert.equal(r.status,200);assert.equal(r.data.user.role,role);assert.equal(r.data.user.accountRole,'admin');assert.deepEqual(r.data.user.portalRoles,all);assert.ok(!JSON.stringify(r.data).includes(password_hash));}});
test('multiple portals work, forged portal requests fail, and context survives reload',async()=>{const f=fixture(),r=await f.login('sales','freelance');assert.equal(r.status,200);assert.equal((await f.login('sales','admin')).status,401);assert.equal((await f.request('portal',{role:'admin'},r.token)).status,403);const changed=await f.request('portal',{role:'vendedor'},r.token);assert.equal(changed.data.user.role,'vendedor');assert.equal((await f.request('state',null,r.token)).data.user.role,'vendedor');assert.equal((await f.request('portal',{role:'gerencia'})).status,401);});
test('only admins assign portals; revocation invalidates existing sessions',async()=>{const f=fixture(),a=await f.login('admin','admin'),s=await f.login('sales','freelance');let state=await f.request('state',null,a.token);const row=JSON.parse(state.data.values.tvsPortalUsers).find(x=>x.username==='sales');const change={id:row.id,version:state.data.versions['users:'+row.id],payload:{...row,portalRoles:['vendedor']}};assert.equal((await f.request('save',{bucket:'users',changes:[change]},s.token)).status,403);assert.equal((await f.request('save',{bucket:'users',changes:[change]},a.token)).status,200);assert.equal((await f.request('portal',{role:'vendedor'},s.token)).status,401);assert.equal((await f.login('sales','freelance')).status,401);assert.equal((await f.login('sales','vendedor')).status,200);});
