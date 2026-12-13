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
    'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
};

/**
 * Script ES2019 auto-contido injetado na WebView interativa do Spotify.
 * Mantém tokens exclusivamente em memória local da página (nunca persiste nem vaza ao host).
 */
export const SPOTIFY_IMPORT_SCRIPT_CODE = `(function(){
'use strict';
if(window.__SONARY_SPOTIFY_IMPORTER_INSTALLED__)return;
window.__SONARY_SPOTIFY_IMPORTER_INSTALLED__=true;

var SOURCE_ID='spotify';
var LIKED_ID='__liked_songs__';
var API='https://api.spotify.com';
var OPEN='https://open.spotify.com';
var MAX_PLAYLISTS=500,MAX_TRACKS=5000,PL_LIMIT=50,LIKED_LIMIT=50,TR_LIMIT=100;
var MAX_429_RETRIES=2,MAX_RETRY_MS=10000,DEFAULT_RETRY_MS=1500,EXP_BUF_MS=15000;
var MAX_POLLS=8,POLL_MS=500;

var nativeFetch=typeof window.fetch==='function'?window.fetch.bind(window):null;
var accessToken=null,accessTokenExp=0,capturedBearer=null,lastRejectedBearer=null,capturedClient=null;
var readyEmitted=false,authReqEmitted=false,pollTimer=null;
var cancelledIds=new Set(),cancelWakeups=Object.create(null);

function post(msg){
  try{
    if(window.ReactNativeWebView&&typeof window.ReactNativeWebView.postMessage==='function'){
      window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    }
  }catch(_){}
}
function stopPoll(){if(pollTimer!==null){clearInterval(pollTimer);pollTimer=null;}}
function emitReady(){
  if(readyEmitted)return;
  readyEmitted=true;authReqEmitted=false;stopPoll();
  post({type:'import_ready',sourceId:SOURCE_ID});
}
function emitAuthReq(){
  if(authReqEmitted||readyEmitted)return;
  authReqEmitted=true;
  post({type:'import_auth_required',sourceId:SOURCE_ID});
}
function isCancelled(id){return Boolean(id&&cancelledIds.has(id));}
function makeCancelErr(){var e=new Error('Cancelled');e.__cancelled=true;return e;}
function makeErr(code,msg){var e=new Error(msg);e.code=code;return e;}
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
  if(!Array.isArray(images))return null;
  for(var i=0;i<images.length;i+=1){
    var u=images[i]&&typeof images[i].url==='string'?images[i].url.trim():'';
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

function isSpotifyApiHostUrl(u){
  return u.indexOf(API+'/')===0||u.indexOf('https://api-partner.spotify.com/')===0;
}

function captureHeaders(urlStr,headers){
  if(!urlStr||!headers||!isSpotifyApiHostUrl(urlStr))return;
  var auth=readHeader(headers,'authorization');
  if(auth&&/^Bearer\\s+/i.test(auth)){
    var t=auth.replace(/^Bearer\\s+/i,'').trim();
    if(t)capturedBearer=t;
  }
  var ct=readHeader(headers,'client-token');
  if(ct&&ct.trim())capturedClient=ct.trim();
}

function installInterceptors(){
  if(nativeFetch&&!window.__SONARY_SPOTIFY_FETCH_HOOKED__){
    window.__SONARY_SPOTIFY_FETCH_HOOKED__=true;
    window.fetch=function(input,init){
      var u='';
      try{
        u=typeof input==='string'?input:input&&typeof input.url==='string'?input.url:String(input||'');
        if(init&&init.headers)captureHeaders(u,init.headers);
        else if(input&&typeof input==='object'&&input.headers)captureHeaders(u,input.headers);
      }catch(_){}
      var p=nativeFetch(input,init);
      if(u&&(u.indexOf('/get_access_token')!==-1||u.indexOf('/api/token')!==-1)){
        p.then(function(res){
          if(!res||!res.ok||typeof res.clone!=='function')return;
          return res.clone().json().then(function(d){
            if(!d||typeof d!=='object')return;
            if(d.isAnonymous===true)emitAuthReq();
            else if(d.isAnonymous===false&&setToken(d.accessToken,Number(d.accessTokenExpirationTimestampMs)||0))emitReady();
          }).catch(function(){});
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
      if(typeof oOpen==='function'&&typeof oSet==='function'){
        window.XMLHttpRequest.prototype.open=function(m,url){
          this.__sonaryUrl=typeof url==='string'?url:String(url||'');
          return oOpen.apply(this,arguments);
        };
        window.XMLHttpRequest.prototype.setRequestHeader=function(n,v){
          try{
            var u=this.__sonaryUrl||'';
            if(isSpotifyApiHostUrl(u)){
              var l=String(n||'').toLowerCase();
              if(l==='authorization'&&/^Bearer\\s+/i.test(String(v||''))){
                var tok=String(v).replace(/^Bearer\\s+/i,'').trim();
                if(tok)capturedBearer=tok;
              }else if(l==='client-token'&&v)capturedClient=String(v).trim();
            }
          }catch(_){}
          return oSet.apply(this,arguments);
        };
      }
    }
  }catch(_){}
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

async function verifyBearer(tok){
  if(!nativeFetch||!tok)return false;
  try{
    var h={Authorization:'Bearer '+tok,Accept:'application/json'};
    if(capturedClient)h['client-token']=capturedClient;
    var res=await nativeFetch(API+'/v1/me',{method:'GET',headers:h});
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
  var rs=await fetchOpenSession();
  if(rs){
    if(rs.isAnonymous){accessToken=null;accessTokenExp=0;return null;}
    if(rs.token&&setToken(rs.token,rs.expiresAt))return accessToken;
  }
  if(capturedBearer&&capturedBearer!==accessToken&&capturedBearer!==lastRejectedBearer){
    if(await verifyBearer(capturedBearer)&&setToken(capturedBearer,0))return accessToken;
    lastRejectedBearer=capturedBearer;
  }
  return !force&&isTokenFresh()?accessToken:null;
}

function parseRetryAfter(headers){
  var raw=readHeader(headers,'retry-after');
  if(raw===null||raw===undefined||String(raw).trim()==='')return DEFAULT_RETRY_MS;
  var s=String(raw).trim(),n=Number(s);
  if(isFinite(n)&&n>=0)return Math.min(MAX_RETRY_MS,Math.max(0,Math.round(n*1000)));
  var dt=Date.parse(s);
  if(isFinite(dt))return Math.min(MAX_RETRY_MS,Math.max(0,Math.round(dt-Date.now())));
  return DEFAULT_RETRY_MS;
}

function isSafeApiUrl(u){return typeof u==='string'&&u.indexOf(API+'/')===0;}

async function apiGet(url,reqId){
  checkCancel(reqId);
  if(!nativeFetch)throw makeErr('EXTRACTION_FAILED','Ambiente WebView sem suporte a fetch.');
  if(!isSafeApiUrl(url))throw makeErr('EXTRACTION_FAILED','URL da API do Spotify fora do escopo permitido.');
  var tok=await ensureToken(false);
  checkCancel(reqId);
  if(!tok)throw makeErr('AUTH_EXPIRED','Sua sessão do Spotify expirou. Faça login novamente.');

  var authRetried=false,rlRetries=0;
  while(true){
    checkCancel(reqId);
    var h={Authorization:'Bearer '+tok,Accept:'application/json'};
    if(capturedClient)h['client-token']=capturedClient;
    var res;
    try{res=await nativeFetch(url,{method:'GET',headers:h});}
    catch(_){checkCancel(reqId);throw makeErr('EXTRACTION_FAILED','Falha de rede ao consultar o Spotify.');}
    checkCancel(reqId);

    if(res.status===401){
      if(!authRetried){
        authRetried=true;
        var prev=tok;tok=await ensureToken(true);checkCancel(reqId);
        if(tok&&tok!==prev)continue;
      }
      accessToken=null;accessTokenExp=0;
      throw makeErr('AUTH_EXPIRED','Sua sessão do Spotify expirou. Faça login novamente.');
    }
    if(res.status===429){
      if(rlRetries<MAX_429_RETRIES){
        rlRetries+=1;
        await sleepCancel(parseRetryAfter(res.headers),reqId);
        continue;
      }
      throw makeErr('RATE_LIMITED','O Spotify limitou temporariamente as requisições. Tente novamente em instantes.');
    }
    var data=null;
    try{data=await res.json();}catch(_){data=null;}
    return {ok:Boolean(res.ok),status:Number(res.status||0),data:data};
  }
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

async function listPlaylists(reqId){
  checkCancel(reqId);
  var out=[],seenIds=new Set();
  var liked=await apiGet(API+'/v1/me/tracks?limit=1&offset=0',reqId);
  if(liked.ok&&liked.data&&typeof liked.data.total==='number'&&liked.data.total>0){
    out.push({id:LIKED_ID,name:'Músicas Curtidas',description:null,trackCount:Math.floor(liked.data.total),coverUrl:null,isLikedSongs:true});
    seenIds.add(LIKED_ID);
  }
  var offset=0,next=API+'/v1/me/playlists?limit='+PL_LIMIT+'&offset=0',seenUrls=new Set(),pages=0;
  while(next&&out.length<MAX_PLAYLISTS&&pages<25){
    checkCancel(reqId);
    if(seenUrls.has(next))break;
    seenUrls.add(next);pages+=1;
    var res=await apiGet(next,reqId);
    if(!res.ok||!res.data||typeof res.data!=='object'){
      if(pages===1)throw makeErr('EXTRACTION_FAILED','Não foi possível listar suas playlists no Spotify (HTTP '+res.status+').');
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
  checkCancel(reqId);
  post({type:'import_playlists_result',requestId:reqId,playlists:out});
}

async function fetchFirstPlaylistPage(plId,reqId){
  var enc=encodeURIComponent(plId);
  var r1=await apiGet(API+'/v1/playlists/'+enc+'/tracks?limit='+TR_LIMIT+'&offset=0&additional_types=track',reqId);
  if(r1.ok&&r1.data&&typeof r1.data==='object')return {page:r1.data,base:'/v1/playlists/'+enc+'/tracks'};
  if(r1.status===403||r1.status===404){
    var r2=await apiGet(API+'/v1/playlists/'+enc+'/items?limit='+TR_LIMIT+'&offset=0&additional_types=track',reqId);
    if(r2.ok&&r2.data&&typeof r2.data==='object')return {page:r2.data,base:'/v1/playlists/'+enc+'/items'};
    if(r2.status===403||r2.status===404){
      var r3=await apiGet(API+'/v1/playlists/'+enc+'?additional_types=track',reqId);
      var emb=r3.ok&&r3.data&&(r3.data.tracks||r3.data.items);
      if(emb&&typeof emb==='object'&&Array.isArray(emb.items))return {page:emb,base:'/v1/playlists/'+enc+'/tracks'};
    }
  }
  throw makeErr('EXTRACTION_FAILED','Não foi possível ler as faixas da playlist no Spotify (HTTP '+r1.status+').');
}

async function fetchTracks(reqId,plId){
  checkCancel(reqId);
  var cid=typeof plId==='string'?plId.trim():'';
  if(!cid)throw makeErr('EXTRACTION_FAILED','Identificador de playlist inválido.');
  var isLiked=cid===LIKED_ID||cid==='liked_songs';
  var limit=isLiked?LIKED_LIMIT:TR_LIMIT;
  var tracks=[],total=undefined,offset=0,next=null,base=isLiked?'/v1/me/tracks':'',seenUrls=new Set(),pages=0;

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
    var first=await fetchFirstPlaylistPage(cid,reqId);
    base=first.base;
    var st0=ingest(first.page);
    progress();
    next=nextOf(st0.next,st0.count);
  }

  while(next&&tracks.length<MAX_TRACKS&&pages<120){
    checkCancel(reqId);
    if(seenUrls.has(next))break;
    seenUrls.add(next);pages+=1;
    var res=await apiGet(next,reqId);
    if(!res.ok||!res.data||typeof res.data!=='object'){
      if(pages===1)throw makeErr('EXTRACTION_FAILED','Não foi possível ler as faixas no Spotify (HTTP '+res.status+').');
      break;
    }
    var st=ingest(res.data);
    progress();
    next=nextOf(st.next,st.count);
  }
  checkCancel(reqId);
  post({type:'import_tracks_result',requestId:reqId,playlistId:cid,tracks:tracks});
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

async function boot(){
  var host=window.location&&window.location.hostname?String(window.location.hostname).toLowerCase():'';
  if(host!=='open.spotify.com'){emitAuthReq();return;}
  installInterceptors();

  var ds=readDomSession();
  if(ds){
    if(ds.isAnonymous){emitAuthReq();return;}
    if(ds.token&&isFreshExp(ds.expiresAt)&&setToken(ds.token,ds.expiresAt)){emitReady();return;}
  }
  var rs=await fetchOpenSession();
  if(rs){
    if(rs.isAnonymous){emitAuthReq();return;}
    if(rs.token&&setToken(rs.token,rs.expiresAt)){emitReady();return;}
  }

  var attempts=0,checking=false;
  pollTimer=setInterval(function(){
    if(readyEmitted){stopPoll();return;}
    if(checking)return;
    attempts+=1;checking=true;
    Promise.resolve().then(async function(){
      var ld=readDomSession();
      if(ld){
        if(ld.isAnonymous){stopPoll();emitAuthReq();return;}
        if(ld.token&&isFreshExp(ld.expiresAt)&&setToken(ld.token,ld.expiresAt)){emitReady();return;}
      }
      if(capturedBearer&&capturedBearer!==lastRejectedBearer){
        if(await verifyBearer(capturedBearer)&&setToken(capturedBearer,0)){emitReady();return;}
        lastRejectedBearer=capturedBearer;
      }
      if(attempts>=MAX_POLLS){stopPoll();emitAuthReq();}
    }).then(function(){checking=false;},function(){checking=false;if(attempts>=MAX_POLLS){stopPoll();emitAuthReq();}});
  },POLL_MS);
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
