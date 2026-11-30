// GAME HUB 統合版：既存のクリック数GASのコード.gsを全置換。既存デプロイを更新しURLを維持。
// スクリプト プロパティ ADMIN_PASSWORD に管理者パスワードを設定する。
// パスワードをHTML、URL、GitHubに書かない。
const PREFIX = 'GAME_LINK_';
const COUNT_PREFIX = 'GAME_COUNT_';
const BUILTIN_IDS = ['benkiotoko','vrcraft'];
const SESSION_SECONDS = 900;
const LOCK_MS = 15 * 60 * 1000;

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'admin') {
    return HtmlService.createHtmlOutput(ADMIN_HTML)
      .setTitle('GAME HUB 管理者')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  // JSONPは単一のJavaScript識別子のみ。公開データ以外は返さない。
  const callback = p.callback || '';
  if (callback && !/^[a-zA-Z_$][a-zA-Z0-9_$]{0,119}$/.test(callback)) {
    return ContentService.createTextOutput('Invalid callback');
  }
  let result;
  const props = PropertiesService.getScriptProperties();
  if (p.action === 'counts') {
    const counts = Object.create(null);
    const ids = (p.ids || '').split(',').filter(id => /^[a-zA-Z0-9_-]{1,80}$/.test(id)).slice(0,150);
    ids.forEach(id => { counts[id] = Number(props.getProperty(COUNT_PREFIX+id)||0); });
    result = {ok:true,counts:counts};
  } else if (p.action === 'click') {
    const id = p.ids || '';
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
      result = {ok:false};
    } else {
      result = locked_(store => {
        // 既存ゲームと登録済みゲームだけ記録し、無関係なキーの大量作成を防ぐ。
        if (!BUILTIN_IDS.includes(id) && !(/^added_[a-f0-9]{32}$/.test(id) && store.getProperty(PREFIX+id))) {
          return {ok:false};
        }
        const key = COUNT_PREFIX+id;
        const count = Number(store.getProperty(key)||0)+1;
        store.setProperty(key,String(count));
        return {ok:true,id:id,count:count};
      });
    }
  } else if (p.action === 'games') {
    const games = Object.entries(props.getProperties())
      .filter(([key]) => key.startsWith(PREFIX))
      .map(([,value]) => { try { return JSON.parse(value); } catch (_) { return null; } })
      .filter(g => g && /^added_[a-f0-9]{32}$/.test(g.id))
      .sort((a,b) => a.createdAt-b.createdAt || a.id.localeCompare(b.id))
      .map(g => ({id:g.id,name:g.name,url:g.url,description:g.description,image:g.image||'',emoji:'🎮',color:'#344e80'}));
    result = {ok:true,games:games};
  } else {
    result = {ok:false};
  }
  const json = JSON.stringify(result).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  if (callback) {
    return ContentService.createTextOutput(callback+'('+json+');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return {ok:false,error:'処理が混み合っています。再試行してください。'};
  try { return fn(PropertiesService.getScriptProperties()); }
  catch (_) { return {ok:false,error:'サーバー処理に失敗しました。'}; }
  finally { lock.releaseLock(); }
}

function verify_(props,password) {
  const secret = props.getProperty('ADMIN_PASSWORD');
  if (!secret || secret.length < 8 || secret.length > 256) return {ok:false,error:'管理者パスワードが未設定です。'};
  const now = Date.now();
  let state;
  try { state = JSON.parse(props.getProperty('ADMIN_ATTEMPTS') || '{}'); } catch (_) { state = {}; }
  if (Number(state.lockedUntil || 0) > now) return {ok:false,error:'試行回数の上限に達しました。15分後に再試行してください。'};
  if (!state.started || now - state.started >= LOCK_MS || state.lockedUntil) state = {started:now,failures:0,lockedUntil:0};
  const supplied = typeof password === 'string' && password.length <= 256 ? password : '';
  const a = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,secret,Utilities.Charset.UTF_8);
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,supplied,Utilities.Charset.UTF_8);
  let diff = 0;
  for (let i=0;i<a.length;i++) diff |= a[i]^b[i];
  if (diff !== 0) {
    state.failures = Number(state.failures||0)+1;
    if (state.failures >= 5) state.lockedUntil = now+LOCK_MS;
    props.setProperty('ADMIN_ATTEMPTS',JSON.stringify(state));
    return {ok:false,error:state.lockedUntil?'試行回数の上限に達しました。15分後に再試行してください。':'パスワードが違います。'};
  }
  props.deleteProperty('ADMIN_ATTEMPTS');
  return {ok:true};
}

