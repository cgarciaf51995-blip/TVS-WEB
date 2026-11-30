"""Publish the four catalog categories without restarting the CRM or WhatsApp."""
from pathlib import Path
import hashlib,os,shutil,time,urllib.request
root=Path('/opt/tvs');source=Path(__file__).resolve().parent.parent;name='dist/portal-gys-v6.html'
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
new=(source/name).read_bytes();old=(root/name).read_bytes()
assert blob(old) in {'18c3fe679eb05f5677c2d463b872e28191491537',blob(new)},'Hay otros cambios en la página instalada. No se sobrescribió nada.'
assert new==(source/'public/portal-gys-v6.html').read_bytes()
for text in ['MOTOCICLETA','SCOOTER','SEMIAUTOMÁTICOS','VEHÍCULOS DE 3 RUEDAS']:assert text.encode() in new
backup=Path('/var/backups/tvs')/('catalog-categories-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700);shutil.copy2(root/name,backup/'portal-gys-v6.html')
def fetch(path):
 with urllib.request.urlopen('https://tvssancris.com/'+path+'?category_check='+str(time.time_ns()),timeout=30) as r:return r.read()
captcha=fetch('api/security/public')
try:
 tmp=(root/name).with_suffix('.categories-new');tmp.write_bytes(new);tmp.chmod(0o644);os.replace(tmp,root/name)
 assert fetch('portal-gys-v6.html')==new
 assert fetch('api/security/public')==captcha
 print('CATALOG_CATEGORIES_DEPLOY_VERIFIED; respaldo:',backup)
except Exception:
 shutil.copy2(backup/'portal-gys-v6.html',root/name);raise
