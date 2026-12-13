/**
 * Caso de uso de importação de playlists externas via WebView autenticada.
 * Fornece metadados das fontes suportadas (Spotify) e o script auto-contido
 * injetado na página autenticada do serviço pelo host do Sonary.
 */

import {
  ExternalImportScriptPayload,
  ExternalImportSource,
} from '../contract/mediaProvider';

export const SPOTIFY_SOURCE_ID = 'spotify';
export const SPOTIFY_LIKED_SONGS_ID = '__liked_songs__';

export const SPOTIFY_IMPORT_SOURCE: ExternalImportSource = {
  id: SPOTIFY_SOURCE_ID,
  name: 'Spotify',
  description: 'Importe suas playlists públicas, privadas e Músicas Curtidas.',
  loginUrl:
    'https://accounts.spotify.com/pt-BR/login?continue=https%3A%2F%2Fopen.spotify.com%2F',
  readyUrlPrefixes: ['https://open.spotify.com/'],
  userAgent:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

/**
 * Script ES2019 auto-contido injetado na WebView interativa do Spotify (beforeContentLoaded + fallback onLoadEnd).
 * Captura passivamente headers/hashes/libraryV3 da SPA e usa Pathfinder GraphQL com fallback REST /v1.
 * Mantém tokens exclusivamente em memória local da página (nunca persiste nem vaza ao host).
 */
export const SPOTIFY_IMPORT_SCRIPT_CODE = `(function(){
'use strict';
if(window.__SONARY_SPOTIFY_IMPORTER_INSTALLED__)return;
window.__SONARY_SPOTIFY_IMPORTER_INSTALLED__=true;

var SOURCE_ID='spotify';
var LIKED_ID='__liked_songs__';
var API='https://api.spotify.com';
var PARTNER='https://api-partner.spotify.com';
var OPEN='https://open.spotify.com';
var DEFAULT_PF_URL=PARTNER+'/pathfinder/v2/query';
var MAX_PLAYLISTS=500,MAX_TRACKS=5000,PL_LIMIT=50,LIKED_LIMIT=50,TR_LIMIT=100;
var MAX_429_RETRIES=2,MAX_RETRY_MS=10000,DEFAULT_RETRY_MS=1500,EXP_BUF_MS=15000;
var PAGE_DELAY_MS=180,MAX_POLLS=12,POLL_MS=500,HYDRATION_GRACE_MS=1500;

var nativeFetch=typeof window.fetch==='function'?window.fetch.bind(window):null;
var accessToken=null,accessTokenExp=0,capturedBearer=null,lastRejectedBearer=null;
var capturedClient=null,capturedPlatform='WebPlayer',capturedVersion=null;
var pathfinderUrl=DEFAULT_PF_URL;
var capturedHashes=Object.create(null);
var capturedLibraryVars=null;
var cachedLibraryV3=null;
var webpackChunkCount=0;
var knownAnonymous=false,knownAuthDom=false,spaAuthConfirmed=false;
var readyEmitted=false,authReqEmitted=false,pollTimer=null,graceWakeup=null;
var cancelledIds=new Set(),cancelWakeups=Object.create(null);

function post(msg){
  try{
    if(window.ReactNativeWebView&&typeof window.ReactNativeWebView.postMessage==='function'){
      window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    }
  }catch(_){}
}
function stopPoll(){if(pollTimer!==null){clearInterval(pollTimer);pollTimer=null;}}
function wakeGrace(){if(typeof graceWakeup==='function'){var fn=graceWakeup;graceWakeup=null;fn();}}
function emitReady(){
  if(readyEmitted)return;
  readyEmitted=true;authReqEmitted=false;stopPoll();wakeGrace();
  post({type:'import_ready',sourceId:SOURCE_ID});
}
function emitAuthReq(){
  if(authReqEmitted||readyEmitted)return;
  authReqEmitted=true;
  post({type:'import_auth_required',sourceId:SOURCE_ID});
}
function isCancelled(id){return Boolean(id&&cancelledIds.has(id));}
function makeCancelErr(){var e=new Error('Cancelled');e.__cancelled=true;return e;}
function makeErr(code,msg,diag){var e=new Error(diag?msg+' ['+diag+']':msg);e.code=code;if(diag)e.diag=diag;return e;}
function checkCancel(id){if(isCancelled(id))throw makeCancelErr();}

function sleepCancel(ms,reqId){
  if(ms<=0)return isCancelled(reqId)?Promise.reject(makeCancelErr()):Promise.resolve();
  return new Promise(function(resolve,reject){
    if(isCancelled(reqId)){reject(makeCancelErr());return;}
    var done=false;
    var onCancel=function(){
      if(done)return;done=true;clearTimeout(t);
      if(reqId&&cancelWakeups[reqId]===onCancel)delete cancelWakeups[reqId];
      reject(makeCancelErr());
    };
    var t=setTimeout(function(){
      if(done)return;done=true;
      if(reqId&&cancelWakeups[reqId]===onCancel)delete cancelWakeups[reqId];
      if(isCancelled(reqId))reject(makeCancelErr());else resolve();
    },ms);
    if(reqId)cancelWakeups[reqId]=onCancel;
  });
}

function cleanText(raw){
  if(typeof raw!=='string')return '';
  return raw
    .replace(/<[^>]*>/g,' ')
    .replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>')
    .replace(/&quot;/gi,'"').replace(/&#39;|&#x27;|&apos;/gi,"'").replace(/&nbsp;/gi,' ')
    .replace(/&#(\\d+);/g,function(_,d){var c=parseInt(d,10);return isFinite(c)&&c>0&&c<=0x10ffff?String.fromCodePoint(c):'';})
    .replace(/&#x([0-9a-f]+);/gi,function(_,h){var c=parseInt(h,16);return isFinite(c)&&c>0&&c<=0x10ffff?String.fromCodePoint(c):'';})
    .replace(/\\s+/g,' ').trim();
}

function pickCover(images){
  if(!images)return null;
  var list=Array.isArray(images)?images:(Array.isArray(images.sources)?images.sources:null);
  if(!list&&Array.isArray(images.items)){
    for(var j=0;j<images.items.length;j+=1){
      var nested=pickCover(images.items[j]);
      if(nested)return nested;
    }
    return null;
  }
  if(!list)return null;
  for(var i=0;i<list.length;i+=1){
    var u=list[i]&&typeof list[i].url==='string'?list[i].url.trim():'';
    if(u.indexOf('https://')===0)return u;
  }
  return null;
}

function isFreshExp(exp){return !exp||Date.now()+EXP_BUF_MS<exp;}
function isTokenFresh(){return Boolean(accessToken&&isFreshExp(accessTokenExp));}
function setToken(tok,exp){
  if(typeof tok!=='string')return false;
  var t=tok.trim();if(!t)return false;
  accessToken=t;accessTokenExp=typeof exp==='number'&&isFinite(exp)&&exp>0?exp:0;
  return true;
}

function readHeader(headers,lower){
  if(!headers)return null;
  try{
    if(typeof headers.get==='function')return headers.get(lower);
    if(Array.isArray(headers)){
      for(var i=0;i<headers.length;i+=1){
        if(Array.isArray(headers[i])&&String(headers[i][0]||'').toLowerCase()===lower)return String(headers[i][1]||'');
      }
      return null;
    }
    if(typeof headers==='object'){
      var ks=Object.keys(headers);
      for(var k=0;k<ks.length;k+=1){
        if(ks[k].toLowerCase()===lower)return String(headers[ks[k]]||'');
      }
    }
  }catch(_){}
  return null;
}

function isSpotifyApiHostUrl(u){return u.indexOf(API+'/')===0||u.indexOf(PARTNER+'/')===0;}
function isPathfinderUrl(u){return typeof u==='string'&&u.indexOf(PARTNER+'/pathfinder/')===0;}

function captureHeaders(urlStr,headers){
  if(!urlStr||!headers||!isSpotifyApiHostUrl(urlStr))return null;
  var reqBearer=null;
  var auth=readHeader(headers,'authorization');
  if(auth&&/^Bearer\\s+/i.test(auth)){
    var t=auth.replace(/^Bearer\\s+/i,'').trim();
    if(t){capturedBearer=t;reqBearer=t;}
  }
  var ct=readHeader(headers,'client-token');
  if(ct&&ct.trim())capturedClient=ct.trim();
  var ap=readHeader(headers,'app-platform');
  if(ap&&ap.trim())capturedPlatform=ap.trim();
  var av=readHeader(headers,'spotify-app-version');
  if(av&&av.trim())capturedVersion=av.trim();
  return reqBearer;
}

function parsePathfinderMeta(urlStr,body){
  if(!isPathfinderUrl(urlStr))return null;
  var baseUrl=urlStr.split('?')[0];
  if(isPathfinderUrl(baseUrl))pathfinderUrl=baseUrl;
  var op=null,hash=null,vars=null;
  try{
    if(typeof body==='string'&&body.trim().charAt(0)==='{'){
      var parsed=JSON.parse(body);
      if(parsed&&typeof parsed==='object'){
        if(typeof parsed.operationName==='string')op=parsed.operationName.trim();
        if(parsed.extensions&&parsed.extensions.persistedQuery&&typeof parsed.extensions.persistedQuery.sha256Hash==='string'){
          hash=parsed.extensions.persistedQuery.sha256Hash.trim();
        }
        if(parsed.variables&&typeof parsed.variables==='object')vars=parsed.variables;
      }
    }else if(urlStr.indexOf('?')!==-1){
      var qs=urlStr.slice(urlStr.indexOf('?')+1).split('&');
      for(var i=0;i<qs.length;i+=1){
        var eq=qs[i].indexOf('=');
        if(eq===-1)continue;
        var k=decodeURIComponent(qs[i].slice(0,eq));
        var v=decodeURIComponent(qs[i].slice(eq+1).replace(/\\+/g,' '));
        if(k==='operationName')op=v.trim();
        else if(k==='extensions'){
          var ext=JSON.parse(v);
          if(ext&&ext.persistedQuery&&typeof ext.persistedQuery.sha256Hash==='string')hash=ext.persistedQuery.sha256Hash.trim();
        }else if(k==='variables'){
          var pv=JSON.parse(v);
          if(pv&&typeof pv==='object')vars=pv;
        }
      }
    }
  }catch(_){}
  if(op&&hash&&/^[a-f0-9]{16,128}$/i.test(hash)){
    capturedHashes[op]=hash;
  }
  if(op==='libraryV3'&&vars){
    capturedLibraryVars=vars;
  }
  return op?{op:op,vars:vars}:null;
}

function handleObservedSpaResponse(urlStr,pfMeta,reqBearer,data){
  if(!data||typeof data!=='object')return;
  if(urlStr.indexOf('https://clienttoken.spotify.com/')===0){
    var gtok=data.granted_token&&typeof data.granted_token.token==='string'?data.granted_token.token.trim():'';
    if(gtok)capturedClient=gtok;
    return;
  }
  if(urlStr.indexOf('/get_access_token')!==-1||urlStr.indexOf('/api/token')!==-1){
    if(data.isAnonymous===true){knownAnonymous=true;emitAuthReq();}
    else if(data.isAnonymous===false&&setToken(data.accessToken,Number(data.accessTokenExpirationTimestampMs)||0)){
      knownAnonymous=false;knownAuthDom=true;emitReady();
    }
    return;
  }
  if(knownAnonymous)return;

  // Cache passivo de libraryV3 da própria SPA (responde list_playlists sem chamada extra)
  if(pfMeta&&pfMeta.op==='libraryV3'&&data.data&&data.data.me&&data.data.me.libraryV3){
    var lib=data.data.me.libraryV3;
    var reqOff=pfMeta.vars&&typeof pfMeta.vars.offset==='number'?Math.floor(pfMeta.vars.offset):0;
    var reqLim=pfMeta.vars&&typeof pfMeta.vars.limit==='number'?Math.floor(pfMeta.vars.limit):PL_LIMIT;
    if(reqOff===0||!cachedLibraryV3){
      cachedLibraryV3={
        items:Array.isArray(lib.items)?lib.items:[],
        totalCount:typeof lib.totalCount==='number'&&isFinite(lib.totalCount)?Math.floor(lib.totalCount):0,
        offset:reqOff,limit:reqLim,capturedAt:Date.now()
      };
    }
    var tok=reqBearer||capturedBearer;
    if(tok&&setToken(tok,accessTokenExp)){spaAuthConfirmed=true;emitReady();}
    return;
  }

  // Confirma sessão autenticada quando a própria SPA recebe 200 OK com dados de usuário (sem chamar /v1/me)
  var hasMeData=Boolean(
    (data.data&&data.data.me&&typeof data.data.me==='object'&&Object.keys(data.data.me).length>0)||
    (urlStr.indexOf(API+'/v1/me')===0&&typeof data.id==='string'&&data.id.trim())
  );
  var tok2=reqBearer||capturedBearer;
  if(tok2&&(hasMeData||(knownAuthDom&&isSpotifyApiHostUrl(urlStr)))){
    if(setToken(tok2,accessTokenExp)){
      spaAuthConfirmed=true;
      if(hasMeData)emitReady();
    }
  }
}

function installInterceptors(){
  if(nativeFetch&&!window.__SONARY_SPOTIFY_FETCH_HOOKED__){
    window.__SONARY_SPOTIFY_FETCH_HOOKED__=true;
    window.fetch=function(input,init){
      var u='',reqBearer=null,pfMeta=null;
      try{
        u=typeof input==='string'?input:input&&typeof input.url==='string'?input.url:String(input||'');
        var hdrs=(init&&init.headers)||(input&&typeof input==='object'&&input.headers)||null;
        if(hdrs)reqBearer=captureHeaders(u,hdrs);
        var body=init&&typeof init.body==='string'?init.body:null;
        pfMeta=parsePathfinderMeta(u,body);
      }catch(_){}
      var p=nativeFetch(input,init);
      var shouldInspect=Boolean(
        u&&(
          u.indexOf('/get_access_token')!==-1||
          u.indexOf('/api/token')!==-1||
          u.indexOf('https://clienttoken.spotify.com/')===0||
          isPathfinderUrl(u)||
          u.indexOf(API+'/v1/me')===0
        )
      );
      if(shouldInspect){
        p.then(function(res){
          if(!res||!res.ok||typeof res.clone!=='function')return;
          return res.clone().json().then(function(d){handleObservedSpaResponse(u,pfMeta,reqBearer,d);}).catch(function(){});
        }).catch(function(){});
      }
      return p;
    };
  }
  try{
    if(typeof window.XMLHttpRequest==='function'&&window.XMLHttpRequest.prototype&&!window.__SONARY_SPOTIFY_XHR_HOOKED__){
      window.__SONARY_SPOTIFY_XHR_HOOKED__=true;
      var oOpen=window.XMLHttpRequest.prototype.open;
      var oSet=window.XMLHttpRequest.prototype.setRequestHeader;
      var oSend=window.XMLHttpRequest.prototype.send;
      if(typeof oOpen==='function'&&typeof oSet==='function'){
        window.XMLHttpRequest.prototype.open=function(m,url){
          this.__sonaryUrl=typeof url==='string'?url:String(url||'');
          this.__sonaryBearer=null;this.__sonaryPf=null;
          return oOpen.apply(this,arguments);
        };
        window.XMLHttpRequest.prototype.setRequestHeader=function(n,v){
          try{
            var u=this.__sonaryUrl||'';
            if(isSpotifyApiHostUrl(u)){
              var l=String(n||'').toLowerCase(),val=String(v||'');
              if(l==='authorization'&&/^Bearer\\s+/i.test(val)){
                var tok=val.replace(/^Bearer\\s+/i,'').trim();
                if(tok){capturedBearer=tok;this.__sonaryBearer=tok;}
              }else if(l==='client-token'&&val.trim())capturedClient=val.trim();
              else if(l==='app-platform'&&val.trim())capturedPlatform=val.trim();
              else if(l==='spotify-app-version'&&val.trim())capturedVersion=val.trim();
            }
          }catch(_){}
          return oSet.apply(this,arguments);
        };
        if(typeof oSend==='function'){
          window.XMLHttpRequest.prototype.send=function(body){
            try{
              var u=this.__sonaryUrl||'';
              if(isPathfinderUrl(u))this.__sonaryPf=parsePathfinderMeta(u,typeof body==='string'?body:null);
              if(typeof this.addEventListener==='function'&&(isPathfinderUrl(u)||u.indexOf('https://clienttoken.spotify.com/')===0)){
                var xhr=this;
                this.addEventListener('load',function(){
                  try{
                    if(xhr.status>=200&&xhr.status<300&&typeof xhr.responseText==='string'&&xhr.responseText){
                      handleObservedSpaResponse(u,xhr.__sonaryPf,xhr.__sonaryBearer,JSON.parse(xhr.responseText));
                    }
                  }catch(_){}
                });
              }
            }catch(_){}
            return oSend.apply(this,arguments);
          };
        }
      }
    }
  }catch(_){}
}

function discoverWebpackHashes(){
  try{
    var chunks=window.webpackChunkclient_web;
    if(!Array.isArray(chunks)||chunks.length<=webpackChunkCount)return;
    webpackChunkCount=chunks.length;
    var patterns=[
      /["'](libraryV3|fetchPlaylist|fetchPlaylistContents|fetchLibraryTracks)["']\\s*,\\s*["']query["']\\s*,\\s*["']([a-f0-9]{64})["']/gi,
      /(?:operationName|name)\\s*:\\s*["'](libraryV3|fetchPlaylist|fetchPlaylistContents|fetchLibraryTracks)["'][^\\n}]{0,160}?sha256Hash\\s*:\\s*["']([a-f0-9]{64})["']/gi
    ];
    for(var i=0;i<chunks.length;i+=1){
      var mods=chunks[i]&&chunks[i][1];
      if(!mods||typeof mods!=='object')continue;
      var keys=Object.keys(mods);
      for(var k=0;k<keys.length;k+=1){
        var fn=mods[keys[k]];
        if(typeof fn!=='function')continue;
        var src=Function.prototype.toString.call(fn);
        if(src.indexOf('fetchPlaylist')===-1&&src.indexOf('fetchLibraryTracks')===-1&&src.indexOf('libraryV3')===-1)continue;
        for(var p=0;p<patterns.length;p+=1){
          patterns[p].lastIndex=0;
          var m;
          while((m=patterns[p].exec(src))!==null){
            if(!capturedHashes[m[1]])capturedHashes[m[1]]=m[2];
          }
        }
      }
    }
  }catch(_){}
}

function getOpHash(op){
  if(capturedHashes[op])return capturedHashes[op];
  discoverWebpackHashes();
  return capturedHashes[op]||null;
}

function readDomSession(){
  try{
    if(typeof document==='undefined'||typeof document.getElementById!=='function')return null;
    var el=document.getElementById('session');
    if(!el)return null;
    var raw=el.textContent||el.innerText||'';
    if(!raw.trim())return null;
    var d=JSON.parse(raw);
    if(!d||typeof d!=='object')return null;
    var tok=typeof d.accessToken==='string'?d.accessToken.trim():'';
    return {isAnonymous:d.isAnonymous===true,token:tok||null,expiresAt:Number(d.accessTokenExpirationTimestampMs)||0};
  }catch(_){return null;}
}

async function fetchOpenSession(){
  if(!nativeFetch)return null;
  var eps=[OPEN+'/get_access_token?reason=transport&productType=web_player',OPEN+'/api/token?reason=init&productType=web-player'];
  for(var i=0;i<eps.length;i+=1){
    try{
      var res=await nativeFetch(eps[i],{method:'GET',credentials:'include',headers:{Accept:'application/json'}});
      if(!res||!res.ok)continue;
      var d=await res.json();
      if(!d||typeof d!=='object')continue;
      if(d.isAnonymous===true)return {isAnonymous:true,token:null,expiresAt:0};
      var tok=typeof d.accessToken==='string'?d.accessToken.trim():'';
      if(tok)return {isAnonymous:false,token:tok,expiresAt:Number(d.accessTokenExpirationTimestampMs)||0};
    }catch(_){}
  }
  return null;
}

function buildAuthHeaders(tok,isJsonPost){
  var h={Authorization:'Bearer '+tok,Accept:'application/json','app-platform':capturedPlatform||'WebPlayer'};
  if(capturedClient)h['client-token']=capturedClient;
  if(capturedVersion)h['spotify-app-version']=capturedVersion;
  if(isJsonPost)h['Content-Type']='application/json;charset=UTF-8';
  return h;
}

async function verifyBearer(tok){
  if(!nativeFetch||!tok)return false;
  if(spaAuthConfirmed&&tok===accessToken)return true;
  try{
    var res=await nativeFetch(API+'/v1/me',{method:'GET',headers:buildAuthHeaders(tok,false)});
    if(!res||!res.ok)return false;
    var d=await res.json();
    return Boolean(d&&typeof d.id==='string'&&d.id.trim());
  }catch(_){return false;}
}

async function ensureToken(force){
  if(!force&&isTokenFresh())return accessToken;
  if(!force){
    var ds=readDomSession();
    if(ds&&!ds.isAnonymous&&ds.token&&isFreshExp(ds.expiresAt)&&setToken(ds.token,ds.expiresAt))return accessToken;
  }
  if(force&&capturedBearer&&capturedBearer!==accessToken&&capturedBearer!==lastRejectedBearer){
    if(spaAuthConfirmed||await verifyBearer(capturedBearer)){
      if(setToken(capturedBearer,0))return accessToken;
    }else lastRejectedBearer=capturedBearer;
  }
  var rs=await fetchOpenSession();
  if(rs){
    if(rs.isAnonymous){knownAnonymous=true;accessToken=null;accessTokenExp=0;return null;}
    if(rs.token&&setToken(rs.token,rs.expiresAt))return accessToken;
  }
  if(capturedBearer&&capturedBearer!==accessToken&&capturedBearer!==lastRejectedBearer){
    if(spaAuthConfirmed||await verifyBearer(capturedBearer)){
      if(setToken(capturedBearer,0))return accessToken;
    }else lastRejectedBearer=capturedBearer;
  }
  return !force&&isTokenFresh()?accessToken:null;
}

function parseRetryAfter(headers){
  var raw=readHeader(headers,'retry-after');
  if(raw===null||raw===undefined||String(raw).trim()==='')return {ms:DEFAULT_RETRY_MS,label:''};
  var s=String(raw).trim(),n=Number(s);
  if(isFinite(n)&&n>=0)return {ms:Math.min(MAX_RETRY_MS,Math.max(0,Math.round(n*1000))),label:Math.round(n)+'s'};
  var dt=Date.parse(s);
  if(isFinite(dt)){
    var delta=Math.max(0,Math.round(dt-Date.now()));
    return {ms:Math.min(MAX_RETRY_MS,delta),label:Math.round(delta/1000)+'s'};
  }
  return {ms:DEFAULT_RETRY_MS,label:''};
}

function isSafeApiUrl(u){return typeof u==='string'&&u.indexOf(API+'/')===0;}

async function fetchWithAuthAndRetry(url,method,body,reqId,label,max429){
  checkCancel(reqId);
  if(!nativeFetch)throw makeErr('EXTRACTION_FAILED','Ambiente WebView sem suporte a fetch.');
  var tok=await ensureToken(false);
  checkCancel(reqId);
  if(!tok)throw makeErr('AUTH_EXPIRED','Sua sessão do Spotify expirou. Faça login novamente.');

  var retryCap=typeof max429==='number'?max429:MAX_429_RETRIES;
  var authRetried=false,rlRetries=0;
  var isPost=method==='POST';
  while(true){
    checkCancel(reqId);
    var res;
    try{
      var init={method:method,headers:buildAuthHeaders(tok,isPost)};
      if(isPost&&body!==undefined)init.body=body;
      res=await nativeFetch(url,init);
    }catch(_){
      checkCancel(reqId);
      throw makeErr('EXTRACTION_FAILED','Falha de rede ao consultar o Spotify.','net '+label);
    }
    checkCancel(reqId);

    if(res.status===401){
      if(!authRetried){
        authRetried=true;
        var prev=tok;tok=await ensureToken(true);checkCancel(reqId);
        if(tok&&tok!==prev)continue;
      }
      accessToken=null;accessTokenExp=0;
      throw makeErr('AUTH_EXPIRED','Sua sessão do Spotify expirou. Faça login novamente.','401 '+label);
    }
    if(res.status===429){
      var ra=parseRetryAfter(res.headers);
      if(rlRetries<retryCap){
        rlRetries+=1;
        await sleepCancel(ra.ms,reqId);
        continue;
      }
      var diag='429 '+label+(ra.label?' retry-after='+ra.label:'');
      throw makeErr('RATE_LIMITED','O Spotify limitou temporariamente as requisições. Tente novamente em instantes.',diag);
    }
    var json=null;
    try{json=await res.json();}catch(_){json=null;}
    return {ok:Boolean(res.ok),status:Number(res.status||0),data:json};
  }
}

async function apiGet(url,reqId,pathLabel,max429){
  if(!isSafeApiUrl(url))throw makeErr('EXTRACTION_FAILED','URL da API do Spotify fora do escopo permitido.');
  return fetchWithAuthAndRetry(url,'GET',undefined,reqId,pathLabel||'/v1',max429);
}

async function pathfinderQuery(opName,variables,reqId){
  checkCancel(reqId);
  var hash=getOpHash(opName);
  if(!hash)throw makeErr('EXTRACTION_FAILED','Operação Pathfinder indisponível.','pathfinder '+opName+' missing-hash');
  var targetUrl=isPathfinderUrl(pathfinderUrl)?pathfinderUrl:DEFAULT_PF_URL;
  var payload=JSON.stringify({
    variables:variables||{},
    operationName:opName,
    extensions:{persistedQuery:{version:1,sha256Hash:hash}}
  });
  var res=await fetchWithAuthAndRetry(targetUrl,'POST',payload,reqId,'pathfinder/'+opName,MAX_429_RETRIES);
  var json=res.data;
  if(!res.ok||!json||typeof json!=='object'){
    throw makeErr('EXTRACTION_FAILED','Falha ao consultar biblioteca no Spotify.','HTTP '+res.status+' pathfinder/'+opName);
  }
  if(Array.isArray(json.errors)&&json.errors.length>0&&!json.data){
    var msg0=String((json.errors[0]&&json.errors[0].message)||'');
    var code0=String((json.errors[0]&&json.errors[0].extensions&&json.errors[0].extensions.code)||'');
    if(/PersistedQueryNotFound/i.test(msg0)||/PERSISTED_QUERY_NOT_FOUND/i.test(code0)){
      delete capturedHashes[opName];
      var pqErr=makeErr('EXTRACTION_FAILED','Consulta Pathfinder desatualizada.','pathfinder '+opName+' PersistedQueryNotFound');
      pqErr.persistedNotFound=true;
      throw pqErr;
    }
    throw makeErr('EXTRACTION_FAILED','Erro na consulta Pathfinder do Spotify.','pathfinder '+opName+' gql-error');
  }
  return json.data;
}

function normPlaylist(raw){
  if(!raw||typeof raw!=='object')return null;
  var id=typeof raw.id==='string'?raw.id.trim():'';
  var name=cleanText(raw.name);
  if(!id||!name)return null;
  var cnt=raw.tracks&&typeof raw.tracks.total==='number'?raw.tracks.total:raw.items&&typeof raw.items.total==='number'?raw.items.total:0;
  return {
    id:id,name:name,description:cleanText(raw.description)||null,
    trackCount:isFinite(cnt)&&cnt>=0?Math.floor(cnt):0,
    coverUrl:pickCover(raw.images),isLikedSongs:false
  };
}

function normPathfinderLibraryItem(entry){
  if(!entry||typeof entry!=='object')return null;
  var wrap=entry.item&&typeof entry.item==='object'?entry.item:entry;
  var d=wrap.data&&typeof wrap.data==='object'?wrap.data:wrap;
  if(!d||typeof d!=='object')return null;
  var uri=typeof d.uri==='string'?d.uri:(typeof wrap._uri==='string'?wrap._uri:(typeof wrap.uri==='string'?wrap.uri:''));
  var wType=String(wrap.__typename||''),dType=String(d.__typename||'');

  var isLiked=Boolean(
    (uri&&uri.indexOf(':collection')!==-1)||
    /LikedSongs/i.test(wType)||/LikedSongs/i.test(dType)||
    (dType==='PseudoPlaylist'&&/collection/i.test(uri))
  );
  if(isLiked){
    var likedCnt=Number(
      d.totalCount!==undefined?d.totalCount:
      d.count!==undefined?d.count:
      d.content&&d.content.totalCount!==undefined?d.content.totalCount:
      d.tracks&&d.tracks.totalCount!==undefined?d.tracks.totalCount:0
    );
    if(!isFinite(likedCnt)||likedCnt<=0)return null;
    return {
      id:LIKED_ID,name:'Músicas Curtidas',description:null,
      trackCount:Math.floor(likedCnt),coverUrl:null,isLikedSongs:true
    };
  }

  var isPlaylist=Boolean(
    (uri&&uri.indexOf('spotify:playlist:')===0)||
    dType==='Playlist'||wType==='PlaylistResponseWrapper'
  );
  if(!isPlaylist)return null;
  var id='';
  if(uri&&uri.indexOf('spotify:playlist:')===0){
    id=uri.slice('spotify:playlist:'.length).split(':')[0].trim();
  }else if(typeof d.id==='string'){
    id=d.id.trim();
  }
  var name=cleanText(d.name);
  if(!id||!name)return null;
  var cnt=Number(
    d.content&&d.content.totalCount!==undefined?d.content.totalCount:
    d.tracks&&d.tracks.totalCount!==undefined?d.tracks.totalCount:
    d.totalCount!==undefined?d.totalCount:0
  );
  return {
    id:id,name:name,description:cleanText(d.description)||null,
    trackCount:isFinite(cnt)&&cnt>=0?Math.floor(cnt):0,
    coverUrl:pickCover(d.images),isLikedSongs:false
  };
}

function normTrack(entry){
  if(!entry||typeof entry!=='object')return null;
  var isLocal=Boolean(entry.is_local);
  var raw=entry.track&&typeof entry.track==='object'?entry.track:entry.item&&typeof entry.item==='object'?entry.item:(entry.track===null||entry.item===null)?null:typeof entry.name==='string'?entry:null;
  if(!raw||typeof raw!=='object')return null;
  if(raw.is_local)isLocal=true;
  if((raw.type&&raw.type!=='track')||raw.episode===true||(raw.show&&!raw.album))return null;
  if(typeof raw.uri==='string'&&raw.uri.indexOf('spotify:episode:')===0)return null;

  var title=cleanText(raw.name);
  if(!title)return null;
  var artists=[],seen=Object.create(null);
  if(Array.isArray(raw.artists)){
    for(var i=0;i<raw.artists.length;i+=1){
      var an=raw.artists[i]&&typeof raw.artists[i].name==='string'?cleanText(raw.artists[i].name):'';
      if(!an)continue;
      var k=an.toLowerCase();
      if(!seen[k]){seen[k]=true;artists.push(an);}
    }
  }
  if(isLocal&&artists.length===0)return null;

  var out={title:title,artist:artists.length>0?artists[0]:''};
  if(artists.length>0)out.artists=artists;
  var album=raw.album&&typeof raw.album.name==='string'?cleanText(raw.album.name):'';
  if(album)out.album=album;
  var dMs=Number(raw.duration_ms);
  if(isFinite(dMs)&&dMs>0){var dSec=Math.round(dMs/1000);if(dSec>0)out.durationSec=dSec;}
  var isrc=raw.external_ids&&typeof raw.external_ids.isrc==='string'?raw.external_ids.isrc.trim():'';
  if(isrc&&/^[A-Za-z0-9-]{8,20}$/.test(isrc))out.isrc=isrc;
  return out;
}

function normPathfinderTrack(entry){
  if(!entry||typeof entry!=='object')return null;
  var wrap=entry.itemV2&&typeof entry.itemV2==='object'?entry.itemV2:
    entry.track&&typeof entry.track==='object'?entry.track:
    entry.item&&typeof entry.item==='object'?entry.item:entry;
  if(!wrap||typeof wrap!=='object')return null;
  var wType=String(wrap.__typename||'');
  if(/Episode|NotFound|Restricted|Audiobook/i.test(wType))return null;
  var raw=wrap.data&&typeof wrap.data==='object'?wrap.data:wrap;
  if(!raw||typeof raw!=='object')return null;
  var rType=String(raw.__typename||'');
  if(/Episode|NotFound|Restricted|Audiobook/i.test(rType))return null;
  if(typeof raw.uri==='string'&&raw.uri.indexOf('spotify:episode:')===0)return null;
  var isLocal=Boolean(rType==='LocalTrack'||wType==='LocalTrackResponseWrapper'||raw.is_local||(typeof raw.uri==='string'&&raw.uri.indexOf('spotify:local:')===0));

  var title=cleanText(raw.name);
  if(!title)return null;
  var artistSrc=Array.isArray(raw.artists&&raw.artists.items)?raw.artists.items:Array.isArray(raw.artists)?raw.artists:[];
  var artists=[],seen=Object.create(null);
  for(var i=0;i<artistSrc.length;i+=1){
    var a=artistSrc[i];
    var an=a&&a.profile&&typeof a.profile.name==='string'?cleanText(a.profile.name):(a&&typeof a.name==='string'?cleanText(a.name):'');
    if(!an)continue;
    var k=an.toLowerCase();
    if(!seen[k]){seen[k]=true;artists.push(an);}
  }
  if(isLocal&&artists.length===0)return null;

  var out={title:title,artist:artists.length>0?artists[0]:''};
  if(artists.length>0)out.artists=artists;
  var album=raw.albumOfTrack&&typeof raw.albumOfTrack.name==='string'?cleanText(raw.albumOfTrack.name):
    (raw.album&&typeof raw.album.name==='string'?cleanText(raw.album.name):'');
  if(album)out.album=album;
  var dMs=Number(
    raw.trackDuration&&raw.trackDuration.totalMilliseconds!==undefined?raw.trackDuration.totalMilliseconds:
    raw.duration&&raw.duration.totalMilliseconds!==undefined?raw.duration.totalMilliseconds:
    raw.duration_ms
  );
  if(isFinite(dMs)&&dMs>0){var dSec=Math.round(dMs/1000);if(dSec>0)out.durationSec=dSec;}
  var isrc=raw.external_ids&&typeof raw.external_ids.isrc==='string'?raw.external_ids.isrc.trim():'';
  if(isrc&&/^[A-Za-z0-9-]{8,20}$/.test(isrc))out.isrc=isrc;
  return out;
}

function buildLibraryV3Vars(offset){
  if(capturedLibraryVars&&typeof capturedLibraryVars==='object'){
    var copy={};
    var ks=Object.keys(capturedLibraryVars);
    for(var i=0;i<ks.length;i+=1)copy[ks[i]]=capturedLibraryVars[ks[i]];
    copy.offset=offset;
    copy.limit=PL_LIMIT;
    return copy;
  }
  return {
    filters:['Playlists'],order:null,textFilter:'',
    features:['LIKED_SONGS','YOUR_EPISODES_V2','PRERELEASES','EVENTS'],
    limit:PL_LIMIT,offset:offset,flatten:true,expandedFolders:[],
    folderUri:null,includeFoldersWhenFlattening:true
  };
}

async function listPlaylistsViaPathfinder(reqId){
  var out=[],likedItem=null,seenIds=new Set();
  var offset=0,totalCount=Infinity,pages=0;

  function ingestLibItems(items){
    for(var i=0;i<items.length&&out.length<MAX_PLAYLISTS;i+=1){
      var s=normPathfinderLibraryItem(items[i]);
      if(!s||seenIds.has(s.id))continue;
      seenIds.add(s.id);
      if(s.isLikedSongs){likedItem=s;}
      else out.push(s);
    }
  }

  if(cachedLibraryV3&&cachedLibraryV3.offset===0&&Array.isArray(cachedLibraryV3.items)){
    pages+=1;
    ingestLibItems(cachedLibraryV3.items);
    totalCount=cachedLibraryV3.totalCount||cachedLibraryV3.items.length;
    offset=cachedLibraryV3.items.length;
  }

  while(offset<totalCount&&out.length<MAX_PLAYLISTS&&pages<25){
    checkCancel(reqId);
    if(!getOpHash('libraryV3')){
      if(pages>0)break;
      throw makeErr('EXTRACTION_FAILED','Hash libraryV3 indisponível.','pathfinder libraryV3 missing-hash');
    }
    if(pages>0)await sleepCancel(PAGE_DELAY_MS,reqId);
    pages+=1;
    var data=await pathfinderQuery('libraryV3',buildLibraryV3Vars(offset),reqId);
    var lib=data&&data.me&&data.me.libraryV3;
    if(!lib||!Array.isArray(lib.items)){
      if(pages===1)throw makeErr('EXTRACTION_FAILED','Resposta libraryV3 inesperada.','pathfinder libraryV3 invalid');
      break;
    }
    if(typeof lib.totalCount==='number'&&isFinite(lib.totalCount))totalCount=Math.floor(lib.totalCount);
    ingestLibItems(lib.items);
    if(lib.items.length===0)break;
    offset+=lib.items.length;
  }

  if(likedItem)out.unshift(likedItem);
  if(out.length>MAX_PLAYLISTS)out.length=MAX_PLAYLISTS;
  return out;
}

async function listPlaylistsViaRest(reqId){
  checkCancel(reqId);
  var out=[],seenIds=new Set();

  // Não aborta list_playlists nem desperdiça retries se apenas /v1/me/tracks?limit=1 sofrer 429/403
  try{
    var liked=await apiGet(API+'/v1/me/tracks?limit=1&offset=0',reqId,'/v1/me/tracks',0);
    if(liked.ok&&liked.data&&typeof liked.data.total==='number'&&liked.data.total>0){
      out.push({id:LIKED_ID,name:'Músicas Curtidas',description:null,trackCount:Math.floor(liked.data.total),coverUrl:null,isLikedSongs:true});
      seenIds.add(LIKED_ID);
    }
  }catch(likedErr){
    if((likedErr&&likedErr.__cancelled)||(likedErr&&likedErr.code==='AUTH_EXPIRED'))throw likedErr;
  }

  var offset=0,next=API+'/v1/me/playlists?limit='+PL_LIMIT+'&offset=0',seenUrls=new Set(),pages=0;
  while(next&&out.length<MAX_PLAYLISTS&&pages<25){
    checkCancel(reqId);
    if(seenUrls.has(next))break;
    seenUrls.add(next);
    if(pages>0)await sleepCancel(PAGE_DELAY_MS,reqId);
    pages+=1;
    var res=await apiGet(next,reqId,'/v1/me/playlists');
    if(!res.ok||!res.data||typeof res.data!=='object'){
      if(pages===1)throw makeErr('EXTRACTION_FAILED','Não foi possível listar suas playlists no Spotify.','HTTP '+res.status+' /v1/me/playlists');
      break;
    }
    if(typeof res.data.offset==='number'&&isFinite(res.data.offset))offset=Math.floor(res.data.offset);
    var items=Array.isArray(res.data.items)?res.data.items:[];
    for(var i=0;i<items.length&&out.length<MAX_PLAYLISTS;i+=1){
      var s=normPlaylist(items[i]);
      if(s&&!seenIds.has(s.id)){seenIds.add(s.id);out.push(s);}
    }
    if(out.length>=MAX_PLAYLISTS)break;
    if(isSafeApiUrl(res.data.next)){offset+=items.length;next=res.data.next;}
    else if(items.length>=PL_LIMIT&&typeof res.data.total==='number'&&offset+items.length<res.data.total){
      offset+=items.length;next=API+'/v1/me/playlists?limit='+PL_LIMIT+'&offset='+offset;
    }else next=null;
  }
  return out;
}

async function listPlaylists(reqId){
  checkCancel(reqId);
  var canPf=Boolean(cachedLibraryV3||(capturedClient&&getOpHash('libraryV3')));
  var pfErr=null;

  if(canPf){
    try{
      var pfList=await listPlaylistsViaPathfinder(reqId);
      checkCancel(reqId);
      post({type:'import_playlists_result',requestId:reqId,playlists:pfList});
      return;
    }catch(err){
      if((err&&err.__cancelled)||(err&&err.code==='AUTH_EXPIRED'))throw err;
      pfErr=err;
    }
  }

  try{
    var restList=await listPlaylistsViaRest(reqId);
    checkCancel(reqId);
    post({type:'import_playlists_result',requestId:reqId,playlists:restList});
    return;
  }catch(restErr){
    if((restErr&&restErr.__cancelled)||(restErr&&restErr.code==='AUTH_EXPIRED'))throw restErr;
    // Se REST falhou (ex.: 429/403) e Pathfinder ficou disponível durante a sessão, tenta Pathfinder como fallback
    if(!canPf&&(cachedLibraryV3||(capturedClient&&getOpHash('libraryV3')))){
      var fallbackList=await listPlaylistsViaPathfinder(reqId);
      checkCancel(reqId);
      post({type:'import_playlists_result',requestId:reqId,playlists:fallbackList});
      return;
    }
    throw restErr||pfErr;
  }
}

async function fetchTracksViaPathfinder(reqId,plId,isLiked){
  var tracks=[],total=undefined,offset=0,pages=0;
  var limit=isLiked?LIKED_LIMIT:TR_LIMIT;
  var opCandidates=isLiked?['fetchLibraryTracks']:['fetchPlaylistContents','fetchPlaylist'];
  var activeOp=null;
  for(var c=0;c<opCandidates.length;c+=1){
    if(getOpHash(opCandidates[c])){activeOp=opCandidates[c];break;}
  }
  if(!activeOp)throw makeErr('EXTRACTION_FAILED','Hash Pathfinder indisponível.','pathfinder missing-hash');

  function emitProg(){
    if(isCancelled(reqId))return;
    var p={type:'import_tracks_progress',requestId:reqId,loaded:tracks.length};
    if(total!==undefined)p.total=total;
    post(p);
  }

  while(tracks.length<MAX_TRACKS&&pages<120){
    checkCancel(reqId);
    if(pages>0)await sleepCancel(PAGE_DELAY_MS,reqId);
    pages+=1;
    var vars=isLiked
      ?{offset:offset,limit:limit}
      :(activeOp==='fetchPlaylist'
        ?{uri:'spotify:playlist:'+plId,offset:offset,limit:limit,enableWatchFeedEntrypoint:false}
        :{uri:'spotify:playlist:'+plId,offset:offset,limit:limit});
    var data;
    try{
      data=await pathfinderQuery(activeOp,vars,reqId);
    }catch(err){
      if(err&&err.persistedNotFound&&pages===1&&!isLiked&&activeOp==='fetchPlaylistContents'&&getOpHash('fetchPlaylist')){
        activeOp='fetchPlaylist';pages=0;continue;
      }
      throw err;
    }
    var box=isLiked
      ?(data&&data.me&&data.me.library&&data.me.library.tracks)
      :(data&&data.playlistV2&&data.playlistV2.content);
    if(!box||!Array.isArray(box.items)){
      if(pages===1)throw makeErr('EXTRACTION_FAILED','Resposta Pathfinder de faixas inesperada.','pathfinder '+activeOp+' invalid');
      break;
    }
    if(typeof box.totalCount==='number'&&isFinite(box.totalCount)&&box.totalCount>=0){
      total=Math.floor(box.totalCount);
    }
    for(var i=0;i<box.items.length&&tracks.length<MAX_TRACKS;i+=1){
      var cand=normPathfinderTrack(box.items[i]);
      if(cand)tracks.push(cand);
    }
    emitProg();
    if(box.items.length===0)break;
    offset+=box.items.length;
    if(total!==undefined&&offset>=total)break;
    if(box.items.length<limit&&total===undefined)break;
  }
  return tracks;
}

async function fetchFirstPlaylistPageRest(plId,reqId){
  var enc=encodeURIComponent(plId);
  var r1=await apiGet(API+'/v1/playlists/'+enc+'/tracks?limit='+TR_LIMIT+'&offset=0&additional_types=track',reqId,'/v1/playlists/tracks');
  if(r1.ok&&r1.data&&typeof r1.data==='object')return {page:r1.data,base:'/v1/playlists/'+enc+'/tracks',label:'/v1/playlists/tracks'};
  if(r1.status===403||r1.status===404){
    var r2=await apiGet(API+'/v1/playlists/'+enc+'/items?limit='+TR_LIMIT+'&offset=0&additional_types=track',reqId,'/v1/playlists/items');
    if(r2.ok&&r2.data&&typeof r2.data==='object')return {page:r2.data,base:'/v1/playlists/'+enc+'/items',label:'/v1/playlists/items'};
    if(r2.status===403||r2.status===404){
      var r3=await apiGet(API+'/v1/playlists/'+enc+'?additional_types=track',reqId,'/v1/playlists');
      var emb=r3.ok&&r3.data&&(r3.data.tracks||r3.data.items);
      if(emb&&typeof emb==='object'&&Array.isArray(emb.items))return {page:emb,base:'/v1/playlists/'+enc+'/tracks',label:'/v1/playlists/tracks'};
    }
  }
  throw makeErr('EXTRACTION_FAILED','Não foi possível ler as faixas da playlist no Spotify.','HTTP '+r1.status+' /v1/playlists/tracks');
}

async function fetchTracksViaRest(reqId,cid,isLiked){
  var limit=isLiked?LIKED_LIMIT:TR_LIMIT;
  var tracks=[],total=undefined,offset=0,next=null,base=isLiked?'/v1/me/tracks':'',label=isLiked?'/v1/me/tracks':'/v1/playlists/tracks';
  var seenUrls=new Set(),pages=0;

  function ingest(pd){
    if(!pd||typeof pd!=='object')return {count:0,next:null};
    if(typeof pd.offset==='number'&&isFinite(pd.offset)&&pd.offset>=0)offset=Math.floor(pd.offset);
    if(typeof pd.total==='number'&&isFinite(pd.total)&&pd.total>=0)total=Math.floor(pd.total);
    var items=Array.isArray(pd.items)?pd.items:[];
    for(var i=0;i<items.length&&tracks.length<MAX_TRACKS;i+=1){
      var c=normTrack(items[i]);if(c)tracks.push(c);
    }
    return {count:items.length,next:pd.next};
  }
  function progress(){
    if(isCancelled(reqId))return;
    var p={type:'import_tracks_progress',requestId:reqId,loaded:tracks.length};
    if(total!==undefined)p.total=total;
    post(p);
  }
  function nextOf(rawNext,cnt){
    if(tracks.length>=MAX_TRACKS)return null;
    if(isSafeApiUrl(rawNext)){offset+=cnt;return rawNext;}
    if(cnt>=limit&&total!==undefined&&offset+cnt<total){
      offset+=cnt;
      return API+base+'?limit='+limit+'&offset='+offset+(isLiked?'':'&additional_types=track');
    }
    return null;
  }

  if(isLiked){
    next=API+'/v1/me/tracks?limit='+LIKED_LIMIT+'&offset=0';
  }else{
    pages+=1;
    var first=await fetchFirstPlaylistPageRest(cid,reqId);
    base=first.base;label=first.label;
    var st0=ingest(first.page);
    progress();
    next=nextOf(st0.next,st0.count);
  }

  while(next&&tracks.length<MAX_TRACKS&&pages<120){
    checkCancel(reqId);
    if(seenUrls.has(next))break;
    seenUrls.add(next);
    if(pages>0)await sleepCancel(PAGE_DELAY_MS,reqId);
    pages+=1;
    var res=await apiGet(next,reqId,label);
    if(!res.ok||!res.data||typeof res.data!=='object'){
      if(pages===1)throw makeErr('EXTRACTION_FAILED','Não foi possível ler as faixas no Spotify.','HTTP '+res.status+' '+label);
      break;
    }
    var st=ingest(res.data);
    progress();
    next=nextOf(st.next,st.count);
  }
  return tracks;
}

function hasPathfinderTracksCapability(isLiked){
  if(!capturedClient)return false;
  return isLiked
    ?Boolean(getOpHash('fetchLibraryTracks'))
    :Boolean(getOpHash('fetchPlaylistContents')||getOpHash('fetchPlaylist'));
}

async function fetchTracks(reqId,plId){
  checkCancel(reqId);
  var cid=typeof plId==='string'?plId.trim():'';
  if(!cid)throw makeErr('EXTRACTION_FAILED','Identificador de playlist inválido.');
  var isLiked=cid===LIKED_ID||cid==='liked_songs';
  var canPf=hasPathfinderTracksCapability(isLiked);
  var pfErr=null;

  if(canPf){
    try{
      var pfTracks=await fetchTracksViaPathfinder(reqId,cid,isLiked);
      checkCancel(reqId);
      post({type:'import_tracks_result',requestId:reqId,playlistId:cid,tracks:pfTracks});
      return;
    }catch(err){
      if((err&&err.__cancelled)||(err&&err.code==='AUTH_EXPIRED'))throw err;
      pfErr=err;
    }
  }

  try{
    var restTracks=await fetchTracksViaRest(reqId,cid,isLiked);
    checkCancel(reqId);
    post({type:'import_tracks_result',requestId:reqId,playlistId:cid,tracks:restTracks});
    return;
  }catch(restErr){
    if((restErr&&restErr.__cancelled)||(restErr&&restErr.code==='AUTH_EXPIRED'))throw restErr;
    if(!canPf&&hasPathfinderTracksCapability(isLiked)){
      var fallbackTracks=await fetchTracksViaPathfinder(reqId,cid,isLiked);
      checkCancel(reqId);
      post({type:'import_tracks_result',requestId:reqId,playlistId:cid,tracks:fallbackTracks});
      return;
    }
    throw restErr||pfErr;
  }
}

window.__SONARY_IMPORT_ON_HOST_MESSAGE__=function(msg){
  if(!msg||typeof msg!=='object')return;
  var reqId=typeof msg.requestId==='string'?msg.requestId.trim():'';
  if(msg.type==='cancel_request'){
    if(!reqId)return;
    if(cancelledIds.size>200)cancelledIds.clear();
    cancelledIds.add(reqId);
    var wake=cancelWakeups[reqId];
    if(typeof wake==='function'){delete cancelWakeups[reqId];wake();}
    return;
  }
  var onErr=function(fallback){
    return function(err){
      if((err&&err.__cancelled)||isCancelled(reqId))return;
      post({type:'import_error',requestId:reqId,code:err&&err.code?err.code:'EXTRACTION_FAILED',message:err&&err.message?String(err.message):fallback});
    };
  };
  if(msg.type==='list_playlists'){
    if(!reqId||isCancelled(reqId))return;
    listPlaylists(reqId).catch(onErr('Falha ao carregar playlists do Spotify.'));
  }else if(msg.type==='fetch_playlist_tracks'){
    if(!reqId||isCancelled(reqId))return;
    fetchTracks(reqId,msg.playlistId).catch(onErr('Falha ao ler faixas da playlist no Spotify.'));
  }
};

function waitHydrationGrace(){
  if(readyEmitted||cachedLibraryV3)return Promise.resolve();
  return new Promise(function(resolve){
    var done=false;
    var finish=function(){if(done)return;done=true;clearTimeout(t);graceWakeup=null;resolve();};
    var t=setTimeout(finish,HYDRATION_GRACE_MS);
    graceWakeup=finish;
  });
}

async function detectSessionAfterDom(wasLoading){
  if(readyEmitted)return;
  var ds=readDomSession();
  if(ds){
    if(ds.isAnonymous){knownAnonymous=true;emitAuthReq();return;}
    if(ds.token&&isFreshExp(ds.expiresAt)&&setToken(ds.token,ds.expiresAt)){
      knownAuthDom=true;
      if(wasLoading&&!cachedLibraryV3)await waitHydrationGrace();
      emitReady();return;
    }
  }
  var rs=await fetchOpenSession();
  if(readyEmitted)return;
  if(rs){
    if(rs.isAnonymous){knownAnonymous=true;emitAuthReq();return;}
    if(rs.token&&setToken(rs.token,rs.expiresAt)){
      knownAuthDom=true;
      if(wasLoading&&!cachedLibraryV3)await waitHydrationGrace();
      emitReady();return;
    }
  }

  var attempts=0,checking=false;
  pollTimer=setInterval(function(){
    if(readyEmitted){stopPoll();return;}
    if(checking)return;
    attempts+=1;checking=true;
    Promise.resolve().then(async function(){
      var ld=readDomSession();
      if(ld){
        if(ld.isAnonymous){knownAnonymous=true;stopPoll();emitAuthReq();return;}
        if(ld.token&&isFreshExp(ld.expiresAt)&&setToken(ld.token,ld.expiresAt)){knownAuthDom=true;emitReady();return;}
      }
      if(capturedBearer&&capturedBearer!==lastRejectedBearer){
        if(spaAuthConfirmed||await verifyBearer(capturedBearer)){
          if(setToken(capturedBearer,0)){emitReady();return;}
        }
        lastRejectedBearer=capturedBearer;
      }
      if(attempts>=MAX_POLLS){stopPoll();emitAuthReq();}
    }).then(function(){checking=false;},function(){checking=false;if(attempts>=MAX_POLLS){stopPoll();emitAuthReq();}});
  },POLL_MS);
}

async function boot(){
  var host=window.location&&window.location.hostname?String(window.location.hostname).toLowerCase():'';
  if(host!=='open.spotify.com'){emitAuthReq();return;}
  installInterceptors();

  if(typeof document!=='undefined'&&document.readyState==='loading'&&typeof document.addEventListener==='function'){
    var started=false;
    var trigger=function(){
      if(started)return;started=true;
      void detectSessionAfterDom(true);
    };
    document.addEventListener('DOMContentLoaded',trigger,{once:true});
    setTimeout(trigger,2500);
    return;
  }
  await detectSessionAfterDom(false);
}

void boot();
})();`;

export function createExternalImportUseCases() {
  async function getExternalImportSources(): Promise<ExternalImportSource[]> {
    return [
      {
        ...SPOTIFY_IMPORT_SOURCE,
        readyUrlPrefixes: [...SPOTIFY_IMPORT_SOURCE.readyUrlPrefixes],
      },
    ];
  }

  async function getExternalImportScript(
    sourceId: string
  ): Promise<ExternalImportScriptPayload | null> {
    if (typeof sourceId !== 'string' || sourceId.trim() !== SPOTIFY_SOURCE_ID) {
      return null;
    }
    return {
      sourceId: SPOTIFY_SOURCE_ID,
      scriptCode: SPOTIFY_IMPORT_SCRIPT_CODE,
    };
  }

  return {
    getExternalImportSources,
    getExternalImportScript,
  };
}