function digest_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,value,Utilities.Charset.UTF_8)
    .map(b => ('0'+((b+256)%256).toString(16)).slice(-2)).join('');
}
function sessionKey_(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return '';
  return 'admin_session_'+digest_(token);
}
function loginAdmin(password) {
  return locked_(props=>{
    const auth = verify_(props,password);
    if (!auth.ok) return auth;
    const token = (Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase();
    const secret = props.getProperty('ADMIN_PASSWORD');
    CacheService.getScriptCache().put(sessionKey_(token),digest_(secret),SESSION_SECONDS);
    return {ok:true,token:token};
  });
}
function sessionValid_(props,token) {
  const key=sessionKey_(token),secret=props.getProperty('ADMIN_PASSWORD');
  if (!key || !secret) return false;
  return CacheService.getScriptCache().get(key) === digest_(secret);
}
function logoutAdmin(token) {
  const key=sessionKey_(token);
  if(key) CacheService.getScriptCache().remove(key);
  return {ok:true};
}

function url_(value,optional) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s && optional) return '';
  if (s.length>1500 || /[\s\\\u0000-\u001f\u007f]/.test(s) ||
      !/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$/i.test(s)) throw new Error('invalid URL');
  return s;
}

function addGame(token,input) {
  return locked_(props=>{
    if (!sessionValid_(props,token)) return {ok:false,expired:true,error:'ログインの有効期限が切れました。再ログインしてください。'};
    if (!input || typeof input!=='object') return {ok:false,error:'入力が不正です。'};
    const name=typeof input.name==='string'?input.name.trim():'';
    const description=typeof input.description==='string'?input.description.trim():'';
    if (!name || name.length>100 || !description || description.length>600) return {ok:false,error:'タイトルと説明文を入力してください。'};
    let url,image;
    try {url=url_(input.url,false);image=url_(input.image,true);}
    catch (_) {return {ok:false,error:'有効なHTTPS URLを入力してください。'};}
    if(Object.keys(props.getProperties()).filter(k=>k.startsWith(PREFIX)).length>=100) return {ok:false,error:'登録上限（追加100件）に達しました。'};
    const id='added_'+Utilities.getUuid().replace(/-/g,'').toLowerCase();
    const createdAt=Math.max(Date.now(),Number(props.getProperty('LAST_ADDED_AT')||0)+1);
    const game={id,name,url,description,image,createdAt};
    const serialized=JSON.stringify(game);
    if(Utilities.newBlob(serialized).getBytes().length>4000)return {ok:false,error:'入力が長すぎます。短くしてください。'};
    props.setProperties({[PREFIX+id]:serialized,LAST_ADDED_AT:String(createdAt)});
    return {ok:true,id:id};
  });
}

