"""Install seller QR reconnection and restrict CRM settings, with backup and rollback."""
from pathlib import Path
import hashlib,json,os,shutil,subprocess,time,urllib.request,urllib.error
root=Path('/opt/tvs');source=Path(__file__).resolve().parent.parent
files=['server/zip-data-api.mjs', 'server/whatsapp.mjs', 'dist/moto-crm.html', 'dist/whatsapp-admin.html', 'dist/assets/js/whatsapp-inbox.js', 'dist/assets/css/whatsapp-inbox.css']
expected={'server/zip-data-api.mjs': 'dc2def2fc5102f9d4691b9e4bd1850c74930f404', 'server/whatsapp.mjs': 'd975bb4df9aa76c1007f77beadc91782c7e9fc22', 'dist/moto-crm.html': 'c3979e6c671f1026158d9bcca7fe48a47bfec47a', 'dist/whatsapp-admin.html': '04619bf054547bed2087cf4da06a1bdb31e4560a', 'dist/assets/js/whatsapp-inbox.js': 'c86884584d38673d2d721302560d24a00b76f29e', 'dist/assets/css/whatsapp-inbox.css': '7bfd66f87fd80ae88d98e8bebcab47b21587d4f7'}
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
for f,h in expected.items():assert blob((root/f).read_bytes()) in {h,blob((source/f).read_bytes())},'Hay cambios adicionales en '+f
for f in files:
 if f.endswith(('.mjs','.js')):subprocess.run(['node','--check',str(source/f)],check=True)
subprocess.run(['node','--test','tests/whatsapp-ui.test.cjs','tests/paperwork.test.cjs','tests/portal-access.test.mjs','tests/zip-data.test.mjs','tests/security.test.mjs','tests/whatsapp.test.mjs','tests/pdf-images.test.cjs','tests/model-year-prices.test.cjs','tests/products-360.test.mjs'],cwd=source,check=True)
backup=Path('/var/backups/tvs')/('whatsapp-qr-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700)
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
 assert (root/'dist/portal-gys-v6.html').read_bytes()==portal
 assert (root/'server/security.mjs').read_bytes()==security
 print('WHATSAPP_QR_DEPLOY_VERIFIED; respaldo:',backup,flush=True)
except Exception:
 for f in files:
  if existed[f]:shutil.copy2(backup/f,root/f)
  elif (root/f).exists():(root/f).unlink()
 subprocess.run(['systemctl','restart','tvs'],check=False)
 raise
