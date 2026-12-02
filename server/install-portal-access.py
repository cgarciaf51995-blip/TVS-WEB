"""Install multi-portal access without changing account assignments or site design."""
from pathlib import Path
import hashlib,json,os,shutil,subprocess,time,urllib.request,urllib.error
root=Path('/opt/tvs');source=Path(__file__).resolve().parent.parent
files=['server/zip-data-api.mjs','dist/assets/js/model-year-prices.js','dist/assets/js/portal-access.js']
expected={'server/zip-data-api.mjs':'1d317700eb3060e3277bae09f53ed2417c48e4c9','dist/assets/js/model-year-prices.js':'9ff0bff4cbfbdeefe49600229822c9601400714d'}
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
for f,h in expected.items():assert blob((root/f).read_bytes()) in {h,blob((source/f).read_bytes())},'Hay cambios adicionales en '+f
for f in files:subprocess.run(['node','--check',str(source/f)],check=True)
subprocess.run(['node','--test','tests/portal-access.test.mjs','tests/zip-data.test.mjs','tests/security.test.mjs','tests/whatsapp.test.mjs','tests/pdf-images.test.cjs','tests/model-year-prices.test.cjs','tests/products-360.test.mjs'],cwd=source,check=True)
pid=subprocess.check_output(['systemctl','show','tvs','--property=MainPID','--value'],text=True).strip();assert pid!='0'
env=dict(os.environ)
for entry in Path('/proc/'+pid+'/environ').read_bytes().split(b'\0'):
 if b'=' in entry:
  k,v=entry.split(b'=',1);env[k.decode()]=v.decode()
probe="""import {createRequire} from 'node:module';const {Pool}=createRequire('/opt/tvs/package.json')('pg');const p=new Pool({connectionString:process.env.DATABASE_URL,max:1});try{const r=await p.query("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='crm' AND ((table_name='users' AND column_name='portal_roles') OR (table_name='sessions' AND column_name='portal_role'))");if(r.rowCount!==2)throw Error('Falta la migración de accesos');}finally{await p.end();}"""
subprocess.run(['runuser','-u','tvs','--','node','--input-type=module','-e',probe],cwd=root,env=env,check=True)
backup=Path('/var/backups/tvs')/('portal-access-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700)
existed={f:(root/f).exists() for f in files}
for f in files:
 if existed[f]:dst=backup/f;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/f,dst)
portal=(root/'dist/portal-gys-v6.html').read_bytes();security=(root/'server/security.mjs').read_bytes()
def fetch(path):
 with urllib.request.urlopen('https://tvssancris.com/'+path+'?access_check='+str(time.time_ns()),timeout=20) as r:return r.read()
captcha=fetch('api/security/public')
try:
 for f in files:
  target=root/f;target.parent.mkdir(parents=True,exist_ok=True);tmp=target.with_suffix('.portal-new');tmp.write_bytes((source/f).read_bytes());tmp.chmod(0o644);os.replace(tmp,target)
 subprocess.run(['systemctl','restart','tvs'],check=True)
 healthy=False
 for attempt in range(15):
  try:
   assert json.loads(fetch('api/zip/state')).get('project')=='wvhzqukukzzwoevbgare';healthy=True;break
  except Exception:time.sleep(1)
 assert healthy,'No se confirmó el servicio'
 for f in files[1:]:assert fetch(f[5:])==(source/f).read_bytes(),f
 assert fetch('api/security/public')==captcha
 assert (root/'dist/portal-gys-v6.html').read_bytes()==portal
 assert (root/'server/security.mjs').read_bytes()==security
 print('PORTAL_ACCESS_DEPLOY_VERIFIED; respaldo:',backup,flush=True)
except Exception:
 for f in files:
  if existed[f]:shutil.copy2(backup/f,root/f)
  elif (root/f).exists():(root/f).unlink()
 subprocess.run(['systemctl','restart','tvs'],check=False)
 raise
