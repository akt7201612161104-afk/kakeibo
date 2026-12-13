/* Gmail取り込み(自分で公開するPWA版のみ)。Googleのログイン後、端末内でGmail APIを呼びます。 */
(function(){
'use strict';
var SENDERS=['paypaycard-info@mail.paypay-card.co.jp','rcard-card-notice@mkrm.rakuten.co.jp','rcard-card-fix@mkrm.rakuten.co.jp','rpay-completion-customer@mkrm.rakuten.co.jp'];
var tok=null,tokExp=0;
function LS(k,v){try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v);}catch(e){}return null;}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function hasGIS(){return !!(window.google&&google.accounts&&google.accounts.oauth2);}
function loadGIS(){
  return new Promise(function(res,rej){
    if(hasGIS())return res();
    var s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';
    s.onload=function(){res();};
    s.onerror=function(){rej(new Error('Googleのログイン部品を読み込めませんでした。通信環境を確認してください。'));};
    document.head.appendChild(s);
  });
}
function status(t){var el=document.getElementById('gm-status');if(el)el.textContent=t;}

function card(){
  var id=LS('kakeibo.gcid')||'',last=+LS('kakeibo.gsync')||0;
  setTimeout(function(){loadGIS().catch(function(){});},0);
  return '<section class="card"><h2>Gmailから取り込む</h2>'+
    '<p class="hint">PayPayカード、楽天カード(速報・確定版)、楽天ペイの通知メールを、Gmailから探して記録に追加します。メールの内容は端末の外へ送りません。初回は直近31日分、2回目以降は前回以降の分を取得します。</p>'+
    '<label for="gm-cid">Google OAuthのクライアントID</label>'+
    '<input type="text" id="gm-cid" value="'+esc(id)+'" placeholder="xxxx.apps.googleusercontent.com" autocomplete="off">'+
    '<p class="hint">'+(last?'前回の取得: '+esc(new Date(last).toLocaleString('ja-JP')):'まだ取得していません。')+'</p>'+
    '<div class="btns"><button class="btn pri" data-act="gmail-sync">新着を取り込む</button></div>'+
    '<p class="hint" id="gm-status" role="status"></p></section>';
}

function getToken(cid){
  return new Promise(function(res,rej){
    if(tok&&Date.now()<tokExp-60000)return res(tok);
    var c=google.accounts.oauth2.initTokenClient({
      client_id:cid,
      scope:'https://www.googleapis.com/auth/gmail.readonly',
      callback:function(r){
        if(r.error)return rej(new Error('ログインに失敗しました ('+r.error+')'));
        tok=r.access_token;tokExp=Date.now()+(+r.expires_in||3600)*1000;res(tok);
      },
      error_callback:function(){rej(new Error('ログインが完了しませんでした。ポップアップが閉じられたか、ブロックされています。'));}
    });
    c.requestAccessToken();
  });
}
function api(path){
  return fetch('https://gmail.googleapis.com/gmail/v1/users/me/'+path,{headers:{Authorization:'Bearer '+tok}}).then(function(r){
    if(r.status===401){tok=null;throw new Error('ログインの有効期限が切れました。もう一度押してください。');}
    if(!r.ok)throw new Error('Gmailの取得に失敗しました (コード '+r.status+')');
    return r.json();
  });
}
function listAll(q){
  var ids=[];
  function page(pt){
    return api('messages?maxResults=100&q='+encodeURIComponent(q)+(pt?'&pageToken='+encodeURIComponent(pt):'')).then(function(r){
      (r.messages||[]).forEach(function(m){ids.push(m.id);});
      if(r.nextPageToken&&ids.length<300)return page(r.nextPageToken);
      return ids;
    });
  }
  return page('');
}
function fetchAll(ids){
  var out=[];
  return ids.reduce(function(p,id,i){
    return p.then(function(){
      status('メールを読み込んでいます ('+(i+1)+'/'+ids.length+')');
      return api('messages/'+id+'?format=full').then(function(m){out.push(m);});
    });
  },Promise.resolve()).then(function(){return out;});
}
function dec(s){
  s=s.replace(/-/g,'+').replace(/_/g,'/');
  var b=atob(s),u=new Uint8Array(b.length);
  for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);
  return new TextDecoder('utf-8').decode(u);
}
function walk(p,o){
  if(p.mimeType==='text/plain'&&p.body&&p.body.data)o.plain+=dec(p.body.data)+'\n';
  else if(p.mimeType==='text/html'&&p.body&&p.body.data)o.html+=dec(p.body.data)+'\n';
  (p.parts||[]).forEach(function(c){walk(c,o);});
}
function bodyOf(m){
  var o={plain:'',html:''};walk(m.payload||{},o);
  if(o.plain.trim())return o.plain;
  var h=o.html.replace(/<(style|script)[\s\S]*?<\/\1>/gi,'').replace(/<br\s*\/?>/gi,'\n')
    .replace(/<\/(td|th)>/gi,'\t').replace(/<\/(tr|p|div|table|h\d)>/gi,'\n');
  var d=new DOMParser().parseFromString(h,'text/html');
  return d.body?d.body.textContent:'';
}

function sync(){
  var A=window.KAKEIBO_API;if(!A)return;
  var el=document.getElementById('gm-cid'),cid=((el&&el.value)||LS('kakeibo.gcid')||'').trim();
  if(!cid){status('クライアントIDを入力してください。');return;}
  LS('kakeibo.gcid',cid);
  status('Googleにログインしています…');
  var p=hasGIS()?Promise.resolve():loadGIS();
  p.then(function(){return getToken(cid);}).then(function(){
    var last=+LS('kakeibo.gsync')||0;
    var since=last?Math.floor((last-86400000)/1000):Math.floor((Date.now()-31*86400000)/1000);
    status('メールを検索しています…');
    return listAll('from:('+SENDERS.join(' OR ')+') after:'+since);
  }).then(function(ids){
    if(!ids.length)return [];
    return fetchAll(ids);
  }).then(function(msgs){
    msgs.sort(function(a,b){return (+a.internalDate)-(+b.internalDate);});
    var found=[],bad=0;
    msgs.forEach(function(m){var f=A.parse(bodyOf(m));if(f.length)found=found.concat(f);else bad++;});
    var r=A.apply(found,{stay:true});
    LS('kakeibo.gsync',String(Date.now()));
    status('メール'+msgs.length+'通を確認しました。追加 '+r.add.length+'件'+(r.merged?'、楽天ペイとまとめた速報 '+r.merged+'件':'')+(r.dup?'、取込済み '+r.dup+'件':'')+(bad?'。読み取れなかったメールが '+bad+'通あります(形式が違う可能性があります)':'')+'。');
  }).catch(function(e){status(e&&e.message?e.message:'取り込みに失敗しました。');});
}

window.KAKEIBO_GMAIL={card:card,sync:sync};
document.addEventListener('change',function(e){if(e.target&&e.target.id==='gm-cid')LS('kakeibo.gcid',e.target.value.trim());});
})();
