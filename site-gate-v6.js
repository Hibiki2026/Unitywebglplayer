/* Hib & Link: common account access gate. This is a static-site UI gate, not a protected asset server. */
(()=>{
'use strict';
const rooms={
 'hibiki-mini-games-lite.onrender.com':'mini',
 'hibiki-workshop-lite.onrender.com':'workshop',
 'hibiki-game-hub-lite.onrender.com':'gamehub',
 'hibiki-link-library-lite.onrender.com':'library'
};
const room=rooms[location.hostname];if(!room)return;
try{if(window.top!==window&&window.top.location.origin===location.origin&&window.top.hlSiteGate)return}catch(e){}
if(window.hlSiteGate)return;
const KEY='hl-chat-account-session-v2',DB='hiblink-chat-session-v3',URL='https://script.google.com/macros/s/AKfycbx65kL6Fe4Q-3ovMdglOvOUlFOGMZO5QMoFyQnVo82vP8PjmYpS4sHuhePXQGZ4XRr9sA/exec?mode=sitegate&embed=1&room='+room;
const WARM_KEY='hl-site-recent-check-v6',WARM_MS=90000,MAX_GRACE=120000;
const root=document.documentElement,uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
let current=null,screen,frame,source,origin,nonce,warning,account,back,locked=true,lastValid=0,verified=false,allowed=false,opening=false,device=uid(),generation=0,bootTimer=0,retryTimer=0,observer,priorInert=new Set();
try{device=localStorage.getItem('hl-site-device-v6')||device;localStorage.setItem('hl-site-device-v6',device)}catch(e){}
const tokenOK=v=>typeof v==='string'&&v.length<=600&&(!v||/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v));
let lastNickname='',pendingLogout=false,warmBoot=false,chatLink=null,autoChat=new URLSearchParams(location.search).get('chat')==='1';
const sessionProof=t=>t.split('.')[1]?.slice(-24)||'';
function clearWarm(){try{sessionStorage.removeItem(WARM_KEY)}catch(e){}}
function rememberWarm(t,nick){try{if(t&&tokenOK(t)&&verified&&allowed)sessionStorage.setItem(WARM_KEY,JSON.stringify({room,stamp:lastValid,proof:sessionProof(t),nick}));else clearWarm()}catch(e){}}
function restoreWarm(token){
 if(navigator.onLine===false||!tokenOK(token)||!token)return false;
 try{const w=JSON.parse(sessionStorage.getItem(WARM_KEY)||'null'),age=Date.now()-(w?.stamp||0);
 if(!w||w.room!==room||age<0||age>WARM_MS||w.proof!==sessionProof(token)||typeof w.nick!=='string'||w.nick.length>40)return false;
 current=token;verified=true;allowed=true;lastValid=w.stamp;lastNickname=w.nick;return true}catch(e){return false}
}
try{warmBoot=restoreWarm(localStorage.getItem(KEY)||'')}catch(e){}

function idb(action,value){return new Promise(resolve=>{
 let db,settled=false;const finish=v=>{if(settled)return;settled=true;clearTimeout(timer);try{db?.close()}catch(e){}resolve(v)};
 const timer=setTimeout(()=>finish(action==='get'?null:false),900);
 try{const q=indexedDB.open(DB,1);q.onupgradeneeded=()=>{if(!q.result.objectStoreNames.contains('session'))q.result.createObjectStore('session')};q.onerror=q.onblocked=()=>finish(action==='get'?null:false);q.onsuccess=()=>{db=q.result;if(settled){db.close();return}try{const t=db.transaction('session',action==='get'?'readonly':'readwrite'),s=t.objectStore('session');let v=null;if(action==='get'){const get=s.get('token');get.onsuccess=()=>{v=typeof get.result==='string'?get.result:null}}else s.put(value,'token');t.oncomplete=()=>finish(action==='get'?v:true);t.onerror=t.onabort=()=>finish(action==='get'?null:false)}catch(e){finish(action==='get'?null:false)}}}catch(e){finish(action==='get'?null:false)}
})}
async function savedAccount(){if(current!==null)return current;try{const v=localStorage.getItem(KEY);if(v!==null)return current=tokenOK(v)?v:''}catch(e){}const v=await idb('get');if(current!==null)return current;return current=tokenOK(v)?v:''}
async function persist(v){if(!tokenOK(v))return false;current=v;let ok=false;try{localStorage.setItem(KEY,v);ok=localStorage.getItem(KEY)===v}catch(e){}const extra=idb('put',v);if(ok){extra.catch(()=>{});return true}return await extra}
function post(type,extra={}){if(source&&origin&&nonce)source.postMessage({type,room,nonce,...extra},origin)}
function inertBody(){if(!locked||!screen)return;for(const el of document.body.children){if(el===screen||el.inert||/^(SCRIPT|STYLE|LINK)$/.test(el.tagName))continue;el.inert=true;priorInert.add(el)}}
function lock(){locked=true;root.classList.add('hl-site-locked');if(screen){screen.hidden=false;inertBody();if(!observer){observer=new MutationObserver(inertBody);observer.observe(document.body,{childList:true})}}try{if(document.fullscreenElement)document.exitFullscreen?.().catch(()=>{})}catch(e){}}
function unlock(){locked=false;root.classList.remove('hl-site-locked');if(screen)screen.hidden=true;observer?.disconnect();observer=null;for(const el of priorInert)if(el.isConnected)el.inert=false;priorInert.clear();openRequestedChat()}
function hideWarning(){if(warning)warning.hidden=true}
function showWarning(text){if(!warning)return;warning.querySelector('span').textContent=text;warning.hidden=false}
function fromFrame(s){try{for(let i=0;i<8&&s;i++){if(s===frame?.contentWindow)return true;if(s===window||s===s.parent)return false;s=s.parent}}catch(e){}return false}
function initFrame(){clearTimeout(retryTimer);if(frame)frame.remove();source=null;origin=nonce='';generation++;frame=document.createElement('iframe');frame.title='Hib & Link アカウント';frame.referrerPolicy='no-referrer';frame.src=URL;screen.prepend(frame);clearTimeout(bootTimer);bootTimer=setTimeout(()=>{if(!source){if(!verified||!allowed||Date.now()-lastValid>MAX_GRACE)lock();showWarning('接続に時間がかかっています。');if(verified&&allowed&&navigator.onLine!==false&&!document.hidden)retryTimer=setTimeout(initFrame,7000)}},12000)}
function openRequestedChat(){if(autoChat&&!locked&&chatLink?.isConnected){autoChat=false;try{const u=new URL(location.href);u.searchParams.delete('chat');history.replaceState(history.state,'',u.pathname+u.search+u.hash)}catch(e){}chatLink.click()}}
function updateAccount(nick){lastNickname=nick||'';if(account){account.textContent='ログアウト';account.title=nick?'アカウント：'+nick:'ログアウト';account.setAttribute('aria-label',nick?nick+' さんのアカウントからログアウト':'ログアウト')}}
function logoutState(){clearWarm();pendingLogout=false;lastValid=0;verified=false;allowed=false;opening=false;if(back)back.hidden=true;updateAccount('');lock()}
async function persistChatAccount(v){if(!tokenOK(v))return false;const was=await savedAccount();const ok=await persist(v);if(was!==v){clearWarm();pendingLogout=false;verified=false;allowed=false;lastValid=0;opening=false;if(back)back.hidden=true;lock();if(!v)logoutState();if(screen)initFrame()}return ok}
window.hlSiteGate={savedAccount,persistChatAccount};
if(!warmBoot)root.classList.add('hl-site-locked');
const style=document.createElement('style');
style.textContent=`
:root.hl-site-locked{overflow:hidden!important}:root.hl-site-locked body{overflow:hidden!important}
:root.hl-site-locked body > :not(#hl-site-screen){visibility:hidden!important;pointer-events:none!important}
#hl-site-screen{position:fixed!important;inset:0!important;z-index:2147483647!important;background:#101b2c!important;display:grid;place-items:center;width:100vw;height:100vh;height:100dvh;visibility:visible!important;pointer-events:auto!important;margin:0!important;padding:0!important}
#hl-site-screen[hidden]{display:none!important}
#hl-site-screen iframe{position:absolute!important;inset:0!important;border:0!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;background:#101b2c!important}
#hl-site-warning{position:absolute;bottom:max(16px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);max-width:92%;width:400px;box-sizing:border-box;padding:12px;border-radius:12px;background:#263a53;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:8px;font:14px system-ui}
#hl-site-warning[hidden]{display:none}#hl-site-warning button,#hl-site-account{cursor:pointer;padding:8px 12px;font:600 13px system-ui;border:1px solid #67869e;border-radius:9px;color:#e8f5ff;background:#243b54;min-height:40px}
#hl-site-account{margin:3px;white-space:nowrap}
`;
(document.head||root).append(style);
window.addEventListener('message',async e=>{
 if(!e.source||!fromFrame(e.source)||!/^https:\/\/(?:[a-z0-9-]+\.)?googleusercontent\.com$/i.test(e.origin)||e.data?.room!==room)return;
 const d=e.data;
 if(d.type==='hl-site-ready-v6'&&/^[a-zA-Z0-9_-]{16,80}$/.test(d.nonce||'')){
  source=e.source;origin=e.origin;nonce=d.nonce;clearTimeout(bootTimer);hideWarning();const g=generation,v=await savedAccount();if(g!==generation||source!==e.source)return;post('hl-site-ack-v6',{token:v,device});return
 }
 if(e.source!==source||e.origin!==origin||d.nonce!==nonce)return;
 if(d.type==='hl-site-result-v6'&&d.version===6&&tokenOK(d.token)&&d.token&&typeof d.nickname==='string'&&d.nickname.length<=40&&Number.isFinite(d.banUntil)){
  const g=generation;
  if(current!==d.token)await persist(d.token);
  if(g!==generation||e.source!==source)return;
  verified=true;lastValid=Date.now();hideWarning();updateAccount(d.nickname);
  allowed=d.banUntil<=Date.now();if(!allowed){clearWarm();opening=false;if(back)back.hidden=true;lock()}else{if(!pendingLogout)rememberWarm(d.token,d.nickname);if(!opening)unlock()}
  if(pendingLogout){clearWarm();pendingLogout=false;post('hl-site-signout-v6');}

 }else if(d.type==='hl-site-logout-v6'){await persist('');logoutState();document.getElementById('hiblink-chat-panel')?.querySelector('.hl-chat-close')?.click()}
 else if(d.type==='hl-site-error-v6'){if(!verified||!allowed||Date.now()-lastValid>MAX_GRACE)lock();showWarning('接続を再確認してください。')}
});
window.addEventListener('storage',e=>{if(e.key!==KEY&&e.key!==null)return;const v=e.newValue||'';if(!tokenOK(v)||current===v)return;current=v;clearWarm();pendingLogout=false;verified=false;allowed=false;lastValid=0;opening=false;if(back)back.hidden=true;lock();if(screen)initFrame()});
document.addEventListener('visibilitychange',()=>{post('hl-site-visible-v6',{visible:!document.hidden});if(!document.hidden&&screen&&!source&&navigator.onLine!==false)initFrame()});
window.addEventListener('pageshow',e=>{if(!e.persisted)return;let v=null;try{v=localStorage.getItem(KEY)}catch(err){}if(v!==null&&v!==current){clearWarm();current=tokenOK(v)?v:'';verified=allowed=false;lastValid=0;lock();initFrame();return}if(verified&&allowed&&Date.now()-lastValid>MAX_GRACE)lock();post('hl-site-visible-v6',{visible:!document.hidden})});
document.addEventListener('keydown',e=>{if(locked&&e.target!==frame){e.stopImmediatePropagation();if(!['Tab','Escape'].includes(e.key))e.preventDefault()}},true);
function mount(){
 if(screen)return;
 screen=document.createElement('div');screen.id='hl-site-screen';screen.setAttribute('aria-label','アカウント確認');
 warning=document.createElement('div');warning.id='hl-site-warning';warning.hidden=true;const label=document.createElement('span');const retry=document.createElement('button');retry.type='button';retry.textContent='再接続';retry.onclick=()=>{opening=false;lock();hideWarning();initFrame()};warning.append(label,retry);screen.append(warning);document.body.append(screen);if(warmBoot)unlock();else lock();initFrame();
 if(/^\/(?:index\.html)?$/.test(location.pathname)){
  const link=[...document.querySelectorAll('a')].find(a=>a.href.includes('AKfycbx65kL6Fe4Q')&&a.href.includes('room='));
  account=document.createElement('button');account.id='hl-site-account';account.type='button';account.textContent='ログアウト';updateAccount(lastNickname);
  // Account management is accessible from the existing lobby chat entry, not on gameplay controls.
  if(link?.parentElement){link.insertAdjacentElement('afterend',account);chatLink=link;const sameSite=location.origin+'/?chat=1';link.href=sameSite;document.querySelectorAll('#hiblink-chat-panel a').forEach(a=>{a.href=sameSite});openRequestedChat()}else{const h=document.querySelector('header');if(h)h.append(account);else document.body.prepend(account)}
  // A separate close button returns to the game without signing out.
  back=document.createElement('button');back.type='button';back.textContent='戻る';back.style.cssText='position:absolute;top:8px;right:8px;z-index:3;padding:10px 15px;border:1px solid #71839b;border-radius:10px;background:#263b53;color:white;min-height:44px';back.hidden=true;back.onclick=()=>{if(verified&&allowed&&lastValid>Date.now()-120000){opening=false;pendingLogout=false;back.hidden=true;unlock()}};
  screen.append(back);
  account.onclick=()=>{if(!current||!confirm('ログアウトしますか？'))return;clearWarm();opening=true;pendingLogout=true;lock();back.hidden=false;if(!source)initFrame();else post('hl-site-open-v6')};
 }
}
function mountAndRestore(){
 mount();
 if(!warmBoot&&navigator.onLine!==false)savedAccount().then(t=>{if(!verified&&!opening&&restoreWarm(t)){updateAccount(lastNickname);unlock()}});
}
if(document.body)mountAndRestore();else document.addEventListener('DOMContentLoaded',mountAndRestore,{once:true});

setInterval(()=>{if(!document.hidden&&verified&&!locked&&Date.now()-lastValid>MAX_GRACE){lock();showWarning('ログイン状態を再確認しています。');post('hl-site-visible-v6',{visible:true})}},10000);
})();
