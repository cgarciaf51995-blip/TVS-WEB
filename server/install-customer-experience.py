"""Publish labels, account-scoped alerts and the San Cristobal welcome without a restart."""
from pathlib import Path
import hashlib,json,os,shutil,subprocess,time,urllib.request

root=Path('/opt/tvs')
source=Path(__file__).resolve().parent.parent
files=['dist/assets/js/customer-experience.js','dist/assets/js/welcome.js','dist/assets/css/customer-experience.css','dist/assets/tvs-welcome-logo.svg','dist/assets/js/supabase-bridge.js','dist/moto-crm.html','dist/portal-gys-v6.html','dist/index.html','index.html']
expected={
 'dist/portal-gys-v6.html':'a6dcbf30d6197c862ea8b7210942f70c1da938aa3a14e1b78ebe1d4e489a06c3',
 'dist/moto-crm.html':'8d4673932f34eda9f4461a0ad07b8ddcf94204c1624f6c6d7904126107fcd94f',
 'dist/assets/js/supabase-bridge.js':'7e2560a3b720d32b6d2993bd11e143254bfb160704791b9772cbeb27405be346',
 'index.html':'68655adb246230fcf4c8b73efafe33144c6531ac2d066287846b90cb0d4409e3',
 'dist/index.html':'5234adcb2ea5d5c2f73c70761d3282f0610c55d8daf1462ca6df4fe66f983af5',
}
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for name in files:
 target=root/name
 if target.exists():assert digest(target) in {expected.get(name),digest(source/name)},'Hay cambios adicionales en '+name
 if name.endswith('.js'):subprocess.run(['node','--check',str(source/name)],check=True)
protected=[Path('/etc/tvs-localdb.env'),root/'server/security.mjs',root/'server/zip-data-api.mjs',Path('/var/lib/tvs/zip-data.key')]
protected_hashes={str(p):digest(p) for p in protected}
existed={name:(root/name).exists() for name in files}
backup=Path('/var/backups/tvs')/('customer-experience-'+time.strftime('%Y%m%d-%H%M%S'))
backup.mkdir(mode=0o700)
for name in files:
 if existed[name]:dst=backup/name;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,dst)
def fetch(path):
 with urllib.request.urlopen('https://tvssancris.com/'+path+'?experience_check='+str(time.time_ns()),timeout=25) as r:return r.read()
state=json.loads(fetch('api/zip/state'))
security=fetch('api/security/public')
try:
 for name in files:
  target=root/name;target.parent.mkdir(parents=True,exist_ok=True)
  temp=target.with_suffix(target.suffix+'.experience-new');temp.write_bytes((source/name).read_bytes());temp.chmod(0o644);os.replace(temp,target)
 for name in files:
  if name.startswith('dist/'):assert fetch(name[5:])==(source/name).read_bytes(),name
 assert json.loads(fetch('api/zip/state'))==state,'La configuración pública cambió'
 assert fetch('api/security/public')==security,'La seguridad de formularios cambió'
 assert {str(p):digest(p) for p in protected}==protected_hashes,'Una configuración protegida cambió'
 (backup/'verification.json').write_text(json.dumps({'files':files,'sha256':{name:digest(root/name) for name in files},'database_connection_unchanged':True,'security_unchanged':True,'service_restarted':False},indent=2))
 print('CUSTOMER_EXPERIENCE_DEPLOY_VERIFIED; respaldo:',backup,flush=True)
except Exception:
 for name in files:
  if existed[name]:shutil.copy2(backup/name,root/name)
  elif (root/name).exists():(root/name).rename((root/name).with_suffix((root/name).suffix+'.disabled'))
 raise