const ADMIN_HTML = `<!doctype html><html lang="ja"><head><base target="_top"><meta charset="utf-8">
<style>
*{box-sizing:border-box}:root{color-scheme:dark;--line:#2f4560;--muted:#a9bfd4}
body{margin:0;background:radial-gradient(ellipse at top right,#153458,#081426 65%);color:#eef5ff;font:16px system-ui,-apple-system,sans-serif;min-height:100vh}
main{max-width:800px;margin:auto;padding:42px 16px}.brand{letter-spacing:.12em;color:var(--muted);font-weight:bold;font-size:13px}
h1{font-size:28px;margin:14px 0 24px}h2{font-size:24px;margin:0 0 24px}p{line-height:1.6;color:var(--muted)}
.panel,dialog{background:#0d1c33;border:1px solid var(--line);border-radius:24px;padding:26px;color:#eef5ff}
#loginPanel{max-width:460px;margin:36px auto 0}label{display:block;font-weight:700;margin:0 0 8px;font-size:15px}
input,textarea{display:block;width:100%;background:#09182c;border:1px solid var(--line);border-radius:10px;padding:14px;font:inherit;font-size:16px;color:inherit;margin-bottom:20px}
input:focus,textarea:focus{outline:2px solid #6da8ff;outline-offset:1px}textarea{min-height:115px;resize:vertical}
button{cursor:pointer;background:#132740;color:inherit;border:1px solid var(--line);border-radius:12px;padding:12px 19px;font:inherit;font-weight:bold}
button.primary{background:#2868c4;border-color:#4788e7;color:white}button:disabled{opacity:.5;cursor:wait}
.actions{display:flex;gap:12px;justify-content:flex-end;flex-wrap:wrap}.top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.status{min-height:1.5em;color:#a8c9ff;font-size:14px;white-space:pre-wrap}.status.error{color:#ffaaaa}
dialog{width:min(700px,calc(100% - 24px));max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);overflow:auto;overscroll-behavior:contain}dialog::backdrop{background:#020817bc}
[hidden]{display:none!important}@media(max-width:500px){main{padding:24px 16px}.panel,dialog{padding:20px;border-radius:18px}h1{font-size:24px}}
</style></head><body><main>
<div class="brand">🎮 GAME HUB / ADMIN</div>
<section id="loginPanel" class="panel"><h1>管理者ログイン</h1><form id="loginForm">
<label for="password">パスワード</label><input id="password" type="password" required maxlength="256" autocomplete="current-password">
<p id="loginStatus" class="status" role="status"></p><div class="actions"><button id="loginButton" class="primary" type="submit">ログイン</button></div></form></section>
<section id="dashboard" hidden><div class="top"><h1>管理者画面</h1><button id="logout" type="button">ログアウト</button></div>
<div class="panel"><h2>ゲーム一覧の管理</h2><p>新しいゲームは公開一覧の末尾に追加されます。</p><button id="openAdd" class="primary" type="button">＋ リンクを追加</button><p id="dashboardStatus" class="status" role="status"></p><p>登録後、GAME HUB のタブへ戻ると一覧が更新されます。</p></div></section>
<dialog id="addDialog"><form id="addForm"><h2>リンクを追加</h2>
<label for="name">タイトル</label><input id="name" required maxlength="100" placeholder="ゲーム名">
<label for="url">URL</label><input id="url" required type="url" maxlength="1500" placeholder="https://example.com">
<label for="description">説明文</label><textarea id="description" required maxlength="600" placeholder="ゲームの説明"></textarea>
<label for="image">サムネイルURL（任意）</label><input id="image" type="url" maxlength="1500" placeholder="https://example.com/image.png">
<p id="addStatus" class="status" role="status"></p><div class="actions"><button id="cancelAdd" type="button">キャンセル</button><button id="saveButton" class="primary" type="submit">保存する</button></div></form></dialog>
</main><script>
(function(){
'use strict';
const el=id=>document.getElementById(id);
let token='',timer=null,revision=0;
function status(id,text,error){el(id).textContent=text||'';el(id).classList.toggle('error',!!error)}
function logout(message){
  revision++;const previous=token;token='';clearTimeout(timer);timer=null;
  if(previous) google.script.run.withFailureHandler(()=>{}).logoutAdmin(previous);
  el('password').value='';el('loginButton').disabled=false;el('saveButton').disabled=false;el('cancelAdd').disabled=false;
  if(el('addDialog').open)el('addDialog').close();
  el('addForm').reset();el('dashboard').hidden=true;el('loginPanel').hidden=false;
  status('loginStatus',message||'',false);status('dashboardStatus','',false);status('addStatus','',false);
}
el('loginForm').addEventListener('submit',e=>{
  e.preventDefault();const supplied=el('password').value,request=++revision;
  el('password').value='';el('loginButton').disabled=true;status('loginStatus','認証中…');
  google.script.run.withSuccessHandler(result=>{
    if(request!==revision)return;
    el('loginButton').disabled=false;
    if(!result||!result.ok){status('loginStatus',result&&result.error||'認証に失敗しました。',true);return}
    if(typeof result.token!=='string'){status('loginStatus','認証に失敗しました。',true);return}
    token=result.token;el('loginPanel').hidden=true;el('dashboard').hidden=false;
    timer=setTimeout(()=>logout('15分経過したためログアウトしました。'),15*60*1000);
  }).withFailureHandler(()=>{if(request!==revision)return;el('loginButton').disabled=false;status('loginStatus','通信に失敗しました。',true)}).loginAdmin(supplied);
});
el('logout').addEventListener('click',()=>logout('ログアウトしました。'));
el('openAdd').addEventListener('click',()=>{if(!token)return;status('addStatus','');el('addDialog').showModal();el('name').focus()});
el('cancelAdd').addEventListener('click',()=>{if(!el('saveButton').disabled)el('addDialog').close()});
el('addDialog').addEventListener('cancel',e=>{if(el('saveButton').disabled)e.preventDefault()});
el('addForm').addEventListener('submit',e=>{
  e.preventDefault();if(!token||el('saveButton').disabled)return;
  const request=revision,data={name:el('name').value,url:el('url').value,description:el('description').value,image:el('image').value};
  el('saveButton').disabled=true;el('cancelAdd').disabled=true;status('addStatus','保存中…');
  const finish=()=>{el('saveButton').disabled=false;el('cancelAdd').disabled=false};
  google.script.run.withSuccessHandler(result=>{
    if(request!==revision)return;finish();
    if(result&&result.expired){logout(result.error);return}
    if(!result||!result.ok){status('addStatus',result&&result.error||'保存に失敗しました。',true);return}
    el('addForm').reset();el('addDialog').close();status('dashboardStatus','「'+data.name+'」を保存しました。');
  }).withFailureHandler(()=>{if(request!==revision)return;finish();status('addStatus','通信に失敗しました。再登録前に一覧を確認してください。',true)}).addGame(token,data);
});
window.addEventListener('pagehide',()=>{if(token)logout('')});
})();
</script></body></html>`;
