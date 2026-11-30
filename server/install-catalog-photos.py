"""Install verified original TVS photographs and pending-price UI; no service restart."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import hashlib,json,os,shutil,time,urllib.request
root=Path('/opt/tvs');source=Path(__file__).resolve().parent.parent
manifest=json.loads((source/'data/tvs-catalog-20261130.json').read_text())
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
name='dist/portal-gys-v6.html';old=(root/name).read_bytes();new=(source/name).read_bytes()
assert blob(old) in {'af470b47f922c21f50b4a6662d8bb1ebbfb13e72',blob(new)},'La página instalada cambió. No se sobrescribió.'
assert new==(source/'public/portal-gys-v6.html').read_bytes()
backup=Path('/var/backups/tvs')/('catalog-photos-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700);shutil.copy2(root/name,backup/'portal-gys-v6.html')
def asset(a):
 assert a['source'].startswith('https://guatemala.tvsmotor.com/o/commerce-media/')
 assert a['path'].startswith('/assets/catalog/tvs-20261130/') and '..' not in a['path']
 target=root/'dist'/a['path'].lstrip('/');target.parent.mkdir(parents=True,exist_ok=True)
 if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest()==a['sha256']:return
 with urllib.request.urlopen(a['source'],timeout=60) as r:data=r.read()
 assert hashlib.sha256(data).hexdigest()==a['sha256'],'La fotografía original cambió: '+a['path']
 temp=target.with_suffix('.tmp');temp.write_bytes(data);temp.chmod(0o644);os.replace(temp,target)
with ThreadPoolExecutor(max_workers=6) as pool:list(pool.map(asset,manifest['assets']))
def fetch(path):
 with urllib.request.urlopen('https://tvssancris.com/'+path+'?catalog_check='+str(time.time_ns()),timeout=30) as r:return r.read()
captcha=fetch('api/security/public')
try:
 temp=(root/name).with_suffix('.catalog-new');temp.write_bytes(new);temp.chmod(0o644);os.replace(temp,root/name)
 assert fetch('portal-gys-v6.html')==new
 for a in manifest['assets']:assert hashlib.sha256(fetch(a['path'].lstrip('/'))).hexdigest()==a['sha256']
 assert fetch('api/security/public')==captcha
 print('CATALOG_PHOTOS_VERIFIED',len(manifest['assets']),'originales; respaldo:',backup)
except Exception:
 shutil.copy2(backup/'portal-gys-v6.html',root/name);raise
