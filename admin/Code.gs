// GAME HUB 統合版。既存GASのコード.gsを全置換し、デプロイを管理から同じURLを更新。
// ADMIN_PASSWORD はスクリプトプロパティのまま維持。GitHubには書かない。
// 画像のアップロードには、実行ユーザー自身のGoogle Driveへの保存権限が必要。
const PREFIX = 'GAME_LINK_';
const COUNT_PREFIX = 'GAME_COUNT_';
const REPORT_PREFIX = 'GAME_REPORT_';
const REPORT_TYPES = Object.freeze({
  black:'画面が真っ黒・読み込まれない',
  broken:'リンク切れ・エラーが出る',
  blocked:'アクセスがブロックされる',
  other:'その他'
});
const REPORT_COOLDOWN_MS = 60 * 1000;
const REPORT_NOTE_MAX = 200;
const REPORT_NOTE_STORAGE_BYTES = 850;
const SESSION_SECONDS = 900;
const LOCK_MS = 15 * 60 * 1000;
const MAX_THUMB_BASE64 = 120000;
const BUILTIN_GAMES = [

  // ▼▼▼ ここから追加 ▼▼▼
{
  id: "benkiotoko",
  name: "BenkiOtoko",
  url: "https://bakuon.xsrv.jp/bakumatsu_work/benkiotoko_webgl_v3/",
  description: "ラバーカップ（スッポン）をグルグル回して壁に引っ掛け、建物や障害物を登っていく3Dアクションゲーム！",
  image: "benkiotoko.png",
  emoji: "🚽",
  color: "#8e44ad"
},

{
  id: "vrcraft",
  name: "VR Craft",
  url: "https://www.kanazawa-it.ac.jp/challengelab/contents/VRCraft/index.html",
  description: "VR空間を舞台にしたアスレチックゲーム。",
  image: "vrcraft.png"
},

  // ▲▲▲ ここまで追加 ▲▲▲

];
const BUILTIN_IDS = BUILTIN_GAMES.map(g=>g.id);

