"""Inject the lightweight static visual account guard into generated Lite pages.
Terms and migration/help remain public. Only the four known origins activate the guard.
"""
from pathlib import Path
import re,sys,shutil
root=Path(sys.argv[1])
src=Path(__file__).with_name('site-gate-v6.js')
assert root.is_dir() and (root/'index.html').is_file()
shutil.copyfile(src,root/'site-gate-v6.js')
tag='<script src="/site-gate-v6.js?v=1"></script>'
def inject(s):
 if tag not in s:
  pattern=r'<head(?:\s[^>]*)?>'
  match=re.search(pattern,s,re.I)
  if not match:match=re.search(r'<html(?:\s[^>]*)?>',s,re.I)
  if not match:match=re.search(r'<!doctype[^>]*>',s,re.I)
  pos=match.end() if match else 0
  s=s[:pos]+tag+s[pos:]
 if 'async function savedAccount(){if(sessionCache!==null)' in s:
  s=s.replace('async function savedAccount(){if(sessionCache!==null)','async function savedAccount(){if(window.hlSiteGate)return window.hlSiteGate.savedAccount();if(sessionCache!==null)',1)
 if 'async function persistAccount(value){sessionCache=value;' in s:
  s=s.replace('async function persistAccount(value){sessionCache=value;','async function persistAccount(value){if(window.hlSiteGate)return window.hlSiteGate.persistChatAccount(value);sessionCache=value;',1)
 return s
files=[root/'index.html']+list((root/'games').rglob('*.html'))
for fp in files:
 if fp.name.endswith('credits.html'):continue
 with fp.open('r',encoding='utf-8',newline='') as f:old=f.read()
 new=inject(old)
 if new!=old:
  with fp.open('w',encoding='utf-8',newline='') as f:f.write(new)
print(f'Site account gate: {len(files)} pages scanned')
