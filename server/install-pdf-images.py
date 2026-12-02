"""Repair transparent photographs in technical PDFs without restarting services."""
from pathlib import Path
import hashlib,os,shutil,time,urllib.request,subprocess
root=Path('/opt/tvs');source=Path(__file__).resolve().parent.parent
files=['dist/assets/js/pdf-images.js','dist/assets/js/model-year-prices.js']
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
portal=(root/'dist/portal-gys-v6.html').read_bytes()
assert blob(portal)=='0e21be4d7b1814d48d3bec5fd7fcb6031cef76e7','La página instalada cambió; revisar antes de publicar.'
assert blob((root/files[-1]).read_bytes()) in {'522c3cf2126f3c2db6dc135c12d88f4f1cd8814d',blob((source/files[-1]).read_bytes())},'El módulo de años cambió; revisar antes de publicar.'
subprocess.run(['node','--check',str(source/files[0])],check=True)
backup=Path('/var/backups/tvs')/('pdf-images-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700)
existed={f:(root/f).exists() for f in files}
for f in files:
 if existed[f]:p=backup/f;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/f,p)
def fetch(path):
 with urllib.request.urlopen('https://tvssancris.com/'+path+'?pdf_image_check='+str(time.time_ns()),timeout=30) as r:return r.read()
captcha=fetch('api/security/public')
try:
 for f in files:
  target=root/f;target.parent.mkdir(parents=True,exist_ok=True);tmp=target.with_suffix('.pdf-new');tmp.write_bytes((source/f).read_bytes());tmp.chmod(0o644);os.replace(tmp,target)
 for f in files:assert fetch(f[5:])==(source/f).read_bytes(),f
 assert (root/'dist/portal-gys-v6.html').read_bytes()==portal
 assert fetch('api/security/public')==captcha
 print('PDF_IMAGES_DEPLOY_VERIFIED; respaldo:',backup)
except Exception:
 for f in files:
  if existed[f]:shutil.copy2(backup/f,root/f)
  elif (root/f).exists():(root/f).unlink()
 raise
