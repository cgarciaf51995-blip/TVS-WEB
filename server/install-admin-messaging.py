"""Install admin-only message deletion and configurable freelance access recipient."""
from pathlib import Path
import hashlib,json,os,shutil,subprocess,time,urllib.request,urllib.error
root=Path('/opt/tvs');source=Path(__file__).resolve().parent.parent
files=['server/zip-data-api.mjs', 'server/whatsapp.mjs', 'dist/moto-crm.html', 'dist/portal-gys-v6.html', 'dist/whatsapp-admin.html', 'dist/assets/js/whatsapp-inbox.js']
expected={'server/zip-data-api.mjs': '108c6daa5380db09a8f8fd83062f262a36a52bd4', 'server/whatsapp.mjs': '0aa8abf6ca14f421109e6e1137a54e99a31fd63f', 'dist/moto-crm.html': 'd2b1b5613ced20e951f1356343f41bcb8a40aad7', 'dist/portal-gys-v6.html': 'a6779866122fdce106aadff5aca36bc3fbf96320', 'dist/assets/js/whatsapp-inbox.js': '6bfaa87bf1bf49df96319233c4a5df9999c542bc', 'dist/whatsapp-admin.html': '47c19b779ae21c117c313e3d7026642aa2a6191d'}
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
for f,h in expected.items():assert blob((root/f).read_bytes()) in {h,blob((source/f).read_bytes())},'Hay cambios adicionales en '+f
for f in files:
 if f.endswith(('.mjs','.js')):subprocess.run(['node','--check',str(source/f)],check=True)
subprocess.run(['node','--test','tests/whatsapp-ui.test.cjs','tests/paperwork.test.cjs','tests/portal-access.test.mjs','tests/zip-data.test.mjs','tests/security.test.mjs','tests/whatsapp.test.mjs','tests/pdf-images.test.cjs','tests/model-year-prices.test.cjs','tests/products-360.test.mjs'],cwd=source,check=True)
backup=Path('/var/backups/tvs')/('admin-messaging-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700)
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
 for f in files:
  if f.startswith('dist/'):assert fetch(f[5:])==(source/f).read_bytes(),f
 assert fetch('api/security/public')==captcha
 assert (root/'dist/portal-gys-v6.html').read_bytes()==(source/'dist/portal-gys-v6.html').read_bytes()
 assert (root/'server/security.mjs').read_bytes()==security
 print('ADMIN_MESSAGING_DEPLOY_VERIFIED; respaldo:',backup,flush=True)
except Exception:
 for f in files:
  if existed[f]:shutil.copy2(backup/f,root/f)
  elif (root/f).exists():(root/f).unlink()
 subprocess.run(['systemctl','restart','tvs'],check=False)
 raise