function validId_(id) {
  return typeof id === 'string' && (BUILTIN_IDS.includes(id) || /^added_[a-f0-9]{32}$/.test(id));
}
function storedGame_(props,id) {
  if(!validId_(id)) return null;
  try {
    const raw=props.getProperty(PREFIX+id);
    const data=raw?JSON.parse(raw):null;
    return data&&data.id===id?data:null;
  } catch (_) {return null;}
}
function gameById_(props,id) {
  const base=BUILTIN_GAMES.find(g=>g.id===id);
  const saved=storedGame_(props,id);
  if(base) return Object.assign({createdAt:0,revision:0},base,saved||{});
  return saved?Object.assign({emoji:'🎮',color:'#344e80',revision:0},saved):null;
}
function games_(props) {
  const all=props.getProperties();
  const builtin=BUILTIN_IDS.map(id=>gameById_(props,id));
  const added=Object.keys(all).filter(k=>k.startsWith(PREFIX+'added_'))
    .map(k=>{try{return JSON.parse(all[k]);}catch(_){return null;}})
    .filter(g=>g&&/^added_[a-f0-9]{32}$/.test(g.id))
    .sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id))
    .map(g=>Object.assign({emoji:'🎮',color:'#344e80',revision:0},g));
  return builtin.concat(added);
}
function publicGame_(g) {
  return {id:g.id,name:g.name,url:g.url,description:g.description,image:g.image||'',
    emoji:g.emoji||'🎮',color:g.color||'#344e80',
    thumbVersion:g.thumbVersion||'',revision:Number(g.revision||0),
    createdAt:Number(g.createdAt||0),recommended:g.recommended===true};
}
function counts_(props,ids) {
  const all=props.getProperties();
  const result=Object.create(null);
  ids.forEach(id=>{if(/^[a-zA-Z0-9_-]{1,80}$/.test(id))result[id]=Number(all[COUNT_PREFIX+id]||0);});
  return result;
}
function doGet(e) {
  const p=(e&&e.parameter)||{};
  if(p.action==='admin')return HtmlService.createHtmlOutput(ADMIN_HTML)
    .setTitle('GAME HUB 管理者').addMetaTag('viewport','width=device-width, initial-scale=1');
  if(p.action==='reportForm')return reportPage_(p.ids||'');
  const callback=p.callback||'';
  if(callback&&!/^[a-zA-Z_$][a-zA-Z0-9_$]{0,119}$/.test(callback))
    return ContentService.createTextOutput('Invalid callback');
  let result;
  const props=PropertiesService.getScriptProperties();
  if(p.action==='counts'){
    result={ok:true,counts:counts_(props,(p.ids||'').split(',').slice(0,150))};
  }else if(p.action==='click'){
    const id=p.ids||'';
    result=locked_(store=>{
      if(!validId_(id)||!gameById_(store,id))return {ok:false};
      const key=COUNT_PREFIX+id,count=Number(store.getProperty(key)||0)+1;
      store.setProperty(key,String(count));return {ok:true,id:id,count:count};
    });
  }else if(p.action==='games'){
    result={ok:true,catalogTools:true,games:games_(props).map(publicGame_)};
  }else if(p.action==='thumbnail'){
    const parts=(p.ids||'').split(':');
    result=getGameThumbnail(parts[0],parts[1]);
  }else{result={ok:false};}
  const json=JSON.stringify(result).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  if(callback)return ContentService.createTextOutput(callback+'('+json+');').setMimeType(ContentService.MimeType.JAVASCRIPT);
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


function getAdminGames(token) {
  const props=PropertiesService.getScriptProperties();
  if(!sessionValid_(props,token))return {ok:false,expired:true,error:'再ログインしてください。'};
  const games=games_(props);
  return {ok:true,games:games.map(publicGame_),counts:counts_(props,games.map(g=>g.id))};
}
// Keep report data bounded. Only "other" accepts a note; do not collect account or device IDs.
function reportRecord_(raw) {
  try{const parsed=JSON.parse(raw||'{}');return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:{};}
  catch(_){return {};}
}
function reportGameProblem(id,reason,noteInput) {
  if(!validId_(id)||typeof reason!=='string'||!Object.prototype.hasOwnProperty.call(REPORT_TYPES,reason))
    return {ok:false,error:'ゲームまたは報告の種類が不正です。'};
  const note=reason==='other'&&typeof noteInput==='string'?noteInput.trim():'';
  if(reason==='other'&&(!note||note.length>REPORT_NOTE_MAX||/[^\t\n\r\u0020-\uffff]/.test(note)))
    return {ok:false,error:'内容を1〜200文字で入力してください。'};
  return locked_(props=>{
    if(!gameById_(props,id))return {ok:false,error:'ゲームが見つかりません。'};
    const key=REPORT_PREFIX+id, record=reportRecord_(props.getProperty(key)), previous=record[reason], now=Date.now();
    const elapsed=now-Number(previous&&previous.lastAt||0);
    const oldNotes=previous&&Array.isArray(previous.notes)?previous.notes:[];
    if(previous&&elapsed<REPORT_COOLDOWN_MS&&(reason!=='other'||oldNotes[0]&&oldNotes[0].text===note))
      return {ok:true,already:true};
    if(previous&&reason==='other'&&elapsed<15000)
      return {ok:false,error:'直前に報告がありました。少し待ってから送信してください。'};
    const count=Math.min(999999,(Number(previous&&previous.count)||0)+1);
    const updated={count,lastAt:Math.max(now,Number(previous&&previous.lastAt||0)+1),readThrough:Number(previous&&previous.readThrough||0)};
    if(reason==='other'){
      updated.notes=[{text:note,at:updated.lastAt}].concat(oldNotes).slice(0,3);
      while(updated.notes.length>1&&Utilities.newBlob(JSON.stringify(updated.notes)).getBytes().length>REPORT_NOTE_STORAGE_BYTES)updated.notes.pop();
    }
    record[reason]=updated;
    props.setProperty(key,JSON.stringify(record));
    return {ok:true};
  });
}
function markAdminReportRead(token,id,reason,seenLastAt) {
  return locked_(props=>{
    if(!sessionValid_(props,token))return {ok:false,expired:true,error:'再ログインしてください。'};
    if(!validId_(id)||!gameById_(props,id)||typeof reason!=='string'||
      !Object.prototype.hasOwnProperty.call(REPORT_TYPES,reason)||!Number.isSafeInteger(seenLastAt)||seenLastAt<=0)
      return {ok:false,error:'報告を確認できませんでした。'};
    const key=REPORT_PREFIX+id, record=reportRecord_(props.getProperty(key)), issue=record[reason];
    if(!issue||seenLastAt>Number(issue.lastAt||0))return {ok:false,error:'報告を確認できませんでした。'};
    if(seenLastAt>Number(issue.readThrough||0)){
      issue.readThrough=seenLastAt;
      props.setProperty(key,JSON.stringify(record));
    }
    return {ok:true,newer:seenLastAt<Number(issue.lastAt||0)};
  });
}
function getAdminReports(token) {
  const props=PropertiesService.getScriptProperties();
  if(!sessionValid_(props,token))return {ok:false,expired:true,error:'再ログインしてください。'};
  const stored=props.getProperties();
  const reports=games_(props).map(game=>{
    const record=reportRecord_(stored[REPORT_PREFIX+game.id]);
    const issues=Object.entries(REPORT_TYPES).flatMap(([key,label])=>{
      const item=record[key];
      const readThrough=Number(item&&item.readThrough||0);
      return item&&item.count>0&&item.lastAt>readThrough?[{reason:key,label,count:item.count,lastAt:item.lastAt,
        notes:key==='other'&&Array.isArray(item.notes)?item.notes.filter(note=>note.at>readThrough):[]}]:[];
    }).sort((a,b)=>b.lastAt-a.lastAt);
    return {id:game.id,name:game.name,url:game.url,issues,lastAt:issues.length?issues[0].lastAt:0};
  }).filter(item=>item.issues.length).sort((a,b)=>b.lastAt-a.lastAt);
  return {ok:true,reports};
}
function reportPage_(id) {
  const game=gameById_(PropertiesService.getScriptProperties(),id);
  const config=JSON.stringify(game?{id:game.id,name:game.name}:null).replace(/</g,'\\u003c');
  return HtmlService.createHtmlOutput(REPORT_HTML.replace('__REPORT_CONFIG__',()=>config))
    .setTitle('GAME HUB 不具合報告').addMetaTag('viewport','width=device-width, initial-scale=1');
}

function imageFolder_(props) {
  const existing=props.getProperty('GAME_THUMB_FOLDER_ID');
  if(existing)return DriveApp.getFolderById(existing);
  const folder=DriveApp.createFolder('GAME HUB thumbnails');
  props.setProperty('GAME_THUMB_FOLDER_ID',folder.getId());
  return folder;
}
function jpegBytes_(base64) {
  if(typeof base64!=='string'||base64.length>MAX_THUMB_BASE64||base64.length<16||
    base64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))throw new Error('invalid image');
  const bytes=Utilities.base64Decode(base64);
  const n=bytes.length;
  const u=i=>(bytes[i]+256)%256;
  if(n<8||n>90000||u(0)!==255||u(1)!==216||u(2)!==255||u(n-2)!==255||u(n-1)!==217)
    throw new Error('invalid jpeg');
  return bytes;
}
// 公開画像のみ配信する。ファイルIDを直接指定できない。
function getGameThumbnail(id,version) {
  if(!validId_(id)||typeof version!=='string'||!/^[a-f0-9]{32}$/.test(version))return {ok:false};
  const props=PropertiesService.getScriptProperties(),g=gameById_(props,id);
  if(!g||g.thumbVersion!==version||!g.thumbnailFile)return {ok:false};
  try{
    const blob=DriveApp.getFileById(g.thumbnailFile).getBlob();
    const bytes=blob.getBytes();
    if(bytes.length>90000)return {ok:false};
    const data=Utilities.base64Encode(bytes);
    jpegBytes_(data);
    return {ok:true,id:id,version:version,image:'data:image/jpeg;base64,'+data};
  }catch(_){return {ok:false};}
}
function saveGame(token,input) {
  return locked_(props=>{
    if(!sessionValid_(props,token))return {ok:false,expired:true,error:'ログインの有効期限が切れました。再ログインしてください。'};
    if(!input||typeof input!=='object')return {ok:false,error:'入力が不正です。'};
    const editing=typeof input.id==='string'&&input.id!=='';
    const old=editing?gameById_(props,input.id):null;
    if(editing&&!old)return {ok:false,error:'ゲームが見つかりません。'};
    if(editing&&Number(input.revision||0)!==Number(old.revision||0))
      return {ok:false,error:'他の編集が反映されています。閉じて一覧を更新してから編集してください。'};
    const name=typeof input.name==='string'?input.name.trim():'';
    const description=typeof input.description==='string'?input.description.trim():'';
    if(!name||name.length>100||!description||description.length>600)
      return {ok:false,error:'タイトル（100文字以内）と説明文（600文字以内）を入力してください。'};
    let url;
    try{url=url_(input.url,false);}catch(_){return {ok:false,error:'ゲームのURLは有効なHTTPS URLを入力してください。'};}
    if(!editing&&Object.keys(props.getProperties()).filter(k=>k.startsWith(PREFIX+'added_')).length>=100)
      return {ok:false,error:'登録上限（追加100件）に達しました。'};
    const id=editing?old.id:'added_'+Utilities.getUuid().replace(/-/g,'').toLowerCase();
    const createdAt=editing?Number(old.createdAt||0):Math.max(Date.now(),Number(props.getProperty('LAST_ADDED_AT')||0)+1);
    const game={id:id,name:name,url:url,description:description,createdAt:createdAt,
      recommended:typeof input.recommended==='boolean'?input.recommended:!!(old&&old.recommended),
      emoji:old&&old.emoji||'🎮',color:old&&old.color||'#344e80',revision:Number(old&&old.revision||0)+1,
      image:old&&old.image||'',thumbnailFile:old&&old.thumbnailFile||'',thumbVersion:old&&old.thumbVersion||''};
    const mode=input.imageMode||'keep';
    let bytes=null;
    if(mode==='url'){
      try{game.image=url_(input.image,false);}catch(_){return {ok:false,error:'サムネイルURLは有効なHTTPS URLを入力してください。'};}
      game.thumbnailFile='';game.thumbVersion='';
    }else if(mode==='none'){
      game.image='';game.thumbnailFile='';game.thumbVersion='';
    }else if(mode==='upload'){
      try{bytes=jpegBytes_(input.imageData);}catch(_){return {ok:false,error:'画像を読み込めません。別の画像を選択してください。'};}
      game.image='';game.thumbVersion=Utilities.getUuid().replace(/-/g,'').toLowerCase();
      // 保存容量の確認はDriveへの書き込み前に行う。
      game.thumbnailFile='pending';
    }else if(mode!=='keep'){return {ok:false,error:'画像の指定が不正です。'};}
    if(Utilities.newBlob(JSON.stringify(game)).getBytes().length>3900)
      return {ok:false,error:'入力が長すぎます。短くしてください。'};
    let createdFile=null;
    if(bytes){
      try{
        const blob=Utilities.newBlob(bytes,'image/jpeg',id+'-'+game.thumbVersion+'.jpg');
        createdFile=imageFolder_(props).createFile(blob);
        game.thumbnailFile=createdFile.getId();
      }catch(_){return {ok:false,error:'Google Driveに画像を保存できません。GASのDrive権限と空き容量を確認してください。'};}
    }
    try{
      const updates={[PREFIX+id]:JSON.stringify(game)};
      if(!editing)updates.LAST_ADDED_AT=String(createdAt);
      props.setProperties(updates);
    }catch(_){
      if(createdFile){try{createdFile.setTrashed(true);}catch(__){}}
      return {ok:false,error:'ゲームの保存に失敗しました。既存データは変更していません。'};
    }
    // 古いアップロード画像は自動削除しない（復旧用）。クリック数キーには触れない。
    return {ok:true,id:id,game:publicGame_(game)};
  });
}
// 旧管理画面からの登録にも対応。
function addGame(token,input) {
  if(!input||typeof input!=='object')return {ok:false,error:'入力が不正です。'};
  return saveGame(token,{name:input.name,url:input.url,description:input.description,
    image:input.image,imageMode:input.image?'url':'none'});
}

