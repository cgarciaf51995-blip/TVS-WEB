/* Multi-portal profiles. Authorization and role changes are confirmed by the server. */
(function(){
'use strict';
const roles=['admin','gerencia','vendedor','freelance'];
const labels={admin:'Administración',gerencia:'Gerencia',vendedor:'Vendedor',freelance:'Freelance'};
function accesses(u){return u?.role==='admin'?roles:roles.filter(r=>r===u?.role||u?.portalRoles?.includes(r));}
let switching=false;
async function switchPortal(role){
 const backend=window.TVSBackend,user=backend?.user;
 if(!user||!user.portalRoles?.includes(role)){alert('No tenés acceso a este portal.');return;}
 if(switching)return;switching=true;
 try{
  await backend.flush();const response=await fetch('/api/zip/portal',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({role})});
  const data=await response.json();if(!response.ok)throw Error(data.error||'No se pudo cambiar de portal.');
  backend.initialize(data);if(typeof closeWorkspace==='function')closeWorkspace();
  window.showPortal(data.user.role,data.user.username);
 }catch(error){alert(error.message);updateSwitcher();}finally{switching=false;}
}
function updateSwitcher(){
 const user=window.TVSBackend?.user,host=document.querySelector('#portal .portal-user');
 document.getElementById('portalAccessSwitcher')?.remove();if(!user||!host||!Array.isArray(user.portalRoles)||user.portalRoles.length<2)return;
 const label=document.createElement('label');label.id='portalAccessSwitcher';label.textContent='Portal: ';
 const select=document.createElement('select');select.setAttribute('aria-label','Cambiar de portal');
 for(const role of user.portalRoles){if(!roles.includes(role))continue;const option=document.createElement('option');option.value=role;option.textContent=labels[role];select.append(option);}
 select.value=user.role;select.addEventListener('change',()=>switchPortal(select.value));label.append(select);host.prepend(label);
}
const show=window.showPortal;
if(typeof show==='function')window.showPortal=function(){show.apply(this,arguments);updateSwitcher();};
const login=window.openLogin;
if(typeof login==='function')window.openLogin=function(role){const user=window.TVSBackend?.user;if(user?.portalRoles?.includes(role)){void switchPortal(role);return;}return login.apply(this,arguments);};
window.showAdminUsers=function(){
 const rows=getPortalUsers();openWorkspace('Gestionar usuarios',`<div style="display:flex;justify-content:flex-end;margin-bottom:15px"><button class="portal-primary" onclick="showAdminUserForm()">+ Crear usuario</button></div><div class="portal-table-wrap"><table class="portal-table"><thead><tr><th>Usuario</th><th>Nombre</th><th>Perfil principal</th><th>Portales permitidos</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${rows.length?rows.map(u=>`<tr><td><strong>${esc(u.username)}</strong></td><td>${esc(u.name||'-')}</td><td>${esc(labels[u.role]||u.role)}</td><td>${accesses(u).map(r=>esc(labels[r])).join(' · ')}</td><td>${u.blocked?'Bloqueado':'Activo'}</td><td><button class="portal-secondary" onclick="showAdminUserForm('${esc(u.id)}')">Editar</button> <button class="portal-secondary" onclick="toggleAdminUser('${esc(u.id)}')">${u.blocked?'Activar':'Bloquear'}</button> <button class="portal-secondary" onclick="deleteAdminUser('${esc(u.id)}')">Eliminar</button></td></tr>`).join(''):'<tr><td colspan="6">No hay usuarios.</td></tr>'}</tbody></table></div>`);
};
window.showAdminUserForm=function(id=''){
 const u=getPortalUsers().find(x=>String(x.id)===String(id))||{},primary=u.role||'vendedor';
 openWorkspace(id?'Editar usuario y accesos':'Crear usuario',`<form class="portal-form" id="adminUserForm"><input type="hidden" name="id" value="${esc(u.id||'')}"><div class="portal-field"><label>Nombre completo *</label><input name="name" required maxlength="200" value="${esc(u.name||'')}"></div><div class="portal-field"><label>Perfil principal *</label><select name="role">${roles.map(r=>`<option value="${r}" ${primary===r?'selected':''}>${labels[r]}</option>`).join('')}</select></div><fieldset class="portal-field full portal-access-fields"><legend>Portales a los que tiene acceso</legend><p>Podés asignar varios. El perfil principal siempre conserva su acceso. Administración puede entrar a todos.</p>${roles.map(r=>`<label><input type="checkbox" name="portalRoles" value="${r}" ${accesses({...u,role:primary}).includes(r)?'checked':''}> ${labels[r]}</label>`).join('')}</fieldset><div class="portal-field"><label>Usuario *</label><input name="username" required minlength="3" maxlength="100" value="${esc(u.username||'')}"></div><div class="portal-field"><label>${id?'Nueva contraseña (opcional)':'Contraseña *'}</label><input name="password" type="password" minlength="16" maxlength="200" autocomplete="new-password" ${id?'':'required'}><small>${id?'Dejala vacía para conservar la contraseña actual.':'Mínimo 16 caracteres.'}</small></div><div class="form-actions"><button type="button" class="portal-secondary" onclick="showAdminUsers()">Cancelar</button><button class="portal-primary" type="submit">Guardar usuario y accesos</button></div></form>`);
 const form=document.getElementById('adminUserForm');
 function sync(){const role=form.elements.role.value;form.querySelectorAll('[name="portalRoles"]').forEach(box=>{box.disabled=role==='admin'||box.value===role;if(box.disabled)box.checked=true;});}
 form.elements.role.addEventListener('change',sync);sync();
 form.onsubmit=async event=>{
  event.preventDefault();if(!form.reportValidity())return;const f=new FormData(form),rows=getPortalUsers(),uid=f.get('id')||String(Date.now()),username=String(f.get('username')).trim(),role=f.get('role');
  if(rows.some(x=>x.username===username&&String(x.id)!==String(uid))){alert('Ese nombre de usuario ya existe.');return;}
  const permitted=roles.filter(r=>role==='admin'||r===role||form.querySelector(`[name="portalRoles"][value="${r}"]`).checked);
  const item={...u,id:uid,name:String(f.get('name')).trim(),role,portalRoles:permitted,username,password:f.get('password'),blocked:!!u.blocked};
  const pos=rows.findIndex(x=>String(x.id)===String(uid));if(pos>=0)rows[pos]=item;else rows.unshift(item);
  const submit=form.querySelector('[type="submit"]');submit.disabled=true;
  try{savePortalUsers(rows);await TVSBackend.flush();await TVSBackend.refresh();showAdminUsers();}catch(error){alert(error.message);}finally{submit.disabled=false;}
 };
};
const style=document.createElement('style');style.textContent=`#portalAccessSwitcher{display:flex;align-items:center;gap:6px;font-size:13px;white-space:nowrap}#portalAccessSwitcher select{max-width:170px;padding:8px;border:1px solid #b8cbe7;border-radius:8px;background:#fff;color:#102e60}.portal-user{flex-wrap:wrap}.portal-access-fields{border:1px solid #c8d5e8;border-radius:12px;padding:18px!important;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.portal-access-fields legend{font-weight:800;padding:0 6px}.portal-access-fields p{grid-column:1/-1;margin:0 0 5px}.portal-access-fields label{display:flex!important;align-items:center;gap:10px}.portal-access-fields input{width:20px!important;height:20px!important;flex:none}@media(max-width:600px){.portal-access-fields{grid-template-columns:1fr}#portalAccessSwitcher select{max-width:135px}}`;
 document.head.append(style);window.TVSPortalAccess={switchPortal,accesses};
})();
