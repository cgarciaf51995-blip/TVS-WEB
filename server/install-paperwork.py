"""Install paperwork corrections with backup and rollback; preserve design and security."""
from pathlib import Path
import hashlib,json,os,shutil,subprocess,time,urllib.request,urllib.error
root=Path('/opt/tvs');source=Path(__file__).resolve().parent.parent
files=['server/zip-data-api.mjs','dist/assets/js/model-year-prices.js','dist/assets/js/paperwork.js','dist/portal-gys-v6.html']
expected={'server/zip-data-api.mjs':'8809c9cd4119630ab3b45164531513c5b58e8226','dist/assets/js/model-year-prices.js':'a222bdef989d75eb7dd575f3e9f3603286ddff7a','dist/portal-gys-v6.html':'0e21be4d7b1814d48d3bec5fd7fcb6031cef76e7'}
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
for f,h in expected.items():assert blob((root/f).read_bytes()) in {h,blob((source/f).read_bytes())},'Hay cambios adicionales en '+f
for f in files:
 if f.endswith(('.mjs','.js')):subprocess.run(['node','--check',str(source/f)],check=True)
subprocess.run(['node','--test','tests/paperwork.test.cjs','tests/portal-access.test.mjs','tests/zip-data.test.mjs','tests/security.test.mjs','tests/whatsapp.test.mjs','tests/pdf-images.test.cjs','tests/model-year-prices.test.cjs','tests/products-360.test.mjs'],cwd=source,check=True)
backup=Path('/var/backups/tvs')/('paperwork-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700)
existed={f:(root/f).exists() for f in files}
for f in files:
 if existed[f]:dst=backup/f;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/f,dst)
portal=(root/'dist/portal-gys-v6.html').read_bytes();security=(root/'server/security.mjs').read_bytes()
def fetch(path):
 with urllib.request.urlopen('https://tvssancris.com/'+path+'?access_check='+str(time.time_ns()),timeout=20) as r:return r.read()
assert portal.replace(b'assets/js/model-year-prices.js?v=20261202\"',b'assets/js/model-year-prices.js?v=20261202-2\"')==(source/'dist/portal-gys-v6.html').read_bytes(),'Cambios de diseño no previstos'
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
 assert (root/'dist/portal-gys-v6.html').read_bytes()==(source/'dist/portal-gys-v6.html').read_bytes()
 assert (root/'server/security.mjs').read_bytes()==security
 print('PAPERWORK_DEPLOY_VERIFIED; respaldo:',backup,flush=True)
except Exception:
 for f in files:
  if existed[f]:shutil.copy2(backup/f,root/f)
  elif (root/f).exists():(root/f).unlink()
 subprocess.run(['systemctl','restart','tvs'],check=False)
 raise