const REPORT_HTML = `
<!doctype html>
<html lang="ja"><head><base target="_top"><meta charset="utf-8">
<style>
*{box-sizing:border-box}body{margin:0;background:#10121c;color:#fff;font:16px system-ui,sans-serif}
header{background:linear-gradient(120deg,#5534c9,#1769c9);padding:22px max(5%,20px);font-size:22px;font-weight:700}
main{width:min(560px,calc(100% - 24px));margin:30px auto;padding:22px;background:#1c2030;border:1px solid #363b50;border-radius:16px}
h1{margin:0 0 12px;font-size:24px;overflow-wrap:anywhere}p{line-height:1.6;color:#c9d3ed}
label{display:block;font-weight:700}select,button,textarea{display:block;width:100%;min-height:44px;margin-top:8px;border-radius:8px;border:1px solid #566587;background:#243354;color:#fff;font:inherit;padding:9px}button{margin-top:16px;cursor:pointer;background:#2868c4;font-weight:700}button:disabled{opacity:.6}
a{color:#bcd4ff}#reportStatus{color:#fff}#otherFields{margin-top:16px}textarea{min-height:92px;resize:vertical}.hint{font-size:13px;margin:6px 0 0}
</style></head><body><header>🎮 GAME HUB</header>
<main><h1 id="reportTitle">不具合を報告</h1>
<form id="reportForm" hidden>
  <p>理由を選んで、管理者に知らせます。名前や連絡先は不要です。</p>
  <label for="reportReason">理由</label>
  <select id="reportReason" required>
    <option value="">選んでください</option><option value="black">画面が真っ黒・読み込まれない</option>
    <option value="broken">リンク切れ・エラーが出る</option><option value="blocked">アクセスがブロックされる</option><option value="other">その他</option>
  </select>
  <div id="otherFields" hidden>
    <label for="reportNote">どんな不具合でしたか？</label>
    <textarea id="reportNote" maxlength="200" rows="3" aria-describedby="reportNoteHint" disabled></textarea>
    <p class="hint" id="reportNoteHint">200文字以内。名前や連絡先などの個人情報は書かないでください。</p>
  </div>
  <button id="sendReport" type="submit">報告を送信</button>
</form>
<p id="reportStatus" role="status"></p>
<p><a href="https://unitywebglplayer.onrender.com/">GAME HUBへ戻る</a></p>
</main>
<script>
(function(){
  const game=__REPORT_CONFIG__;
  const el=id=>document.getElementById(id);
  const form=el('reportForm'),status=el('reportStatus'),send=el('sendReport'),reason=el('reportReason');
  if(!game){status.textContent='このゲームは見つかりませんでした。';return;}
  el('reportTitle').textContent=game.name+'の不具合を報告';
  const note=el('reportNote'),otherFields=el('otherFields');
  function showOther(){
    const other=reason.value==='other';
    otherFields.hidden=!other;note.disabled=!other;note.required=other;
  }
  reason.addEventListener('change',showOther);
  showOther();
  form.hidden=false;
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if(send.disabled||!reason.value)return;
    const detail=reason.value==='other'?note.value.trim():'';
    if(reason.value==='other'&&!detail){status.textContent='不具合の内容を入力してください。';note.focus();return;}
    const selected=reason.value;
    send.disabled=true;reason.disabled=true;note.disabled=true;status.textContent='送信中…';
    const retry=message=>{send.disabled=false;reason.disabled=false;showOther();status.textContent=message;};
    google.script.run.withSuccessHandler(result=>{
      if(result&&result.ok){form.hidden=true;status.textContent=result.already?'同じ内容は直前に受け付けています。':'報告を受け付けました。ありがとうございます。';}
      else retry(result&&result.error||'送信できませんでした。');
    }).withFailureHandler(()=>retry('通信に失敗しました。もう一度お試しください。')).reportGameProblem(game.id,selected,detail);
  });
})();
</script></body></html>
`;
const ADMIN_HTML = `
<!doctype html>
<html lang="ja"><head><base target="_top"><meta charset="utf-8">
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--bg:#10121c;--panel:#1c2030;--line:#363b50;--muted:#aeb4c9}
body{margin:0;background:var(--bg);color:white;font:16px Arial,system-ui,sans-serif;min-height:100vh}
header{padding:35px 6%;background:linear-gradient(120deg,#5534c9,#1769c9)}
header h1{margin:0;font-size:38px;letter-spacing:3px}header p{color:#ddd;margin-bottom:0}
.container{max-width:1250px;margin:auto;padding:30px 20px}
h2{margin:0 0 18px}p{line-height:1.55;color:var(--muted)}
.panel,dialog{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:25px;color:white}
#loginPanel{max-width:460px;margin:20px auto}
.login-status{display:flex;gap:10px;align-items:center;margin:12px 0 0}.login-status:empty{display:none}
.login-status.pending{min-height:76px;margin:0;justify-content:center;border:1px solid #465d92;border-radius:12px;background:#172746;color:#e1edff;font-size:16px;font-weight:700}
.login-status.pending::before{content:'';width:16px;height:16px;border:2px solid #5a6e98;border-top-color:#bbd8ff;border-radius:50%;animation:login-spin .8s linear infinite}
@keyframes login-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.login-status.pending::before{animation:none}}
label{display:block;font-weight:700;font-size:15px;margin:0 0 8px}
input:not([type=file]),textarea{display:block;width:100%;background:#10182a;border:1px solid var(--line);border-radius:10px;padding:14px;color:white;font:inherit;font-size:16px;margin-bottom:20px}
input:focus,textarea:focus,button:focus-visible,a:focus-visible{outline:2px solid #72b5ff;outline-offset:2px}
textarea{min-height:100px;resize:vertical}
button,.button{display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;border:1px solid #454e69;border-radius:10px;background:#29324b;color:white;font:inherit;font-weight:700;text-decoration:none;padding:11px 16px}
button.primary{background:#2868c4;border-color:#4788e7}button:disabled{opacity:.5;cursor:not-allowed}
.actions,.toolbar{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.actions{justify-content:flex-end}
.toolbar{justify-content:space-between;margin:0 0 24px}.toolbar h2{margin:0}
.status{min-height:1.4em;font-size:14px;color:#a8c9ff;white-space:pre-wrap;overflow-wrap:anywhere}.status.error{color:#ffaaaa}
#search{background:var(--panel);margin-bottom:25px}
.games{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:24px}
.game{background:var(--panel);border:1px solid #30364b;border-radius:16px;overflow:hidden;min-width:0;display:flex;flex-direction:column}
.game:hover{border-color:#8177ff}.game-main{display:block;text-decoration:none;color:white;flex:1}
.game-name{padding:15px 15px 12px;font-size:19px;font-weight:bold;overflow-wrap:anywhere}
.thumbnail{width:100%;aspect-ratio:16/9;position:relative;display:flex;justify-content:center;align-items:center;overflow:hidden}
.thumbnail img{width:100%;height:100%;object-fit:cover}.emoji{font-size:64px;filter:drop-shadow(0 5px 8px #0008)}
.game-description{padding:12px 15px 5px;color:var(--muted);font-size:13px;overflow-wrap:anywhere;white-space:pre-wrap}
.click-count{padding:12px 15px 16px;color:#a9b2d0;font-size:13px}.click-count strong{color:#72b5ff;font-size:19px;margin-right:4px}
.card-actions{padding:0 12px 12px}.card-actions button{width:100%;font-size:14px}
.empty{text-align:center;padding:30px;color:var(--muted)}
dialog{width:min(700px,calc(100% - 24px));max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);overflow:auto;overscroll-behavior:contain;background:#0d1c33;border-color:#2f4560}
dialog::backdrop{background:#020817bc}
.dialog-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:20px}.dialog-top h2{margin:0}
.drop{border:2px dashed #4c6a94;border-radius:12px;background:#122440;padding:18px;text-align:center;transition:.15s}
.drop.drag{border-color:#84c2ff;background:#254b78}.drop p{margin:4px 0 12px;font-size:14px}.drop button{font-size:14px}
.preview{width:min(100%,320px);aspect-ratio:16/9;background:#243b59;overflow:hidden;margin:12px auto;border-radius:9px;display:flex;align-items:center;justify-content:center;color:#bac9df;font-size:13px}
.preview img{width:100%;height:100%;object-fit:cover}
.image-actions{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:12px 0}
.image-actions button{font-size:13px;padding:8px 11px}
.hint{font-size:12px;color:#a8b8cc;margin:8px 0 16px}.footer{padding:30px;text-align:center;color:#777}
[hidden]{display:none!important}
@media(max-width:540px){header{padding:25px 5%}header h1{font-size:29px}.container{padding:20px 14px}.panel,dialog{padding:18px}.toolbar{gap:10px}.toolbar h2{font-size:20px}.games{grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr))}.dialog-top h2{font-size:20px}}
.report-list{margin:0 0 24px}.report-list summary{cursor:pointer;font-weight:700;padding:6px 0}.report-list h3{font-size:16px;margin:0}.report-list li{margin:5px 0}.report-item{border-top:1px solid var(--line);padding:12px 0}.report-item a{color:#bcd4ff;overflow-wrap:anywhere}.report-status{margin:0}.report-issue{padding:5px 0 10px}.report-issue-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.report-state{border-radius:20px;padding:3px 8px;font-size:12px;background:#303957;color:#e0e8ff}.report-state.unread{background:#4d321f;color:#ffcf8e}.report-issue button{min-height:44px;font-size:13px;padding:7px 10px}.report-notes{margin:6px 0 0;padding-left:18px}.report-notes span{white-space:pre-wrap;overflow-wrap:anywhere}.recommend-check{display:flex;align-items:center;gap:10px;padding:0 0 12px}.recommend-check input{width:20px;height:20px;accent-color:#72b5ff}.game-recommended{display:inline-block;background:#2b3768;color:#e1e9ff;border-radius:20px;font-size:12px;padding:4px 9px;margin:0 15px 10px}
</style></head><body>
<header><h1>🎮 GAME HUB</h1><p id="headerText">管理者ログイン</p></header>
<main class="container">
<section id="loginPanel" class="panel">
<h2>管理者ログイン</h2>
<form id="loginForm">
<div id="loginFields"><label for="password">パスワード</label><input id="password" type="password" required maxlength="256" autocomplete="current-password">
<div class="actions"><button id="loginButton" type="submit" class="primary">ログイン</button></div></div>
<p id="loginStatus" class="status login-status" role="status" aria-live="polite"></p>
</form>
</section>
<section id="dashboard" hidden>
<div class="toolbar"><h2>🎮 ゲーム一覧</h2><div class="actions"><button id="openAdd" class="primary" type="button">＋ リンクを追加</button><button id="logout" type="button">ログアウト</button></div></div>
<input id="search" type="search" placeholder="🔍 ゲームを検索..." aria-label="ゲームを検索">
<p id="dashboardStatus" class="status" role="status"></p>
<details id="reportsPanel" class="panel report-list">
<summary>⚠ 開けない・不具合の報告</summary>
<div class="actions"><button id="refreshReports" type="button">報告を更新</button></div>
<p id="reportListStatus" class="status report-status" role="status"></p>
<div id="reportRows"></div>
</details>
<div id="games" class="games"></div><div id="empty" class="empty" hidden>ゲームが見つかりませんでした。</div>
</section>
</main>
<footer class="footer">GAME HUB / 管理者画面</footer>
<dialog id="editDialog"><form id="editForm">
<div class="dialog-top"><h2 id="dialogTitle">リンクを追加</h2><button id="closeDialog" type="button" aria-label="閉じる">×</button></div>
<label for="name">タイトル（ゲーム名）</label><input id="name" required maxlength="100" placeholder="ゲーム名">
<label for="url">URL</label><input id="url" required type="url" maxlength="1500" placeholder="https://example.com">
<label for="description">説明文</label><textarea id="description" required maxlength="600" placeholder="ゲームの説明"></textarea>
<label for="recommended" class="recommend-check"><input id="recommended" type="checkbox"> ★ 管理者おすすめにする</label>
<label>サムネイル</label>
<div id="dropZone" class="drop">
<p>画像をここにドラッグ＆ドロップ</p>
<button id="pickFile" type="button">📁 画像を選択</button>
<input id="imageFile" type="file" accept="image/*" hidden>
<div id="preview" class="preview" aria-label="サムネイルのプレビュー">画像なし</div>
<p id="imageInfo">画像を選ぶか、下に画像URLを入力してください。</p>
<div class="image-actions"><button id="removeImage" type="button">画像を外す</button><button id="keepImage" type="button" hidden>元の画像に戻す</button></div>
</div>
<p class="hint">写真は最大20MBまで。16:9のJPEGに自動変換・圧縮します。</p>
<label for="imageUrl">サムネイルURL（画像ファイルの代わりに指定する場合）</label><input id="imageUrl" type="url" maxlength="1500" placeholder="https://example.com/image.png">
<p id="editStatus" class="status" role="status"></p>
<div class="actions"><button id="cancelEdit" type="button">キャンセル</button><button id="saveButton" class="primary" type="submit">保存する</button></div>
</form></dialog>
<script>
(function(){
'use strict';
const el=id=>document.getElementById(id);
const rawBase='https://raw.githubusercontent.com/Hibiki2026/Unitywebglplayer/main/';
let token='',timer=null,sessionRev=0,listRev=0,reportRev=0,games=[],counts={},loaded=false;
let editing=null,imageMode='none',imageData='',imageBusy=false,saving=false,imageRev=0;
const thumbnailCache=new Map();
const jpegPattern=/^data:image\\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
function status(id,msg,error){el(id).textContent=msg||'';el(id).classList.toggle('error',!!error)}
function safeHttps(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch(_){return ''}}
function imageUrl(game){const value=game&&game.image||'';if(value==='benkiotoko.png'||value==='vrcraft.png')return rawBase+value;return safeHttps(value)}
function make(tag,cls,txt){const node=document.createElement(tag);if(cls)node.className=cls;if(txt!==undefined)node.textContent=txt;return node}
function showImage(node,src,fallback){
  node.textContent='';if(!src){node.appendChild(make('span',fallback==='画像なし'?'':'emoji',fallback));return;}
  const img=make('img');img.alt='';img.onerror=()=>{if(img.parentNode===node){img.remove();node.appendChild(make('span',fallback==='画像なし'?'':'emoji',fallback));}};
  node.appendChild(img);img.src=src;
}
function loadThumbnail(game,callback){
  if(!game||!game.thumbVersion){callback(imageUrl(game));return}
  const key=game.id+':'+game.thumbVersion;
  if(thumbnailCache.has(key)){thumbnailCache.get(key).then(callback);return}
  const p=new Promise(resolve=>{
    google.script.run.withSuccessHandler(r=>{
      if(r&&r.ok&&r.version===game.thumbVersion&&typeof r.image==='string'&&r.image.length<=120030&&jpegPattern.test(r.image))resolve(r.image);
      else{thumbnailCache.delete(key);resolve('');}
    }).withFailureHandler(()=>{thumbnailCache.delete(key);resolve('')}).getGameThumbnail(game.id,game.thumbVersion);
  });
  thumbnailCache.set(key,p);p.then(callback);
}
function renderGames(){
  const area=el('games');area.textContent='';
  const keyword=el('search').value.toLowerCase();
  const filtered=games.filter(g=>g.name.toLowerCase().includes(keyword)||g.description.toLowerCase().includes(keyword));
  for(const game of filtered){
    const card=make('article','game');
    const a=make('a','game-main');a.href=safeHttps(game.url)||'#';a.target='_blank';a.rel='noopener noreferrer';
    a.appendChild(make('div','game-name',game.name));
    if(game.recommended)a.appendChild(make('span','game-recommended','★ 管理者おすすめ'));
    const thumb=make('div','thumbnail');thumb.style.background=game.color||'#344e80';a.appendChild(thumb);
    showImage(thumb,'',game.emoji||'🎮');
    a.appendChild(make('div','game-description',game.description));
    const count=make('div','click-count');count.appendChild(make('strong','',Number(counts[game.id]||0).toLocaleString()));count.append(' 回クリック');a.appendChild(count);
    card.appendChild(a);
    const actions=make('div','card-actions'),button=make('button','','✎ 編集');button.type='button';button.addEventListener('click',()=>openEditor(game));actions.appendChild(button);card.appendChild(actions);area.appendChild(card);
    // URL thumbnails resolve synchronously; attach the card before checking isConnected.
    loadThumbnail(game,src=>{if(thumb.isConnected)showImage(thumb,src,game.emoji||'🎮')});
  }
  el('empty').hidden=!loaded||filtered.length!==0;
}
function markReportRead(id,issue,button){
  if(!token||button.disabled)return;
  const current=sessionRev;
  button.disabled=true;
  google.script.run.withSuccessHandler(result=>{
    if(current!==sessionRev)return;
    if(result&&result.expired){logout(result.error);return;}
    if(result&&result.ok){loadReports(result.newer?'新しい報告があるため、未読に残しました。':'既読にしました。');return;}
    button.disabled=false;status('reportListStatus',result&&result.error||'既読にできませんでした。',true);
  }).withFailureHandler(()=>{
    if(current===sessionRev){button.disabled=false;status('reportListStatus','通信に失敗しました。',true);}
  }).markAdminReportRead(token,id,issue.reason,issue.lastAt);
}
function loadReports(message){
  if(!token)return;
  const current=sessionRev,request=++reportRev;
  status('reportListStatus','読み込み中…');
  google.script.run.withSuccessHandler(result=>{
    if(current!==sessionRev||request!==reportRev)return;
    if(result&&result.expired){logout(result.error);return;}
    if(!result||!result.ok||!Array.isArray(result.reports)){status('reportListStatus','報告を取得できませんでした。',true);return;}
    const area=el('reportRows');area.textContent='';
    const unread=result.reports.reduce((sum,item)=>sum+item.issues.length,0);
    const summary=unread?'未読 '+unread+'件（ゲーム・理由別）':'未読の報告はありません。';
    status('reportListStatus',(message?message+' ':'')+summary);
    const dt=new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'short'});
    for(const item of result.reports){
      const row=make('section','report-item'),heading=make('h3'),link=make('a','',item.name),list=make('ul');
      link.href=safeHttps(item.url)||'#';link.target='_blank';link.rel='noopener noreferrer';
      heading.appendChild(link);row.appendChild(heading);
      for(const issue of item.issues){
        const li=make('li','report-issue'),head=make('div','report-issue-head');
        head.appendChild(make('span','',issue.label+'：累計'+issue.count+'件（最終 '+dt.format(new Date(issue.lastAt))+'）'));
        head.appendChild(make('span','report-state unread','未読'));
        const button=make('button','','既読にする');button.type='button';
        button.setAttribute('aria-label',item.name+'の「'+issue.label+'」の報告を既読にする');
        button.addEventListener('click',()=>markReportRead(item.id,issue,button));head.appendChild(button);
        li.appendChild(head);
        if(issue.notes&&issue.notes.length){
          const notes=make('ul','report-notes');notes.setAttribute('aria-label','最近の記述');
          for(const note of issue.notes){
            const line=make('li');line.appendChild(make('span','',note.text));notes.appendChild(line);
          }
          li.appendChild(notes);
        }
        list.appendChild(li);
      }
      row.appendChild(list);area.appendChild(row);
    }
  }).withFailureHandler(()=>{
    if(current===sessionRev&&request===reportRev)status('reportListStatus','通信に失敗しました。',true);
  }).getAdminReports(token);
}
el('reportsPanel').addEventListener('toggle',()=>{if(el('reportsPanel').open)loadReports();});
el('refreshReports').addEventListener('click',()=>loadReports());
function logout(message){
  sessionRev++;listRev++;reportRev++;imageRev++;
  el('reportsPanel').open=false;el('reportRows').textContent='';status('reportListStatus','');
  const old=token;token='';clearTimeout(timer);timer=null;
  if(old)google.script.run.withFailureHandler(()=>{}).logoutAdmin(old);
  saving=false;imageBusy=false;editing=null;imageData='';thumbnailCache.clear();games=[];counts={};loaded=false;
  if(el('editDialog').open)el('editDialog').close();
  el('editForm').reset();el('search').value='';el('games').textContent='';el('password').value='';setLoginPending(false);
  el('dashboard').hidden=true;el('loginPanel').hidden=false;el('headerText').textContent='管理者ログイン';
  status('loginStatus',message||'');status('dashboardStatus','');status('editStatus','');
}
function loadGames(message,quiet){
  if(!token)return;
  const session=sessionRev,request=++listRev;
  if(!quiet&&!loaded)status('dashboardStatus','読み込み中…');
  google.script.run.withSuccessHandler(result=>{
    if(session!==sessionRev||request!==listRev)return;
    if(result&&result.expired){logout(result.error);return}
    if(!result||!result.ok||!Array.isArray(result.games)){status('dashboardStatus',result&&result.error||'ゲーム一覧の取得に失敗しました。',true);return}
    const nextCounts=result.counts||{},changed=!loaded||JSON.stringify(games)!==JSON.stringify(result.games)||JSON.stringify(counts)!==JSON.stringify(nextCounts);
    games=result.games;counts=nextCounts;loaded=true;
    if(changed)renderGames();
    if(message||!quiet)status('dashboardStatus',message||'');
  }).withFailureHandler(()=>{if(session===sessionRev&&request===listRev)status('dashboardStatus','通信に失敗しました。再読み込みしてください。',true)}).getAdminGames(token);
}
function setLoginPending(pending){
  el('loginFields').hidden=pending;
  el('password').disabled=pending;
  el('loginButton').disabled=pending;
  el('loginStatus').classList.toggle('pending',pending);
}
el('loginForm').addEventListener('submit',e=>{
  e.preventDefault();
  if(el('loginButton').disabled||token)return;
  const field=el('password'), password=field.value;
  if(!password)return;
  const request=++sessionRev;
  field.value='';setLoginPending(true);status('loginStatus','ログイン中…');
  const failed=message=>{setLoginPending(false);status('loginStatus',message,true);field.focus();};
  google.script.run.withSuccessHandler(r=>{
    if(request!==sessionRev)return;
    if(!r||!r.ok||typeof r.token!=='string'){failed(r&&r.error||'認証に失敗しました。');return;}
    token=r.token;el('loginPanel').hidden=true;el('dashboard').hidden=false;el('headerText').textContent='管理者モード';
    setLoginPending(false);status('loginStatus','');
    timer=setTimeout(()=>logout('15分経過したためログアウトしました。'),15*60*1000);
    loadGames('',false);
  }).withFailureHandler(()=>{if(request===sessionRev)failed('通信に失敗しました。');}).loginAdmin(password);
});
function updateControls(){
  el('saveButton').disabled=saving||imageBusy;
  el('cancelEdit').disabled=saving;el('closeDialog').disabled=saving;
  for(const id of ['name','url','description','recommended','imageUrl','pickFile','removeImage','keepImage','imageFile'])el(id).disabled=saving;
}
function previewOriginal(){
  const rev=++imageRev;
  imageMode=editing?'keep':'none';imageData='';imageBusy=false;
  el('imageUrl').value='';el('imageFile').value='';
  showImage(el('preview'),'','画像なし');
  el('imageInfo').textContent=editing?'現在の画像を保持します。':'画像を選ぶか、下に画像URLを入力してください。';
  if(editing)loadThumbnail(editing,src=>{if(rev===imageRev&&el('editDialog').open)showImage(el('preview'),src,'画像なし')});
  updateControls();
}
function openEditor(game){
  if(!token||saving||el('editDialog').open)return;
  editing=game||null;el('editForm').reset();imageBusy=false;saving=false;
  el('dialogTitle').textContent=editing?'ゲームを編集':'リンクを追加';
  el('name').value=editing?editing.name:'';el('url').value=editing?editing.url:'';el('description').value=editing?editing.description:'';
  el('recommended').checked=!!(editing&&editing.recommended);
  el('keepImage').hidden=!editing;status('editStatus','');
  el('editDialog').showModal();previewOriginal();el('name').focus();
}
function closeEditor(){if(saving)return;imageRev++;imageBusy=false;imageData='';editing=null;el('editDialog').close();el('editForm').reset()}
function readImage(file){
  if(!file||saving)return;
  if(!file.type.startsWith('image/')||file.size>20*1024*1024){status('editStatus','20MB以下の画像ファイルを選択してください。',true);return}
  const rev=++imageRev;imageBusy=true;updateControls();status('editStatus','画像を圧縮しています…');
  const objectUrl=URL.createObjectURL(file),img=new Image();
  const finish=(error,data)=>{
    URL.revokeObjectURL(objectUrl);if(rev!==imageRev)return;imageBusy=false;updateControls();
    if(error){status('editStatus',error,true);return}
    imageMode='upload';imageData=data;el('imageUrl').value='';el('imageFile').value='';
    showImage(el('preview'),'data:image/jpeg;base64,'+data,'画像なし');
    el('imageInfo').textContent='画像を選択しました。保存すると公開一覧に反映されます。';status('editStatus','');
  };
  img.onerror=()=>finish('画像を読み込めませんでした。PNGまたはJPEGをお試しください。');
  img.onload=()=>{
    try{
      const w=img.naturalWidth,h=img.naturalHeight;
      if(!w||!h||w*h>40000000)throw Error('image size');
      const ratio=16/9,cropW=Math.min(w,h*ratio),cropH=Math.min(h,w/ratio);
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      if(!ctx)throw Error('canvas');
      const sizes=[640,480,360,256],qualities=[.84,.7,.55,.4];
      for(const size of sizes){
        canvas.width=size;canvas.height=Math.round(size/ratio);ctx.fillStyle='#10121c';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,(w-cropW)/2,(h-cropH)/2,cropW,cropH,0,0,canvas.width,canvas.height);
        for(const q of qualities){const data=canvas.toDataURL('image/jpeg',q).split(',')[1];if(data&&data.length<=120000){finish('',data);return}}
      }
      throw Error('image compression');
    }catch(_){finish('画像を圧縮できませんでした。小さい画像を選択してください。')}
  };
  img.src=objectUrl;
}
el('logout').addEventListener('click',()=>logout('ログアウトしました。'));
el('search').addEventListener('input',renderGames);
el('openAdd').addEventListener('click',()=>openEditor(null));
el('closeDialog').addEventListener('click',closeEditor);
el('cancelEdit').addEventListener('click',closeEditor);
el('editDialog').addEventListener('cancel',e=>{e.preventDefault();closeEditor()});
el('pickFile').addEventListener('click',()=>el('imageFile').click());
el('imageFile').addEventListener('change',()=>{const file=el('imageFile').files[0];if(file)readImage(file);el('imageFile').value=''});
for(const type of ['dragenter','dragover'])el('dropZone').addEventListener(type,e=>{e.preventDefault();if(!saving){el('dropZone').classList.add('drag');e.dataTransfer.dropEffect='copy'}});
el('dropZone').addEventListener('dragleave',e=>{if(!el('dropZone').contains(e.relatedTarget))el('dropZone').classList.remove('drag')});
el('dropZone').addEventListener('drop',e=>{e.preventDefault();el('dropZone').classList.remove('drag');if(!saving&&e.dataTransfer.files.length)readImage(e.dataTransfer.files[0]);else if(!saving)status('editStatus','画像ファイルをドロップしてください。',true)});
el('removeImage').addEventListener('click',()=>{
  imageRev++;imageBusy=false;imageMode='none';imageData='';el('imageUrl').value='';el('imageFile').value='';showImage(el('preview'),'','画像なし');el('imageInfo').textContent='画像なしで保存します。';status('editStatus','');updateControls();
});
el('keepImage').addEventListener('click',()=>{previewOriginal();status('editStatus','')});
el('imageUrl').addEventListener('input',()=>{
  imageRev++;imageBusy=false;imageData='';const val=el('imageUrl').value.trim();imageMode=val?'url':(editing?'keep':'none');
  if(val){showImage(el('preview'),safeHttps(val),'画像なし');el('imageInfo').textContent='入力した画像URLを使用します。';updateControls()}
  else previewOriginal();
  status('editStatus','');
});
el('editForm').addEventListener('submit',e=>{
  e.preventDefault();if(!token||saving||imageBusy)return;
  const request=sessionRev;
  const data={id:editing?editing.id:'',revision:editing?editing.revision:0,name:el('name').value,url:el('url').value,description:el('description').value,recommended:el('recommended').checked,imageMode:imageMode,image:el('imageUrl').value,imageData:imageData};
  saving=true;updateControls();status('editStatus','保存中…');
  google.script.run.withSuccessHandler(r=>{
    if(request!==sessionRev)return;saving=false;updateControls();
    if(r&&r.expired){logout(r.error);return}
    if(!r||!r.ok){status('editStatus',r&&r.error||'保存に失敗しました。',true);return}
    closeEditor();loadGames('「'+data.name+'」を保存しました。公開一覧にも反映されます。',false);
  }).withFailureHandler(()=>{
    if(request!==sessionRev)return;saving=false;updateControls();status('editStatus','通信に失敗しました。再保存前に一覧を確認してください。',true);
  }).saveGame(token,data);
});
setInterval(()=>{if(token&&!el('editDialog').open)loadGames('',true)},20000);
window.addEventListener('focus',()=>{if(token&&!el('editDialog').open)loadGames('',true)});
window.addEventListener('pagehide',()=>{if(token)logout('')});
})();
</script></body></html>
`;
