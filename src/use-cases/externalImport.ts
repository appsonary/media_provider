/**
 * Caso de uso de importação de playlists externas via WebView autenticada.
 * Fornece metadados das fontes suportadas (Spotify) e o script auto-contido
 * injetado na página autenticada do serviço pelo host do Sonary.
 */

import {
  ExternalImportScriptPayload,
  ExternalImportSource,
} from '../contract/mediaProvider';
import { SPOTIFY_ICON_BASE64 } from './externalImportIcons';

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
  iconBase64: SPOTIFY_ICON_BASE64,
};

/**
 * Script ES2019 auto-contido injetado na WebView interativa do Spotify (beforeContentLoaded + fallback onLoadEnd).
 * Captura passivamente headers/hashes/libraryV3/playlistV2 da SPA. Playlists e faixas são lidas direto do Pathfinder
 * GraphQL, com o hash obtido (nesta ordem) do tráfego da SPA, do runtime do bundler, do texto do bundle ou
 * de valores embutidos; navegação da SPA e leitura do DOM são fallback, e o REST /v1 é o último recurso.
 * A listagem dá antes uma tolerância curta para a SPA consultar libraryV3 e, se ela o fizer, usa a resposta dela.
 * Pathfinder e REST respeitam, cada um, um cooldown compartilhado entre pedidos (Retry-After).
 * Cada página lida vai no progresso como ponto de retomada (`checkpoint`). O app pode pedir a leitura de novo a
 * partir dele (`resumeOffset`), e o resultado informa `resumedFrom`. A leitura pelo DOM não retoma: devolve a lista inteira.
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
var MAX_429_RETRIES=2,DEFAULT_RETRY_MS=1500,RETRY_PAD_MS=50,EXP_BUF_MS=15000;
var PAGE_DELAY_MS=180,MAX_POLLS=12,MAX_UNVERIFIED_POLLS=240,VERIFY_BACKOFF_MS=5000,POLL_MS=500,HYDRATION_GRACE_MS=1500;
var SPA_NAV_TIMEOUT_MS=9000,SPA_NAV_POLL_MS=250,SPA_NAV_NUDGE_MS=1500,CACHE_TTL_MS=60000;
var FAIL_FAST_RETRY_SEC=15,DOM_SCROLL_STEPS=500,DOM_SCROLL_DELAY_MS=280;
var LIBRARY_WAIT_MS=12000,LIBRARY_PROVOKE_MS=4000,DOM_ROWS_WAIT_MS=12000;
// Contada a partir do client-token: folga para a SPA, já montada, consultar libraryV3 antes da consulta direta
var SPA_LIBRARY_GRACE_MS=1500;
// Teto de cada consulta da listagem: sem ele, uma conexão pendurada deixaria o app sem resposta
var LIST_FETCH_MS=20000;
var RUNTIME_WAIT_MS=2000,BUNDLE_WAIT_MS=8000;
var REQ_BUDGET_MS=55000,REQ_RESERVE_MS=5000,MAX_ERR_LEN=300;
var PLAYLIST_OPS=['fetchPlaylistContents','fetchPlaylist','fetchPlaylistWithGatedEntityRelations'];
var HASH_SOURCES=['spa','runtime','bundle','fixed'];
// Observados no web player em dez/2026. Último recurso: ficam obsoletos quando o Spotify muda a consulta.
var FIXED_PLAYLIST_HASH='9d10e82a075b6d371a5a8161fc8b1b802ca55971d52bb79d127a0251a432c57e';
var FIXED_LIKED_HASH='087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240';
var FIXED_TRACKS={fetchPlaylistContents:FIXED_PLAYLIST_HASH,fetchPlaylist:FIXED_PLAYLIST_HASH,fetchLibraryTracks:FIXED_LIKED_HASH};
var FIXED_LIBRARY={libraryV3:'83c39c86ce0bd2f045ba068154ef1bf7a75483951fa1c7f1bf28a77b9540f38c'};

var nativeFetch=typeof window.fetch==='function'?window.fetch.bind(window):null;
var accessToken=null,accessTokenExp=0,capturedBearer=null,lastRejectedBearer=null;
var capturedClient=null,clientSeenAt=0,capturedPlatform='WebPlayer',capturedVersion=null;
var pathfinderUrl=DEFAULT_PF_URL;
var capturedHashes=Object.create(null);
// Um mapa operação->hash por fonte; a ordem de preferência é HASH_SOURCES
var hashesBy={spa:capturedHashes,runtime:Object.create(null),bundle:Object.create(null),fixed:Object.create(null)};
var rejectedHashes=Object.create(null),armedRuntimes=Object.create(null),runtimeRead=false,bundleState='';
var capturedLibraryVars=null;
var cachedLibraryV3=null;
var cachedPlaylistPages=Object.create(null);
var observedPlaylistTotals=Object.create(null);
var capturedPlaylistOp=null;
var capturedLikedOp=null;
var deferredMetadataOps=Object.create(null);
var webpackScannedCounts=Object.create(null);
var recentSpaOps=[];
var knownAnonymous=false,knownAuthDom=false,spaAuthConfirmed=false;
var readyEmitted=false,authReqEmitted=false,pollTimer=null,graceWakeup=null;
var inFlightSpaPf=0;
var spaNavWakeups=Object.create(null);
var cancelledIds=new Set(),cancelWakeups=Object.create(null);
var waiters=Object.create(null),reqDeadlines=Object.create(null);
var restBlockedUntil=0,pfBlockedUntil=0,nextVerifyAt=0;
var inFlightLibrary=0,libraryAskedAt=0,libraryProvoked=false;
var knownPlaylistNames=Object.create(null);
var spaNav=null;
var hooksTiming='none',spaPfSeen=0,ownPfCalls=0,lastPfHttp='none';

function post(msg){
  if(msg.type==='import_tracks_progress'&&reqDeadlines[msg.requestId])reqDeadlines[msg.requestId]=Date.now()+REQ_BUDGET_MS;
  try{
    if(window.ReactNativeWebView&&typeof window.ReactNativeWebView.postMessage==='function'){
      window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    }
  }catch(_){}
}
function stopPoll(){if(pollTimer!==null){clearInterval(pollTimer);pollTimer=null;}}
function wakeGrace(){if(typeof graceWakeup==='function'){var fn=graceWakeup;graceWakeup=null;fn();}}
function wakeSpaNav(key){
  var ks=Object.keys(spaNavWakeups);
  for(var i=0;i<ks.length;i+=1){
    var w=spaNavWakeups[ks[i]];
    if(typeof w==='function')w(key);
  }
  wakeWaiters();
}
function wakeWaiters(){
  var ks=Object.keys(waiters);
  for(var i=0;i<ks.length;i+=1){if(waiters[ks[i]])waiters[ks[i]]();}
}
// Prazo do app: 60s por pedido, renovado apenas por import_tracks_progress
function timeLeft(reqId){return reqDeadlines[reqId]?reqDeadlines[reqId]-Date.now():REQ_BUDGET_MS;}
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

// Espera cancelável: reavalia probe() a cada evento (wakeWaiters) e a cada pollMs. Resolve com o valor de probe() ou '' no prazo.
function waitUntil(reqId,timeoutMs,pollMs,probe,onTick){
  if(isCancelled(reqId))return Promise.reject(makeCancelErr());
  var first=probe();
  if(first||timeoutMs<=0)return Promise.resolve(first||'');
  return new Promise(function(resolve,reject){
    var done=false,elapsed=0;
    var settle=function(fn,val){
      if(done)return;done=true;
      clearTimeout(timeoutId);clearInterval(pollId);
      if(waiters[reqId]===check)delete waiters[reqId];
      if(cancelWakeups[reqId]===onCancel)delete cancelWakeups[reqId];
      fn(val);
    };
    var onCancel=function(){settle(reject,makeCancelErr());};
    var check=function(){
      if(done)return;
      var v=probe();
      if(v)settle(resolve,v);
    };
    waiters[reqId]=check;
    cancelWakeups[reqId]=onCancel;
    var pollId=setInterval(function(){
      elapsed+=pollMs;
      check();
      if(!done&&onTick)onTick(elapsed);
    },pollMs);
    var timeoutId=setTimeout(function(){settle(resolve,probe()||'');},timeoutMs);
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

function extractPlaylistIdFromUri(uri){
  if(typeof uri!=='string')return '';
  if(uri.indexOf('spotify:playlist:')===0)return uri.slice('spotify:playlist:'.length).split(':')[0].trim();
  return '';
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

function setClientToken(raw){
  var t=String(raw||'').trim();
  if(!t)return;
  if(!capturedClient)clientSeenAt=Date.now();
  capturedClient=t;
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
  setClientToken(readHeader(headers,'client-token'));
  var ap=readHeader(headers,'app-platform');
  if(ap&&ap.trim())capturedPlatform=ap.trim();
  var av=readHeader(headers,'spotify-app-version');
  if(av&&av.trim())capturedVersion=av.trim();
  return reqBearer;
}

function recordRecentSpaOp(op){
  if(typeof op!=='string')return;
  var clean=op.replace(/[^A-Za-z0-9_-]/g,'').slice(0,40);
  if(!clean)return;
  if(recentSpaOps.length>0&&recentSpaOps[recentSpaOps.length-1]===clean)return;
  recentSpaOps.push(clean);
  if(recentSpaOps.length>10)recentSpaOps.shift();
}

function nudgeTracklistLayout(){
  try{
    var scroller=findTracklistScrollContainer();
    if(scroller&&typeof scroller.scrollTop==='number'){
      scroller.scrollTop=120;
      return;
    }
    if(typeof window.scrollTo==='function')window.scrollTo(0,120);
  }catch(_){}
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
  if(op)recordRecentSpaOp(op);
  if(op&&hash&&/^[a-f0-9]{16,128}$/i.test(hash)&&!isMetadataOnlyOpName(op)){
    capturedHashes[op]=hash;
  }
  if(op==='libraryV3'&&vars){
    capturedLibraryVars=vars;
  }
  if(spaNav&&(spaNav.isLiked?op==='fetchLibraryTracks':Boolean(vars)&&extractPlaylistIdFromUri(vars.uri)===spaNav.key))spaNav.query=true;
  return op?{op:op,hash:hash,vars:vars}:null;
}

function isMetadataOnlyOpName(op){return Boolean(op&&/Metadata/i.test(String(op)));}

function inspectObservedTrackItems(items){
  var skipped=0,unknown=0;
  for(var i=0;i<items.length;i+=1){
    var c=classifyPathfinderTrack(items[i]);
    if(c.status==='track')return {hasTrack:true,onlySkipped:false};
    if(c.status==='skipped')skipped+=1;
    else unknown+=1;
  }
  return {hasTrack:false,onlySkipped:items.length>0&&unknown===0&&skipped===items.length};
}

function isValidTrackPagePayload(items,totalCount,pfMeta){
  if(pfMeta&&isMetadataOnlyOpName(pfMeta.op))return false;
  if(!Array.isArray(items))return false;
  if(items.length>0){
    var check=inspectObservedTrackItems(items);
    return check.hasTrack||check.onlySkipped;
  }
  var reqLimit=pfMeta&&pfMeta.vars&&typeof pfMeta.vars.limit==='number'?pfMeta.vars.limit:null;
  if(reqLimit===0)return false;
  return typeof totalCount==='number'&&isFinite(totalCount)&&totalCount===0;
}

function handleObservedSpaResponse(urlStr,pfMeta,reqBearer,data){
  if(!data||typeof data!=='object')return;
  if(urlStr.indexOf('https://clienttoken.spotify.com/')===0){
    var gtok=data.granted_token&&typeof data.granted_token.token==='string'?data.granted_token.token.trim():'';
    if(gtok){setClientToken(gtok);wakeWaiters();}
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

  // 1. Cache passivo de libraryV3 da própria SPA (responde list_playlists sem chamada extra)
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
    wakeWaiters();
    return;
  }

  // 2. Cache passivo de qualquer operação Pathfinder que retorne playlistV2.content.items válidos
  if(data.data&&data.data.playlistV2&&data.data.playlistV2.content&&Array.isArray(data.data.playlistV2.content.items)){
    var plNode=data.data.playlistV2;
    var content=plNode.content;
    var plId=extractPlaylistIdFromUri(pfMeta&&pfMeta.vars&&pfMeta.vars.uri)||
      extractPlaylistIdFromUri(plNode.uri)||
      (typeof plNode.id==='string'?plNode.id.trim():'');
    var pOff=content.pagingInfo&&typeof content.pagingInfo.offset==='number'?Math.floor(content.pagingInfo.offset):
      (pfMeta&&pfMeta.vars&&typeof pfMeta.vars.offset==='number'?Math.floor(pfMeta.vars.offset):0);
    var pLim=content.pagingInfo&&typeof content.pagingInfo.limit==='number'?Math.floor(content.pagingInfo.limit):
      (pfMeta&&pfMeta.vars&&typeof pfMeta.vars.limit==='number'?Math.floor(pfMeta.vars.limit):TR_LIMIT);
    var rawPTot=typeof content.totalCount==='number'&&isFinite(content.totalCount)?Math.floor(content.totalCount):undefined;
    if(plId&&rawPTot!==undefined&&rawPTot>=0)observedPlaylistTotals[plId]=rawPTot;
    if(isValidTrackPagePayload(content.items,rawPTot,pfMeta)){
      var pTot=rawPTot!==undefined?rawPTot:content.items.length;
      if(pfMeta&&pfMeta.op)delete deferredMetadataOps[pfMeta.op];
      if(plId&&(pOff===0||!cachedPlaylistPages[plId])){
        cachedPlaylistPages[plId]={
          items:content.items,totalCount:pTot,offset:pOff,limit:pLim,
          op:pfMeta&&pfMeta.op?pfMeta.op:null,capturedAt:Date.now()
        };
      }
      if(pfMeta&&pfMeta.op&&!isMetadataOnlyOpName(pfMeta.op)){
        var pHash=pfMeta.hash||capturedHashes[pfMeta.op];
        if(pHash){
          capturedHashes[pfMeta.op]=pHash;
          if(!capturedPlaylistOp||pfMeta.op==='fetchPlaylistContents'||(pfMeta.vars&&pfMeta.vars.offset!==undefined)){
            capturedPlaylistOp={op:pfMeta.op,hash:pHash,vars:pfMeta.vars&&typeof pfMeta.vars==='object'?pfMeta.vars:null};
          }
        }
      }
      if(plId)wakeSpaNav(plId);
    }else if(pfMeta&&pfMeta.op){
      // Resposta de cabeçalho/metadados ou stubs sem title (ex.: fetchPlaylistMetadata): aguardar query real de faixas
      var metaReqLim=pfMeta.vars&&typeof pfMeta.vars.limit==='number'?pfMeta.vars.limit:null;
      if(isMetadataOnlyOpName(pfMeta.op)||(metaReqLim!==0&&(!capturedPlaylistOp||capturedPlaylistOp.op!==pfMeta.op))){
        delete capturedHashes[pfMeta.op];
        if(capturedPlaylistOp&&capturedPlaylistOp.op===pfMeta.op)capturedPlaylistOp=null;
      }else{
        deferredMetadataOps[pfMeta.op]=true;
      }
      nudgeTracklistLayout();
    }
  }

  // 3. Cache passivo de qualquer operação Pathfinder que retorne me.library.tracks.items válidos (Músicas Curtidas)
  if(data.data&&data.data.me&&data.data.me.library&&data.data.me.library.tracks&&Array.isArray(data.data.me.library.tracks.items)){
    var ltBox=data.data.me.library.tracks;
    var lOff=ltBox.pagingInfo&&typeof ltBox.pagingInfo.offset==='number'?Math.floor(ltBox.pagingInfo.offset):
      (pfMeta&&pfMeta.vars&&typeof pfMeta.vars.offset==='number'?Math.floor(pfMeta.vars.offset):0);
    var lLim=ltBox.pagingInfo&&typeof ltBox.pagingInfo.limit==='number'?Math.floor(ltBox.pagingInfo.limit):
      (pfMeta&&pfMeta.vars&&typeof pfMeta.vars.limit==='number'?Math.floor(pfMeta.vars.limit):LIKED_LIMIT);
    var rawLTot=typeof ltBox.totalCount==='number'&&isFinite(ltBox.totalCount)?Math.floor(ltBox.totalCount):undefined;
    if(rawLTot!==undefined&&rawLTot>=0)observedPlaylistTotals[LIKED_ID]=rawLTot;
    if(isValidTrackPagePayload(ltBox.items,rawLTot,pfMeta)){
      var lTot=rawLTot!==undefined?rawLTot:ltBox.items.length;
      if(pfMeta&&pfMeta.op)delete deferredMetadataOps[pfMeta.op];
      if(lOff===0||!cachedPlaylistPages[LIKED_ID]){
        cachedPlaylistPages[LIKED_ID]={
          items:ltBox.items,totalCount:lTot,offset:lOff,limit:lLim,
          op:pfMeta&&pfMeta.op?pfMeta.op:null,capturedAt:Date.now()
        };
      }
      if(pfMeta&&pfMeta.op&&!isMetadataOnlyOpName(pfMeta.op)){
        var lHash=pfMeta.hash||capturedHashes[pfMeta.op];
        if(lHash){
          capturedHashes[pfMeta.op]=lHash;
          capturedLikedOp={op:pfMeta.op,hash:lHash,vars:pfMeta.vars&&typeof pfMeta.vars==='object'?pfMeta.vars:null};
        }
      }
      wakeSpaNav(LIKED_ID);
    }else if(pfMeta&&pfMeta.op){
      var likedReqLim=pfMeta.vars&&typeof pfMeta.vars.limit==='number'?pfMeta.vars.limit:null;
      if(isMetadataOnlyOpName(pfMeta.op)||(likedReqLim!==0&&(!capturedLikedOp||capturedLikedOp.op!==pfMeta.op))){
        delete capturedHashes[pfMeta.op];
        if(capturedLikedOp&&capturedLikedOp.op===pfMeta.op)capturedLikedOp=null;
      }else{
        deferredMetadataOps[pfMeta.op]=true;
      }
    }
  }

  // 4. Confirma sessão autenticada quando a própria SPA recebe 200 OK com dados de usuário (sem chamar /v1/me)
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

// Consultas Pathfinder registradas pelo navegador, menos as deste script. Comparar com spaPfSeen revela tráfego fora dos hooks.
function countSpaPfRequests(){
  try{
    var list=window.performance.getEntriesByType('resource'),n=0;
    for(var i=0;i<list.length;i+=1){if(isPathfinderUrl(list[i].name))n+=1;}
    return Math.max(0,n-ownPfCalls);
  }catch(_){return null;}
}

function detectHooksTiming(){
  var early=typeof document!=='undefined'&&document.readyState==='loading'&&!countSpaPfRequests();
  var ks=Object.keys(window);
  for(var i=0;early&&i<ks.length;i+=1){if(isChunkGlobal(ks[i]))early=false;}
  return early?'early':'late';
}

function installInterceptors(){
  hooksTiming=detectHooksTiming();
  // O buffer padrão (250) enche no boot da SPA e esconderia consultas posteriores do diagnóstico
  try{window.performance.setResourceTimingBufferSize(2000);}catch(_){}
  if(nativeFetch&&!window.__SONARY_SPOTIFY_FETCH_HOOKED__){
    window.__SONARY_SPOTIFY_FETCH_HOOKED__=true;
    window.fetch=function(input,init){
      var u='',reqBearer=null,pfMeta=null,reqMetaPromise=null,libPending=false,settled=false;
      var markLibrary=function(){
        if(!libPending&&!settled&&pfMeta&&pfMeta.op==='libraryV3'){libPending=true;inFlightLibrary+=1;libraryAskedAt=Date.now();}
      };
      try{
        u=typeof input==='string'?input:input&&typeof input.url==='string'?input.url:String(input||'');
        var hdrs=(init&&init.headers)||(input&&typeof input==='object'&&input.headers)||null;
        if(hdrs)reqBearer=captureHeaders(u,hdrs);
        var body=init&&typeof init.body==='string'?init.body:null;
        pfMeta=parsePathfinderMeta(u,body);
        if(!pfMeta&&isPathfinderUrl(u)&&input&&typeof input==='object'&&typeof input.clone==='function'){
          reqMetaPromise=input.clone().text().then(function(txt){
            var m=parsePathfinderMeta(u,txt);
            if(m){pfMeta=m;markLibrary();}
          }).catch(function(){});
        }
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
        var trackPf=isPathfinderUrl(u);
        if(trackPf){inFlightSpaPf+=1;spaPfSeen+=1;}
        markLibrary();
        wakeWaiters();
        var decPf=function(){
          if(settled)return;settled=true;
          if(trackPf&&inFlightSpaPf>0)inFlightSpaPf-=1;
          if(libPending&&inFlightLibrary>0)inFlightLibrary-=1;
        };
        var failPf=function(){decPf();wakeWaiters();};
        p.then(function(res){
          if(trackPf)lastPfHttp='spa:'+(res?Number(res.status||0):0);
          if(trackPf&&res&&res.status===429)notePfBlock(parseRetryAfter(res.headers).ms);
          if(!res||!res.ok||typeof res.clone!=='function'){failPf();return;}
          var readyMeta=reqMetaPromise||Promise.resolve();
          return readyMeta.then(function(){
            return res.clone().json().then(function(d){decPf();handleObservedSpaResponse(u,pfMeta,reqBearer,d);wakeWaiters();},failPf);
          });
        },function(){if(trackPf)lastPfHttp='spa:net';failPf();});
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
              }else if(l==='client-token')setClientToken(val);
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
              if(isPathfinderUrl(u)){
                this.__sonaryPf=parsePathfinderMeta(u,typeof body==='string'?body:null);
                spaPfSeen+=1;
              }
              if(typeof this.addEventListener==='function'&&(isPathfinderUrl(u)||u.indexOf('https://clienttoken.spotify.com/')===0)){
                var xhr=this;
                this.addEventListener('load',function(){
                  try{
                    if(isPathfinderUrl(u)){
                      lastPfHttp='spa:'+Number(xhr.status||0);
                      if(xhr.status===429)notePfBlock(parseRetryAfter({get:function(n){return xhr.getResponseHeader(n);}}).ms);
                    }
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

function extractProximityWebpackHashes(src){
  var opRegex=/["'](libraryV3|fetchPlaylist|fetchPlaylistContents|fetchPlaylistWithGatedEntityRelations|fetchLibraryTracks)["']/g;
  var hashRegex=/["']([a-f0-9]{64})["']/gi;
  var m;
  while((m=opRegex.exec(src))!==null){
    var op=m[1];
    if(isMetadataOnlyOpName(op)||hashesBy.runtime[op])continue;
    var start=Math.max(0,m.index-300);
    var end=Math.min(src.length,m.index+m[0].length+300);
    var slice=src.slice(start,end);
    var opRel=m.index-start;
    var bestHash=null,bestDist=Infinity,hm;
    hashRegex.lastIndex=0;
    while((hm=hashRegex.exec(slice))!==null){
      var dist=Math.abs(hm.index-opRel);
      if(dist<bestDist){bestDist=dist;bestHash=hm[1];}
    }
    if(bestHash)hashesBy.runtime[op]=bestHash;
  }
}

// Módulos de chunks ainda no array global. Os do bundle de entrada nunca passam por ele: ver armRuntimes().
function discoverWebpackHashes(){
  try{
    var chunkKeys=[];
    var wKeys=Object.keys(window);
    for(var wk=0;wk<wKeys.length;wk+=1){
      if(wKeys[wk].indexOf('webpackChunk')===0)chunkKeys.push(wKeys[wk]);
    }
    if(chunkKeys.indexOf('webpackChunkclient_web')===-1&&Array.isArray(window.webpackChunkclient_web)){
      chunkKeys.push('webpackChunkclient_web');
    }
    if(chunkKeys.length===0)return;

    var forwardPatterns=[
      /["'](libraryV3|fetchPlaylist|fetchPlaylistContents|fetchPlaylistWithGatedEntityRelations|fetchLibraryTracks)["']\\s*,\\s*["']query["']\\s*,\\s*["']([a-f0-9]{64})["']/gi,
      /(?:operationName|name)\\s*:\\s*["'](libraryV3|fetchPlaylist|fetchPlaylistContents|fetchPlaylistWithGatedEntityRelations|fetchLibraryTracks)["'][^\\n}]{0,200}?sha256Hash\\s*:\\s*["']([a-f0-9]{64})["']/gi
    ];
    var reversePattern=/sha256Hash\\s*:\\s*["']([a-f0-9]{64})["'][^\\n}]{0,200}?(?:operationName|name)\\s*:\\s*["'](libraryV3|fetchPlaylist|fetchPlaylistContents|fetchPlaylistWithGatedEntityRelations|fetchLibraryTracks)["']/gi;

    for(var ck=0;ck<chunkKeys.length;ck+=1){
      var keyName=chunkKeys[ck];
      var chunks=window[keyName];
      var prevCount=webpackScannedCounts[keyName]||0;
      if(!Array.isArray(chunks)||chunks.length<=prevCount)continue;
      webpackScannedCounts[keyName]=chunks.length;
      for(var i=prevCount;i<chunks.length;i+=1){
        var mods=chunks[i]&&chunks[i][1];
        if(!mods||typeof mods!=='object')continue;
        var keys=Object.keys(mods);
        for(var k=0;k<keys.length;k+=1){
          var fn=mods[keys[k]];
          if(typeof fn!=='function')continue;
          var src=Function.prototype.toString.call(fn);
          if(src.indexOf('fetchPlaylist')===-1&&src.indexOf('fetchLibraryTracks')===-1&&src.indexOf('libraryV3')===-1)continue;
          var m;
          for(var p=0;p<forwardPatterns.length;p+=1){
            forwardPatterns[p].lastIndex=0;
            while((m=forwardPatterns[p].exec(src))!==null){
              if(!isMetadataOnlyOpName(m[1])&&!hashesBy.runtime[m[1]])hashesBy.runtime[m[1]]=m[2];
            }
          }
          reversePattern.lastIndex=0;
          while((m=reversePattern.exec(src))!==null){
            if(!isMetadataOnlyOpName(m[2])&&!hashesBy.runtime[m[2]])hashesBy.runtime[m[2]]=m[1];
          }
          extractProximityWebpackHashes(src);
        }
      }
    }
  }catch(_){}
}

function isChunkGlobal(name){return name.indexOf('webpackChunk')===0||name.indexOf('rspackChunk')===0;}

function scanOpHashes(src,target){
  if(typeof src!=='string'||(src.indexOf('fetchPlaylist')===-1&&src.indexOf('fetchLibraryTracks')===-1&&src.indexOf('libraryV3')===-1))return;
  var re=/"(libraryV3|fetchPlaylistContents|fetchPlaylist|fetchPlaylistWithGatedEntityRelations|fetchLibraryTracks)","query","([a-f0-9]{64})"/g,m;
  while((m=re.exec(src))!==null){if(!target[m[1]])target[m[1]]=m[2];}
}

// Recebe o require do bundler e lê o texto dos módulos, sem executar nenhum
function readRuntimeModules(req){
  try{
    var mods=req&&req.m;
    if(!mods)return;
    var keys=Object.keys(mods);
    for(var i=0;i<keys.length;i+=1){
      if(typeof mods[keys[i]]==='function')scanOpHashes(Function.prototype.toString.call(mods[keys[i]]),hashesBy.runtime);
    }
  }catch(_){}
  // Outro runtime da página, sem essas consultas, não encerra a espera pelo do web player. Só vale para as faixas:
  // a listagem espera pelo próprio hash de libraryV3 (ver prepareLibraryOp)
  if(hashesBy.runtime.fetchPlaylist||hashesBy.runtime.fetchPlaylistContents||hashesBy.runtime.fetchLibraryTracks)runtimeRead=true;
  wakeWaiters();
}

// Um chunk vazio cujo 3º item o runtime chama com o require: na hora, se já carregou, ou quando carregar
function armRuntimes(){
  try{
    var names=Object.keys(window).filter(isChunkGlobal);
    if(names.length===0){window.rspackChunk=[];names.push('rspackChunk');}
    for(var i=0;i<names.length;i+=1){
      var chunks=window[names[i]];
      if(armedRuntimes[names[i]]||!chunks||typeof chunks.push!=='function')continue;
      armedRuntimes[names[i]]=true;
      chunks.push([['sonary-import-'+Date.now()+'-'+i],{},readRuntimeModules]);
    }
  }catch(_){}
}

function findBundleUrl(){
  try{
    var list=document.scripts||[];
    for(var i=0;i<list.length;i+=1){
      var u=String(list[i].src||'');
      if(/^https:\\/\\/open\\.spotifycdn\\.com\\/cdn\\/build\\/web-player\\/web-player\\.[A-Za-z0-9_.-]+\\.js$/.test(u))return u;
    }
  }catch(_){}
  return '';
}

// Uma única leitura por página, sem token nem cookies. Qualquer falha só passa a vez à próxima fonte; como a listagem e
// as faixas dividem esta leitura, sem o texto (script ausente ou falha de rede) um pedido posterior pode tentar de novo.
function loadBundleHashes(reqId){
  if(!bundleState){
    var url=nativeFetch?findBundleUrl():'';
    if(url){
      bundleState='loading';
      nativeFetch(url,{method:'GET',credentials:'omit'}).then(function(res){
        return res&&res.ok?res.text():'';
      }).then(function(src){
        scanOpHashes(src,hashesBy.bundle);
        bundleState=src?'done':'';
      }).catch(function(){bundleState='';}).then(wakeWaiters);
    }
  }
  return waitUntil(reqId,Math.min(BUNDLE_WAIT_MS,timeLeft(reqId)-REQ_RESERVE_MS),POLL_MS,function(){return bundleState!=='loading';});
}

// Primeira fonte com um hash ainda não rejeitado: {hash,src} ou null
function findOpHash(op,skipSrc){
  for(var i=0;i<HASH_SOURCES.length;i+=1){
    var src=HASH_SOURCES[i],hash=hashesBy[src][op];
    if(hash&&!rejectedHashes[hash]&&!(skipSrc&&skipSrc[src]))return {hash:hash,src:src};
  }
  return null;
}
function getOpHash(op){
  var found=findOpHash(op);
  if(!found){discoverWebpackHashes();found=findOpHash(op);}
  return found?found.hash:null;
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

function restBlockLeftMs(){return Math.max(0,restBlockedUntil-Date.now());}
function noteRestBlock(ms){restBlockedUntil=Math.max(restBlockedUntil,Date.now()+ms);}
function notePfBlock(ms){pfBlockedUntil=Math.max(pfBlockedUntil,Date.now()+ms);}

// 'valid' | 'invalid' (somente 401) | 'unknown' (429, falha de rede ou resposta inconclusiva)
async function verifyBearer(tok){
  if(!nativeFetch||!tok)return 'unknown';
  if(spaAuthConfirmed&&tok===accessToken)return 'valid';
  if(restBlockLeftMs()>0||Date.now()<nextVerifyAt)return 'unknown';
  try{
    var res=await nativeFetch(API+'/v1/me',{method:'GET',headers:buildAuthHeaders(tok,false)});
    if(res&&res.status===401)return 'invalid';
    if(res&&res.status===429){noteRestBlock(parseRetryAfter(res.headers).ms);return 'unknown';}
    if(res&&res.ok){
      var d=await res.json();
      if(d&&typeof d.id==='string'&&d.id.trim())return 'valid';
    }
  }catch(_){}
  nextVerifyAt=Date.now()+VERIFY_BACKOFF_MS;
  return 'unknown';
}

async function adoptCapturedBearer(allowUnverified){
  var tok=capturedBearer;
  if(!tok||tok===accessToken||tok===lastRejectedBearer)return false;
  var verdict=spaAuthConfirmed?'valid':await verifyBearer(tok);
  if(verdict==='invalid'){lastRejectedBearer=tok;return false;}
  if(verdict==='unknown'&&!allowUnverified)return false;
  return setToken(tok,0);
}

async function ensureToken(force){
  if(!force&&isTokenFresh())return accessToken;
  if(!force){
    var ds=readDomSession();
    if(ds&&!ds.isAnonymous&&ds.token&&isFreshExp(ds.expiresAt)&&setToken(ds.token,ds.expiresAt))return accessToken;
  }
  if(force&&await adoptCapturedBearer(false))return accessToken;
  var rs=await fetchOpenSession();
  if(rs){
    if(rs.isAnonymous){knownAnonymous=true;accessToken=null;accessTokenExp=0;return null;}
    if(rs.token&&setToken(rs.token,rs.expiresAt))return accessToken;
  }
  // Sem veredito (429/rede), usa o token que a própria SPA está usando: um 401 na consulta ainda o derruba
  if(await adoptCapturedBearer(true))return accessToken;
  return !force&&isTokenFresh()?accessToken:null;
}

function parseRetryAfter(headers){
  var raw=readHeader(headers,'retry-after');
  if(raw===null||raw===undefined||String(raw).trim()==='')return {ms:DEFAULT_RETRY_MS,rawSec:null,label:''};
  var s=String(raw).trim(),n=Number(s);
  if(isFinite(n)&&n>=0)return {ms:Math.round(n*1000),rawSec:n,label:Math.round(n)+'s'};
  var dt=Date.parse(s);
  if(isFinite(dt)){
    var delta=Math.max(0,Math.round(dt-Date.now()));
    return {ms:delta,rawSec:delta/1000,label:Math.round(delta/1000)+'s'};
  }
  return {ms:DEFAULT_RETRY_MS,rawSec:null,label:''};
}

function isSafeApiUrl(u){return typeof u==='string'&&u.indexOf(API+'/')===0;}

function makeRateLimitErr(diag,ms){
  var sec=Math.max(1,Math.ceil(ms/1000));
  return makeErr('RATE_LIMITED','O Spotify limitou as requisições. Tente novamente em '+sec+'s.',diag);
}
function checkRestBlock(isRest,label){
  var left=isRest?restBlockLeftMs():0;
  if(left>0)throw makeRateLimitErr('cooldown '+label+' retry-after='+Math.ceil(left/1000)+'s',left);
}

// Espera um bloqueio curto do Pathfinder; se for longo ou não couber no prazo do pedido, falha sem consultar
async function respectPfBlock(label,reqId){
  var left=pfBlockedUntil-Date.now();
  if(left<=0)return;
  if(left>FAIL_FAST_RETRY_SEC*1000||left+REQ_RESERVE_MS>timeLeft(reqId)){
    throw makeRateLimitErr('cooldown '+label+' retry-after='+Math.ceil(left/1000)+'s',left);
  }
  await sleepCancel(left+RETRY_PAD_MS,reqId);
}

// Com capMs, limita a espera por p a esse teto e ao prazo do pedido, e a torna cancelável. Sem capMs, devolve p.
async function bounded(p,reqId,capMs,label){
  if(!capMs)return p;
  var out=null;
  p.then(function(v){out={val:v};wakeWaiters();},function(e){out={err:e};wakeWaiters();});
  await waitUntil(reqId,Math.min(capMs,timeLeft(reqId)-REQ_RESERVE_MS),POLL_MS,function(){return out;});
  if(!out)throw makeTimeoutErr(label);
  if(out.err)throw out.err;
  return out.val;
}
function makeTimeoutErr(label){
  var e=makeErr('EXTRACTION_FAILED','O Spotify demorou a responder.','timeout '+label);
  e.timedOut=true;
  return e;
}

async function fetchWithAuthAndRetry(url,method,body,reqId,label,max429,capMs){
  checkCancel(reqId);
  if(!nativeFetch)throw makeErr('EXTRACTION_FAILED','Ambiente WebView sem suporte a fetch.');
  var isRest=isSafeApiUrl(url);
  checkRestBlock(isRest,label);
  if(!isRest)await respectPfBlock(label,reqId);
  var tok=await bounded(ensureToken(false),reqId,capMs,label);
  checkCancel(reqId);
  if(!tok)throw makeErr('AUTH_EXPIRED','Sua sessão do Spotify expirou. Faça login novamente.');

  var retryCap=typeof max429==='number'?max429:MAX_429_RETRIES;
  var authRetried=false,rlRetries=0;
  var isPost=method==='POST';
  while(true){
    checkCancel(reqId);
    checkRestBlock(isRest,label);
    if(capMs&&timeLeft(reqId)<=REQ_RESERVE_MS)throw makeTimeoutErr(label);
    if(!isRest)ownPfCalls+=1;
    var res;
    try{
      var init={method:method,headers:buildAuthHeaders(tok,isPost)};
      if(isPost&&body!==undefined)init.body=body;
      res=await bounded(nativeFetch(url,init),reqId,capMs,label);
    }catch(netErr){
      if(!isRest)lastPfHttp=netErr&&netErr.timedOut?'own:timeout':'own:net';
      checkCancel(reqId);
      if(netErr&&netErr.timedOut)throw netErr;
      var downErr=makeErr('EXTRACTION_FAILED','Falha de rede ao consultar o Spotify.','net '+label);
      downErr.netDown=true;
      throw downErr;
    }
    if(!isRest)lastPfHttp='own:'+Number(res.status||0);
    var ra=res.status===429?parseRetryAfter(res.headers):null;
    if(ra)(isRest?noteRestBlock:notePfBlock)(ra.ms);
    checkCancel(reqId);

    if(res.status===401){
      if(!authRetried){
        authRetried=true;
        var prev=tok;tok=await bounded(ensureToken(true),reqId,capMs,label);checkCancel(reqId);
        if(tok&&tok!==prev)continue;
      }
      accessToken=null;accessTokenExp=0;
      throw makeErr('AUTH_EXPIRED','Sua sessão do Spotify expirou. Faça login novamente.','401 '+label);
    }
    if(ra){
      var tooLong=(ra.rawSec!==null&&ra.rawSec>FAIL_FAST_RETRY_SEC)||ra.ms+REQ_RESERVE_MS>timeLeft(reqId);
      if(!tooLong&&rlRetries<retryCap){
        rlRetries+=1;
        await sleepCancel(ra.ms+RETRY_PAD_MS,reqId);
        continue;
      }
      var diag='429 '+label+(ra.label?' retry-after='+ra.label:'');
      throw makeRateLimitErr(diag,ra.ms);
    }
    var json=null;
    try{json=await bounded(res.json(),reqId,capMs,label);}
    catch(bodyErr){if(bodyErr&&(bodyErr.__cancelled||bodyErr.timedOut))throw bodyErr;json=null;}
    return {ok:Boolean(res.ok),status:Number(res.status||0),data:json};
  }
}

async function apiGet(url,reqId,pathLabel,max429,capMs){
  if(!isSafeApiUrl(url))throw makeErr('EXTRACTION_FAILED','URL da API do Spotify fora do escopo permitido.');
  return fetchWithAuthAndRetry(url,'GET',undefined,reqId,pathLabel||'/v1',max429,capMs);
}

async function pathfinderQuery(opName,variables,reqId,knownHash,capMs){
  checkCancel(reqId);
  var hash=knownHash||getOpHash(opName);
  if(!hash)throw makeErr('EXTRACTION_FAILED','Operação Pathfinder indisponível.','pathfinder '+opName+' missing-hash');
  var targetUrl=isPathfinderUrl(pathfinderUrl)?pathfinderUrl:DEFAULT_PF_URL;
  var payload=JSON.stringify({
    variables:variables||{},
    operationName:opName,
    extensions:{persistedQuery:{version:1,sha256Hash:hash}}
  });
  var res=await fetchWithAuthAndRetry(targetUrl,'POST',payload,reqId,'pathfinder/'+opName,MAX_429_RETRIES,capMs);
  var json=res.data;
  if(json&&Array.isArray(json.errors)&&json.errors.length>0&&!json.data){
    var msg0=String((json.errors[0]&&json.errors[0].message)||'');
    var code0=String((json.errors[0]&&json.errors[0].extensions&&json.errors[0].extensions.code)||'');
    if(/PersistedQueryNotFound/i.test(msg0)||/PERSISTED_QUERY_NOT_FOUND/i.test(code0)){
      rejectedHashes[hash]=true;
      var pqErr=makeErr('EXTRACTION_FAILED','Consulta Pathfinder desatualizada.','pathfinder '+opName+' PersistedQueryNotFound');
      pqErr.persistedNotFound=true;
      throw pqErr;
    }
    if(res.ok)throw makeErr('EXTRACTION_FAILED','Erro na consulta Pathfinder do Spotify.','pathfinder '+opName+' gql-error');
  }
  if(!res.ok||!json||typeof json!=='object'){
    throw makeErr('EXTRACTION_FAILED','Falha ao consultar biblioteca no Spotify.','HTTP '+res.status+' pathfinder/'+opName);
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
  var id=extractPlaylistIdFromUri(uri)||(typeof d.id==='string'?d.id.trim():'');
  var name=cleanText(d.name);
  if(!id||!name)return null;
  var rawCnt=
    d.content&&d.content.totalCount!==undefined?d.content.totalCount:
    d.tracks&&d.tracks.totalCount!==undefined?d.tracks.totalCount:
    d.totalCount!==undefined?d.totalCount:null;
  var parsedCnt=rawCnt===null?-1:Number(rawCnt);
  var trackCount=rawCnt!==null&&isFinite(parsedCnt)&&parsedCnt>=0?Math.floor(parsedCnt):-1;
  return {
    id:id,name:name,description:cleanText(d.description)||null,
    trackCount:trackCount,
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

// itemV2 traz a faixa completa; itemV3 é a entidade genérica, sem álbum nem duração
var PF_WRAP_KEYS=['itemV2','itemV3','trackV2','track','item'];

function presentWrapKeys(entry){
  return PF_WRAP_KEYS.filter(function(k){
    return Object.prototype.hasOwnProperty.call(entry,k)&&entry[k]&&typeof entry[k]==='object';
  });
}

// __typename do wrapper e do data, com "ResponseWrapper" abreviado para RW: o diagnóstico é cortado pelo fim
function describeWrapper(wrap){
  function typeOf(o){
    if(!o||typeof o!=='object')return 'none';
    return String(o.__typename||'').replace(/[^A-Za-z0-9_$-]/g,'').replace(/ResponseWrapper$/,'RW').slice(0,40)||'untyped';
  }
  return typeOf(wrap)+'/'+typeOf(wrap.data);
}

function describeItemShape(sample){
  if(!sample||typeof sample!=='object')return 'keys=none';
  var tried=presentWrapKeys(sample).map(function(k){return k+':'+describeWrapper(sample[k]);});
  var rawKeys=Object.keys(sample).slice(0,6);
  var keys=[];
  for(var i=0;i<rawKeys.length;i+=1){
    var cleanKey=String(rawKeys[i]).replace(/[^A-Za-z0-9_$-]/g,'').slice(0,32);
    if(cleanKey)keys.push(cleanKey);
  }
  if(tried.length>0)return 'tried='+tried.join(',')+' keys='+keys.join(',');
  var typeName=typeof sample.__typename==='string'
    ?sample.__typename.replace(/[^A-Za-z0-9_$-]/g,'').slice(0,40)
    :'';
  if(!typeName){
    for(var j=0;j<rawKeys.length;j+=1){
      var child=sample[rawKeys[j]];
      if(child&&typeof child==='object'&&typeof child.__typename==='string'){
        typeName=child.__typename.replace(/[^A-Za-z0-9_$-]/g,'').slice(0,40);
        break;
      }
    }
  }
  return 'keys='+(keys.join(',')||'none')+(typeName?' type='+typeName:'');
}

function classifyPathfinderTrack(entry){
  if(!entry||typeof entry!=='object')return {status:'skipped'};
  // itemV2 nulo: o player também descarta o item, mesmo com itemV3 presente
  if(entry.itemV2===null)return {status:'skipped'};
  var keys=presentWrapKeys(entry);
  if(keys.length===0){
    var hasNullWrapper=PF_WRAP_KEYS.some(function(k){return entry[k]===null;});
    return hasNullWrapper?{status:'skipped'}:classifyPathfinderWrapper(entry,entry);
  }
  for(var w=0;w<keys.length;w+=1){
    var res=classifyPathfinderWrapper(entry,entry[keys[w]]);
    if(res.status!=='unknown')return res;
  }
  return {status:'unknown'};
}

function classifyPathfinderWrapper(entry,wrap){
  var raw=wrap;
  var isLocal=Boolean(entry.is_local);
  for(var depth=0;depth<4;depth+=1){
    if(!raw||typeof raw!=='object')return {status:'skipped'};
    var curType=String(raw.__typename||'');
    if(/Episode|NotFound|Restricted|Audiobook/i.test(curType))return {status:'skipped'};
    if(curType==='LocalTrack'||curType==='LocalTrackResponseWrapper'||raw.is_local)isLocal=true;
    if(raw.data&&typeof raw.data==='object'){raw=raw.data;continue;}
    if(raw.trackV2&&typeof raw.trackV2==='object'){raw=raw.trackV2;continue;}
    if(raw.track&&typeof raw.track==='object'){raw=raw.track;continue;}
    if(raw.itemV2&&typeof raw.itemV2==='object'){raw=raw.itemV2;continue;}
    if(raw.itemV3&&typeof raw.itemV3==='object'){raw=raw.itemV3;continue;}
    if(raw.item&&typeof raw.item==='object'){raw=raw.item;continue;}
    break;
  }
  if(!raw||typeof raw!=='object')return {status:'skipped'};
  var rType=String(raw.__typename||'');
  if(/Episode|NotFound|Restricted|Audiobook/i.test(rType))return {status:'skipped'};
  if(typeof raw.uri==='string'&&raw.uri.indexOf('spotify:episode:')===0)return {status:'skipped'};
  if(typeof raw.uri==='string'&&raw.uri.indexOf('spotify:local:')===0)isLocal=true;

  // Entity (itemV3): nome e artistas ficam em identityTrait
  var trait=typeof raw.uri==='string'&&raw.uri.indexOf('spotify:track:')===0&&
    raw.identityTrait&&typeof raw.identityTrait==='object'?raw.identityTrait:null;
  var rawTitle=typeof raw.name==='string'?raw.name:(typeof raw.title==='string'?raw.title:'');
  var title=cleanText(rawTitle);
  if(!title&&trait)title=cleanText(trait.name);
  if(!title){
    return isLocal?{status:'skipped'}:{status:'unknown'};
  }

  var artistSrc=Array.isArray(raw.artists&&raw.artists.items)?raw.artists.items:Array.isArray(raw.artists)?raw.artists:
    trait&&trait.contributors&&Array.isArray(trait.contributors.items)?trait.contributors.items:[];
  var artists=[],seen=Object.create(null);
  for(var i=0;i<artistSrc.length;i+=1){
    var a=artistSrc[i];
    var aObj=a&&a.data&&typeof a.data==='object'?a.data:a;
    var an=aObj&&aObj.profile&&typeof aObj.profile.name==='string'?cleanText(aObj.profile.name):
      (aObj&&typeof aObj.name==='string'?cleanText(aObj.name):'');
    if(!an)continue;
    var ak=an.toLowerCase();
    if(!seen[ak]){seen[ak]=true;artists.push(an);}
  }
  if(isLocal&&artists.length===0)return {status:'skipped'};

  var out={title:title,artist:artists.length>0?artists[0]:''};
  if(artists.length>0)out.artists=artists;
  var albNode=raw.albumOfTrack&&typeof raw.albumOfTrack==='object'
    ?(raw.albumOfTrack.data&&typeof raw.albumOfTrack.data==='object'?raw.albumOfTrack.data:raw.albumOfTrack)
    :(raw.album&&typeof raw.album==='object'?raw.album:null);
  var album=albNode&&typeof albNode.name==='string'?cleanText(albNode.name):'';
  if(album)out.album=album;
  var dMs=Number(
    raw.trackDuration&&raw.trackDuration.totalMilliseconds!==undefined?raw.trackDuration.totalMilliseconds:
    raw.duration&&raw.duration.totalMilliseconds!==undefined?raw.duration.totalMilliseconds:
    raw.duration_ms
  );
  if(isFinite(dMs)&&dMs>0){var dSec=Math.round(dMs/1000);if(dSec>0)out.durationSec=dSec;}
  var isrc=raw.external_ids&&typeof raw.external_ids.isrc==='string'?raw.external_ids.isrc.trim():'';
  if(isrc&&/^[A-Za-z0-9-]{8,20}$/.test(isrc))out.isrc=isrc;
  return {status:'track',track:out};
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
  // Mesmos nomes e valores do web player de dez/2026, que omite expandedFolders com flatten. Nele, flatten só
  // acompanha uma busca por texto; aqui serve para trazer também as playlists guardadas em pastas.
  return {
    filters:['Playlists'],order:null,textFilter:null,
    features:['LIKED_SONGS','YOUR_EPISODES_V2','PRERELEASES','PRERELEASES_V2','EVENTS'],
    limit:PL_LIMIT,offset:offset,flatten:true,
    folderUri:null,includeFoldersWhenFlattening:true
  };
}

function hasCachedLibrary(){return Boolean(cachedLibraryV3&&cachedLibraryV3.offset===0);}

function resolveLibraryOp(skipSrc){
  var found=findOpHash('libraryV3',skipSrc);
  if(!found){armRuntimes();discoverWebpackHashes();found=findOpHash('libraryV3',skipSrc);}
  return found;
}

// Hash para consultar libraryV3: {hash,src} ou null. Com useCache, para assim que a resposta da SPA chegar
// e, se a consulta dela estiver em andamento, espera por ela em vez de duplicá-la.
async function prepareLibraryOp(reqId,skipSrc,useCache){
  var op=await prepareOp(reqId,function(){
    return useCache&&hasCachedLibrary()?{cached:true}:resolveLibraryOp(skipSrc);
  },skipSrc,function(){return Boolean(hashesBy.runtime.libraryV3);},FIXED_LIBRARY);
  if(useCache&&inFlightLibrary>0){
    var left=Math.min(libraryAskedAt+LIBRARY_WAIT_MS-Date.now(),timeLeft(reqId)-REQ_RESERVE_MS);
    await waitUntil(reqId,left,POLL_MS,function(){return hasCachedLibrary()||inFlightLibrary===0;});
  }
  return op;
}

async function listPlaylistsViaPathfinder(reqId,trace){
  var out=[],likedItem=null,seenIds=new Set();
  var offset=0,totalCount=Infinity,pages=0;
  var opInfo=null,skipSrc=Object.create(null),staleErr=null;

  function ingestLibItems(items){
    for(var i=0;i<items.length&&out.length<MAX_PLAYLISTS;i+=1){
      var s=normPathfinderLibraryItem(items[i]);
      if(!s||seenIds.has(s.id))continue;
      seenIds.add(s.id);
      if(s.isLikedSongs){likedItem=s;}
      else out.push(s);
    }
  }

  function takeCachedPage(){
    if(pages>0||!hasCachedLibrary())return false;
    pages+=1;trace.usedCache=true;
    ingestLibItems(cachedLibraryV3.items);
    totalCount=cachedLibraryV3.totalCount||cachedLibraryV3.items.length;
    offset=cachedLibraryV3.items.length;
    return true;
  }
  takeCachedPage();

  while(offset<totalCount&&out.length<MAX_PLAYLISTS&&pages<25){
    checkCancel(reqId);
    if(!opInfo){
      opInfo=await prepareLibraryOp(reqId,skipSrc,pages===0);
      if(takeCachedPage()){opInfo=null;continue;}
      if(!opInfo){
        if(staleErr)throw staleErr;
        if(pages>0)break;
        throw makeErr('EXTRACTION_FAILED','Hash libraryV3 indisponível.','pathfinder libraryV3 missing-hash');
      }
      trace.hsrc=opInfo.src;
    }
    if(pages>0)await sleepCancel(PAGE_DELAY_MS,reqId);
    pages+=1;
    var data;
    try{
      data=await pathfinderQuery('libraryV3',buildLibraryV3Vars(offset),reqId,opInfo.hash,LIST_FETCH_MS);
    }catch(err){
      if(!err||!err.persistedNotFound)throw err;
      // Hash recusado: repete a mesma página com a próxima fonte, cada uma no máximo uma vez
      skipSrc[opInfo.src]=true;
      staleErr=err;opInfo=null;pages-=1;
      continue;
    }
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

  // Um 403 em /v1/me/tracks?limit=1 não aborta a listagem; um 429 sim, para não insistir em /v1 durante o bloqueio
  try{
    var liked=await apiGet(API+'/v1/me/tracks?limit=1&offset=0',reqId,'/v1/me/tracks',0,LIST_FETCH_MS);
    if(liked.ok&&liked.data&&typeof liked.data.total==='number'&&liked.data.total>0){
      out.push({id:LIKED_ID,name:'Músicas Curtidas',description:null,trackCount:Math.floor(liked.data.total),coverUrl:null,isLikedSongs:true});
      seenIds.add(LIKED_ID);
    }
  }catch(likedErr){
    if(likedErr&&(likedErr.__cancelled||likedErr.code==='AUTH_EXPIRED'||likedErr.code==='RATE_LIMITED'))throw likedErr;
  }

  var offset=0,next=API+'/v1/me/playlists?limit='+PL_LIMIT+'&offset=0',seenUrls=new Set(),pages=0;
  while(next&&out.length<MAX_PLAYLISTS&&pages<25){
    checkCancel(reqId);
    if(seenUrls.has(next))break;
    seenUrls.add(next);
    if(pages>0)await sleepCancel(PAGE_DELAY_MS,reqId);
    pages+=1;
    var res=await apiGet(next,reqId,'/v1/me/playlists',undefined,LIST_FETCH_MS);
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

function canTryLibrary(){return Boolean(capturedClient||hasCachedLibrary());}

// import_ready costuma sair antes do libraryV3 da SPA. Espera a resposta dela ou, passada a tolerância desde o
// client-token sem consulta em andamento, libera a consulta direta: o hash é obtido depois, por prepareLibraryOp()
function waitForLibrary(reqId){
  return waitUntil(reqId,LIBRARY_WAIT_MS,POLL_MS,function(){
    if(hasCachedLibrary())return true;
    return Boolean(capturedClient)&&inFlightLibrary===0&&Date.now()-clientSeenAt>=SPA_LIBRARY_GRACE_MS;
  },function(elapsed){
    if(elapsed<LIBRARY_PROVOKE_MS||capturedClient||libraryProvoked||inFlightLibrary>0||!canAttemptSpaNavigation())return;
    // Uma única navegação, só para revelar o client-token: qualquer consulta da SPA o traz
    libraryProvoked=true;
    beginSpaNavigation(LIKED_ID,LIKED_ID,true);
  });
}

function postPlaylists(reqId,list){
  checkCancel(reqId);
  for(var i=0;i<list.length;i+=1){if(!list[i].isLikedSongs)knownPlaylistNames[list[i].id]=list[i].name;}
  post({type:'import_playlists_result',requestId:reqId,playlists:list});
}

async function listPlaylists(reqId){
  var pfReason='lib-timeout',pfErr=null,trace={hsrc:'',usedCache:false},startedAt=Date.now();
  // A SPA pode consultar libraryV3 depois da consulta direta: dá a ela o que resta de LIBRARY_WAIT_MS neste pedido
  function waitForSpaLibrary(){
    return waitUntil(reqId,startedAt+LIBRARY_WAIT_MS-Date.now(),POLL_MS,hasCachedLibrary);
  }
  async function tryPathfinder(){
    try{
      var list=await listPlaylistsViaPathfinder(reqId,trace);
      // Lista vazia só é aceita se a SPA não trouxer outra resposta
      if(list.length===0&&!trace.usedCache&&await waitForSpaLibrary())list=await listPlaylistsViaPathfinder(reqId,trace);
      postPlaylists(reqId,list);
      return true;
    }catch(err){
      if(err&&(err.__cancelled||err.code==='AUTH_EXPIRED'))throw err;
      pfErr=err;
      pfReason=(err&&err.diag)||'pf-failed';
      return false;
    }
  }
  // Depois de uma falha, só vale repetir se a resposta da SPA chegou nesse meio-tempo
  function canRetry(){return pfErr?!trace.usedCache&&hasCachedLibrary():canTryLibrary();}

  await waitForLibrary(reqId);
  if(canRetry()&&await tryPathfinder())return;
  if(pfErr&&!trace.usedCache)await waitForSpaLibrary();
  if(canRetry()&&await tryPathfinder())return;

  try{
    postPlaylists(reqId,await listPlaylistsViaRest(reqId));
  }catch(restErr){
    if(restErr&&(restErr.__cancelled||restErr.code==='AUTH_EXPIRED'))throw restErr;
    // O client-token ou a resposta da SPA pode ter chegado durante o REST
    if(canRetry()&&await tryPathfinder())return;
    // O prazo do /v1 não diz quando a biblioteca vai carregar: só o do próprio Pathfinder vale como espera
    var slow=!pfErr||pfErr.timedOut||pfErr.netDown;
    var mainErr=pfErr&&pfErr.code==='RATE_LIMITED'?pfErr:makeErr('EXTRACTION_FAILED',slow
      ?'O Spotify demorou a carregar sua biblioteca. Verifique a conexão e tente novamente.'
      :'Não foi possível carregar sua biblioteca do Spotify. Tente novamente.');
    var found=findOpHash('libraryV3');
    throw attachPfDiag(restErr,pfReason,Boolean(found),trace.hsrc||(found&&found.src),mainErr);
  }
}

function getFreshCachedPlaylistPage(cacheKey){
  var entry=cachedPlaylistPages[cacheKey];
  if(!entry||entry.offset!==0||!Array.isArray(entry.items))return null;
  if(Date.now()-entry.capturedAt>CACHE_TTL_MS){
    delete cachedPlaylistPages[cacheKey];
    return null;
  }
  return entry;
}

// Operação de faixas utilizável agora, sem esperar: {op,hash,src,templateVars} ou null.
// A fonte manda mais que a operação; as variáveis capturadas da SPA valem com o hash de qualquer fonte.
function resolvePathfinderTrackOp(isLiked,skipSrc,skipOps){
  var captured=isLiked?capturedLikedOp:capturedPlaylistOp;
  var ops=isLiked?['fetchLibraryTracks']:PLAYLIST_OPS;
  if(captured&&!isMetadataOnlyOpName(captured.op))ops=[captured.op].concat(ops);
  for(var round=0;round<2;round+=1){
    for(var s=0;s<HASH_SOURCES.length;s+=1){
      var src=HASH_SOURCES[s];
      if(skipSrc&&skipSrc[src])continue;
      for(var i=0;i<ops.length;i+=1){
        var hash=hashesBy[src][ops[i]];
        if(!hash||rejectedHashes[hash]||(skipOps&&skipOps[ops[i]]))continue;
        return {op:ops[i],hash:hash,src:src,templateVars:captured&&captured.op===ops[i]?captured.vars:null};
      }
    }
    if(round===0){armRuntimes();discoverWebpackHashes();}
  }
  return null;
}

// Percorre as fontes em ordem, esperando o runtime e o bundle por prazo curto. find() devolve a operação utilizável agora;
// runtimeDone() diz se o runtime já forneceu o que tinha para ela; fixed são os hashes embutidos só desta operação.
async function prepareOp(reqId,find,skipSrc,runtimeDone,fixed){
  var found=find();
  if(!found&&!skipSrc.runtime&&!skipSrc.bundle&&!skipSrc.fixed){
    await waitUntil(reqId,RUNTIME_WAIT_MS,POLL_MS,function(){return runtimeDone()||Boolean(find());});
    found=find();
  }
  if(!found&&!skipSrc.bundle&&!skipSrc.fixed){
    await loadBundleHashes(reqId);
    found=find();
  }
  if(!found&&!skipSrc.fixed){
    Object.assign(hashesBy.fixed,fixed);
    found=find();
  }
  return found||null;
}
function prepareTrackOp(reqId,isLiked,skipSrc,skipOps){
  return prepareOp(reqId,function(){return resolvePathfinderTrackOp(isLiked,skipSrc,skipOps);},skipSrc,
    function(){return runtimeRead;},FIXED_TRACKS);
}

function hasPathfinderTracksCapability(isLiked,cacheKey){
  if(cacheKey&&getFreshCachedPlaylistPage(cacheKey))return true;
  if(!capturedClient)return false;
  return Boolean(resolvePathfinderTrackOp(isLiked));
}
// Basta o client-token: o hash é obtido por prepareTrackOp() na hora da consulta
function canTryPathfinder(cacheKey){return Boolean(capturedClient||getFreshCachedPlaylistPage(cacheKey));}

function canAttemptSpaNavigation(){
  if(typeof document==='undefined')return false;
  var hasQuery=typeof document.querySelector==='function';
  var hasHistory=Boolean(window.history&&typeof window.history.pushState==='function');
  return hasQuery||hasHistory;
}

function tryDomClickNavigation(plId,isLiked){
  try{
    if(typeof document==='undefined'||typeof document.querySelector!=='function')return false;
    var selectors=[];
    if(isLiked){
      selectors=[
        'a[href="/collection/tracks"]',
        'a[href*="/collection/tracks"]',
        '[aria-labelledby*="collection:tracks"]',
        '[data-uri*=":collection"]'
      ];
    }else if(/^[A-Za-z0-9_-]{4,64}$/.test(plId)){
      selectors=[
        'a[href="/playlist/'+plId+'"]',
        'a[href*="/playlist/'+plId+'"]',
        '[aria-labelledby*="spotify:playlist:'+plId+'"]',
        '[data-uri="spotify:playlist:'+plId+'"]'
      ];
    }
    for(var i=0;i<selectors.length;i+=1){
      var el=document.querySelector(selectors[i]);
      if(el&&typeof el.click==='function'){
        el.click();
        return true;
      }
    }
  }catch(_){}
  return false;
}

function tryHistorySoftNavigation(targetPath){
  try{
    if(!window.history||typeof window.history.pushState!=='function')return false;
    window.history.pushState({},'',targetPath);
    if(typeof window.dispatchEvent==='function'){
      var ev=typeof PopStateEvent==='function'
        ?new PopStateEvent('popstate',{state:{}})
        :(typeof Event==='function'?new Event('popstate'):{type:'popstate'});
      window.dispatchEvent(ev);
    }
    return true;
  }catch(_){return false;}
}

// Inicia a navegação e guarda o estado anterior do DOM, para depois provar que a SPA realmente trocou de página.
// Repetir a navegação para o mesmo alvo mantém a referência original.
function beginSpaNavigation(cacheKey,plId,isLiked){
  if(!spaNav||spaNav.key!==cacheKey){
    var rows=getDomTracklistRowCount();
    spaNav={
      key:cacheKey,isLiked:isLiked,onTarget:matchesTargetPathname(plId,isLiked),
      titleBefore:readDomEntityTitle(),emptied:rows===0,query:false,clicked:false,pushed:false,
      seenBefore:spaPfSeen,netBefore:countSpaPfRequests()
    };
  }
  recentSpaOps=[];
  if(tryDomClickNavigation(plId,isLiked))spaNav.clicked=true;
  else if(tryHistorySoftNavigation(isLiked?'/collection/tracks':'/playlist/'+encodeURIComponent(plId)))spaNav.pushed=true;
  return spaNav;
}

function readDomEntityTitle(){
  try{
    var el=document.querySelector('[data-testid="entityTitle"]');
    return el?cleanText(el.textContent||''):'';
  }catch(_){return '';}
}
function readDomPlaylistId(){
  try{
    var el=document.querySelector('[data-testid="playlist-page"]');
    return el&&typeof el.getAttribute==='function'?extractPlaylistIdFromUri(el.getAttribute('data-test-uri')):'';
  }catch(_){return '';}
}

// Prova de que a SPA foi para spaNav.key. O pathname não serve após pushState: é o próprio script que o altera.
function navEvidence(){
  var n=spaNav;
  if(!n)return '';
  var rows=getDomTracklistRowCount();
  if(rows===0)n.emptied=true;
  var domId=readDomPlaylistId();
  if(domId)return domId===n.key?'uri':'';
  var title=readDomEntityTitle(),known=knownPlaylistNames[n.key];
  if(title&&title!==n.titleBefore){
    if(title===known)return 'title';
    // Título de outra playlist conhecida: navegação anterior que terminou atrasada
    var ids=Object.keys(knownPlaylistNames);
    for(var i=0;i<ids.length;i+=1){if(knownPlaylistNames[ids[i]]===title)return '';}
    return 'title';
  }
  if(n.onTarget)return 'path';
  if(title&&title!==known)return '';
  if(n.query)return 'query';
  if(n.clicked&&!n.pushed&&matchesTargetPathname(n.key,n.isLiked))return 'path';
  return rows>0&&n.emptied?'rows':'';
}

// Além da navegação, exige que as linhas visíveis não sejam as que já estavam na tela
function domShowsTarget(cacheKey){
  if(!spaNav||spaNav.key!==cacheKey)return false;
  var ev=navEvidence();
  if(ev==='uri'||ev==='title')return true;
  return Boolean(ev)&&(spaNav.onTarget||spaNav.emptied);
}

function waitForSpaPathfinder(cacheKey,plId,isLiked,reqId){
  if(isCancelled(reqId))return Promise.reject(makeCancelErr());
  var targetPath=isLiked?'/collection/tracks':'/playlist/'+encodeURIComponent(plId);
  var nav=beginSpaNavigation(cacheKey,plId,isLiked);
  var clicked=nav.clicked,pushed=nav.pushed;
  nudgeTracklistLayout();
  if(!clicked&&!pushed){
    discoverWebpackHashes();
    return Promise.resolve(hasPathfinderTracksCapability(isLiked,cacheKey));
  }
  if(hasPathfinderTracksCapability(isLiked,cacheKey)){
    return Promise.resolve(true);
  }

  return new Promise(function(resolve,reject){
    if(isCancelled(reqId)){reject(makeCancelErr());return;}
    var done=false,elapsed=0;
    var cleanup=function(){
      clearTimeout(timeoutId);
      clearInterval(pollId);
      if(spaNavWakeups[reqId]===onWake)delete spaNavWakeups[reqId];
      if(cancelWakeups[reqId]===onCancel)delete cancelWakeups[reqId];
    };
    var finish=function(ok){
      if(done)return;done=true;cleanup();
      if(isCancelled(reqId))reject(makeCancelErr());else resolve(Boolean(ok));
    };
    var onCancel=function(){
      if(done)return;done=true;cleanup();
      reject(makeCancelErr());
    };
    var checkReady=function(){
      if(isCancelled(reqId)){onCancel();return true;}
      if(getFreshCachedPlaylistPage(cacheKey)){finish(true);return true;}
      if(inFlightSpaPf===0&&hasPathfinderTracksCapability(isLiked,cacheKey)){
        var opCandidate=resolvePathfinderTrackOp(isLiked);
        if(!opCandidate||!deferredMetadataOps[opCandidate.op]){
          finish(true);return true;
        }
      }
      return false;
    };
    var onWake=function(wokenKey){
      if(wokenKey===cacheKey||hasPathfinderTracksCapability(isLiked,cacheKey)){
        checkReady();
      }
    };

    spaNavWakeups[reqId]=onWake;
    cancelWakeups[reqId]=onCancel;

    var pollId=setInterval(function(){
      elapsed+=SPA_NAV_POLL_MS;
      discoverWebpackHashes();
      if(checkReady())return;
      if(elapsed===1000||elapsed===3000)nudgeTracklistLayout();
      if(clicked&&!pushed&&elapsed>=SPA_NAV_NUDGE_MS){
        var curPath=window.location&&typeof window.location.pathname==='string'?window.location.pathname:'';
        if(curPath.indexOf(targetPath)===-1){
          pushed=tryHistorySoftNavigation(targetPath);
          if(pushed)nav.pushed=true;
          nudgeTracklistLayout();
        }
      }
    },SPA_NAV_POLL_MS);

    var timeoutId=setTimeout(function(){
      discoverWebpackHashes();
      finish(hasPathfinderTracksCapability(isLiked,cacheKey));
    },SPA_NAV_TIMEOUT_MS);
  });
}

function buildPathfinderTrackVars(opName,templateVars,plId,isLiked,offset,limit){
  if(templateVars&&typeof templateVars==='object'){
    var copy={};
    var ks=Object.keys(templateVars);
    for(var i=0;i<ks.length;i+=1)copy[ks[i]]=templateVars[ks[i]];
    copy.offset=offset;
    copy.limit=limit;
    if(!isLiked)copy.uri='spotify:playlist:'+plId;
    return copy;
  }
  if(isLiked)return {offset:offset,limit:limit};
  var vars={uri:'spotify:playlist:'+plId,offset:offset,limit:limit};
  if(opName!=='fetchPlaylistContents')vars.enableWatchFeedEntrypoint=false;
  vars.includeEpisodeContentRatingsV2=false;
  return vars;
}

async function fetchTracksViaPathfinder(reqId,plId,isLiked,trace,resume){
  var cacheKey=isLiked?LIKED_ID:plId;
  var startOffset=resume?resume.offset:0,baseLoaded=resume?resume.loaded:0;
  var maxTracks=Math.max(0,MAX_TRACKS-baseLoaded);
  var tracks=[],total=undefined,offset=startOffset,pages=0,emitted=0;
  var rawItemsSeen=0,skippedNonTrack=0,firstUnparsedSample=null;
  var limit=isLiked?LIKED_LIMIT:TR_LIMIT;
  var opInfo=null,usedOp='spa',skipSrc=Object.create(null),skipOps=Object.create(null);

  function useOp(next){
    opInfo=next;
    if(next){usedOp=next.op;trace.hsrc=next.src;}
  }
  // A operação respondeu a página 1 sem faixas legíveis: descarta o que veio da SPA e tenta outra, se houver
  function switchOp(){
    skipOps[opInfo.op]=true;
    delete capturedHashes[opInfo.op];
    if(!isLiked&&capturedPlaylistOp&&capturedPlaylistOp.op===opInfo.op)capturedPlaylistOp=null;
    if(isLiked&&capturedLikedOp&&capturedLikedOp.op===opInfo.op)capturedLikedOp=null;
    var alt=resolvePathfinderTrackOp(isLiked,skipSrc,skipOps);
    if(alt)useOp(alt);
    return Boolean(alt);
  }

  // chunkStart/chunkNext: offsets dos itens brutos da página; as faixas novas desde o último aviso vão junto
  function emitProg(chunkStart,chunkNext){
    if(isCancelled(reqId))return;
    var p={type:'import_tracks_progress',requestId:reqId,loaded:baseLoaded+tracks.length};
    if(total!==undefined)p.total=total;
    p.checkpoint={offset:chunkStart,nextOffset:chunkNext,tracks:tracks.slice(emitted)};
    emitted=tracks.length;
    post(p);
  }

  function ingestPfItems(items){
    for(var i=0;i<items.length&&tracks.length<maxTracks;i+=1){
      rawItemsSeen+=1;
      var parsed=classifyPathfinderTrack(items[i]);
      if(parsed.status==='track'){
        tracks.push(parsed.track);
      }else if(parsed.status==='skipped'){
        skippedNonTrack+=1;
      }else if(firstUnparsedSample===null){
        firstUnparsedSample=items[i];
      }
    }
  }

  function validateExtractedTracks(){
    if(rawItemsSeen>0&&tracks.length===0&&skippedNonTrack<rawItemsSeen){
      throw makeErr(
        'EXTRACTION_FAILED',
        'Não foi possível interpretar as faixas retornadas pelo Spotify.',
        'pf-parse-empty op='+usedOp+' raw='+rawItemsSeen+' '+describeItemShape(firstUnparsedSample)
      );
    }
    // Retomando, o trecho final pode não ter nenhuma faixa (só episódios, por exemplo)
    if(startOffset===0&&tracks.length===0&&total!==undefined&&total>0&&skippedNonTrack<total){
      throw makeErr(
        'EXTRACTION_FAILED',
        'Nenhuma faixa pôde ser extraída da playlist no Spotify.',
        'pf-zero-tracks op='+usedOp+' total='+total+' raw='+rawItemsSeen
      );
    }
  }

  // A página guardada é sempre a primeira: retomando, não serve
  var cached=startOffset===0?getFreshCachedPlaylistPage(cacheKey):null;
  if(cached){
    delete cachedPlaylistPages[cacheKey];
    if(cached.op)usedOp=cached.op;
    total=cached.totalCount;
    if(cached.items.length>0||total===0){
      pages+=1;
      ingestPfItems(cached.items);
      emitProg(0,cached.items.length);
      offset=cached.items.length;
      if((cached.items.length===0&&total===0)||(cached.items.length>0&&total!==undefined&&offset>=total)){
        validateExtractedTracks();
        return tracks;
      }
    }
  }

  if(capturedClient)useOp(await prepareTrackOp(reqId,isLiked,skipSrc,skipOps));
  if(!opInfo){
    if(pages>0){
      validateExtractedTracks();
      return tracks;
    }
    throw makeErr('EXTRACTION_FAILED','Hash Pathfinder indisponível.','pathfinder missing-hash');
  }

  while(tracks.length<maxTracks&&pages<120){
    checkCancel(reqId);
    if(total!==undefined&&offset>=total&&(pages>0||total===0))break;
    if(pages>0)await sleepCancel(PAGE_DELAY_MS,reqId);
    pages+=1;
    var vars=buildPathfinderTrackVars(opInfo.op,opInfo.templateVars,plId,isLiked,offset,limit);
    var data;
    try{
      data=await pathfinderQuery(opInfo.op,vars,reqId,opInfo.hash);
    }catch(err){
      if(!err||!err.persistedNotFound)throw err;
      // Hash recusado: repete a mesma página com a próxima fonte, cada uma no máximo uma vez
      skipSrc[opInfo.src]=true;
      var nextInfo=await prepareTrackOp(reqId,isLiked,skipSrc,skipOps);
      if(!nextInfo)throw err;
      useOp(nextInfo);
      pages-=1;
      continue;
    }
    var box=isLiked
      ?(data&&data.me&&data.me.library&&data.me.library.tracks)
      :(data&&data.playlistV2&&data.playlistV2.content);
    if(!box||!Array.isArray(box.items)){
      if(pages===1)throw makeErr('EXTRACTION_FAILED','Resposta Pathfinder de faixas inesperada.','pathfinder '+opInfo.op+' invalid');
      break;
    }
    if(typeof box.totalCount==='number'&&isFinite(box.totalCount)&&box.totalCount>=0){
      total=Math.floor(box.totalCount);
    }
    // Retomando no fim da playlist (ela encolheu, por exemplo): não há mais nada para ler
    if(startOffset>0&&box.items.length===0)break;
    if(pages===1&&box.items.length===0&&total!==undefined&&total>0){
      // Operação retornou página 1 vazia apesar de totalCount > 0 (ex.: query de metadados): tenta outra operação candidata
      if(switchOp()){pages=0;continue;}
      throw makeErr(
        'EXTRACTION_FAILED',
        'Nenhuma faixa pôde ser extraída da playlist no Spotify.',
        'pf-zero-tracks op='+usedOp+' total='+total+' raw=0'
      );
    }
    ingestPfItems(box.items);
    if(pages===1&&rawItemsSeen>0&&tracks.length===0&&skippedNonTrack<rawItemsSeen){
      // Operação atual retornou stubs sem title (pf-parse-empty): invalida e tenta próxima operação em PLAYLIST_OPS
      if(switchOp()){
        rawItemsSeen=0;skippedNonTrack=0;firstUnparsedSample=null;pages=0;continue;
      }
      validateExtractedTracks();
    }
    emitProg(offset,offset+box.items.length);
    if(box.items.length===0)break;
    offset+=box.items.length;
    if(total!==undefined&&offset>=total)break;
    if(box.items.length<limit&&total===undefined)break;
  }
  validateExtractedTracks();
  return tracks;
}

async function fetchFirstPlaylistPageRest(plId,reqId,startOffset){
  var enc=encodeURIComponent(plId);
  var r1=await apiGet(API+'/v1/playlists/'+enc+'/tracks?limit='+TR_LIMIT+'&offset='+startOffset+'&additional_types=track',reqId,'/v1/playlists/tracks',0);
  if(r1.ok&&r1.data&&typeof r1.data==='object')return {page:r1.data,base:'/v1/playlists/'+enc+'/tracks',label:'/v1/playlists/tracks'};
  if(r1.status===403||r1.status===404){
    var r2=await apiGet(API+'/v1/playlists/'+enc+'/items?limit='+TR_LIMIT+'&offset='+startOffset+'&additional_types=track',reqId,'/v1/playlists/items',0);
    if(r2.ok&&r2.data&&typeof r2.data==='object')return {page:r2.data,base:'/v1/playlists/'+enc+'/items',label:'/v1/playlists/items'};
    // A playlist embutida traz só a primeira página: não serve para retomar
    if(startOffset===0&&(r2.status===403||r2.status===404)){
      var r3=await apiGet(API+'/v1/playlists/'+enc+'?additional_types=track',reqId,'/v1/playlists',0);
      var emb=r3.ok&&r3.data&&(r3.data.tracks||r3.data.items);
      if(emb&&typeof emb==='object'&&Array.isArray(emb.items))return {page:emb,base:'/v1/playlists/'+enc+'/tracks',label:'/v1/playlists/tracks'};
    }
  }
  throw makeErr('EXTRACTION_FAILED','Não foi possível ler as faixas da playlist no Spotify.','HTTP '+r1.status+' /v1/playlists/tracks');
}

async function fetchTracksViaRest(reqId,cid,isLiked,resume){
  var limit=isLiked?LIKED_LIMIT:TR_LIMIT;
  var startOffset=resume?resume.offset:0,baseLoaded=resume?resume.loaded:0;
  var maxTracks=Math.max(0,MAX_TRACKS-baseLoaded),emitted=0,lastChunk=null;
  var tracks=[],total=undefined,offset=startOffset,next=null,base=isLiked?'/v1/me/tracks':'',label=isLiked?'/v1/me/tracks':'/v1/playlists/tracks';
  var seenUrls=new Set(),pages=0;

  function ingest(pd){
    if(!pd||typeof pd!=='object')return {count:0,next:null};
    if(typeof pd.offset==='number'&&isFinite(pd.offset)&&pd.offset>=0)offset=Math.floor(pd.offset);
    if(typeof pd.total==='number'&&isFinite(pd.total)&&pd.total>=0)total=Math.floor(pd.total);
    var items=Array.isArray(pd.items)?pd.items:[];
    for(var i=0;i<items.length&&tracks.length<maxTracks;i+=1){
      var c=normTrack(items[i]);if(c)tracks.push(c);
    }
    // A próxima página começa onde o "next" da API aponta; sem ele, logo depois destes itens
    var nextOff=offset+items.length;
    if(isSafeApiUrl(pd.next)){
      var nm=String(pd.next).match(/[?&]offset=(\\d+)/);
      if(nm&&Number(nm[1])>=offset)nextOff=Number(nm[1]);
    }
    lastChunk={offset:offset,nextOffset:nextOff};
    return {count:items.length,next:pd.next};
  }
  function progress(){
    if(isCancelled(reqId))return;
    var p={type:'import_tracks_progress',requestId:reqId,loaded:baseLoaded+tracks.length};
    if(total!==undefined)p.total=total;
    if(lastChunk)p.checkpoint={offset:lastChunk.offset,nextOffset:lastChunk.nextOffset,tracks:tracks.slice(emitted)};
    emitted=tracks.length;
    post(p);
  }
  function nextOf(rawNext,cnt){
    if(tracks.length>=maxTracks)return null;
    if(isSafeApiUrl(rawNext)){offset+=cnt;return rawNext;}
    if(cnt>=limit&&total!==undefined&&offset+cnt<total){
      offset+=cnt;
      return API+base+'?limit='+limit+'&offset='+offset+(isLiked?'':'&additional_types=track');
    }
    return null;
  }

  if(isLiked){
    next=API+'/v1/me/tracks?limit='+LIKED_LIMIT+'&offset='+startOffset;
  }else{
    pages+=1;
    var first=await fetchFirstPlaylistPageRest(cid,reqId,startOffset);
    base=first.base;label=first.label;
    var st0=ingest(first.page);
    progress();
    next=nextOf(st0.next,st0.count);
  }

  while(next&&tracks.length<maxTracks&&pages<120){
    checkCancel(reqId);
    if(seenUrls.has(next))break;
    seenUrls.add(next);
    if(pages>0)await sleepCancel(PAGE_DELAY_MS,reqId);
    pages+=1;
    var res=await apiGet(next,reqId,label,0);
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

function parseDurationTextSec(raw){
  if(typeof raw!=='string')return undefined;
  var m=raw.match(/\\b(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})\\b/);
  if(!m)return undefined;
  var h=m[1]?parseInt(m[1],10):0;
  var min=parseInt(m[2],10);
  var sec=parseInt(m[3],10);
  if(!isFinite(h)||!isFinite(min)||!isFinite(sec)||sec>=60)return undefined;
  var total=h*3600+min*60+sec;
  return total>0&&total<=86400?total:undefined;
}

function readDomTrackRow(row){
  if(!row||typeof row.querySelector!=='function')return null;
  try{
    if(row.querySelector('a[href*="/episode/"]'))return null;
    var titleEl=row.querySelector('[data-testid="internal-track-link"]')||row.querySelector('a[href*="/track/"]');
    var title=titleEl?cleanText(titleEl.textContent||titleEl.innerText||''):'';
    if(!title){
      var col2=row.querySelector('[aria-colindex="2"]');
      var firstDiv=col2&&typeof col2.querySelector==='function'?col2.querySelector('div'):null;
      title=firstDiv?cleanText(firstDiv.textContent||firstDiv.innerText||''):'';
    }
    if(!title)return null;

    var artists=[],seen=Object.create(null);
    var artistEls=typeof row.querySelectorAll==='function'?row.querySelectorAll('a[href*="/artist/"]'):[];
    for(var i=0;i<artistEls.length;i+=1){
      var an=cleanText(artistEls[i].textContent||artistEls[i].innerText||'');
      if(!an)continue;
      var ak=an.toLowerCase();
      if(!seen[ak]){seen[ak]=true;artists.push(an);}
    }

    var albumEl=row.querySelector('a[href*="/album/"]');
    var album=albumEl?cleanText(albumEl.textContent||albumEl.innerText||''):'';

    var durationSec=undefined;
    var col5=row.querySelector('[aria-colindex="5"]')||row.querySelector('[aria-colindex="4"]');
    if(col5)durationSec=parseDurationTextSec(col5.textContent||col5.innerText||'');
    if(durationSec===undefined)durationSec=parseDurationTextSec(row.textContent||row.innerText||'');

    var out={title:title,artist:artists.length>0?artists[0]:''};
    if(artists.length>0)out.artists=artists;
    if(album)out.album=album;
    if(durationSec!==undefined)out.durationSec=durationSec;
    return out;
  }catch(_){return null;}
}

function getDomTracklistRowCount(){
  try{
    if(typeof document==='undefined'||typeof document.querySelectorAll!=='function')return 0;
    return document.querySelectorAll('[data-testid="tracklist-row"]').length||0;
  }catch(_){return 0;}
}

function matchesTargetPathname(plId,isLiked){
  var cur=window.location&&typeof window.location.pathname==='string'?window.location.pathname:'';
  if(!cur)return false;
  if(isLiked)return cur.indexOf('/collection/tracks')===0;
  return cur.indexOf('/playlist/'+plId)===0||cur.indexOf('/playlist/'+encodeURIComponent(plId))===0;
}

function isScrollableContainer(el){
  if(!el||typeof el.scrollTop!=='number')return false;
  var sh=typeof el.scrollHeight==='number'?el.scrollHeight:0;
  var ch=typeof el.clientHeight==='number'?el.clientHeight:0;
  if(sh<=ch+20)return false;
  if(typeof el.hasAttribute==='function'&&el.hasAttribute('data-overlayscrollbars-viewport'))return true;
  try{
    if(typeof window.getComputedStyle==='function'){
      var st=window.getComputedStyle(el);
      var oy=st&&typeof st.overflowY==='string'?st.overflowY.toLowerCase():'';
      if(oy==='auto'||oy==='scroll'||oy==='overlay')return true;
    }
  }catch(_){}
  try{
    var prev=el.scrollTop;
    el.scrollTop=prev+1;
    var moved=el.scrollTop!==prev;
    el.scrollTop=prev;
    return moved;
  }catch(_){return false;}
}

function findTracklistScrollContainer(){
  try{
    if(typeof document==='undefined'||typeof document.querySelector!=='function')return null;
    var anchor=
      document.querySelector('[data-testid="tracklist-row"]')||
      document.querySelector('[data-testid="playlist-tracklist"]');
    var cur=anchor?anchor.parentElement:null;
    while(cur){
      if(isScrollableContainer(cur))return cur;
      cur=cur.parentElement;
    }
    var sels=['[data-testid="playlist-page"]','main'];
    for(var i=0;i<sels.length;i+=1){
      var el=document.querySelector(sels[i]);
      if(el&&typeof el.scrollTop==='number')return el;
    }
  }catch(_){}
  return null;
}

function getDomRowIndex(row){
  try{
    var raw=typeof row.getAttribute==='function'?row.getAttribute('aria-rowindex'):'';
    if(!raw&&typeof row.closest==='function'){
      var anc=row.closest('[aria-rowindex]');
      if(anc&&typeof anc.getAttribute==='function')raw=anc.getAttribute('aria-rowindex');
    }
    if(!raw&&row.parentElement&&typeof row.parentElement.getAttribute==='function'){
      raw=row.parentElement.getAttribute('aria-rowindex');
    }
    if(raw){
      var n=parseInt(String(raw).trim(),10);
      if(isFinite(n)&&n>0)return n;
    }
  }catch(_){}
  return null;
}

function getExpectedDomTrackTotal(plId,isLiked){
  try{
    if(typeof document!=='undefined'&&typeof document.querySelector==='function'){
      var tracklist=document.querySelector('[data-testid="playlist-tracklist"]');
      var grid=(tracklist&&typeof tracklist.querySelector==='function'&&tracklist.querySelector('[role="grid"][aria-rowcount]'))||
        (tracklist&&typeof tracklist.closest==='function'&&tracklist.closest('[role="grid"][aria-rowcount]'))||
        document.querySelector('[role="grid"][aria-rowcount]');
      if(grid&&typeof grid.getAttribute==='function'){
        var rc=parseInt(String(grid.getAttribute('aria-rowcount')||''),10);
        if(isFinite(rc)&&rc>1)return rc-1;
      }
    }
  }catch(_){}
  var obs=observedPlaylistTotals[isLiked?LIKED_ID:plId];
  return typeof obs==='number'&&isFinite(obs)&&obs>0?Math.floor(obs):undefined;
}

function hasReadableDomRow(){
  try{
    var rows=document.querySelectorAll('[data-testid="tracklist-row"]');
    for(var i=0;i<rows.length;i+=1){if(readDomTrackRow(rows[i]))return true;}
  }catch(_){}
  return false;
}

// Resolve 'pf' (Pathfinder passou a ser possível), 'rows' (linhas do alvo renderizadas) ou '' no prazo
function waitForTargetContent(cacheKey,isLiked,reqId,pfErr,allowPf){
  if(typeof document==='undefined'||typeof document.querySelectorAll!=='function')return Promise.resolve('');
  var budget=Math.min(DOM_ROWS_WAIT_MS,timeLeft(reqId)-REQ_RESERVE_MS);
  return waitUntil(reqId,budget,SPA_NAV_POLL_MS,function(){
    if(allowPf){
      var page=getFreshCachedPlaylistPage(cacheKey);
      // Com o Pathfinder limitado (429), só serve uma página que já esteja completa
      if(page&&(!pfErr||pfErr.code!=='RATE_LIMITED'||page.items.length>=page.totalCount))return 'pf';
      if(!pfErr&&inFlightSpaPf===0&&canTryPathfinder(cacheKey))return 'pf';
    }
    return domShowsTarget(cacheKey)&&hasReadableDomRow()?'rows':'';
  });
}

async function extractTracksFromDom(plId,isLiked,reqId){
  checkCancel(reqId);
  if(typeof document==='undefined'||typeof document.querySelectorAll!=='function')return [];
  if(!matchesTargetPathname(plId,isLiked)||!domShowsTarget(isLiked?LIKED_ID:plId))return [];

  var entries=[],seenKeys=new Set(),staleSteps=0,seq=0;
  var scroller=findTracklistScrollContainer();
  var expectedTotal=getExpectedDomTrackTotal(plId,isLiked);

  if(scroller&&typeof scroller.scrollTop==='number'&&scroller.scrollTop>0){
    scroller.scrollTop=0;
    await sleepCancel(120,reqId);
  }

  function emitDomProgress(){
    if(isCancelled(reqId))return;
    var payload={type:'import_tracks_progress',requestId:reqId,loaded:entries.length};
    if(expectedTotal!==undefined)payload.total=expectedTotal;
    post(payload);
  }

  function scanVisibleRows(){
    var rows=document.querySelectorAll('[data-testid="tracklist-row"]');
    var added=0,lastRow=null;
    for(var i=0;i<rows.length&&entries.length<MAX_TRACKS;i+=1){
      var row=rows[i];
      lastRow=row;
      var cand=readDomTrackRow(row);
      if(!cand)continue;
      var rowIdx=getDomRowIndex(row);
      var key=rowIdx!==null?('r:'+rowIdx):(cand.title.toLowerCase()+'|'+cand.artist.toLowerCase()+'|'+(cand.durationSec||0));
      if(seenKeys.has(key))continue;
      seenKeys.add(key);
      entries.push({rowIndex:rowIdx,seq:seq++,track:cand});
      added+=1;
    }
    return {added:added,lastRow:lastRow};
  }

  var initial=scanVisibleRows();
  if(initial.added===0)return [];
  emitDomProgress();

  var lastVisibleRow=initial.lastRow;
  for(var step=0;step<DOM_SCROLL_STEPS&&entries.length<MAX_TRACKS&&(expectedTotal===undefined||entries.length<expectedTotal);step+=1){
    checkCancel(reqId);
    if(!scroller)scroller=findTracklistScrollContainer();
    var ch=scroller&&typeof scroller.clientHeight==='number'&&scroller.clientHeight>0?scroller.clientHeight:600;
    var stepPx=Math.max(220,Math.floor(ch*0.6));
    var prevTop=scroller&&typeof scroller.scrollTop==='number'?scroller.scrollTop:0;
    var prevHeight=scroller&&typeof scroller.scrollHeight==='number'?scroller.scrollHeight:0;

    if(scroller&&typeof scroller.scrollTop==='number'){
      scroller.scrollTop=prevTop+stepPx;
      if(scroller.scrollTop===prevTop){
        var alreadyBottom=prevHeight>0&&prevTop+ch>=prevHeight-4;
        if(!alreadyBottom){
          if(lastVisibleRow&&typeof lastVisibleRow.scrollIntoView==='function'){
            try{lastVisibleRow.scrollIntoView({block:'start'});}catch(_){}
          }else if(typeof window.scrollBy==='function'){
            window.scrollBy(0,stepPx);
          }
        }
      }
    }else if(lastVisibleRow&&typeof lastVisibleRow.scrollIntoView==='function'){
      try{lastVisibleRow.scrollIntoView({block:'start'});}catch(_){}
    }else if(typeof window.scrollBy==='function'){
      window.scrollBy(0,stepPx);
    }else{
      break;
    }

    await sleepCancel(DOM_SCROLL_DELAY_MS,reqId);
    if(!expectedTotal)expectedTotal=getExpectedDomTrackTotal(plId,isLiked);
    var res=scanVisibleRows();
    if(res.lastRow)lastVisibleRow=res.lastRow;

    if(res.added>0){
      staleSteps=0;
      emitDomProgress();
      if(expectedTotal!==undefined&&entries.length>=expectedTotal)break;
    }else{
      staleSteps+=1;
      var curHeight=scroller&&typeof scroller.scrollHeight==='number'?scroller.scrollHeight:0;
      var curTop=scroller&&typeof scroller.scrollTop==='number'?scroller.scrollTop:0;
      var atBottom=Boolean(scroller&&curHeight>0&&curTop+ch>=curHeight-4&&curHeight===prevHeight);
      if(atBottom&&expectedTotal!==undefined&&entries.length>=expectedTotal)break;
      if(atBottom&&staleSteps>=2&&(expectedTotal===undefined||staleSteps>=5))break;
      if(staleSteps>=5)break;
    }
  }

  entries.sort(function(a,b){
    if(a.rowIndex!==null&&b.rowIndex!==null&&a.rowIndex!==b.rowIndex)return a.rowIndex-b.rowIndex;
    return a.seq-b.seq;
  });
  var out=[];
  for(var k=0;k<entries.length;k+=1)out.push(entries[k].track);
  return out;
}

function buildSpaTimeoutDiag(){
  var rawPath=window.location&&typeof window.location.pathname==='string'?window.location.pathname:'';
  var safePath=(rawPath||'/')
    .replace(/\\/playlist\\/[A-Za-z0-9_-]+/g,'/playlist/:id')
    .replace(/\\/user\\/[^/]+/g,'/user/:id')
    .replace(/[^A-Za-z0-9_/:.-]/g,'')
    .slice(0,32);
  var ops=recentSpaOps.length>0?recentSpaOps.slice(-3).join(',').slice(0,60):'none';
  return 'spa-timeout path='+safePath+' ops='+ops+' rows='+getDomTracklistRowCount();
}

// Sinais sem dados do usuário: ct/hash (0/1), momento dos hooks, navegação e sua prova, consultas em voo,
// último HTTP do Pathfinder e consultas da SPA vistas pelos hooks / registradas pelo navegador, fonte do último hash usado.
function buildSignals(hasHash,hashSrc){
  var n=spaNav,net=countSpaPfRequests();
  var nav=n?[n.clicked?'click':'',n.pushed?'push':''].filter(Boolean).join('+')||'none':'none';
  var seen=spaPfSeen-(n?n.seenBefore:0);
  var total=net===null?'?':Math.max(0,net-(n&&n.netBefore||0));
  var main=0;
  try{main=document.querySelector('main')?1:0;}catch(_){}
  return 'ct='+(capturedClient?1:0)+' hash='+(hasHash?1:0)+' hooks='+hooksTiming+
    ' nav='+nav+' moved='+(navEvidence()||0)+' fly='+inFlightSpaPf+' pfhttp='+lastPfHttp+
    ' spa='+seen+'/'+total+' main='+main+' hsrc='+(hashSrc||'none');
}

function attachPfDiag(restErr,pfReason,hasHash,hashSrc,pfErr){
  if(!restErr)return restErr;
  // Com o Pathfinder consultado, o 429 do /v1 só entra no diagnóstico: esperar o prazo dele não resolveria nada
  var main=pfErr&&(restErr.code==='RATE_LIMITED'||pfErr.code==='RATE_LIMITED')?pfErr:restErr;
  var baseMsg=String(main.message||'Falha ao ler dados do Spotify.').replace(/\\s*\\[[^\\]]*\\]$/,'');
  var restDiag=restErr.diag||'';
  // O app lê o prazo do primeiro retry-after da mensagem: sem um do Pathfinder, não pode ser o do /v1
  if(main===pfErr&&main.code==='RATE_LIMITED'&&String(pfReason).indexOf('retry-after=')===-1)restDiag=restDiag.replace('retry-after=','v1-wait=');
  var tail=(restDiag?'; '+restDiag:'')+'; '+buildSignals(hasHash,hashSrc);
  // O app corta a mensagem em 300 caracteres: encurta a causa do Pathfinder, nunca os sinais
  var room=Math.max(0,MAX_ERR_LEN-baseMsg.length-tail.length-6);
  return makeErr(main.code||'EXTRACTION_FAILED',baseMsg,'pf='+String(pfReason||'none').slice(0,room)+tail);
}

async function fetchTracks(reqId,plId,resume){
  checkCancel(reqId);
  var cid=typeof plId==='string'?plId.trim():'';
  if(!cid)throw makeErr('EXTRACTION_FAILED','Identificador de playlist inválido.');
  var isLiked=cid===LIKED_ID||cid==='liked_songs';
  var cacheKey=isLiked?LIKED_ID:cid;
  var pfReason='',pfErr=null,navigated=false,trace={hsrc:''};

  // resumedFrom: as faixas começam nesse offset e o app junta com o que já tinha; sem ele, a lista é completa
  function postTracks(tracks,resumedFrom){
    checkCancel(reqId);
    var m={type:'import_tracks_result',requestId:reqId,playlistId:cid,tracks:tracks};
    if(resumedFrom>0)m.resumedFrom=resumedFrom;
    post(m);
  }
  var resumeFrom=resume?resume.offset:0;
  async function tryPathfinder(){
    try{
      postTracks(await fetchTracksViaPathfinder(reqId,cid,isLiked,trace,resume),resumeFrom);
      return true;
    }catch(err){
      if(err&&(err.__cancelled||err.code==='AUTH_EXPIRED'))throw err;
      pfErr=err;
      pfReason=(err&&err.diag)||'pf-failed';
      return false;
    }
  }

  // Consulta direta primeiro; a navegação só é necessária para revelar o client-token
  var canPf=canTryPathfinder(cacheKey);
  if(!canPf&&canAttemptSpaNavigation()){
    navigated=true;
    await waitForSpaPathfinder(cacheKey,cid,isLiked,reqId);
    checkCancel(reqId);
    canPf=canTryPathfinder(cacheKey);
  }else if(!canPf){
    pfReason='no-client-token';
  }
  if(canPf&&await tryPathfinder())return;

  // Antes do REST /v1: conteúdo que a SPA renderizar (ou consultar) para a playlist alvo, mesmo com atraso
  if(canAttemptSpaNavigation()){
    if(!navigated)beginSpaNavigation(cacheKey,cid,isLiked);
    for(var pass=0;pass<2;pass+=1){
      var found=await waitForTargetContent(cacheKey,isLiked,reqId,pfErr,pass===0);
      if(found==='pf'){
        if(await tryPathfinder())return;
        continue;
      }
      if(found==='rows'){
        var domTracks=[];
        try{domTracks=await extractTracksFromDom(cid,isLiked,reqId);}
        catch(domErr){if(domErr&&domErr.__cancelled)throw domErr;}
        if(domTracks.length>0){postTracks(domTracks);return;}
      }
      break;
    }
    if(!pfErr)pfReason=buildSpaTimeoutDiag();
  }

  try{
    postTracks(await fetchTracksViaRest(reqId,cid,isLiked,resume),resumeFrom);
  }catch(restErr){
    if(restErr&&(restErr.__cancelled||restErr.code==='AUTH_EXPIRED'))throw restErr;
    if(!pfErr&&canTryPathfinder(cacheKey)&&await tryPathfinder())return;
    var info=resolvePathfinderTrackOp(isLiked);
    throw attachPfDiag(restErr,pfReason,Boolean(info),trace.hsrc||(info&&info.src),pfErr);
  }
}

// Ponto de retomada pedido pelo app; valores inválidos leem a playlist desde o início
function parseResume(msg){
  var ro=Math.floor(Number(msg.resumeOffset));
  if(!isFinite(ro)||ro<=0||ro>1000000)return null;
  var rl=Math.floor(Number(msg.resumeLoaded));
  return {offset:ro,loaded:isFinite(rl)&&rl>0?Math.min(rl,MAX_TRACKS):0};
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
  var endRequest=function(){delete reqDeadlines[reqId];};
  if(msg.type==='list_playlists'){
    if(!reqId||isCancelled(reqId))return;
    reqDeadlines[reqId]=Date.now()+REQ_BUDGET_MS;
    listPlaylists(reqId).catch(onErr('Falha ao carregar playlists do Spotify.')).then(endRequest);
  }else if(msg.type==='fetch_playlist_tracks'){
    if(!reqId||isCancelled(reqId))return;
    reqDeadlines[reqId]=Date.now()+REQ_BUDGET_MS;
    fetchTracks(reqId,msg.playlistId,parseResume(msg)).catch(onErr('Falha ao ler faixas da playlist no Spotify.')).then(endRequest);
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
    var unverified=false;
    Promise.resolve().then(async function(){
      var ld=readDomSession();
      if(ld){
        if(ld.isAnonymous){knownAnonymous=true;stopPoll();emitAuthReq();return;}
        if(ld.token&&isFreshExp(ld.expiresAt)&&setToken(ld.token,ld.expiresAt)){knownAuthDom=true;emitReady();return;}
      }
      if(capturedBearer&&capturedBearer!==lastRejectedBearer){
        var candidate=capturedBearer;
        var verdict=spaAuthConfirmed?'valid':await verifyBearer(candidate);
        if(verdict==='valid'&&setToken(candidate,0)){emitReady();return;}
        if(verdict==='invalid')lastRejectedBearer=candidate;
        else unverified=true;
      }
      // Token sem veredito (429/rede) não é sessão ausente: segue aguardando em vez de pedir novo login
      if(attempts>=(unverified?MAX_UNVERIFIED_POLLS:MAX_POLLS)){stopPoll();emitAuthReq();}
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
