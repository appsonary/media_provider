(function(){
"use strict";
var __modules={"src/contract/mediaProvider.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.MediaProviderUnavailableError=exports.InvalidMediaResponseError=exports.InvalidApiResponseError=exports.AllInstancesFailedError=void 0;class MediaProviderUnavailableError extends Error{static[Symbol.hasInstance](instance){if(!instance||typeof instance!=='object')return false;const candidate=instance;return Object.prototype.isPrototypeOf.call(MediaProviderUnavailableError.prototype,instance)||candidate.name==='MediaProviderUnavailableError'||candidate.name==='AllInstancesFailedError';}constructor(instanceErrors){const errorDetails=Object.entries(instanceErrors).map(([instance,err])=>`  • [${instance}]: ${err}`).join('\n');super(`Todas as fontes configuradas falharam na requisição.\n`+`Falhas registradas por origem:\n${errorDetails}`);this.name='MediaProviderUnavailableError';this.instanceErrors=instanceErrors;Object.setPrototypeOf(this,MediaProviderUnavailableError.prototype);}}exports.AllInstancesFailedError=exports.MediaProviderUnavailableError=MediaProviderUnavailableError;class InvalidMediaResponseError extends Error{static[Symbol.hasInstance](instance){if(!instance||typeof instance!=='object')return false;const candidate=instance;return Object.prototype.isPrototypeOf.call(InvalidMediaResponseError.prototype,instance)||candidate.name==='InvalidMediaResponseError'||candidate.name==='InvalidApiResponseError';}constructor(message){super(`Schema da resposta do provedor inválido: ${message}`);this.name='InvalidMediaResponseError';Object.setPrototypeOf(this,InvalidMediaResponseError.prototype);}}exports.InvalidApiResponseError=exports.InvalidMediaResponseError=InvalidMediaResponseError;
},
"src/contract/trackMetadata.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.TITLE_DASH_SEPARATOR_REGEX=exports.OFFICIAL_TITLE_TAG_REGEX=exports.COLLAB_TAIL_REGEX=void 0;exports.extractTrackMetadata=extractTrackMetadata;exports.formatDurationSeconds=formatDurationSeconds;exports.getTrackArtistCandidates=getTrackArtistCandidates;exports.inferDominantArtistFromTracks=inferDominantArtistFromTracks;exports.isGenericArtistName=isGenericArtistName;exports.isValidMusicTrack=isValidMusicTrack;exports.parseDurationToSeconds=parseDurationToSeconds;exports.splitArtistCollaborators=splitArtistCollaborators;var _providerMetadata=require("src/parsers/providerMetadata.ts");const DOMINANT_ARTIST_SAMPLE_SIZE=12;const DOMINANT_ARTIST_MIN_COUNT=3;const DOMINANT_ARTIST_MIN_RATIO=0.35;const GENERIC_ARTIST_NAME_REGEX=/^(?:artista(?:\s+desconhecido)?|unknown(?:\s+artist)?|various artists|v[aá]rios artistas)$/i;const TITLE_DASH_SEPARATOR_REGEX=exports.TITLE_DASH_SEPARATOR_REGEX=/\s+[-–—]\s+/;const NON_MUSIC_HASHTAG_REGEX=/(?:^|\s)#(?:shorts?|fy|fyp|viral|preppy|nflop\w*|vertiy|edit|tiktok|roblox|meme|status|trend|humor|gameplay|freefire|clips?)\b/i;const NON_MUSIC_TITLE_PHRASE_REGEX=/^(?:coloque nos coment[aá]rios|duvido todos comentarem|vou ficar off|pov\s*:|quando voc[eê]\s)/i;const VERSION_SUFFIX_ONLY_REGEX=/^(?:original mix|radio edit|extended mix|club mix|remix|ao vivo|live(?:\s+.*)?|acoustic|ac[uú]stico|instrumental|remaster(?:ed)?(?:\s+.*)?|version|demo|bonus track|(?:parts?|pts?\.?)\s+[ivxlcdm\d]+(?:\s*[-–—]\s*[ivxlcdm\d]+)?|intro|outro|interlude|reprise|prelude|epilogue|skit)$/i;function isVersionSuffixOnly(value){return VERSION_SUFFIX_ONLY_REGEX.test(value)||(0,_providerMetadata.isProviderVersionSuffix)(value);}const ARTIST_COLLAB_SPLIT_REGEX=/(?:\s*,\s*|\s*&\s*|\s+(?:e|and|feat\.?|ft\.?|part\.?|with)\s+)/i;const GENERIC_CHANNEL_SUFFIX_REGEX=/\s*(?:official(?:\s+(?:channel|music|artist|audio|video))?|oficial|music)$/i;const COLLAB_TAIL_REGEX=exports.COLLAB_TAIL_REGEX=/\s*(?:\((?:feat\.?|ft\.?|part\.?|with)\s+.*?\)|\[(?:feat\.?|ft\.?|part\.?|with)\s+.*?\]|\s+(?:feat\.?|ft\.?|part\.?|with)\s+.*)$/i;const OFFICIAL_TITLE_TAG_REGEX=exports.OFFICIAL_TITLE_TAG_REGEX=/\s*(?:\((?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|visualizer|audio|hd|4k|hq|clipe\s*oficial|vídeo\s*oficial|áudio\s*oficial)\)|\[(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|visualizer|audio|hd|4k|hq|clipe\s*oficial|vídeo\s*oficial|áudio\s*oficial)\])/gi;function isGenericArtistName(name){if(!name||typeof name!=='string')return true;const trimmed=name.trim();if(!trimmed)return true;if(GENERIC_ARTIST_NAME_REGEX.test(trimmed))return true;const normalized=(0,_providerMetadata.normalizeProviderArtistLabel)(trimmed);return!normalized||GENERIC_ARTIST_NAME_REGEX.test(normalized);}function splitArtistCollaborators(artistName){const trimmed=(artistName||'').trim();if(!trimmed)return[];const rawParts=trimmed.split(ARTIST_COLLAB_SPLIT_REGEX);const seen=new Set();const result=[];for(const raw of rawParts){const cleaned=(0,_providerMetadata.normalizeProviderArtistLabel)(raw);if(!cleaned||isGenericArtistName(cleaned))continue;const key=cleaned.toLowerCase();if(seen.has(key))continue;seen.add(key);result.push(cleaned);}return result;}function normalizeArtistIdentity(value){const withoutCollab=(value||'').replace(COLLAB_TAIL_REGEX,'').trim();const providerCleaned=(0,_providerMetadata.normalizeProviderArtistLabel)(withoutCollab)||withoutCollab;const stripped=providerCleaned.replace(GENERIC_CHANNEL_SUFFIX_REGEX,'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[.,'"`’\-–—_/\\()[\]&+!?]/g,' ').trim().replace(/\s+/g,' ').toLowerCase();return{spaced:stripped,compact:stripped.replace(/\s+/g,'')};}function matchesChannelArtist(candidate,channelArtist){if(!candidate||!channelArtist||isGenericArtistName(channelArtist)){return false;}const candLead=candidate.split(/,|&/)[0].trim();const c=normalizeArtistIdentity(candLead);const ch=normalizeArtistIdentity(channelArtist);if(!c.spaced||!ch.spaced)return false;if(c.spaced===ch.spaced)return true;if(c.compact.length>=5&&c.compact===ch.compact)return true;return false;}function parseDurationToSeconds(duration){if(typeof duration==='number'){return Math.max(0,Math.floor(duration));}if(typeof duration==='string'){const parts=duration.split(':').map(p=>parseInt(p,10));if(parts.some(n=>isNaN(n))){return 0;}if(parts.length===3){return parts[0]*3600+parts[1]*60+parts[2];}if(parts.length===2){return parts[0]*60+parts[1];}if(parts.length===1){return parts[0];}}return 0;}function formatDurationSeconds(totalSeconds){const safe=Math.max(0,Math.floor(totalSeconds||0));const hours=Math.floor(safe/3600);const minutes=Math.floor(safe%3600/60);const seconds=safe%60;const pad=val=>val<10?`0${val}`:`${val}`;if(hours>0){return`${hours}:${pad(minutes)}:${pad(seconds)}`;}return`${minutes}:${pad(seconds)}`;}function normalizeArtistKey(name){return name.trim().replace(/\s+/g,' ').toLowerCase();}function cleanWorkingTitle(rawTitle){return(rawTitle||'').replace(/\s*\|\s*.*$/,'').replace(OFFICIAL_TITLE_TAG_REGEX,'').trim();}function extractTrackMetadata(rawTitle,rawArtist){const cleanedArtist=isGenericArtistName(rawArtist)?'':(0,_providerMetadata.normalizeProviderArtistLabel)(rawArtist);const workingTitle=cleanWorkingTitle(rawTitle);const dashParts=workingTitle.split(TITLE_DASH_SEPARATOR_REGEX);if(dashParts.length>=2){const leftSide=dashParts[0].trim();const rightSide=dashParts.slice(1).join(' - ').trim();if(leftSide&&rightSide){const rightSideNoCollab=rightSide.replace(COLLAB_TAIL_REGEX,'').trim();if(isVersionSuffixOnly(rightSide)||rightSideNoCollab&&isVersionSuffixOnly(rightSideNoCollab)){return{primaryArtist:cleanedArtist||'Artista',cleanTitle:leftSide};}if(cleanedArtist&&!matchesChannelArtist(leftSide,cleanedArtist)){const lastPart=dashParts[dashParts.length-1].trim();const inverted=matchesChannelArtist(rightSide,cleanedArtist)?{artistSide:rightSide,titleSide:leftSide}:dashParts.length>2&&lastPart&&matchesChannelArtist(lastPart,cleanedArtist)?{artistSide:lastPart,titleSide:dashParts.slice(0,-1).join(' - ').trim()}:null;if(inverted){const invertedArtist=inverted.artistSide.replace(COLLAB_TAIL_REGEX,'').trim()||cleanedArtist;const invertedCleanTitle=inverted.titleSide.replace(/\s*\((?:feat\.?|ft\.?|part\.?)\s+.*?\)/gi,'').trim()||inverted.titleSide;return{primaryArtist:invertedArtist,cleanTitle:invertedCleanTitle};}}const primaryArtist=leftSide.replace(/\s+(?:feat\.?|ft\.?|part\.?)\s+.*$/i,'').trim();const cleanSongTitle=rightSide.replace(/\s*\((?:feat\.?|ft\.?|part\.?)\s+.*?\)/gi,'').trim();const isDifferentChannel=cleanedArtist&&cleanedArtist.toLowerCase()!==primaryArtist.toLowerCase()&&!/^artista(?:\s+desconhecido)?$/i.test(cleanedArtist);return{primaryArtist:primaryArtist||cleanedArtist||'Artista',secondaryArtist:isDifferentChannel?cleanedArtist:undefined,cleanTitle:cleanSongTitle||rightSide};}}const fallbackArtist=cleanedArtist.split(/,|feat\.|ft\.|&/i)[0].trim()||'Artista';return{primaryArtist:fallbackArtist,cleanTitle:workingTitle||rawTitle||'Música'};}function getTrackArtistCandidates(rawTitle,rawArtist){const seen=new Set();const list=[];const pushCandidate=raw=>{if(!raw||isGenericArtistName(raw))return;const cleaned=(0,_providerMetadata.normalizeProviderArtistLabel)(raw);if(!cleaned||isGenericArtistName(cleaned))return;const key=cleaned.toLowerCase();if(seen.has(key))return;seen.add(key);list.push(cleaned);};const meta=extractTrackMetadata(rawTitle,rawArtist);const cleanedArtist=isGenericArtistName(rawArtist)?'':(0,_providerMetadata.normalizeProviderArtistLabel)(rawArtist);pushCandidate(meta.primaryArtist);const workingTitle=cleanWorkingTitle(rawTitle);const dashParts=workingTitle.split(TITLE_DASH_SEPARATOR_REGEX);if(dashParts.length>=2){const leftSide=dashParts[0].trim();const rightRaw=dashParts.length>2?dashParts[dashParts.length-1].trim():dashParts.slice(1).join(' - ').trim();const rightClean=rightRaw.replace(COLLAB_TAIL_REGEX,'').trim();const leftMatchesChannel=Boolean(cleanedArtist&&matchesChannelArtist(leftSide,cleanedArtist));if(!leftMatchesChannel&&rightClean&&!isVersionSuffixOnly(rightRaw)&&!isVersionSuffixOnly(rightClean)){pushCandidate(rightClean);}}pushCandidate(cleanedArtist);return list;}function isValidMusicTrack(track,options){if(!track||!track.id)return false;if(!(options!==null&&options!==void 0&&options.allowShort)&&track.duration>0&&track.duration<45)return false;if(track.duration>7200)return false;const title=(track.title||'').trim();const artist=(track.artist||'').trim();if(!title)return false;if(NON_MUSIC_HASHTAG_REGEX.test(title)||NON_MUSIC_HASHTAG_REGEX.test(artist)){return false;}if(NON_MUSIC_TITLE_PHRASE_REGEX.test(title)){return false;}return true;}function inferDominantArtistFromTracks(tracks){if(!Array.isArray(tracks)||tracks.length===0)return null;const sample=tracks.slice(0,DOMINANT_ARTIST_SAMPLE_SIZE);const extracted=sample.map(track=>{const meta=extractTrackMetadata(track.title,track.artist);const dashParts=(track.title||'').split(TITLE_DASH_SEPARATOR_REGEX);const isLeftSideCleanTitle=dashParts.length>=2&&normalizeArtistKey(dashParts[0])===normalizeArtistKey(meta.cleanTitle||'');return{isLeftSideCleanTitle,meta};});const counts=new Map();for(const{meta}of extracted){const rawName=(meta.primaryArtist||'').trim().replace(/\s+/g,' ');const key=normalizeArtistKey(rawName);if(!key||GENERIC_ARTIST_NAME_REGEX.test(rawName))continue;const entry=counts.get(key);if(entry){entry.count+=1;}else{counts.set(key,{name:rawName,count:1});}}for(const{isLeftSideCleanTitle,meta}of extracted){if(!isLeftSideCleanTitle)continue;const primaryKey=normalizeArtistKey(meta.primaryArtist||'');const titleName=(meta.cleanTitle||'').trim().replace(/\s+/g,' ');const titleKey=normalizeArtistKey(titleName);if(!titleKey||titleKey===primaryKey||GENERIC_ARTIST_NAME_REGEX.test(titleName)){continue;}const primaryEntry=primaryKey?counts.get(primaryKey):undefined;const titleEntry=counts.get(titleKey);if(titleEntry&&(!primaryEntry||primaryEntry.count<=1||primaryEntry.count<titleEntry.count)){titleEntry.count+=1;if(primaryEntry){primaryEntry.count-=1;}}}let best=null;for(const entry of counts.values()){if(!best||entry.count>best.count){best=entry;}}if(!best)return null;const total=sample.length;const ratio=best.count/total;if(best.count<DOMINANT_ARTIST_MIN_COUNT||ratio<DOMINANT_ARTIST_MIN_RATIO){return null;}return{name:best.name,count:best.count,total,ratio};}
},
"src/extensionEntry.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.default=void 0;var _index=require("src/index.ts");const provider=(0,_index.createDefaultMediaProvider)();if(typeof globalThis.__SONARY_REGISTER_PROVIDER__==='function'){globalThis.__SONARY_REGISTER_PROVIDER__(provider);}var _default=exports.default=provider;
},
"src/index.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});Object.defineProperty(exports,"API_INSTANCES",{enumerable:true,get:function(){return _fallbackInstances.API_INSTANCES;}});Object.defineProperty(exports,"INNERTUBE_USER_AGENT",{enumerable:true,get:function(){return _innerTubeClient.INNERTUBE_USER_AGENT;}});Object.defineProperty(exports,"PIPED_INSTANCES",{enumerable:true,get:function(){return _fallbackInstances.PIPED_INSTANCES;}});exports.createDefaultMediaProvider=createDefaultMediaProvider;Object.defineProperty(exports,"extractDirectMediaId",{enumerable:true,get:function(){return _directLink.extractDirectMediaId;}});Object.defineProperty(exports,"extractYouTubeUrlVideoId",{enumerable:true,get:function(){return _directLink.extractDirectMediaId;}});exports.hasLetterboxArtwork=hasLetterboxArtwork;exports.resolveFallbackArtworkUrl=resolveFallbackArtworkUrl;var _fallbackInstances=require("src/infra/fallbackInstances.ts");var _httpClient=require("src/infra/httpClient.ts");var _innerTubeClient=require("src/infra/innerTubeClient.ts");var _ttlCache=require("src/infra/ttlCache.ts");var _providerMetadata=require("src/parsers/providerMetadata.ts");var _artistAndAlbum=require("src/use-cases/artistAndAlbum.ts");var _directLink=require("src/use-cases/directLink.ts");var _extractAudioStream=require("src/use-cases/extractAudioStream.ts");var _externalImport=require("src/use-cases/externalImport.ts");var _radioAndRelated=require("src/use-cases/radioAndRelated.ts");var _searchCatalog=require("src/use-cases/searchCatalog.ts");const STREAM_CACHE_TTL_MS=60*60*1000;const VISITOR_CACHE_TTL_MS=6*60*60*1000;const YOUTUBE_VIDEO_ID_REGEX=/^[a-zA-Z0-9_-]{11}$/;function hasLetterboxArtwork(uri){return Boolean(uri&&/(?:hqdefault|sddefault)\.jpg/i.test(uri));}function resolveFallbackArtworkUrl(mediaId){if(!mediaId||mediaId.startsWith('local_')||!YOUTUBE_VIDEO_ID_REGEX.test(mediaId)){return null;}return`https://i.ytimg.com/vi/${mediaId}/hqdefault.jpg`;}function createDefaultMediaProvider(hooks){const http=(0,_httpClient.createHttpClient)();const visitorCache=(0,_ttlCache.createTtlCache)(VISITOR_CACHE_TTL_MS);const streamCache=(0,_ttlCache.createTtlCache)(STREAM_CACHE_TTL_MS);const artistProfileCache=(0,_ttlCache.createTtlCache)(STREAM_CACHE_TTL_MS);const artistTopTracksCache=(0,_ttlCache.createTtlCache)(STREAM_CACHE_TTL_MS);const albumDetailCache=(0,_ttlCache.createTtlCache)(STREAM_CACHE_TTL_MS);const innerTube=(0,_innerTubeClient.createInnerTubeClient)({http,visitorCache});const fallback=(0,_fallbackInstances.createFallbackInstancesClient)({http});const streamUseCase=(0,_extractAudioStream.createExtractAudioStreamUseCase)({strategies:[(0,_extractAudioStream.createInnerTubeAudioStrategy)(innerTube),(0,_extractAudioStream.createFallbackInstancesAudioStrategy)(fallback)],cache:streamCache,onInvalidate:()=>innerTube.clearVisitorCache()});const searchArtists=(0,_searchCatalog.createSearchArtistsUseCase)(innerTube);const resolveSearchTracks=query=>{var _hooks$getSearchTrack;return((hooks===null||hooks===void 0||(_hooks$getSearchTrack=hooks.getSearchTracks)===null||_hooks$getSearchTrack===void 0?void 0:_hooks$getSearchTrack.call(hooks))||searchCatalog.searchTracks)(query);};const resolveSearchArtists=(query,limit,timeoutMs)=>{var _hooks$getSearchArtis;const mocked=hooks===null||hooks===void 0||(_hooks$getSearchArtis=hooks.getSearchArtists)===null||_hooks$getSearchArtis===void 0?void 0:_hooks$getSearchArtis.call(hooks);return mocked?mocked(query,limit):searchArtists(query,limit,timeoutMs);};const resolveAudioStream=mediaId=>{var _hooks$getAudioStream;return((hooks===null||hooks===void 0||(_hooks$getAudioStream=hooks.getAudioStream)===null||_hooks$getAudioStream===void 0?void 0:_hooks$getAudioStream.call(hooks))||streamUseCase.execute)(mediaId);};const resolveRelatedTracks=(mediaId,trackTitle,trackArtist,timeoutMs)=>{var _hooks$getRelatedTrac;const mocked=hooks===null||hooks===void 0||(_hooks$getRelatedTrac=hooks.getRelatedTracks)===null||_hooks$getRelatedTrac===void 0?void 0:_hooks$getRelatedTrac.call(hooks);return mocked?mocked(mediaId,trackTitle,trackArtist):radioAndRelated.getRelatedTracks(mediaId,trackTitle,trackArtist,timeoutMs);};const radioAndRelated=(0,_radioAndRelated.createRadioAndRelatedUseCases)({innerTube,searchTracks:resolveSearchTracks,searchArtists:resolveSearchArtists,getCachedStream:id=>streamUseCase.getCached(id)});const resolveDirectLink=(0,_directLink.createResolveDirectLinkUseCase)({getAudioStream:resolveAudioStream,hasMockedAudioStream:()=>{var _hooks$getAudioStream2;return Boolean(hooks===null||hooks===void 0||(_hooks$getAudioStream2=hooks.getAudioStream)===null||_hooks$getAudioStream2===void 0?void 0:_hooks$getAudioStream2.call(hooks));},getCachedStream:id=>streamUseCase.getCached(id),cacheStream:(id,stream)=>streamCache.set(id,stream),postPlayer:innerTube.postPlayer,fetchOEmbed:innerTube.fetchOEmbed,postYtmNext:innerTube.postYtmNext,getRelatedTracks:resolveRelatedTracks,hasMockedRelatedTracks:()=>{var _hooks$getRelatedTrac2;return Boolean(hooks===null||hooks===void 0||(_hooks$getRelatedTrac2=hooks.getRelatedTracks)===null||_hooks$getRelatedTrac2===void 0?void 0:_hooks$getRelatedTrac2.call(hooks));},searchArtists:resolveSearchArtists,postYtmBrowse:innerTube.postYtmBrowse,postYtmSearch:innerTube.postYtmSearch});const searchCatalog=(0,_searchCatalog.createSearchCatalogUseCases)({innerTube,fallback,searchArtists,resolveDirectLink,hooks});const artistAndAlbum=(0,_artistAndAlbum.createArtistAndAlbumUseCases)({innerTube,searchArtists,searchTracks:searchCatalog.searchTracks,caches:{artistProfile:artistProfileCache,artistTopTracks:artistTopTracksCache,albumDetail:albumDetailCache},hooks});const externalImport=(0,_externalImport.createExternalImportUseCases)();return{id:'default-media-provider',extractDirectMediaId:_directLink.extractDirectMediaId,hasLetterboxArtwork,resolveFallbackArtworkUrl,normalizeArtistLabel:_providerMetadata.normalizeProviderArtistLabel,isProviderVersionSuffix:_providerMetadata.isProviderVersionSuffix,reconcileStreamMetadata:_providerMetadata.reconcileProviderStreamMetadata,searchTracksPage:searchCatalog.searchTracksPage,searchTracks:searchCatalog.searchTracks,searchArtists,getAudioStream:streamUseCase.execute,invalidateStreamCache:streamUseCase.invalidateCache,async warmUp(){await innerTube.getVisitorData().catch(()=>undefined);},getRelatedTracks:radioAndRelated.getRelatedTracks,getRelatedContent:radioAndRelated.getRelatedContent,getTrackRadio:radioAndRelated.getTrackRadio,getArtistRadio:radioAndRelated.getArtistRadio,getArtistTopTracks:artistAndAlbum.getArtistTopTracks,getAlbumDetail:artistAndAlbum.getAlbumDetail,getArtistProfile:artistAndAlbum.getArtistProfile,clearArtistAndAlbumCaches:()=>{artistAndAlbum.clearArtistAndAlbumCaches();radioAndRelated.clearRadioCaches();},getExternalImportSources:externalImport.getExternalImportSources,getExternalImportScript:externalImport.getExternalImportScript};}
},
"src/infra/fallbackInstances.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.PIPED_INSTANCES=exports.API_INSTANCES=void 0;exports.createFallbackInstancesClient=createFallbackInstancesClient;exports.decodeFallbackCursor=decodeFallbackCursor;exports.encodeFallbackCursor=encodeFallbackCursor;var _mediaProvider=require("src/contract/mediaProvider.ts");var _trackMetadata=require("src/contract/trackMetadata.ts");var _providerMetadata=require("src/parsers/providerMetadata.ts");var _httpClient=require("src/infra/httpClient.ts");var _innerTubeClient=require("src/infra/innerTubeClient.ts");var _searchParsers=require("src/parsers/searchParsers.ts");const API_INSTANCES=exports.API_INSTANCES=[{baseUrl:'https://invidious.projectsegfau.lt',engine:'invidious'},{baseUrl:'https://invidious.f5.si',engine:'invidious'},{baseUrl:'https://inv.nadeko.net',engine:'invidious'}];const PIPED_INSTANCES=exports.PIPED_INSTANCES=API_INSTANCES.map(i=>i.baseUrl);const FALLBACK_CURSOR_PREFIX='__fb__:';const MAX_SEARCH_PAGES_PER_BATCH=4;function encodeFallbackCursor(cursor){return`${FALLBACK_CURSOR_PREFIX}${JSON.stringify(cursor)}`;}function decodeFallbackCursor(token){if(!token||!token.startsWith(FALLBACK_CURSOR_PREFIX))return null;try{return JSON.parse(token.slice(FALLBACK_CURSOR_PREFIX.length));}catch{return null;}}function formatInstanceError(err,timeoutMs=_httpClient.DEFAULT_REQUEST_TIMEOUT_MS){if(err instanceof Error){return err.name==='AbortError'?`Timeout (> ${timeoutMs}ms)`:err.message;}return String(err);}function createFallbackInstancesClient({http,instances=API_INSTANCES,retryDelayMs=800}){return{async fetchSearchBatch(trimmedQuery,targetCount,seenIds,cursor,options){const encodedQuery=encodeURIComponent(trimmedQuery);const instanceErrors={};const candidates=cursor?[{engine:cursor.engine,baseUrl:cursor.baseUrl}]:instances;const maxPages=Math.max(1,(options===null||options===void 0?void 0:options.maxPages)??MAX_SEARCH_PAGES_PER_BATCH);const requestTimeoutMs=options===null||options===void 0?void 0:options.timeoutMs;for(const instance of candidates){try{const collected=[];let nextCursor=cursor;let hops=0;while(collected.length<targetCount&&hops<maxPages){let requestUrl;if(instance.engine==='piped'){requestUrl=nextCursor&&nextCursor.engine==='piped'?`${instance.baseUrl}/nextpage/search?nextpage=${encodeURIComponent(nextCursor.nextpage)}&q=${encodedQuery}&filter=music_songs`:`${instance.baseUrl}/search?q=${encodedQuery}&filter=music_songs`;}else{const pageNum=nextCursor&&nextCursor.engine==='invidious'?nextCursor.page:1;requestUrl=`${instance.baseUrl}/api/v1/search?q=${encodedQuery}&type=video&page=${pageNum}`;}const response=await http.fetch(requestUrl,undefined,requestTimeoutMs);if(response.status===429){throw new Error('HTTP 429: Rate limited');}if(response.status>=500&&response.status<=599){throw new Error(`HTTP ${response.status}: Server Error`);}if(!response.ok){throw new Error(`HTTP ${response.status}: ${response.statusText}`);}const rawData=await response.json();hops+=1;if(instance.engine==='piped'){const pipedBody=rawData;if(!Array.isArray(pipedBody===null||pipedBody===void 0?void 0:pipedBody.items)){throw new _mediaProvider.InvalidMediaResponseError('Piped items ausente ou não é array');}collected.push(...(0,_searchParsers.parsePipedItems)(pipedBody.items,seenIds));if(typeof pipedBody.nextpage==='string'&&pipedBody.nextpage){nextCursor={engine:'piped',baseUrl:instance.baseUrl,nextpage:pipedBody.nextpage};}else{nextCursor=null;break;}}else{if(!Array.isArray(rawData)){throw new _mediaProvider.InvalidMediaResponseError('Invidious response não é um array');}const pageTracks=(0,_searchParsers.parseInvidiousItems)(rawData,seenIds);collected.push(...pageTracks);if(rawData.length>0&&pageTracks.length>0){const currentPage=nextCursor&&nextCursor.engine==='invidious'?nextCursor.page:1;nextCursor={engine:'invidious',baseUrl:instance.baseUrl,page:currentPage+1};}else{nextCursor=null;break;}}}if(collected.length>0){return{tracks:collected,continuationToken:nextCursor?encodeFallbackCursor(nextCursor):null};}instanceErrors[instance.baseUrl]='Nenhum resultado retornado no parse';}catch(err){instanceErrors[instance.baseUrl]=formatInstanceError(err,requestTimeoutMs);}}throw new _mediaProvider.MediaProviderUnavailableError(instanceErrors);},async fetchAudioStream(cleanId){const instanceErrors={};for(const instance of instances){const requestUrl=instance.engine==='piped'?`${instance.baseUrl}/streams/${cleanId}`:`${instance.baseUrl}/api/v1/videos/${cleanId}`;for(let attempt=0;attempt<2;attempt++){try{if(attempt>0&&retryDelayMs>0){await new Promise(r=>setTimeout(r,retryDelayMs));}const response=await http.fetch(requestUrl);if(response.status===429){instanceErrors[instance.baseUrl]='HTTP 429: Rate limited';continue;}if(response.status>=500&&response.status<=599){instanceErrors[instance.baseUrl]=`HTTP ${response.status}: Server Error`;continue;}if(!response.ok){instanceErrors[instance.baseUrl]=`HTTP ${response.status}: ${response.statusText}`;continue;}const rawData=await response.json();let title='Faixa Desconhecida';let artist='Artista Desconhecido';let rawAuthor;let isOfficialArtTrack=false;let durationSeconds=0;const thumbnailUrl=`https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`;const streamCandidates=[];if(instance.engine==='piped'){const streamData=rawData;title=streamData.title||title;rawAuthor=streamData.uploader;isOfficialArtTrack=(0,_providerMetadata.isOfficialArtTrackDescription)(streamData.description);artist=(0,_providerMetadata.resolveStreamArtist)(streamData.uploader,title,streamData.description);durationSeconds=(0,_trackMetadata.parseDurationToSeconds)(streamData.duration);if(Array.isArray(streamData.audioStreams)){for(const s of streamData.audioStreams){if(s.url){const parsedLen=Number(s.contentLength);streamCandidates.push({url:s.url,mimeType:s.mimeType||'audio/mp4',format:s.format||'m4a',bitrate:s.bitrate||128000,contentLength:Number.isFinite(parsedLen)&&parsedLen>0?parsedLen:undefined});}}}}else{const invData=rawData;title=invData.title||title;rawAuthor=invData.author;isOfficialArtTrack=(0,_providerMetadata.isOfficialArtTrackDescription)(invData.description);artist=(0,_providerMetadata.resolveStreamArtist)(invData.author,title,invData.description);durationSeconds=invData.lengthSeconds||0;if(Array.isArray(invData.adaptiveFormats)){for(const f of invData.adaptiveFormats){var _f$type;if(f.url&&(_f$type=f.type)!==null&&_f$type!==void 0&&_f$type.includes('audio')){const bitrateNum=typeof f.bitrate==='string'?parseInt(f.bitrate,10):f.bitrate||128000;const parsedLen=Number(f.clen);streamCandidates.push({url:f.url,mimeType:f.type.split(';')[0]||'audio/mp4',format:f.container||'m4a',bitrate:bitrateNum,contentLength:Number.isFinite(parsedLen)&&parsedLen>0?parsedLen:undefined});}}}}if(streamCandidates.length===0){instanceErrors[instance.baseUrl]='Nenhum fluxo de áudio extraível';continue;}const scored=[...streamCandidates].sort((a,b)=>{const isAM4A=a.mimeType.includes('mp4')||a.format.toLowerCase()==='m4a';const isBM4A=b.mimeType.includes('mp4')||b.format.toLowerCase()==='m4a';const distA=Math.abs(a.bitrate-131072);const distB=Math.abs(b.bitrate-131072);if(isAM4A===isBM4A)return distA-distB;return isAM4A?-1:1;});const selected=scored[0];return{videoId:cleanId,title,artist,rawAuthor,isOfficialArtTrack,duration:durationSeconds,thumbnailUrl,streamUrl:selected.url,mimeType:selected.mimeType,format:selected.format,bitrate:selected.bitrate,...(selected.contentLength!==undefined?{contentLength:selected.contentLength}:{}),userAgent:_innerTubeClient.INNERTUBE_USER_AGENT,headers:{..._innerTubeClient.INNERTUBE_STREAM_HEADERS}};}catch(err){instanceErrors[instance.baseUrl]=formatInstanceError(err);}}}throw new _mediaProvider.MediaProviderUnavailableError(instanceErrors);}};}
},
"src/infra/httpClient.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.DEFAULT_REQUEST_TIMEOUT_MS=void 0;exports.createHttpClient=createHttpClient;exports.setHttpNetworkSampleReporter=setHttpNetworkSampleReporter;const DEFAULT_REQUEST_TIMEOUT_MS=exports.DEFAULT_REQUEST_TIMEOUT_MS=10_000;let globalNetworkSampleReporter=null;function setHttpNetworkSampleReporter(reporter){globalNetworkSampleReporter=reporter;}function createHttpClient(defaultTimeoutMs=DEFAULT_REQUEST_TIMEOUT_MS){return{async fetch(url,init,timeoutMs=defaultTimeoutMs){var _unref,_ref;const controller=new AbortController();let timedOut=false;const timeoutId=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);(_unref=(_ref=timeoutId).unref)===null||_unref===void 0||_unref.call(_ref);const startedAt=Date.now();try{const headers={Accept:'application/json','User-Agent':'SonaryMobile/1.0',...((init===null||init===void 0?void 0:init.headers)||{})};const response=await fetch(url,{...init,credentials:(init===null||init===void 0?void 0:init.credentials)??'omit',signal:controller.signal,headers});globalNetworkSampleReporter===null||globalNetworkSampleReporter===void 0||globalNetworkSampleReporter({durationMs:Date.now()-startedAt,timedOut:false,networkError:false});return response;}catch(err){const isAbort=timedOut||err instanceof Error&&err.name==='AbortError';globalNetworkSampleReporter===null||globalNetworkSampleReporter===void 0||globalNetworkSampleReporter({durationMs:Date.now()-startedAt,timedOut:isAbort,networkError:!isAbort});throw err;}finally{clearTimeout(timeoutId);}}};}
},
"src/infra/innerTubeClient.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.YTM_WEB_REMIX_CONTEXT=exports.YTM_VIDEOS_SEARCH_PARAMS=exports.YTM_SONGS_SEARCH_PARAMS=exports.YTM_ARTIST_SEARCH_PARAMS=exports.INNERTUBE_USER_AGENT=exports.INNERTUBE_STREAM_HEADERS=void 0;exports.createInnerTubeClient=createInnerTubeClient;const INNERTUBE_USER_AGENT=exports.INNERTUBE_USER_AGENT='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.0 Safari/605.1.15';const INNERTUBE_STREAM_HEADERS=exports.INNERTUBE_STREAM_HEADERS={'User-Agent':INNERTUBE_USER_AGENT,Referer:'https://www.youtube.com/',Origin:'https://www.youtube.com'};const YTM_WEB_REMIX_CONTEXT=exports.YTM_WEB_REMIX_CONTEXT={client:{clientName:'WEB_REMIX',clientVersion:'1.20240101.01.00',hl:'pt',gl:'BR'}};const YTM_ARTIST_SEARCH_PARAMS=exports.YTM_ARTIST_SEARCH_PARAMS='EgWKAQIgAWoKEAkQChADEAUQBA%3D%3D';const YTM_SONGS_SEARCH_PARAMS=exports.YTM_SONGS_SEARCH_PARAMS='EgWKAQIIAWoKEAkQChADEAUQBA%3D%3D';const YTM_VIDEOS_SEARCH_PARAMS=exports.YTM_VIDEOS_SEARCH_PARAMS='EgWKAQIQAWoKEAkQChADEAUQBA%3D%3D';const VISITOR_CACHE_KEY='default';function createInnerTubeClient({http,visitorCache}){let inFlightVisitorPromise=null;async function getVisitorData(timeoutMs=7000){const cached=visitorCache.get(VISITOR_CACHE_KEY);if(cached)return cached;if(inFlightVisitorPromise){if(timeoutMs>=7000){return inFlightVisitorPromise;}return new Promise((resolve,reject)=>{var _unref,_ref;let settled=false;const timer=setTimeout(()=>{if(!settled){settled=true;const err=new Error(`InnerTube visitor_id timeout (${timeoutMs}ms)`);err.name='AbortError';reject(err);}},Math.max(1,timeoutMs));(_unref=(_ref=timer).unref)===null||_unref===void 0||_unref.call(_ref);inFlightVisitorPromise.then(val=>{if(!settled){settled=true;clearTimeout(timer);resolve(val);}},err=>{if(!settled){settled=true;clearTimeout(timer);reject(err);}});});}let requestPromise=null;requestPromise=(async _data$responseContext=>{const response=await http.fetch('https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':INNERTUBE_USER_AGENT,'X-Goog-Api-Format-Version':'2'},body:JSON.stringify({context:{client:{clientName:'VISIONOS',clientVersion:'1.04',deviceMake:'Apple',deviceModel:'RealityDevice17,1',osName:'visionOS',osVersion:'26.6.0.23O770',platform:'MOBILE',hl:'en',gl:'US'}}})},timeoutMs);if(!response.ok){throw new Error(`InnerTube visitor_id HTTP ${response.status}`);}const data=await response.json();const visitorData=data===null||data===void 0||(_data$responseContext=data.responseContext)===null||_data$responseContext===void 0?void 0:_data$responseContext.visitorData;if(!visitorData){throw new Error('InnerTube visitorData ausente na resposta');}if(inFlightVisitorPromise===requestPromise){visitorCache.set(VISITOR_CACHE_KEY,visitorData);}return visitorData;})();inFlightVisitorPromise=requestPromise;try{return await requestPromise;}finally{if(inFlightVisitorPromise===requestPromise){inFlightVisitorPromise=null;}}}return{getVisitorData,clearVisitorCache(){visitorCache.clear();inFlightVisitorPromise=null;},async postPlayer(videoId,timeoutMs){const deadline=typeof timeoutMs==='number'?Date.now()+timeoutMs:null;const visitorTimeout=deadline!==null?Math.max(500,Math.min(2000,Math.floor(timeoutMs*0.45))):7000;const visitorData=await getVisitorData(visitorTimeout);const playerTimeout=deadline!==null?deadline-Date.now():8000;if(playerTimeout<=100){const err=new Error('InnerTube player timeout');err.name='AbortError';throw err;}const response=await http.fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':INNERTUBE_USER_AGENT,'X-Goog-Api-Format-Version':'2'},body:JSON.stringify({context:{client:{clientName:'VISIONOS',clientVersion:'1.04',clientId:'101',clientScreen:'WATCH',deviceMake:'Apple',deviceModel:'RealityDevice17,1',osName:'visionOS',osVersion:'26.6.0.23O770',platform:'MOBILE',hl:'en',gl:'US',visitorData}},videoId,contentCheckOk:true,racyCheckOk:true})},playerTimeout);if(!response.ok){throw new Error(`InnerTube player HTTP ${response.status}`);}return response.json();},async postSearch(query,continuationToken){const visitorData=await getVisitorData().catch(()=>undefined);const bodyPayload={context:{client:{clientName:'VISIONOS',clientVersion:'1.04',hl:'pt',gl:'BR',...(visitorData?{visitorData}:{})}}};if(continuationToken){bodyPayload.continuation=continuationToken;}else{bodyPayload.query=query;}const response=await http.fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':INNERTUBE_USER_AGENT,'X-Goog-Api-Format-Version':'2'},body:JSON.stringify(bodyPayload)},8000);if(!response.ok){throw new Error(`InnerTube search HTTP ${response.status}`);}return response.json();},async postYtmSearch(query,params=YTM_ARTIST_SEARCH_PARAMS,timeoutMs=6000,continuationToken){const payload={context:YTM_WEB_REMIX_CONTEXT};if(continuationToken){payload.continuation=continuationToken;}else{payload.query=query;if(params){payload.params=params;}}const response=await http.fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':INNERTUBE_USER_AGENT},body:JSON.stringify(payload)},timeoutMs);if(response.status===429){throw new Error('YouTube Music search HTTP 429');}if(!response.ok)return null;return response.json();},async postYtmNext(videoId,continuationToken,timeoutMs=8000,options){const playlistId=(options===null||options===void 0?void 0:options.playlistId)??(videoId?`RDAMVM${videoId}`:undefined);const payload={context:YTM_WEB_REMIX_CONTEXT,...(videoId?{videoId}:{}),...(playlistId?{playlistId}:{}),...(options!==null&&options!==void 0&&options.params?{params:options.params}:{}),isAudioOnly:true,enablePersistentPlaylistPanel:true};if(continuationToken){payload.continuation=continuationToken;}const response=await http.fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':INNERTUBE_USER_AGENT},body:JSON.stringify(payload)},timeoutMs);if(!response.ok)return null;return response.json();},async postYtmBrowse(browseId,params,timeoutMs=7000){const payload={context:YTM_WEB_REMIX_CONTEXT,browseId};if(params){payload.params=params;}const response=await http.fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':INNERTUBE_USER_AGENT},body:JSON.stringify(payload)},timeoutMs);if(!response.ok)return null;return response.json();},async fetchOEmbed(videoId,timeoutMs=2500){if(!videoId)return null;try{const target=encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);const response=await http.fetch(`https://www.youtube.com/oembed?url=${target}&format=json`,{method:'GET',headers:{'User-Agent':INNERTUBE_USER_AGENT}},timeoutMs);if(!response.ok)return null;return await response.json();}catch{return null;}}};}
},
"src/infra/ttlCache.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.createTtlCache=createTtlCache;function createTtlCache(ttlMs,now=Date.now){const entries=new Map();return{get(key){const entry=entries.get(key);if(!entry)return undefined;if(now()-entry.timestamp>=ttlMs){entries.delete(key);return undefined;}return entry.value;},set(key,value){entries.set(key,{value,timestamp:now()});},delete(key){entries.delete(key);},clear(){entries.clear();}};}
},
"src/parsers/browseParsers.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.extractArtistRadioEndpoint=extractArtistRadioEndpoint;exports.extractBrowseSections=extractBrowseSections;exports.getBrowsePageType=getBrowsePageType;exports.joinRunsText=joinRunsText;exports.parseAlbumBrowsePayload=parseAlbumBrowsePayload;exports.parseArtistBrowsePayload=parseArtistBrowsePayload;exports.parseMusicListTrackItem=parseMusicListTrackItem;exports.pickBestThumbnail=pickBestThumbnail;var _trackMetadata=require("src/contract/trackMetadata.ts");var _searchParsers=require("src/parsers/searchParsers.ts");function pickBestThumbnail(thumbnails,maxWidth=1920){if(!Array.isArray(thumbnails)||thumbnails.length===0)return'';const valid=thumbnails.filter(t=>Boolean(t&&typeof t==='object'&&typeof t.url==='string'&&t.url));if(valid.length===0)return'';const withWidth=valid.filter(t=>typeof t.width==='number'&&t.width>0);if(withWidth.length===0){return valid[valid.length-1].url;}const underLimit=withWidth.filter(t=>t.width<=maxWidth);const pool=underLimit.length>0?underLimit:withWidth;pool.sort((a,b)=>a.width-b.width);return pool[pool.length-1].url;}function joinRunsText(runs){if(!Array.isArray(runs))return'';return runs.map(r=>typeof(r===null||r===void 0?void 0:r.text)==='string'?r.text:'').join('').trim();}function getBrowsePageType(endpoint){var _endpoint$browseEndpo;return endpoint===null||endpoint===void 0||(_endpoint$browseEndpo=endpoint.browseEndpoint)===null||_endpoint$browseEndpo===void 0||(_endpoint$browseEndpo=_endpoint$browseEndpo.browseEndpointContextSupportedConfigs)===null||_endpoint$browseEndpo===void 0||(_endpoint$browseEndpo=_endpoint$browseEndpo.browseEndpointContextMusicConfig)===null||_endpoint$browseEndpo===void 0?void 0:_endpoint$browseEndpo.pageType;}function parseMusicListTrackItem(renderer,fallbackArtist,options){var _renderer$playlistIte,_renderer$overlay,_renderer$flexColumns,_renderer$flexColumns2,_renderer$fixedColumn,_renderer$thumbnail;if(!renderer)return null;const videoId=(renderer===null||renderer===void 0||(_renderer$playlistIte=renderer.playlistItemData)===null||_renderer$playlistIte===void 0?void 0:_renderer$playlistIte.videoId)||(renderer===null||renderer===void 0||(_renderer$overlay=renderer.overlay)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.musicItemThumbnailOverlayRenderer)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.content)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.musicPlayButtonRenderer)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.playNavigationEndpoint)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.watchEndpoint)===null||_renderer$overlay===void 0?void 0:_renderer$overlay.videoId)||(renderer===null||renderer===void 0||(_renderer$flexColumns=renderer.flexColumns)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns[0])===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.musicResponsiveListItemFlexColumnRenderer)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.text)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.runs)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns[0])===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.navigationEndpoint)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.watchEndpoint)===null||_renderer$flexColumns===void 0?void 0:_renderer$flexColumns.videoId);if(!videoId||typeof videoId!=='string')return null;const title=renderer===null||renderer===void 0||(_renderer$flexColumns2=renderer.flexColumns)===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2[0])===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2.musicResponsiveListItemFlexColumnRenderer)===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2.text)===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2.runs)===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2[0])===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2.text)===null||_renderer$flexColumns2===void 0?void 0:_renderer$flexColumns2.trim();if(!title)return null;let artistText;const artistCredits=[];const seenCreditKeys=new Set();let albumText=options===null||options===void 0?void 0:options.fallbackAlbum;const flexCols=Array.isArray(renderer===null||renderer===void 0?void 0:renderer.flexColumns)?renderer.flexColumns:[];for(let i=1;i<flexCols.length;i++){var _flexCols$i;const runs=(_flexCols$i=flexCols[i])===null||_flexCols$i===void 0||(_flexCols$i=_flexCols$i.musicResponsiveListItemFlexColumnRenderer)===null||_flexCols$i===void 0||(_flexCols$i=_flexCols$i.text)===null||_flexCols$i===void 0?void 0:_flexCols$i.runs;if(!Array.isArray(runs))continue;for(const run of runs){var _run$navigationEndpoi;const text=typeof(run===null||run===void 0?void 0:run.text)==='string'?run.text.trim():'';if(!text||text==='•'||text==='·'||text==='&'||text===',')continue;const browseId=run===null||run===void 0||(_run$navigationEndpoi=run.navigationEndpoint)===null||_run$navigationEndpoi===void 0||(_run$navigationEndpoi=_run$navigationEndpoi.browseEndpoint)===null||_run$navigationEndpoi===void 0?void 0:_run$navigationEndpoi.browseId;const pageType=getBrowsePageType(run===null||run===void 0?void 0:run.navigationEndpoint);if(!albumText&&(pageType==='MUSIC_PAGE_TYPE_ALBUM'||typeof browseId==='string'&&browseId.startsWith('MPREb_'))){albumText=text;continue;}if(pageType==='MUSIC_PAGE_TYPE_ARTIST'||typeof browseId==='string'&&browseId.startsWith('UC')&&pageType!=='MUSIC_PAGE_TYPE_USER_CHANNEL'){if(!artistText){artistText=text;}const key=`${text.toLowerCase()}::${typeof browseId==='string'?browseId:''}`;if(!seenCreditKeys.has(key)){seenCreditKeys.add(key);artistCredits.push({name:text,...(typeof browseId==='string'&&browseId.startsWith('UC')?{id:browseId}:{})});}}}}if(!artistText){var _flexCols$;const secondRuns=(_flexCols$=flexCols[1])===null||_flexCols$===void 0||(_flexCols$=_flexCols$.musicResponsiveListItemFlexColumnRenderer)===null||_flexCols$===void 0||(_flexCols$=_flexCols$.text)===null||_flexCols$===void 0?void 0:_flexCols$.runs;if(Array.isArray(secondRuns)){artistText=secondRuns.map(r=>typeof(r===null||r===void 0?void 0:r.text)==='string'?r.text.trim():'').find(t=>t&&t!=='•'&&t!=='·'&&t!=='&'&&!/^\d+:\d{2}(?::\d{2})?$/.test(t)&&!/^tocou\s/i.test(t)&&!/\b(?:plays?|visualizaç|ouvintes)\b/i.test(t));}}let durationText=renderer===null||renderer===void 0||(_renderer$fixedColumn=renderer.fixedColumns)===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn[0])===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn.musicResponsiveListItemFixedColumnRenderer)===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn.text)===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn.runs)===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn[0])===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn.text)===null||_renderer$fixedColumn===void 0?void 0:_renderer$fixedColumn.trim();if(!durationText){for(const col of flexCols){var _col$musicResponsiveL;const runs=col===null||col===void 0||(_col$musicResponsiveL=col.musicResponsiveListItemFlexColumnRenderer)===null||_col$musicResponsiveL===void 0||(_col$musicResponsiveL=_col$musicResponsiveL.text)===null||_col$musicResponsiveL===void 0?void 0:_col$musicResponsiveL.runs;if(!Array.isArray(runs))continue;const match=runs.find(r=>typeof(r===null||r===void 0?void 0:r.text)==='string'&&/^\d+:\d{2}(?::\d{2})?$/.test(r.text.trim()));if(match){durationText=match.text.trim();break;}}}const formattedDuration=durationText||'';const duration=formattedDuration?(0,_trackMetadata.parseDurationToSeconds)(formattedDuration):0;const thumbs=renderer===null||renderer===void 0||(_renderer$thumbnail=renderer.thumbnail)===null||_renderer$thumbnail===void 0||(_renderer$thumbnail=_renderer$thumbnail.musicThumbnailRenderer)===null||_renderer$thumbnail===void 0||(_renderer$thumbnail=_renderer$thumbnail.thumbnail)===null||_renderer$thumbnail===void 0?void 0:_renderer$thumbnail.thumbnails;const parsedThumb=(0,_searchParsers.upgradeYtmTrackThumbUrl)(pickBestThumbnail(thumbs,544));const thumbnailUrl=parsedThumb||(options===null||options===void 0?void 0:options.fallbackThumbnail)||`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;const candidate={id:videoId,title,artist:artistText||fallbackArtist,...(artistCredits.length>0?{artists:artistCredits}:{}),...(albumText?{album:albumText}:{}),duration,formattedDuration,thumbnailUrl};return(0,_trackMetadata.isValidMusicTrack)(candidate,{allowShort:Boolean(options===null||options===void 0?void 0:options.allowShortTracks)})?candidate:null;}function extractBrowseSections(data){var _data$contents,_singleTabs$,_data$contents2,_twoCol$secondaryCont,_twoCol$tabs;const singleTabs=data===null||data===void 0||(_data$contents=data.contents)===null||_data$contents===void 0||(_data$contents=_data$contents.singleColumnBrowseResultsRenderer)===null||_data$contents===void 0?void 0:_data$contents.tabs;const singleSections=Array.isArray(singleTabs)?(_singleTabs$=singleTabs[0])===null||_singleTabs$===void 0||(_singleTabs$=_singleTabs$.tabRenderer)===null||_singleTabs$===void 0||(_singleTabs$=_singleTabs$.content)===null||_singleTabs$===void 0||(_singleTabs$=_singleTabs$.sectionListRenderer)===null||_singleTabs$===void 0?void 0:_singleTabs$.contents:undefined;if(Array.isArray(singleSections))return singleSections;const twoCol=data===null||data===void 0||(_data$contents2=data.contents)===null||_data$contents2===void 0?void 0:_data$contents2.twoColumnBrowseResultsRenderer;const secondary=twoCol===null||twoCol===void 0||(_twoCol$secondaryCont=twoCol.secondaryContents)===null||_twoCol$secondaryCont===void 0||(_twoCol$secondaryCont=_twoCol$secondaryCont.sectionListRenderer)===null||_twoCol$secondaryCont===void 0?void 0:_twoCol$secondaryCont.contents;const primary=twoCol===null||twoCol===void 0||(_twoCol$tabs=twoCol.tabs)===null||_twoCol$tabs===void 0||(_twoCol$tabs=_twoCol$tabs[0])===null||_twoCol$tabs===void 0||(_twoCol$tabs=_twoCol$tabs.tabRenderer)===null||_twoCol$tabs===void 0||(_twoCol$tabs=_twoCol$tabs.content)===null||_twoCol$tabs===void 0||(_twoCol$tabs=_twoCol$tabs.sectionListRenderer)===null||_twoCol$tabs===void 0?void 0:_twoCol$tabs.contents;return[...(Array.isArray(secondary)?secondary:[]),...(Array.isArray(primary)?primary:[])];}function extractArtistRadioEndpoint(data){var _data$header,_data$header2,_data$header3,_header$startRadioBut,_header$playButton;const header=(data===null||data===void 0||(_data$header=data.header)===null||_data$header===void 0?void 0:_data$header.musicImmersiveHeaderRenderer)||(data===null||data===void 0||(_data$header2=data.header)===null||_data$header2===void 0?void 0:_data$header2.musicVisualHeaderRenderer)||(data===null||data===void 0||(_data$header3=data.header)===null||_data$header3===void 0?void 0:_data$header3.musicHeaderRenderer);if(!header)return null;const candidates=[header===null||header===void 0||(_header$startRadioBut=header.startRadioButton)===null||_header$startRadioBut===void 0||(_header$startRadioBut=_header$startRadioBut.buttonRenderer)===null||_header$startRadioBut===void 0?void 0:_header$startRadioBut.navigationEndpoint,header===null||header===void 0||(_header$playButton=header.playButton)===null||_header$playButton===void 0||(_header$playButton=_header$playButton.buttonRenderer)===null||_header$playButton===void 0?void 0:_header$playButton.navigationEndpoint];for(const nav of candidates){const ep=(nav===null||nav===void 0?void 0:nav.watchEndpoint)||(nav===null||nav===void 0?void 0:nav.watchPlaylistEndpoint);if(typeof(ep===null||ep===void 0?void 0:ep.playlistId)==='string'&&ep.playlistId){return{playlistId:ep.playlistId,...(typeof ep.videoId==='string'&&ep.videoId?{videoId:ep.videoId}:{}),...(typeof ep.params==='string'&&ep.params?{params:ep.params}:{})};}}return null;}function parseArtistBrowsePayload(data,fallbackArtist){const sections=extractBrowseSections(data);const topTracks=[];const seenTrackIds=new Set();const albums=[];const singles=[];const seenReleaseIds=new Set();const relatedArtists=[];const seenArtistIds=new Set();let songsBrowseId;let songsBrowseParams;for(const section of sections){var _carousel$header;const shelf=section===null||section===void 0?void 0:section.musicShelfRenderer;if(shelf&&Array.isArray(shelf.contents)){if(!songsBrowseId){var _shelf$bottomEndpoint,_shelf$title;const endpoint=(shelf===null||shelf===void 0||(_shelf$bottomEndpoint=shelf.bottomEndpoint)===null||_shelf$bottomEndpoint===void 0?void 0:_shelf$bottomEndpoint.browseEndpoint)||(shelf===null||shelf===void 0||(_shelf$title=shelf.title)===null||_shelf$title===void 0||(_shelf$title=_shelf$title.runs)===null||_shelf$title===void 0||(_shelf$title=_shelf$title[0])===null||_shelf$title===void 0||(_shelf$title=_shelf$title.navigationEndpoint)===null||_shelf$title===void 0?void 0:_shelf$title.browseEndpoint);if(typeof(endpoint===null||endpoint===void 0?void 0:endpoint.browseId)==='string'&&endpoint.browseId){songsBrowseId=endpoint.browseId;if(typeof endpoint.params==='string'&&endpoint.params){songsBrowseParams=endpoint.params;}}}for(const entry of shelf.contents){const track=parseMusicListTrackItem(entry===null||entry===void 0?void 0:entry.musicResponsiveListItemRenderer,fallbackArtist);if(track&&!seenTrackIds.has(track.id)){seenTrackIds.add(track.id);topTracks.push(track);}}continue;}const carousel=section===null||section===void 0?void 0:section.musicCarouselShelfRenderer;if(!carousel||!Array.isArray(carousel.contents))continue;const shelfTitle=joinRunsText(carousel===null||carousel===void 0||(_carousel$header=carousel.header)===null||_carousel$header===void 0||(_carousel$header=_carousel$header.musicCarouselShelfBasicHeaderRenderer)===null||_carousel$header===void 0||(_carousel$header=_carousel$header.title)===null||_carousel$header===void 0?void 0:_carousel$header.runs);const isAlbumsShelf=/(?:á|a)lbuns|\balbums\b/i.test(shelfTitle);const isSinglesShelf=/\bsingles?\b|\beps?\b/i.test(shelfTitle);const isRelatedArtistsShelf=/f[ãa]s\s+tamb[ée]m|fans\s+might\s+also\s+like|artistas?\s+(?:similares|relacionados)|related\s+artists/i.test(shelfTitle);if(!isAlbumsShelf&&!isSinglesShelf&&!isRelatedArtistsShelf){continue;}for(const entry of carousel.contents){var _card$navigationEndpo,_card$title,_card$subtitle,_card$thumbnailRender;const card=entry===null||entry===void 0?void 0:entry.musicTwoRowItemRenderer;if(!card)continue;const browseId=card===null||card===void 0||(_card$navigationEndpo=card.navigationEndpoint)===null||_card$navigationEndpo===void 0||(_card$navigationEndpo=_card$navigationEndpo.browseEndpoint)===null||_card$navigationEndpo===void 0?void 0:_card$navigationEndpo.browseId;const pageType=getBrowsePageType(card===null||card===void 0?void 0:card.navigationEndpoint);const title=joinRunsText(card===null||card===void 0||(_card$title=card.title)===null||_card$title===void 0?void 0:_card$title.runs);if(!browseId||typeof browseId!=='string'||!title)continue;const subtitleText=joinRunsText(card===null||card===void 0||(_card$subtitle=card.subtitle)===null||_card$subtitle===void 0?void 0:_card$subtitle.runs);const thumbs=card===null||card===void 0||(_card$thumbnailRender=card.thumbnailRenderer)===null||_card$thumbnailRender===void 0||(_card$thumbnailRender=_card$thumbnailRender.musicThumbnailRenderer)===null||_card$thumbnailRender===void 0||(_card$thumbnailRender=_card$thumbnailRender.thumbnail)===null||_card$thumbnailRender===void 0?void 0:_card$thumbnailRender.thumbnails;const thumbnailUrl=(0,_searchParsers.upgradeYtmTrackThumbUrl)(pickBestThumbnail(thumbs,544));if(isRelatedArtistsShelf){if((pageType==='MUSIC_PAGE_TYPE_ARTIST'||browseId.startsWith('UC'))&&!seenArtistIds.has(browseId)){seenArtistIds.add(browseId);relatedArtists.push({id:browseId,name:title,subtitle:subtitleText||undefined,thumbnailUrl});}continue;}const isAlbumItem=pageType==='MUSIC_PAGE_TYPE_ALBUM'||browseId.startsWith('MPREb_');if(!isAlbumItem||seenReleaseIds.has(browseId))continue;seenReleaseIds.add(browseId);const yearMatch=subtitleText.match(/\b(19|20)\d{2}\b/);const year=yearMatch?yearMatch[0]:undefined;const isEp=/\bep\b/i.test(subtitleText);const isSingle=isSinglesShelf||/\bsingle\b/i.test(subtitleText);const type=isEp?'ep':isSingle?'single':'album';const release={browseId,title,year,subtitle:subtitleText||undefined,thumbnailUrl,type};if(isSinglesShelf){singles.push(release);}else{albums.push(release);}}}return{topTracks,songsBrowseId,songsBrowseParams,albums,singles,relatedArtists};}function parseAlbumBrowsePayload(data,defaults){var _data$contents3,_twoCol$tabs2,_primarySections$find,_data$header4,_data$header5;let{title,artist,year,type,thumbnailUrl}=defaults;const twoCol=data===null||data===void 0||(_data$contents3=data.contents)===null||_data$contents3===void 0?void 0:_data$contents3.twoColumnBrowseResultsRenderer;const primarySections=(twoCol===null||twoCol===void 0||(_twoCol$tabs2=twoCol.tabs)===null||_twoCol$tabs2===void 0||(_twoCol$tabs2=_twoCol$tabs2[0])===null||_twoCol$tabs2===void 0||(_twoCol$tabs2=_twoCol$tabs2.tabRenderer)===null||_twoCol$tabs2===void 0||(_twoCol$tabs2=_twoCol$tabs2.content)===null||_twoCol$tabs2===void 0||(_twoCol$tabs2=_twoCol$tabs2.sectionListRenderer)===null||_twoCol$tabs2===void 0?void 0:_twoCol$tabs2.contents)||[];const respHeader=(_primarySections$find=primarySections.find(s=>s===null||s===void 0?void 0:s.musicResponsiveHeaderRenderer))===null||_primarySections$find===void 0?void 0:_primarySections$find.musicResponsiveHeaderRenderer;const header=respHeader||(data===null||data===void 0||(_data$header4=data.header)===null||_data$header4===void 0?void 0:_data$header4.musicDetailHeaderRenderer)||(data===null||data===void 0||(_data$header5=data.header)===null||_data$header5===void 0?void 0:_data$header5.musicResponsiveHeaderRenderer);if(header){var _header$title,_header$straplineText,_header$subtitle,_header$thumbnail,_header$thumbnail2;const parsedTitle=joinRunsText(header===null||header===void 0||(_header$title=header.title)===null||_header$title===void 0?void 0:_header$title.runs);if(parsedTitle)title=parsedTitle;const parsedArtist=joinRunsText(header===null||header===void 0||(_header$straplineText=header.straplineTextOne)===null||_header$straplineText===void 0?void 0:_header$straplineText.runs);if(parsedArtist)artist=parsedArtist;const subtitle=joinRunsText(header===null||header===void 0||(_header$subtitle=header.subtitle)===null||_header$subtitle===void 0?void 0:_header$subtitle.runs);const yearMatch=subtitle.match(/\b(19|20)\d{2}\b/);if(yearMatch)year=yearMatch[0];if(/\bep\b/i.test(subtitle))type='ep';else if(/\bsingle\b/i.test(subtitle))type='single';else if(/(?:á|a)lbum|\balbum\b/i.test(subtitle))type='album';const headerThumb=(0,_searchParsers.upgradeYtmTrackThumbUrl)(pickBestThumbnail((header===null||header===void 0||(_header$thumbnail=header.thumbnail)===null||_header$thumbnail===void 0||(_header$thumbnail=_header$thumbnail.musicThumbnailRenderer)===null||_header$thumbnail===void 0||(_header$thumbnail=_header$thumbnail.thumbnail)===null||_header$thumbnail===void 0?void 0:_header$thumbnail.thumbnails)||(header===null||header===void 0||(_header$thumbnail2=header.thumbnail)===null||_header$thumbnail2===void 0||(_header$thumbnail2=_header$thumbnail2.croppedSquareThumbnailRenderer)===null||_header$thumbnail2===void 0||(_header$thumbnail2=_header$thumbnail2.thumbnail)===null||_header$thumbnail2===void 0?void 0:_header$thumbnail2.thumbnails),544));if(headerThumb)thumbnailUrl=headerThumb;}const sections=extractBrowseSections(data);const tracks=[];const seenIds=new Set();for(const section of sections){var _section$musicShelfRe,_section$musicPlaylis;const items=(section===null||section===void 0||(_section$musicShelfRe=section.musicShelfRenderer)===null||_section$musicShelfRe===void 0?void 0:_section$musicShelfRe.contents)||(section===null||section===void 0||(_section$musicPlaylis=section.musicPlaylistShelfRenderer)===null||_section$musicPlaylis===void 0?void 0:_section$musicPlaylis.contents);if(!Array.isArray(items))continue;for(const entry of items){const track=parseMusicListTrackItem(entry===null||entry===void 0?void 0:entry.musicResponsiveListItemRenderer,artist,{fallbackThumbnail:thumbnailUrl,fallbackAlbum:title,allowShortTracks:true});if(track&&!seenIds.has(track.id)){seenIds.add(track.id);tracks.push(track);}}}return{title,artist,year,type,thumbnailUrl,tracks};}
},
"src/parsers/providerMetadata.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.KARAOKE_OR_TRIBUTE_REGEX=void 0;exports.extractArtTrackArtistFromDescription=extractArtTrackArtistFromDescription;exports.extractPerformerFromVideoTitle=extractPerformerFromVideoTitle;exports.isOfficialArtTrackDescription=isOfficialArtTrackDescription;exports.isProviderGenericArtistName=isProviderGenericArtistName;exports.isProviderVersionSuffix=isProviderVersionSuffix;exports.normalizeProviderArtistLabel=normalizeProviderArtistLabel;exports.pickPreferredTrackArtist=pickPreferredTrackArtist;exports.pickPreferredTrackTitle=pickPreferredTrackTitle;exports.reconcileProviderStreamMetadata=reconcileProviderStreamMetadata;exports.resolveStreamArtist=resolveStreamArtist;var _trackMetadata=require("src/contract/trackMetadata.ts");const SYNTHETIC_TOPIC_CHANNEL_REGEX=/^(?:release|various artists|v[aá]rios artistas)\s*-\s*topic$/i;const ART_TRACK_HEADER_REGEX=/^(?:provided to youtube by |fornecido ao youtube por )/i;const ART_TRACK_DOT_SPLIT_REGEX=/\s+·\s+/;const TOPIC_SUFFIX_REGEX=/\s*-\s*topic$/i;const TOPIC_OR_VEVO_SUFFIX_REGEX=/\s*(?:[\(\[]\s*(?:vevo|topic)\s*[\)\]]|-\s*topic|vevo)$/i;const PROVIDER_SESSION_VERSION_SUFFIX_REGEX=/^(?:a colors show|colors show|tiny desk(?:\s+concert)?|live lounge)$/i;const PROVIDER_CHANNEL_DECORATION_REGEX=/\s*(?:-\s*topic|vevo|official(?:\s+(?:channel|music|artist|audio|video))?|oficial|music)$/i;const KARAOKE_OR_TRIBUTE_REGEX=exports.KARAOKE_OR_TRIBUTE_REGEX=/\b(?:karaoke|instrumental|tribute|tributo|piano\s+karaoke|sing\s+king|sing2piano)\b/i;const NON_PERFORMER_LABEL_REGEX=/\b(?:bbc\s+radio|live\s+lounge|colors\s+show|tiny\s+desk|npr\s+music|vevo|official|lyrics?|lyric\s+video|music\s+video|visualizer|full\s+album|playlist|slowed|reverb|nightcore|sped\s*up|mashup|records?|entertainment|cover\s+music|channel|uploads?)\b/i;const VIDEO_UPLOAD_OR_SESSION_TITLE_REGEX=/(?:\((?:[^)]*\b(?:visual(?:izer)?|lyrics?|lyric\s+video|audio|video|official|hd|4k|hq|slowed|reverb|sped\s*up|nightcore|8d|cover|live|ao\s*vivo|acoustic|ac[uú]stico|remix|mashup|edit|unreleased|legendado|tradu[cç][aã]o|clipe|session|unplugged)\b[^)]*)\)|\[(?:[^\]]*\b(?:visual(?:izer)?|lyrics?|lyric\s+video|audio|video|official|hd|4k|hq|slowed|reverb|sped\s*up|nightcore|8d|cover|live|ao\s*vivo|acoustic|ac[uú]stico|remix|mashup|edit|unreleased|legendado|tradu[cç][aã]o|clipe|session|unplugged)\b[^\]]*)\]|\|\s*[^|]+$|\b(?:live\s+lounge|colors\s+show|tiny\s+desk|npr\s+music|cover)\b)/i;const PARENTHETICAL_COLLAB_REGEX=/(?:\((?:feat\.?|ft\.?|part\.?)\s+([^)]+)\)|\[(?:feat\.?|ft\.?|part\.?)\s+([^\]]+)\])/i;const TITLE_QUERY_STOPWORDS=new Set(['de','do','da','dos','das','the','by','ft','feat','part']);function isProviderGenericArtistName(name){if((0,_trackMetadata.isGenericArtistName)(name))return true;const trimmed=(name||'').trim();return SYNTHETIC_TOPIC_CHANNEL_REGEX.test(trimmed);}function normalizeProviderArtistLabel(raw){const trimmed=(raw||'').trim();if(!trimmed||SYNTHETIC_TOPIC_CHANNEL_REGEX.test(trimmed))return'';return trimmed.replace(TOPIC_OR_VEVO_SUFFIX_REGEX,'').trim();}function isProviderVersionSuffix(suffix){const trimmed=(suffix||'').trim();return Boolean(trimmed&&PROVIDER_SESSION_VERSION_SUFFIX_REGEX.test(trimmed));}function normalizeArtistIdentity(value){const stripped=(value||'').replace(_trackMetadata.COLLAB_TAIL_REGEX,'').replace(PROVIDER_CHANNEL_DECORATION_REGEX,'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[.,'"`’\-–—_/\\()[\]&+!?]/g,' ').trim().replace(/\s+/g,' ').toLowerCase();return{spaced:stripped,compact:stripped.replace(/\s+/g,'')};}function matchesChannelArtist(candidate,channelArtist){if(!candidate||!channelArtist||isProviderGenericArtistName(channelArtist)){return false;}const candLead=candidate.split(/,|&/)[0].trim();const c=normalizeArtistIdentity(candLead);const ch=normalizeArtistIdentity(channelArtist);if(!c.spaced||!ch.spaced)return false;if(c.spaced===ch.spaced)return true;if(c.compact.length>=5&&c.compact===ch.compact)return true;return false;}function hasExternalUploadOrSessionSignal(rawTitle,rawAuthor){return VIDEO_UPLOAD_OR_SESSION_TITLE_REGEX.test(rawTitle||'')||NON_PERFORMER_LABEL_REGEX.test(rawAuthor||'');}function normalizeTitleForOverlap(value){return(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[.,'"`’\-–—_/\\()[\]&+!?|:]/g,' ').trim().replace(/\s+/g,' ').toLowerCase();}function titlesReferToSameSong(trackTitle,streamTitle,streamAuthor){const trackClean=normalizeTitleForOverlap((0,_trackMetadata.extractTrackMetadata)(trackTitle||'','').cleanTitle||trackTitle||'');const streamClean=normalizeTitleForOverlap((0,_trackMetadata.extractTrackMetadata)(streamTitle||'',streamAuthor||undefined).cleanTitle||streamTitle||'');if(!trackClean||!streamClean)return false;if(trackClean===streamClean)return true;return trackClean.length>=4&&streamClean.includes(trackClean)||streamClean.length>=4&&trackClean.includes(streamClean);}function extractTitleQueryTokens(query){const normalized=normalizeTitleForOverlap(query||'');if(!normalized)return[];const seen=new Set();const tokens=[];for(const tok of normalized.split(/\s+/)){if(tok.length<2||TITLE_QUERY_STOPWORDS.has(tok)||seen.has(tok))continue;seen.add(tok);tokens.push(tok);}return tokens;}function countQueryTokenMatches(queryTokens,text){const haystack=` ${normalizeTitleForOverlap(text)} `;let matched=0;for(const tok of queryTokens){const hits=tok.length<4?haystack.includes(` ${tok} `):haystack.includes(` ${tok}`);if(hits)matched+=1;}return matched;}function extractArtTrackArtistFromDescription(description,trackTitle){if(!description||typeof description!=='string')return null;const lines=description.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);if(lines.length<2||!ART_TRACK_HEADER_REGEX.test(lines[0])){return null;}const creditsLine=lines[1];if(!ART_TRACK_DOT_SPLIT_REGEX.test(creditsLine)){return null;}let rawArtists;const trimmedTitle=(trackTitle||'').trim();let matchedTitlePrefix=false;if(trimmedTitle){const escapedTitle=trimmedTitle.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const prefixRegex=new RegExp(`^${escapedTitle}\\s+·\\s+`,'i');const match=creditsLine.match(prefixRegex);if(match){matchedTitlePrefix=true;rawArtists=creditsLine.slice(match[0].length).split(ART_TRACK_DOT_SPLIT_REGEX);}else{rawArtists=creditsLine.split(ART_TRACK_DOT_SPLIT_REGEX).slice(1);}}else{rawArtists=creditsLine.split(ART_TRACK_DOT_SPLIT_REGEX).slice(1);}if(!matchedTitlePrefix&&rawArtists.length===0){return null;}const seen=new Set();const artists=[];for(const part of rawArtists){const cleaned=part.trim();if(!cleaned||isProviderGenericArtistName(cleaned)||/^release$/i.test(cleaned)){continue;}const key=cleaned.toLowerCase();if(seen.has(key))continue;seen.add(key);artists.push(cleaned);}return artists.length>0?artists.join(', '):null;}function isOfficialArtTrackDescription(description){if(!description||typeof description!=='string')return false;const firstLine=description.split(/\r?\n/).map(line=>line.trim()).find(Boolean);return Boolean(firstLine&&ART_TRACK_HEADER_REGEX.test(firstLine));}function extractPerformerFromVideoTitle(rawTitle,rawAuthor){const title=(rawTitle||'').trim();if(!title||!_trackMetadata.TITLE_DASH_SEPARATOR_REGEX.test(title))return null;if(KARAOKE_OR_TRIBUTE_REGEX.test(title)||KARAOKE_OR_TRIBUTE_REGEX.test(rawAuthor||'')){return null;}const meta=(0,_trackMetadata.extractTrackMetadata)(title,rawAuthor||undefined);const candidate=(meta.primaryArtist||'').trim();if(!candidate||/^artista$/i.test(candidate)||isProviderGenericArtistName(candidate)){return null;}if(candidate.length<2||candidate.length>50||candidate.split(/\s+/).length>6){return null;}if(NON_PERFORMER_LABEL_REGEX.test(candidate)||KARAOKE_OR_TRIBUTE_REGEX.test(candidate)){return null;}const cleanedAuthor=normalizeProviderArtistLabel(rawAuthor);if(candidate.length<3&&(!cleanedAuthor||!matchesChannelArtist(candidate,cleanedAuthor))){return null;}return candidate;}function resolveStreamArtist(rawAuthor,rawTitle,rawDescription){const fromDescription=extractArtTrackArtistFromDescription(rawDescription,rawTitle);if(fromDescription){return fromDescription;}const trimmedAuthor=(rawAuthor||'').trim();const cleanedAuthor=trimmedAuthor.replace(TOPIC_SUFFIX_REGEX,'').trim();if(!isOfficialArtTrackDescription(rawDescription)){const fromTitle=extractPerformerFromVideoTitle(rawTitle,rawAuthor);const authorIsGeneric=!cleanedAuthor||isProviderGenericArtistName(trimmedAuthor);if(fromTitle&&(authorIsGeneric||!matchesChannelArtist(fromTitle,cleanedAuthor)&&hasExternalUploadOrSessionSignal(rawTitle,rawAuthor))){return fromTitle;}}if(!trimmedAuthor||isProviderGenericArtistName(trimmedAuthor)){return'Artista Desconhecido';}if(!cleanedAuthor||isProviderGenericArtistName(cleanedAuthor)){return'Artista Desconhecido';}return cleanedAuthor;}function pickPreferredTrackArtist(trackArtist,streamArtist,context){const trimmedTrack=(trackArtist||'').trim();const trimmedStream=(streamArtist||'').trim();const hasValidTrack=Boolean(trimmedTrack)&&!isProviderGenericArtistName(trimmedTrack);const hasValidStream=Boolean(trimmedStream)&&!isProviderGenericArtistName(trimmedStream);if(hasValidTrack){if(context&&!context.isOfficialArtTrack&&context.streamTitle){const titlePerformer=extractPerformerFromVideoTitle(context.streamTitle,context.streamAuthor);const cleanedStreamAuthor=(context.streamAuthor||'').trim();const uploaderDiffersFromTrack=Boolean(cleanedStreamAuthor&&!matchesChannelArtist(trimmedTrack,cleanedStreamAuthor));const fanUploadMatchesChannel=Boolean(cleanedStreamAuthor&&matchesChannelArtist(trimmedTrack,cleanedStreamAuthor)&&hasExternalUploadOrSessionSignal(context.streamTitle,context.streamAuthor));if(titlePerformer&&(uploaderDiffersFromTrack||fanUploadMatchesChannel)&&!matchesChannelArtist(titlePerformer,trimmedTrack)&&(!context.trackTitle||titlesReferToSameSong(context.trackTitle,context.streamTitle,context.streamAuthor))){return titlePerformer;}}if(TOPIC_SUFFIX_REGEX.test(trimmedTrack)&&hasValidStream&&!TOPIC_SUFFIX_REGEX.test(trimmedStream)){return trimmedStream;}return trimmedTrack;}if(hasValidStream){return trimmedStream;}if(trimmedTrack&&!SYNTHETIC_TOPIC_CHANNEL_REGEX.test(trimmedTrack)){return trimmedTrack;}if(trimmedStream&&!SYNTHETIC_TOPIC_CHANNEL_REGEX.test(trimmedStream)){return trimmedStream;}return'Artista Desconhecido';}function pickPreferredTrackTitle(trackTitle,streamTitle,context){const trimmedTrack=(trackTitle||'').trim();const trimmedStream=(streamTitle||'').trim();if(!trimmedTrack){return trimmedStream||'Faixa Desconhecida';}if(!trimmedStream||(context===null||context===void 0?void 0:context.isOfficialArtTrack)===true){return trimmedTrack;}if(trimmedTrack.toLowerCase()===trimmedStream.toLowerCase()){return trimmedTrack;}const cleanedStreamAuthor=((context===null||context===void 0?void 0:context.streamAuthor)||'').trim();if(!cleanedStreamAuthor||matchesChannelArtist((context===null||context===void 0?void 0:context.trackArtist)||'',cleanedStreamAuthor)){return trimmedTrack;}const streamNormPadded=` ${normalizeTitleForOverlap(trimmedStream)} `;const collabMatch=trimmedTrack.match(PARENTHETICAL_COLLAB_REGEX);const collabGuestNorm=collabMatch?normalizeTitleForOverlap(collabMatch[1]||collabMatch[2]||''):'';const hasSpuriousCollab=Boolean(collabGuestNorm.length>=2&&!streamNormPadded.includes(` ${collabGuestNorm} `));let hasSuperiorQueryCoverage=false;const queryTokens=extractTitleQueryTokens(context===null||context===void 0?void 0:context.query);if(queryTokens.length>=3){const trackMatches=countQueryTokenMatches(queryTokens,`${trimmedTrack} ${(context===null||context===void 0?void 0:context.trackArtist)||''}`);const streamMatches=countQueryTokenMatches(queryTokens,`${trimmedStream} ${(context===null||context===void 0?void 0:context.trackArtist)||''}`);const extraMatches=streamMatches-trackMatches;hasSuperiorQueryCoverage=extraMatches>=2||extraMatches/queryTokens.length>=0.25;}if(!hasSpuriousCollab&&!hasSuperiorQueryCoverage){return trimmedTrack;}const trackWithoutCollab=trimmedTrack.replace(_trackMetadata.COLLAB_TAIL_REGEX,'').trim();const sameSong=titlesReferToSameSong(trimmedTrack,trimmedStream,cleanedStreamAuthor)||hasSpuriousCollab&&Boolean(trackWithoutCollab)&&titlesReferToSameSong(trackWithoutCollab,trimmedStream,cleanedStreamAuthor);if(!sameSong){return trimmedTrack;}const cleanedStream=trimmedStream.replace(_trackMetadata.OFFICIAL_TITLE_TAG_REGEX,'').trim()||trimmedStream;const dashParts=cleanedStream.split(_trackMetadata.TITLE_DASH_SEPARATOR_REGEX);if(dashParts.length>=2){const leftSide=dashParts[0].trim();const rightSide=dashParts.slice(1).join(' - ').trim();if(leftSide&&rightSide&&context!==null&&context!==void 0&&context.trackArtist&&matchesChannelArtist(leftSide,context.trackArtist)){return rightSide;}}return cleanedStream;}function reconcileProviderStreamMetadata(track,stream){const resolvedArtist=pickPreferredTrackArtist(track.artist,stream.artist,{trackTitle:track.title,streamTitle:stream.title,streamAuthor:stream.rawAuthor,isOfficialArtTrack:stream.isOfficialArtTrack});const resolvedTitle=pickPreferredTrackTitle(track.title,stream.title,{trackArtist:resolvedArtist,streamAuthor:stream.rawAuthor,isOfficialArtTrack:stream.isOfficialArtTrack});const artistChanged=Boolean(resolvedArtist)&&resolvedArtist!==track.artist&&!isProviderGenericArtistName(resolvedArtist);const titleChanged=Boolean(resolvedTitle&&resolvedTitle!==track.title);return{title:resolvedTitle||stream.title||'Faixa Desconhecida',artist:resolvedArtist,artistChanged,titleChanged};}
},
"src/parsers/radioParsers.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.MAX_RECOMMENDATION_DURATION_SEC=exports.DEFAULT_RECOMMENDATION_POOL_SIZE=void 0;exports.buildRecommendationSongKey=buildRecommendationSongKey;exports.classifyRecommendationTier=classifyRecommendationTier;exports.curateRecommendationTracks=curateRecommendationTracks;exports.extractRelatedTabBrowseId=extractRelatedTabBrowseId;exports.isCleanRecommendationTrack=isCleanRecommendationTrack;exports.parsePlaylistPanelItems=parsePlaylistPanelItems;exports.parseRelatedBrowseTracks=parseRelatedBrowseTracks;var _trackMetadata=require("src/contract/trackMetadata.ts");var _browseParsers=require("src/parsers/browseParsers.ts");var _providerMetadata=require("src/parsers/providerMetadata.ts");var _searchParsers=require("src/parsers/searchParsers.ts");const MAX_RECOMMENDATION_DURATION_SEC=exports.MAX_RECOMMENDATION_DURATION_SEC=720;const DEFAULT_RECOMMENDATION_POOL_SIZE=exports.DEFAULT_RECOMMENDATION_POOL_SIZE=35;const AMATEUR_COVER_REGEX=/(?:\(|\[|\||[-–—]\s*|\b(?:acoustic|piano|guitar|vocal|violin|cello|ukulele|drum|bass|fingerstyle|lo-?fi|amateur|full|english|portuguese|spanish|male|female|slow)\s+)cover\b|\bcover\s+(?:by|de|por|version|vers[ãa]o)\b|\([^)]*\bcover\b[^)]*\)|\[[^\]]*\bcover\b[^\]]*\]/i;const GIMMICK_EDIT_REGEX=/\b(?:sped\s*up|speed\s*up|slowed(?:\s*(?:\+|&|and|e)?\s*reverb)?|reverb\s*only|nightcore|daycore|8d(?:\s+audio)?|bass\s+boosted|chopped\s*(?:and|&|\+)\s*screwed|pitched\s*(?:up|down)|tiktok\s+version|looped|1\s*hour|10\s*hours?)\b/i;const NON_SONG_RECOMMENDATION_REGEX=/\b(?:reacts?|reaction|reagindo|review|breakdown|tutorial|lesson|aula|interview|entrevista|podcast|full\s+album|[áa]lbum\s+completo|full\s+(?:live\s+)?set|dj\s+set|megamix|nonstop\s+mix|\d+\s*(?:hour|hr|minute|min)\s+mix|compilation|compila[çc][ãa]o|playlist\s+mix|mashup|type\s+beat|backing\s+track|minus\s+one|playthrough|guitar\s+tab)\b/i;const SUBTITLE_TRANSLATION_TAG_REGEX=/[\(\[][^)\]]*\b(?:legenda(?:do)?|tradu[çc][ãa]o|traduzido)\b[^)\]]*[\)\]]/i;const VIDEO_TAG_TITLE_REGEX=/[\(\[][^)\]]*\b(?:official\s*(?:music\s*)?video|music\s*video|lyric\s*video|official\s*lyric\s*video|official\s*visualizer|visualizer|clipe\s*oficial|v[íi]deo\s*oficial|mv)\b[^)\]]*[\)\]]|\bofficial\s+(?:music\s+)?video\b/i;const OTHER_PERFORMANCES_SHELF_REGEX=/outras\s+apresenta|other\s+performances|vers[õo]es|covers?/i;const SIMILAR_SONGS_SHELF_REGEX=/talvez\s+voc[êe]\s+tamb[ée]m\s+goste|you\s+might\s+also\s+like|similar\s+songs|m[úu]sicas?\s+(?:similares|parecidas|relacionadas)/i;function isCleanRecommendationTrack(track){if(!(0,_trackMetadata.isValidMusicTrack)(track))return false;if(track.duration>MAX_RECOMMENDATION_DURATION_SEC)return false;const title=(track.title||'').trim();const artist=(track.artist||'').trim();if(_providerMetadata.KARAOKE_OR_TRIBUTE_REGEX.test(title)||_providerMetadata.KARAOKE_OR_TRIBUTE_REGEX.test(artist)){return false;}if(AMATEUR_COVER_REGEX.test(title)||GIMMICK_EDIT_REGEX.test(title)||NON_SONG_RECOMMENDATION_REGEX.test(title)||SUBTITLE_TRANSLATION_TAG_REGEX.test(title)){return false;}if(NON_SONG_RECOMMENDATION_REGEX.test(artist)){return false;}return true;}function classifyRecommendationTier(track,musicVideoType){const hasVideoTag=VIDEO_TAG_TITLE_REGEX.test(track.title||'');if(musicVideoType==='MUSIC_VIDEO_TYPE_UGC')return 3;if(musicVideoType==='MUSIC_VIDEO_TYPE_ATV')return hasVideoTag?2:0;if(musicVideoType==='MUSIC_VIDEO_TYPE_OMV'||musicVideoType==='MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC'){return hasVideoTag?2:1;}return hasVideoTag?2:0;}function buildRecommendationSongKey(title,artist){const strippedTitle=(title||'').replace(VIDEO_TAG_TITLE_REGEX,'').replace(_trackMetadata.OFFICIAL_TITLE_TAG_REGEX,'').trim();const meta=(0,_trackMetadata.extractTrackMetadata)(strippedTitle||title,artist);const titleNorm=(0,_searchParsers.normalizeArtistForMatch)(meta.cleanTitle||strippedTitle||title||'');const artistNorm=(0,_searchParsers.normalizeArtistForMatch)(meta.primaryArtist||artist||'');return titleNorm&&artistNorm?`${titleNorm}::${artistNorm}`:'';}function curateRecommendationTracks(candidates,options={}){const{excludeId,excludeSongKey,maxCount=DEFAULT_RECOMMENDATION_POOL_SIZE,maxPerArtist=4}=options;const deduped=[];const indexById=new Map();const indexBySongKey=new Map();for(const cand of candidates){const track=cand===null||cand===void 0?void 0:cand.track;if(!(track!==null&&track!==void 0&&track.id)||excludeId&&track.id===excludeId)continue;if(!isCleanRecommendationTrack(track))continue;const songKey=buildRecommendationSongKey(track.title,track.artist);if(excludeSongKey&&songKey&&songKey===excludeSongKey)continue;const existingIdx=indexById.get(track.id)??(songKey?indexBySongKey.get(songKey):undefined);if(existingIdx!==undefined){const existing=deduped[existingIdx];if(cand.tier<existing.tier){const enrichedTrack=track.duration===0&&existing.track.duration>0?{...track,duration:existing.track.duration,formattedDuration:existing.track.formattedDuration}:track;deduped[existingIdx]={...cand,track:enrichedTrack};indexById.set(enrichedTrack.id,existingIdx);}else if(existing.track.duration===0&&track.duration>0){deduped[existingIdx]={...existing,track:{...existing.track,duration:track.duration,formattedDuration:track.formattedDuration}};}continue;}const idx=deduped.length;deduped.push(cand);indexById.set(track.id,idx);if(songKey){indexBySongKey.set(songKey,idx);}}const tier0=deduped.filter(c=>c.tier===0);const tier1=deduped.filter(c=>c.tier===1);const tier2=deduped.filter(c=>c.tier===2);const tier3=deduped.filter(c=>c.tier===3);const ordered=tier0.map(c=>c.track);if(ordered.length<20&&tier1.length>0){const fillLimit=tier0.length===0?maxCount:Math.min(maxCount,25);for(const c of tier1){if(ordered.length>=fillLimit)break;ordered.push(c.track);}}if(ordered.length<10&&tier2.length>0){for(const c of tier2){if(ordered.length>=15)break;ordered.push(c.track);}}if(ordered.length===0&&tier3.length>0){for(const c of tier3){if(ordered.length>=10)break;ordered.push(c.track);}}if(maxPerArtist<=0||ordered.length<=20){return ordered.slice(0,maxCount);}const selected=[];const overflow=[];const artistCounts=new Map();for(const track of ordered){const meta=(0,_trackMetadata.extractTrackMetadata)(track.title,track.artist);const artistKey=(0,_searchParsers.normalizeArtistForMatch)(meta.primaryArtist||track.artist||'');const count=artistKey?artistCounts.get(artistKey)||0:0;if(!artistKey||count<maxPerArtist){if(artistKey)artistCounts.set(artistKey,count+1);selected.push(track);}else{overflow.push(track);}}const minFloor=Math.min(20,maxCount);for(const track of overflow){if(selected.length>=minFloor)break;selected.push(track);}return selected.slice(0,maxCount);}function extractRelatedTabBrowseId(nextData){var _nextData$contents;const tabs=nextData===null||nextData===void 0||(_nextData$contents=nextData.contents)===null||_nextData$contents===void 0||(_nextData$contents=_nextData$contents.singleColumnMusicWatchNextResultsRenderer)===null||_nextData$contents===void 0||(_nextData$contents=_nextData$contents.tabbedRenderer)===null||_nextData$contents===void 0||(_nextData$contents=_nextData$contents.watchNextTabbedResultsRenderer)===null||_nextData$contents===void 0?void 0:_nextData$contents.tabs;if(!Array.isArray(tabs))return null;for(const tab of tabs){var _tab$tabRenderer;const browseId=tab===null||tab===void 0||(_tab$tabRenderer=tab.tabRenderer)===null||_tab$tabRenderer===void 0||(_tab$tabRenderer=_tab$tabRenderer.endpoint)===null||_tab$tabRenderer===void 0||(_tab$tabRenderer=_tab$tabRenderer.browseEndpoint)===null||_tab$tabRenderer===void 0?void 0:_tab$tabRenderer.browseId;if(typeof browseId==='string'&&browseId.startsWith('MPTRt_')){return browseId;}}return null;}function parseRelatedBrowseTracks(browseData,excludeId){var _browseData$contents;const sections=(browseData===null||browseData===void 0||(_browseData$contents=browseData.contents)===null||_browseData$contents===void 0||(_browseData$contents=_browseData$contents.sectionListRenderer)===null||_browseData$contents===void 0?void 0:_browseData$contents.contents)||(0,_browseParsers.extractBrowseSections)(browseData);if(!Array.isArray(sections))return[];const shelves=[];for(const section of sections){var _carousel$header;const carousel=section===null||section===void 0?void 0:section.musicCarouselShelfRenderer;if(!carousel||!Array.isArray(carousel.contents))continue;const hasTrackItems=carousel.contents.some(it=>it===null||it===void 0?void 0:it.musicResponsiveListItemRenderer);if(!hasTrackItems)continue;const shelfTitle=(0,_browseParsers.joinRunsText)(carousel===null||carousel===void 0||(_carousel$header=carousel.header)===null||_carousel$header===void 0||(_carousel$header=_carousel$header.musicCarouselShelfBasicHeaderRenderer)===null||_carousel$header===void 0||(_carousel$header=_carousel$header.title)===null||_carousel$header===void 0?void 0:_carousel$header.runs);if(OTHER_PERFORMANCES_SHELF_REGEX.test(shelfTitle))continue;shelves.push({title:shelfTitle,contents:carousel.contents});}if(shelves.length===0)return[];const primaryShelf=shelves.find(s=>SIMILAR_SONGS_SHELF_REGEX.test(s.title))||shelves[0];const candidates=[];for(const entry of primaryShelf.contents){var _renderer$overlay,_renderer$flexColumns;const renderer=entry===null||entry===void 0?void 0:entry.musicResponsiveListItemRenderer;if(!renderer)continue;const track=(0,_browseParsers.parseMusicListTrackItem)(renderer,'Artista Desconhecido');if(!track||excludeId&&track.id===excludeId)continue;const musicVideoType=(renderer===null||renderer===void 0||(_renderer$overlay=renderer.overlay)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.musicItemThumbnailOverlayRenderer)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.content)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.musicPlayButtonRenderer)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.playNavigationEndpoint)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.watchEndpoint)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.watchEndpointMusicSupportedConfigs)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.watchEndpointMusicConfig)===null||_renderer$overlay===void 0?void 0:_renderer$overlay.musicVideoType)||(renderer===null||renderer===void 0||(_renderer$flexColumns=renderer.flexColumns)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns[0])===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.musicResponsiveListItemFlexColumnRenderer)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.text)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.runs)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns[0])===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.navigationEndpoint)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.watchEndpoint)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.watchEndpointMusicSupportedConfigs)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.watchEndpointMusicConfig)===null||_renderer$flexColumns===void 0?void 0:_renderer$flexColumns.musicVideoType);candidates.push({track,musicVideoType,tier:classifyRecommendationTier(track,musicVideoType)});}return candidates;}function parsePlaylistPanelItems(contents,excludeId){const candidates=[];let continuationToken;let seedTitle;let seedArtist;let seedTrack;if(!Array.isArray(contents)){return{tracks:[],candidates:[]};}for(const item of contents){var _item$continuationIte,_item$playlistPanelVi,_renderer$title,_renderer$title2,_renderer$shortByline,_renderer$longBylineT,_renderer$lengthText3,_renderer$lengthText4,_renderer$thumbnail2,_thumbs,_renderer$longBylineT2,_renderer$shortByline2,_renderer$navigationE;const contToken=item===null||item===void 0||(_item$continuationIte=item.continuationItemRenderer)===null||_item$continuationIte===void 0||(_item$continuationIte=_item$continuationIte.continuationEndpoint)===null||_item$continuationIte===void 0||(_item$continuationIte=_item$continuationIte.continuationCommand)===null||_item$continuationIte===void 0?void 0:_item$continuationIte.token;if(contToken){continuationToken=contToken;continue;}const renderer=(item===null||item===void 0?void 0:item.playlistPanelVideoRenderer)||(item===null||item===void 0||(_item$playlistPanelVi=item.playlistPanelVideoWrapperRenderer)===null||_item$playlistPanelVi===void 0||(_item$playlistPanelVi=_item$playlistPanelVi.primaryRenderer)===null||_item$playlistPanelVi===void 0?void 0:_item$playlistPanelVi.playlistPanelVideoRenderer);if(!renderer||!renderer.videoId)continue;const rawTitle=((_renderer$title=renderer.title)===null||_renderer$title===void 0||(_renderer$title=_renderer$title.runs)===null||_renderer$title===void 0||(_renderer$title=_renderer$title[0])===null||_renderer$title===void 0?void 0:_renderer$title.text)||((_renderer$title2=renderer.title)===null||_renderer$title2===void 0?void 0:_renderer$title2.simpleText)||'';const rawArtist=((_renderer$shortByline=renderer.shortBylineText)===null||_renderer$shortByline===void 0||(_renderer$shortByline=_renderer$shortByline.runs)===null||_renderer$shortByline===void 0||(_renderer$shortByline=_renderer$shortByline[0])===null||_renderer$shortByline===void 0?void 0:_renderer$shortByline.text)||((_renderer$longBylineT=renderer.longBylineText)===null||_renderer$longBylineT===void 0||(_renderer$longBylineT=_renderer$longBylineT.runs)===null||_renderer$longBylineT===void 0||(_renderer$longBylineT=_renderer$longBylineT[0])===null||_renderer$longBylineT===void 0?void 0:_renderer$longBylineT.text)||'';const title=rawTitle||'Música';const artist=rawArtist||'Artista';if(renderer.videoId===excludeId){seedTitle=title;seedArtist=artist;if(rawTitle.trim()){var _renderer$lengthText,_renderer$lengthText2,_renderer$thumbnail,_seedThumbs;const rawSeedLen=((_renderer$lengthText=renderer.lengthText)===null||_renderer$lengthText===void 0||(_renderer$lengthText=_renderer$lengthText.runs)===null||_renderer$lengthText===void 0||(_renderer$lengthText=_renderer$lengthText[0])===null||_renderer$lengthText===void 0?void 0:_renderer$lengthText.text)||((_renderer$lengthText2=renderer.lengthText)===null||_renderer$lengthText2===void 0?void 0:_renderer$lengthText2.simpleText)||'';const seedDuration=rawSeedLen?(0,_trackMetadata.parseDurationToSeconds)(rawSeedLen):0;const seedThumbs=(_renderer$thumbnail=renderer.thumbnail)===null||_renderer$thumbnail===void 0?void 0:_renderer$thumbnail.thumbnails;const rawSeedThumb=Array.isArray(seedThumbs)&&seedThumbs.length>0?((_seedThumbs=seedThumbs[seedThumbs.length-1])===null||_seedThumbs===void 0?void 0:_seedThumbs.url)||'':'';seedTrack={id:renderer.videoId,title:rawTitle.trim(),artist:rawArtist.trim()||'Artista Desconhecido',duration:seedDuration,formattedDuration:(0,_trackMetadata.formatDurationSeconds)(seedDuration),thumbnailUrl:(0,_searchParsers.upgradeYtmTrackThumbUrl)(rawSeedThumb)||`https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`};}continue;}const lengthText=((_renderer$lengthText3=renderer.lengthText)===null||_renderer$lengthText3===void 0||(_renderer$lengthText3=_renderer$lengthText3.runs)===null||_renderer$lengthText3===void 0||(_renderer$lengthText3=_renderer$lengthText3[0])===null||_renderer$lengthText3===void 0?void 0:_renderer$lengthText3.text)||((_renderer$lengthText4=renderer.lengthText)===null||_renderer$lengthText4===void 0?void 0:_renderer$lengthText4.simpleText)||'3:30';const duration=(0,_trackMetadata.parseDurationToSeconds)(lengthText);const thumbs=(_renderer$thumbnail2=renderer.thumbnail)===null||_renderer$thumbnail2===void 0?void 0:_renderer$thumbnail2.thumbnails;const rawThumb=Array.isArray(thumbs)&&thumbs.length>0?((_thumbs=thumbs[thumbs.length-1])===null||_thumbs===void 0?void 0:_thumbs.url)||'':'';const thumbnailUrl=(0,_searchParsers.upgradeYtmTrackThumbUrl)(rawThumb)||`https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`;const longBylineRuns=Array.isArray((_renderer$longBylineT2=renderer.longBylineText)===null||_renderer$longBylineT2===void 0?void 0:_renderer$longBylineT2.runs)?renderer.longBylineText.runs:[];const shortBylineRuns=Array.isArray((_renderer$shortByline2=renderer.shortBylineText)===null||_renderer$shortByline2===void 0?void 0:_renderer$shortByline2.runs)?renderer.shortBylineText.runs:[];const bylineRuns=longBylineRuns.length>0?longBylineRuns:shortBylineRuns;const artistCredits=[];const seenCreditKeys=new Set();let albumText;for(const run of bylineRuns){var _run$navigationEndpoi;const runText=typeof(run===null||run===void 0?void 0:run.text)==='string'?run.text.trim():'';if(!runText||runText==='•'||runText==='·'||runText==='&'||runText===','){continue;}const browseId=run===null||run===void 0||(_run$navigationEndpoi=run.navigationEndpoint)===null||_run$navigationEndpoi===void 0||(_run$navigationEndpoi=_run$navigationEndpoi.browseEndpoint)===null||_run$navigationEndpoi===void 0?void 0:_run$navigationEndpoi.browseId;const pageType=(0,_browseParsers.getBrowsePageType)(run===null||run===void 0?void 0:run.navigationEndpoint);if(!albumText&&(pageType==='MUSIC_PAGE_TYPE_ALBUM'||typeof browseId==='string'&&browseId.startsWith('MPREb_'))){albumText=runText;continue;}const isArtistRun=pageType==='MUSIC_PAGE_TYPE_ARTIST'||typeof browseId==='string'&&browseId.startsWith('UC')&&pageType!=='MUSIC_PAGE_TYPE_USER_CHANNEL';if(!isArtistRun)continue;const key=`${runText.toLowerCase()}::${typeof browseId==='string'?browseId:''}`;if(seenCreditKeys.has(key))continue;seenCreditKeys.add(key);artistCredits.push({name:runText,...(typeof browseId==='string'&&browseId.startsWith('UC')?{id:browseId}:{})});}const musicVideoType=renderer===null||renderer===void 0||(_renderer$navigationE=renderer.navigationEndpoint)===null||_renderer$navigationE===void 0||(_renderer$navigationE=_renderer$navigationE.watchEndpoint)===null||_renderer$navigationE===void 0||(_renderer$navigationE=_renderer$navigationE.watchEndpointMusicSupportedConfigs)===null||_renderer$navigationE===void 0||(_renderer$navigationE=_renderer$navigationE.watchEndpointMusicConfig)===null||_renderer$navigationE===void 0?void 0:_renderer$navigationE.musicVideoType;const track={id:renderer.videoId,title,artist,...(artistCredits.length>0?{artists:artistCredits}:{}),...(albumText?{album:albumText}:{}),duration,formattedDuration:lengthText,thumbnailUrl};candidates.push({track,musicVideoType,tier:classifyRecommendationTier(track,musicVideoType)});}const seedSongKey=seedTitle&&seedArtist?buildRecommendationSongKey(seedTitle,seedArtist):undefined;const tracks=curateRecommendationTracks(candidates,{excludeId,excludeSongKey:seedSongKey||undefined,maxCount:DEFAULT_RECOMMENDATION_POOL_SIZE,maxPerArtist:0});return{tracks,candidates,continuationToken,seedTitle,seedArtist,seedTrack};}
},
"src/parsers/searchParsers.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.TRIBUTE_OR_COVER_REGEX=exports.TITLE_DASH_SEPARATOR_REGEX=exports.GENERIC_ARTIST_NAME_REGEX=exports.DEFAULT_ARTIST_SEARCH_LIMIT=void 0;exports.artistCandidateMatchesQuery=artistCandidateMatchesQuery;exports.artistMatchesInferred=artistMatchesInferred;exports.computeTrackQueryCoverage=computeTrackQueryCoverage;exports.extractNextContinuation=extractNextContinuation;exports.extractQueryTokens=extractQueryTokens;exports.extractVideoId=extractVideoId;exports.extractVideoRendererTrack=extractVideoRendererTrack;exports.mergeSongFirstResults=mergeSongFirstResults;exports.normalizeArtistForMatch=normalizeArtistForMatch;exports.normalizeArtistKey=normalizeArtistKey;exports.parseInnerTubeSearchResponse=parseInnerTubeSearchResponse;exports.parseInvidiousItems=parseInvidiousItems;exports.parsePipedItems=parsePipedItems;exports.parseYouTubeMusicArtistsResponse=parseYouTubeMusicArtistsResponse;exports.parseYtmSearchTracksResponse=parseYtmSearchTracksResponse;exports.queryRequestsVideoVariant=queryRequestsVideoVariant;exports.trackTitleMatchesQueryBeyondArtist=trackTitleMatchesQueryBeyondArtist;exports.upgradeArtistThumbUrl=upgradeArtistThumbUrl;exports.upgradeYtmTrackThumbUrl=upgradeYtmTrackThumbUrl;var _trackMetadata=require("src/contract/trackMetadata.ts");var _providerMetadata=require("src/parsers/providerMetadata.ts");const DEFAULT_ARTIST_SEARCH_LIMIT=exports.DEFAULT_ARTIST_SEARCH_LIMIT=12;const GENERIC_ARTIST_NAME_REGEX=exports.GENERIC_ARTIST_NAME_REGEX=/^(?:artista(?:\s+desconhecido)?|unknown(?:\s+artist)?|various artists|v[aá]rios artistas|(?:release|various artists|v[aá]rios artistas)\s*-\s*topic)$/i;const TITLE_DASH_SEPARATOR_REGEX=exports.TITLE_DASH_SEPARATOR_REGEX=/\s+[-–—]\s+/;const TRIBUTE_OR_COVER_REGEX=exports.TRIBUTE_OR_COVER_REGEX=/\b(?:tribute|tributo|cover|karaoke|instrumental)\b/;function extractVideoId(urlOrId){if(!urlOrId)return'';const match=urlOrId.match(/(?:v=|\/watch\?v=|\/embed\/|\/v\/|^)([a-zA-Z0-9_-]{11})/);if(match&&match[1]){return match[1];}return urlOrId.replace('/watch?v=','').replace('/','').trim();}function normalizeArtistKey(name){return name.trim().replace(/\s+/g,' ').toLowerCase();}function normalizeArtistForMatch(name){return name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[.,'"`’\-–—_/\\()[\]&+!?|:]/g,' ').trim().replace(/\s+/g,' ').toLowerCase();}function artistMatchesInferred(artistName,inferredName){const a=normalizeArtistForMatch(artistName);const b=normalizeArtistForMatch(inferredName);if(!a||!b)return false;if(a===b)return true;if(TRIBUTE_OR_COVER_REGEX.test(a)&&!TRIBUTE_OR_COVER_REGEX.test(b))return false;const hasWholePhrase=(haystack,needle)=>needle.length>=4&&` ${haystack} `.includes(` ${needle} `);return hasWholePhrase(a,b)||a.length>=b.length*0.6&&hasWholePhrase(b,a);}const ARTIST_HANDLE_SUFFIX_REGEX=/\s*(?:[\(\[]\s*(?:official(?:\s+(?:channel|music|artist|audio|video))?|oficial|vevo|topic|music)\s*[\)\]]|-\s*topic|vevo|official(?:\s+(?:channel|music|artist|audio|video))?|oficial|music)$/i;function stripArtistHandleSuffix(value){return(value||'').replace(ARTIST_HANDLE_SUFFIX_REGEX,'').trim();}function artistCandidateMatchesQuery(candidateName,queryName){const candNorm=normalizeArtistForMatch(candidateName);const rawQueryNorm=normalizeArtistForMatch(queryName);if(!candNorm||!rawQueryNorm)return false;if(TRIBUTE_OR_COVER_REGEX.test(candNorm)&&!TRIBUTE_OR_COVER_REGEX.test(rawQueryNorm)){return false;}if(candNorm===rawQueryNorm)return true;const strippedCandNorm=normalizeArtistForMatch(stripArtistHandleSuffix(candidateName))||candNorm;const strippedQueryNorm=normalizeArtistForMatch(stripArtistHandleSuffix(queryName))||rawQueryNorm;if(strippedCandNorm===strippedQueryNorm)return true;const candNoArticle=strippedCandNorm.replace(/^the\s+/,'');const queryNoArticle=strippedQueryNorm.replace(/^the\s+/,'');if(candNoArticle.length>=3&&candNoArticle===queryNoArticle){return true;}const candCompact=strippedCandNorm.replace(/\s+/g,'');const queryCompact=strippedQueryNorm.replace(/\s+/g,'');if(candCompact.length>=3&&candCompact===queryCompact){return true;}const candNoJoiner=strippedCandNorm.replace(/\s+(?:e|and)\s+/g,' ').trim();const queryNoJoiner=strippedQueryNorm.replace(/\s+(?:e|and)\s+/g,' ').trim();if(candNoJoiner.includes(' ')&&candNoJoiner===queryNoJoiner){return true;}const[shorter,longer]=strippedCandNorm.length<=strippedQueryNorm.length?[strippedCandNorm,strippedQueryNorm]:[strippedQueryNorm,strippedCandNorm];return shorter.includes(' ')&&shorter.length>=longer.length*0.65&&` ${longer} `.includes(` ${shorter} `);}function upgradeArtistThumbUrl(rawUrl){if(!rawUrl)return'';return rawUrl.replace(/=w\d+-h\d+/i,'=w240-h240');}function upgradeYtmTrackThumbUrl(rawUrl){if(!rawUrl)return'';if(!/(?:yt3|lh\d+)\.googleusercontent\.com/i.test(rawUrl)){return rawUrl;}return rawUrl.replace(/=w\d+-h\d+/i,'=w544-h544');}const YTM_DURATION_REGEX=/^\d+:\d{2}(?::\d{2})?$/;const YTM_TYPE_LABEL_REGEX=/^(?:m[úu]sica|song|v[íi]deo|video|ep|single|[áa]lbum|album)$/i;const YTM_STATS_LABEL_REGEX=/^(?:tocou\s|\d[\d.,\s]*(?:mil|mi|bi|k|m|b)?\s*(?:de\s+)?(?:plays?|visualizaç(?:ões|ão)|reproduç(?:ões|ão)|views?|ouvintes|listeners?))/i;const VIDEO_VARIANT_QUERY_REGEX=/\b(?:slowed|reverb|sped\s*up|nightcore|8d|remix|cover|karaoke|instrumental|live|ao\s*vivo|acoustic|ac[uú]stico|unreleased|mashup|edit|lyric\s*video|official\s*video|clipe|tiny\s*desk|colors\s*show|live\s*session|session|demo|dvd)\b/i;const VIDEO_VARIANT_TOKEN_REGEX=new RegExp(VIDEO_VARIANT_QUERY_REGEX.source,'gi');function queryRequestsVideoVariant(query){return VIDEO_VARIANT_QUERY_REGEX.test(query||'');}function normalizeVariantText(value){return(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toLowerCase();}function extractRequestedVariantTokens(query){const matches=(query||'').match(VIDEO_VARIANT_TOKEN_REGEX);if(!matches)return[];const seen=new Set();const tokens=[];for(const raw of matches){const norm=normalizeVariantText(raw);if(norm&&!seen.has(norm)){seen.add(norm);tokens.push(norm);}}return tokens;}function titleMatchesRequestedVariants(title,tokens){if(tokens.length===0)return false;const normTitle=normalizeVariantText(title);if(!normTitle)return false;return tokens.some(token=>{const escaped=token.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');return new RegExp(`\\b${escaped}\\b`,'i').test(normTitle);});}function buildSongSignature(track){const meta=(0,_trackMetadata.extractTrackMetadata)(track.title,track.artist);const titleNorm=normalizeArtistForMatch(meta.cleanTitle||track.title);const artistNorm=normalizeArtistForMatch(meta.primaryArtist||track.artist);return titleNorm&&artistNorm?`${titleNorm}::${artistNorm}`:'';}function getYtmRunPageType(run){var _run$navigationEndpoi;return run===null||run===void 0||(_run$navigationEndpoi=run.navigationEndpoint)===null||_run$navigationEndpoi===void 0||(_run$navigationEndpoi=_run$navigationEndpoi.browseEndpoint)===null||_run$navigationEndpoi===void 0||(_run$navigationEndpoi=_run$navigationEndpoi.browseEndpointContextSupportedConfigs)===null||_run$navigationEndpoi===void 0||(_run$navigationEndpoi=_run$navigationEndpoi.browseEndpointContextMusicConfig)===null||_run$navigationEndpoi===void 0?void 0:_run$navigationEndpoi.pageType;}function parseYtmSearchTrackItem(renderer,options){var _renderer$overlay,_renderer$flexColumns,_renderer$playlistIte,_flexCols$,_renderer$fixedColumn,_flexCols$2,_renderer$thumbnail,_thumbs;if(!renderer)return null;const videoId=(renderer===null||renderer===void 0||(_renderer$overlay=renderer.overlay)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.musicItemThumbnailOverlayRenderer)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.content)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.musicPlayButtonRenderer)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.playNavigationEndpoint)===null||_renderer$overlay===void 0||(_renderer$overlay=_renderer$overlay.watchEndpoint)===null||_renderer$overlay===void 0?void 0:_renderer$overlay.videoId)||(renderer===null||renderer===void 0||(_renderer$flexColumns=renderer.flexColumns)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns[0])===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.musicResponsiveListItemFlexColumnRenderer)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.text)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.runs)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns[0])===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.navigationEndpoint)===null||_renderer$flexColumns===void 0||(_renderer$flexColumns=_renderer$flexColumns.watchEndpoint)===null||_renderer$flexColumns===void 0?void 0:_renderer$flexColumns.videoId)||(renderer===null||renderer===void 0||(_renderer$playlistIte=renderer.playlistItemData)===null||_renderer$playlistIte===void 0?void 0:_renderer$playlistIte.videoId);if(!videoId||typeof videoId!=='string')return null;const flexCols=Array.isArray(renderer===null||renderer===void 0?void 0:renderer.flexColumns)?renderer.flexColumns:[];const titleRuns=(_flexCols$=flexCols[0])===null||_flexCols$===void 0||(_flexCols$=_flexCols$.musicResponsiveListItemFlexColumnRenderer)===null||_flexCols$===void 0||(_flexCols$=_flexCols$.text)===null||_flexCols$===void 0?void 0:_flexCols$.runs;const title=Array.isArray(titleRuns)?titleRuns.map(r=>typeof(r===null||r===void 0?void 0:r.text)==='string'?r.text:'').join('').trim():'';if(!title)return null;let artistText;let artistCredits=[];let isUserChannelUploader=false;let albumText;let durationText=(renderer===null||renderer===void 0||(_renderer$fixedColumn=renderer.fixedColumns)===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn[0])===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn.musicResponsiveListItemFixedColumnRenderer)===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn.text)===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn.runs)===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn[0])===null||_renderer$fixedColumn===void 0||(_renderer$fixedColumn=_renderer$fixedColumn.text)===null||_renderer$fixedColumn===void 0?void 0:_renderer$fixedColumn.trim())||'';const secondRuns=(_flexCols$2=flexCols[1])===null||_flexCols$2===void 0||(_flexCols$2=_flexCols$2.musicResponsiveListItemFlexColumnRenderer)===null||_flexCols$2===void 0||(_flexCols$2=_flexCols$2.text)===null||_flexCols$2===void 0?void 0:_flexCols$2.runs;if(Array.isArray(secondRuns)){const segments=[];let currentRuns=[];const flushSegment=()=>{const text=currentRuns.map(r=>typeof(r===null||r===void 0?void 0:r.text)==='string'?r.text:'').join('').trim();if(text){segments.push({runs:currentRuns,text});}currentRuns=[];};for(const run of secondRuns){const rawText=typeof(run===null||run===void 0?void 0:run.text)==='string'?run.text:'';const trimmed=rawText.trim();if(trimmed==='•'||trimmed==='·'){flushSegment();continue;}currentRuns.push(run);}flushSegment();const unclassified=[];for(const seg of segments){if(YTM_DURATION_REGEX.test(seg.text)){durationText=seg.text;continue;}if(YTM_TYPE_LABEL_REGEX.test(seg.text)||YTM_STATS_LABEL_REGEX.test(seg.text)){continue;}const hasAlbumLink=seg.runs.some(r=>{var _r$navigationEndpoint;const browseId=r===null||r===void 0||(_r$navigationEndpoint=r.navigationEndpoint)===null||_r$navigationEndpoint===void 0||(_r$navigationEndpoint=_r$navigationEndpoint.browseEndpoint)===null||_r$navigationEndpoint===void 0?void 0:_r$navigationEndpoint.browseId;const pageType=getYtmRunPageType(r);return pageType==='MUSIC_PAGE_TYPE_ALBUM'||typeof browseId==='string'&&browseId.startsWith('MPREb_');});if(!albumText&&hasAlbumLink){albumText=seg.text;continue;}const hasVerifiedArtistLink=seg.runs.some(r=>getYtmRunPageType(r)==='MUSIC_PAGE_TYPE_ARTIST');const hasUserChannelLink=seg.runs.some(r=>getYtmRunPageType(r)==='MUSIC_PAGE_TYPE_USER_CHANNEL');const hasArtistLink=hasVerifiedArtistLink||hasUserChannelLink||seg.runs.some(r=>{var _r$navigationEndpoint2;const browseId=r===null||r===void 0||(_r$navigationEndpoint2=r.navigationEndpoint)===null||_r$navigationEndpoint2===void 0||(_r$navigationEndpoint2=_r$navigationEndpoint2.browseEndpoint)===null||_r$navigationEndpoint2===void 0?void 0:_r$navigationEndpoint2.browseId;return typeof browseId==='string'&&browseId.startsWith('UC');});if(!artistText&&hasArtistLink){artistText=seg.text;isUserChannelUploader=hasUserChannelLink&&!hasVerifiedArtistLink;if(!isUserChannelUploader){const seenCredits=new Set();for(const r of seg.runs){var _r$navigationEndpoint3;const runText=typeof(r===null||r===void 0?void 0:r.text)==='string'?r.text.trim():'';const browseId=r===null||r===void 0||(_r$navigationEndpoint3=r.navigationEndpoint)===null||_r$navigationEndpoint3===void 0||(_r$navigationEndpoint3=_r$navigationEndpoint3.browseEndpoint)===null||_r$navigationEndpoint3===void 0?void 0:_r$navigationEndpoint3.browseId;const pageType=getYtmRunPageType(r);const isArtistRun=pageType==='MUSIC_PAGE_TYPE_ARTIST'||typeof browseId==='string'&&browseId.startsWith('UC')&&pageType!=='MUSIC_PAGE_TYPE_USER_CHANNEL';if(!runText||!isArtistRun)continue;const key=`${runText.toLowerCase()}::${typeof browseId==='string'?browseId:''}`;if(seenCredits.has(key))continue;seenCredits.add(key);artistCredits.push({name:runText,...(typeof browseId==='string'&&browseId.startsWith('UC')?{id:browseId}:{})});}}continue;}unclassified.push(seg.text);}if(!artistText&&unclassified.length>0){artistText=unclassified.shift();}if(!albumText&&(options===null||options===void 0?void 0:options.kind)==='song'&&unclassified.length>0){albumText=unclassified.shift();}}if((options===null||options===void 0?void 0:options.kind)==='video'&&isUserChannelUploader&&artistText){const extractedPerformer=(0,_providerMetadata.extractPerformerFromVideoTitle)(title,artistText);if(extractedPerformer){artistText=extractedPerformer;}}const duration=durationText?(0,_trackMetadata.parseDurationToSeconds)(durationText):0;const formattedDuration=durationText||(0,_trackMetadata.formatDurationSeconds)(duration);const thumbs=renderer===null||renderer===void 0||(_renderer$thumbnail=renderer.thumbnail)===null||_renderer$thumbnail===void 0||(_renderer$thumbnail=_renderer$thumbnail.musicThumbnailRenderer)===null||_renderer$thumbnail===void 0||(_renderer$thumbnail=_renderer$thumbnail.thumbnail)===null||_renderer$thumbnail===void 0?void 0:_renderer$thumbnail.thumbnails;const rawThumb=Array.isArray(thumbs)&&thumbs.length>0?((_thumbs=thumbs[thumbs.length-1])===null||_thumbs===void 0?void 0:_thumbs.url)||'':'';const thumbnailUrl=upgradeYtmTrackThumbUrl(rawThumb)||`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;const candidate={id:videoId,title,artist:artistText||'Artista Desconhecido',...(artistCredits.length>0?{artists:artistCredits}:{}),...(albumText?{album:albumText}:{}),duration,formattedDuration,thumbnailUrl};return(0,_trackMetadata.isValidMusicTrack)(candidate,(options===null||options===void 0?void 0:options.kind)==='song'?{allowShort:true}:undefined)?candidate:null;}function parseYtmSearchTracksResponse(data,seenIds,options){var _data$contents,_tabs$,_firstTab$sectionList,_data$continuationCon;const shelves=[];const tabs=data===null||data===void 0||(_data$contents=data.contents)===null||_data$contents===void 0||(_data$contents=_data$contents.tabbedSearchResultsRenderer)===null||_data$contents===void 0?void 0:_data$contents.tabs;const firstTab=Array.isArray(tabs)?(_tabs$=tabs[0])===null||_tabs$===void 0||(_tabs$=_tabs$.tabRenderer)===null||_tabs$===void 0?void 0:_tabs$.content:undefined;const sections=firstTab===null||firstTab===void 0||(_firstTab$sectionList=firstTab.sectionListRenderer)===null||_firstTab$sectionList===void 0?void 0:_firstTab$sectionList.contents;if(Array.isArray(sections)){for(const section of sections){if(section!==null&&section!==void 0&&section.musicShelfRenderer){shelves.push(section.musicShelfRenderer);}}}if(data!==null&&data!==void 0&&(_data$continuationCon=data.continuationContents)!==null&&_data$continuationCon!==void 0&&_data$continuationCon.musicShelfContinuation){shelves.push(data.continuationContents.musicShelfContinuation);}const tracks=[];let continuationToken=null;for(const shelf of shelves){const nextCont=extractNextContinuation(shelf===null||shelf===void 0?void 0:shelf.continuations);if(nextCont){continuationToken=nextCont;}const items=Array.isArray(shelf===null||shelf===void 0?void 0:shelf.contents)?shelf.contents:[];for(const entry of items){const track=parseYtmSearchTrackItem(entry===null||entry===void 0?void 0:entry.musicResponsiveListItemRenderer,options);if(track&&!seenIds.has(track.id)){seenIds.add(track.id);tracks.push(track);}}}return{tracks,continuationToken};}const QUERY_STOPWORDS=new Set(['de','do','da','dos','das','the','by','ft','feat','part']);function extractQueryTokens(query){const normalized=normalizeArtistForMatch(query||'');if(!normalized)return[];const seen=new Set();const tokens=[];for(const tok of normalized.split(/\s+/)){if(tok.length<2||QUERY_STOPWORDS.has(tok)||seen.has(tok))continue;seen.add(tok);tokens.push(tok);}return tokens;}function haystackHasQueryToken(paddedHaystack,tok){return paddedHaystack.includes(tok.length<4?` ${tok} `:` ${tok}`);}function computeTrackQueryCoverage(queryTokens,track){if(queryTokens.length===0)return 0;const haystack=` ${normalizeArtistForMatch(`${track.title||''} ${track.artist||''}`)} `;const matched=queryTokens.filter(tok=>haystackHasQueryToken(haystack,tok)).length;return matched/queryTokens.length;}function trackTitleMatchesQueryBeyondArtist(queryTokens,track){const title=` ${normalizeArtistForMatch(track.title||'')} `;const artist=` ${normalizeArtistForMatch(track.artist||'')} `;return queryTokens.some(tok=>!haystackHasQueryToken(artist,tok)&&haystackHasQueryToken(title,tok));}function isKaraokeOrTributeTrack(track){return _providerMetadata.KARAOKE_OR_TRIBUTE_REGEX.test(track.title||'')||_providerMetadata.KARAOKE_OR_TRIBUTE_REGEX.test(track.artist||'');}function mergeSongFirstResults(query,songs,videos){const requestedVariants=extractRequestedVariantTokens(query);const anySongMatchesVariant=requestedVariants.length>0&&songs.slice(0,5).some(song=>titleMatchesRequestedVariants(song.title,requestedVariants));const promoteByVariant=requestedVariants.length>0&&!anySongMatchesVariant&&videos.some(video=>titleMatchesRequestedVariants(video.title,requestedVariants));const queryTokens=extractQueryTokens(query);const queryAllowsKaraoke=_providerMetadata.KARAOKE_OR_TRIBUTE_REGEX.test(query||'');const bestTopSongCoverage=!promoteByVariant&&queryTokens.length>=3&&songs.length>0?Math.max(...songs.slice(0,5).map(s=>computeTrackQueryCoverage(queryTokens,s))):1;const topSongCoverage=!promoteByVariant&&queryTokens.length>=3&&songs.length>0?computeTrackQueryCoverage(queryTokens,songs[0]):1;const bestTopVideoCoverage=!promoteByVariant&&queryTokens.length>=3&&videos.length>0?Math.max(0,...videos.slice(0,5).filter(v=>queryAllowsKaraoke||!isKaraokeOrTributeTrack(v)).map(v=>computeTrackQueryCoverage(queryTokens,v))):0;const topVideoCoverage=!promoteByVariant&&queryTokens.length>=3&&videos.length>0&&(queryAllowsKaraoke||!isKaraokeOrTributeTrack(videos[0]))?computeTrackQueryCoverage(queryTokens,videos[0]):0;const hasStrongAbsoluteVideoRelevance=bestTopSongCoverage<0.75&&bestTopVideoCoverage>=0.75;const hasClearRelativeVideoLead=bestTopSongCoverage<0.75&&topSongCoverage<0.5&&topVideoCoverage>=0.6&&topVideoCoverage-topSongCoverage>=0.25;const promoteByRelevance=!promoteByVariant&&queryTokens.length>=3&&songs.length>0&&videos.length>0&&(hasStrongAbsoluteVideoRelevance||hasClearRelativeVideoLead);const merged=[];const seenIds=new Set();const songSignatures=new Set();const pushUnique=(track,recordSignature)=>{if(!(track!==null&&track!==void 0&&track.id)||seenIds.has(track.id))return;seenIds.add(track.id);if(recordSignature){const sig=buildSongSignature(track);if(sig)songSignatures.add(sig);}merged.push(track);};if(promoteByVariant){const matchingVideos=[];const otherVideos=[];for(const video of videos){if(titleMatchesRequestedVariants(video.title,requestedVariants)){matchingVideos.push(video);}else{otherVideos.push(video);}}for(const video of matchingVideos){pushUnique(video,false);}for(const song of songs){pushUnique(song,true);}for(const video of otherVideos){if(!(video!==null&&video!==void 0&&video.id)||seenIds.has(video.id))continue;const sig=buildSongSignature(video);if(sig&&songSignatures.has(sig))continue;pushUnique(video,false);}return merged;}if(promoteByRelevance){const promotedVideos=[];const otherVideos=[];const minVideoCov=hasStrongAbsoluteVideoRelevance?0.75:0.6;videos.forEach((video,idx)=>{const cov=computeTrackQueryCoverage(queryTokens,video);const blockedKaraoke=!queryAllowsKaraoke&&isKaraokeOrTributeTrack(video);if(!blockedKaraoke&&(cov>=minVideoCov||idx===0&&cov>=0.5)){promotedVideos.push(video);}else{otherVideos.push(video);}});for(const video of promotedVideos){pushUnique(video,false);}for(const song of songs){pushUnique(song,true);}for(const video of otherVideos){if(!(video!==null&&video!==void 0&&video.id)||seenIds.has(video.id))continue;const sig=buildSongSignature(video);if(sig&&songSignatures.has(sig))continue;pushUnique(video,false);}return merged;}for(const song of songs){pushUnique(song,true);}for(const video of videos){if(!(video!==null&&video!==void 0&&video.id)||seenIds.has(video.id))continue;const sig=buildSongSignature(video);if(sig&&songSignatures.has(sig))continue;pushUnique(video,false);}return merged;}function parseYouTubeMusicArtistsResponse(data,limit=DEFAULT_ARTIST_SEARCH_LIMIT){var _data$contents2,_tabs$2,_firstTab$sectionList2;const tabs=data===null||data===void 0||(_data$contents2=data.contents)===null||_data$contents2===void 0||(_data$contents2=_data$contents2.tabbedSearchResultsRenderer)===null||_data$contents2===void 0?void 0:_data$contents2.tabs;const firstTab=Array.isArray(tabs)?(_tabs$2=tabs[0])===null||_tabs$2===void 0||(_tabs$2=_tabs$2.tabRenderer)===null||_tabs$2===void 0?void 0:_tabs$2.content:undefined;const sections=firstTab===null||firstTab===void 0||(_firstTab$sectionList2=firstTab.sectionListRenderer)===null||_firstTab$sectionList2===void 0?void 0:_firstTab$sectionList2.contents;if(!Array.isArray(sections))return[];const artists=[];const seenIds=new Set();const seenNames=new Set();for(const section of sections){var _section$musicShelfRe;const items=section===null||section===void 0||(_section$musicShelfRe=section.musicShelfRenderer)===null||_section$musicShelfRe===void 0?void 0:_section$musicShelfRe.contents;if(!Array.isArray(items))continue;for(const entry of items){var _renderer$navigationE,_renderer$flexColumns2,_renderer$flexColumns3,_renderer$thumbnail2,_thumbs2;if(artists.length>=limit)return artists;const renderer=entry===null||entry===void 0?void 0:entry.musicResponsiveListItemRenderer;if(!renderer)continue;const browseId=renderer===null||renderer===void 0||(_renderer$navigationE=renderer.navigationEndpoint)===null||_renderer$navigationE===void 0||(_renderer$navigationE=_renderer$navigationE.browseEndpoint)===null||_renderer$navigationE===void 0?void 0:_renderer$navigationE.browseId;const name=renderer===null||renderer===void 0||(_renderer$flexColumns2=renderer.flexColumns)===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2[0])===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2.musicResponsiveListItemFlexColumnRenderer)===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2.text)===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2.runs)===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2[0])===null||_renderer$flexColumns2===void 0||(_renderer$flexColumns2=_renderer$flexColumns2.text)===null||_renderer$flexColumns2===void 0?void 0:_renderer$flexColumns2.trim();if(!browseId||typeof browseId!=='string'||!browseId.startsWith('UC')||!name){continue;}const normName=name.toLowerCase();if(seenIds.has(browseId)||seenNames.has(normName))continue;const subRuns=renderer===null||renderer===void 0||(_renderer$flexColumns3=renderer.flexColumns)===null||_renderer$flexColumns3===void 0||(_renderer$flexColumns3=_renderer$flexColumns3[1])===null||_renderer$flexColumns3===void 0||(_renderer$flexColumns3=_renderer$flexColumns3.musicResponsiveListItemFlexColumnRenderer)===null||_renderer$flexColumns3===void 0||(_renderer$flexColumns3=_renderer$flexColumns3.text)===null||_renderer$flexColumns3===void 0?void 0:_renderer$flexColumns3.runs;const subtitle=Array.isArray(subRuns)?subRuns.map(r=>(r===null||r===void 0?void 0:r.text)||'').join('').trim():undefined;const thumbs=renderer===null||renderer===void 0||(_renderer$thumbnail2=renderer.thumbnail)===null||_renderer$thumbnail2===void 0||(_renderer$thumbnail2=_renderer$thumbnail2.musicThumbnailRenderer)===null||_renderer$thumbnail2===void 0||(_renderer$thumbnail2=_renderer$thumbnail2.thumbnail)===null||_renderer$thumbnail2===void 0?void 0:_renderer$thumbnail2.thumbnails;const rawThumb=Array.isArray(thumbs)&&thumbs.length>0?((_thumbs2=thumbs[thumbs.length-1])===null||_thumbs2===void 0?void 0:_thumbs2.url)||'':'';seenIds.add(browseId);seenNames.add(normName);artists.push({id:browseId,name,subtitle:subtitle||undefined,thumbnailUrl:upgradeArtistThumbUrl(rawThumb)});}}return artists;}function extractVideoRendererTrack(v){var _v$title,_v$title2,_v$longBylineText,_v$shortBylineText,_v$ownerText,_v$lengthText,_v$lengthText2,_v$thumbnail;if(!v||!v.videoId)return null;const title=((_v$title=v.title)===null||_v$title===void 0||(_v$title=_v$title.runs)===null||_v$title===void 0||(_v$title=_v$title[0])===null||_v$title===void 0?void 0:_v$title.text)||((_v$title2=v.title)===null||_v$title2===void 0?void 0:_v$title2.simpleText)||'Faixa Desconhecida';const artist=((_v$longBylineText=v.longBylineText)===null||_v$longBylineText===void 0||(_v$longBylineText=_v$longBylineText.runs)===null||_v$longBylineText===void 0||(_v$longBylineText=_v$longBylineText[0])===null||_v$longBylineText===void 0?void 0:_v$longBylineText.text)||((_v$shortBylineText=v.shortBylineText)===null||_v$shortBylineText===void 0||(_v$shortBylineText=_v$shortBylineText.runs)===null||_v$shortBylineText===void 0||(_v$shortBylineText=_v$shortBylineText[0])===null||_v$shortBylineText===void 0?void 0:_v$shortBylineText.text)||((_v$ownerText=v.ownerText)===null||_v$ownerText===void 0||(_v$ownerText=_v$ownerText.runs)===null||_v$ownerText===void 0||(_v$ownerText=_v$ownerText[0])===null||_v$ownerText===void 0?void 0:_v$ownerText.text)||'Artista Desconhecido';const durationText=((_v$lengthText=v.lengthText)===null||_v$lengthText===void 0||(_v$lengthText=_v$lengthText.runs)===null||_v$lengthText===void 0||(_v$lengthText=_v$lengthText[0])===null||_v$lengthText===void 0?void 0:_v$lengthText.text)||((_v$lengthText2=v.lengthText)===null||_v$lengthText2===void 0?void 0:_v$lengthText2.simpleText)||'0:00';const durationSec=(0,_trackMetadata.parseDurationToSeconds)(durationText);const thumb=((_v$thumbnail=v.thumbnail)===null||_v$thumbnail===void 0||(_v$thumbnail=_v$thumbnail.thumbnails)===null||_v$thumbnail===void 0||(_v$thumbnail=_v$thumbnail[0])===null||_v$thumbnail===void 0?void 0:_v$thumbnail.url)||`https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;return{id:v.videoId,title,artist,duration:durationSec,formattedDuration:durationText,thumbnailUrl:thumb};}function extractNextContinuation(continuations){if(!Array.isArray(continuations))return null;for(const entry of continuations){var _nextContinuationData;const token=entry===null||entry===void 0||(_nextContinuationData=entry.nextContinuationData)===null||_nextContinuationData===void 0?void 0:_nextContinuationData.continuation;if(typeof token==='string'&&token)return token;}return null;}function parseInnerTubeSearchResponse(data,seenIds){var _data$continuationCon2,_data$contents3,_data$continuationCon3,_data$contents4,_data$continuationCon4;const itemSectionCont=data===null||data===void 0||(_data$continuationCon2=data.continuationContents)===null||_data$continuationCon2===void 0?void 0:_data$continuationCon2.itemSectionContinuation;const containerSections=[...((data===null||data===void 0||(_data$contents3=data.contents)===null||_data$contents3===void 0||(_data$contents3=_data$contents3.sectionListRenderer)===null||_data$contents3===void 0?void 0:_data$contents3.contents)||[]),...((data===null||data===void 0||(_data$continuationCon3=data.continuationContents)===null||_data$continuationCon3===void 0||(_data$continuationCon3=_data$continuationCon3.sectionListContinuation)===null||_data$continuationCon3===void 0?void 0:_data$continuationCon3.contents)||[]),...(itemSectionCont?[{itemSectionRenderer:itemSectionCont}]:[])];const commands=Array.isArray(data===null||data===void 0?void 0:data.onResponseReceivedCommands)?data.onResponseReceivedCommands:[];for(const cmd of commands){var _cmd$appendContinuati,_cmd$reloadContinuati;const appendItems=cmd===null||cmd===void 0||(_cmd$appendContinuati=cmd.appendContinuationItemsAction)===null||_cmd$appendContinuati===void 0?void 0:_cmd$appendContinuati.continuationItems;const reloadItems=cmd===null||cmd===void 0||(_cmd$reloadContinuati=cmd.reloadContinuationItemsCommand)===null||_cmd$reloadContinuati===void 0?void 0:_cmd$reloadContinuati.continuationItems;if(Array.isArray(appendItems))containerSections.push(...appendItems);if(Array.isArray(reloadItems))containerSections.push(...reloadItems);}const tracks=[];let continuationToken=extractNextContinuation(data===null||data===void 0||(_data$contents4=data.contents)===null||_data$contents4===void 0||(_data$contents4=_data$contents4.sectionListRenderer)===null||_data$contents4===void 0?void 0:_data$contents4.continuations)||extractNextContinuation(data===null||data===void 0||(_data$continuationCon4=data.continuationContents)===null||_data$continuationCon4===void 0||(_data$continuationCon4=_data$continuationCon4.sectionListContinuation)===null||_data$continuationCon4===void 0?void 0:_data$continuationCon4.continuations);for(const section of containerSections){var _section$continuation,_section$itemSectionR,_section$itemSectionR2;const directCont=(section===null||section===void 0||(_section$continuation=section.continuationItemRenderer)===null||_section$continuation===void 0||(_section$continuation=_section$continuation.continuationEndpoint)===null||_section$continuation===void 0||(_section$continuation=_section$continuation.continuationCommand)===null||_section$continuation===void 0?void 0:_section$continuation.token)||extractNextContinuation(section===null||section===void 0||(_section$itemSectionR=section.itemSectionRenderer)===null||_section$itemSectionR===void 0?void 0:_section$itemSectionR.continuations);if(typeof directCont==='string'&&directCont){continuationToken=directCont;}const directTrack=extractVideoRendererTrack((section===null||section===void 0?void 0:section.compactVideoRenderer)||(section===null||section===void 0?void 0:section.videoRenderer));if(directTrack&&!seenIds.has(directTrack.id)){seenIds.add(directTrack.id);tracks.push(directTrack);}const items=(section===null||section===void 0||(_section$itemSectionR2=section.itemSectionRenderer)===null||_section$itemSectionR2===void 0?void 0:_section$itemSectionR2.contents)||[];for(const item of items){var _item$continuationIte;const cont=item===null||item===void 0||(_item$continuationIte=item.continuationItemRenderer)===null||_item$continuationIte===void 0||(_item$continuationIte=_item$continuationIte.continuationEndpoint)===null||_item$continuationIte===void 0||(_item$continuationIte=_item$continuationIte.continuationCommand)===null||_item$continuationIte===void 0?void 0:_item$continuationIte.token;if(typeof cont==='string'&&cont){continuationToken=cont;}const track=extractVideoRendererTrack((item===null||item===void 0?void 0:item.compactVideoRenderer)||(item===null||item===void 0?void 0:item.videoRenderer));if(track&&!seenIds.has(track.id)){seenIds.add(track.id);tracks.push(track);}}}return{tracks,continuationToken};}function parsePipedItems(rawItems,seenIds){const tracks=[];for(const item of rawItems){if(!item||typeof item!=='object')continue;const typedItem=item;if(typedItem.type&&typedItem.type!=='stream')continue;const videoId=extractVideoId(typedItem.url);if(!videoId||videoId.length<5||seenIds.has(videoId))continue;seenIds.add(videoId);const durationSec=(0,_trackMetadata.parseDurationToSeconds)(typedItem.duration);tracks.push({id:videoId,title:typedItem.title||'Faixa Desconhecida',artist:typedItem.uploaderName||'Artista Desconhecido',duration:durationSec,formattedDuration:(0,_trackMetadata.formatDurationSeconds)(durationSec),thumbnailUrl:`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`});}return tracks;}function parseInvidiousItems(rawData,seenIds){const tracks=[];for(const item of rawData){if(!item||typeof item!=='object')continue;const invItem=item;if(!invItem.videoId||seenIds.has(invItem.videoId))continue;seenIds.add(invItem.videoId);const durationSec=invItem.lengthSeconds||0;tracks.push({id:invItem.videoId,title:invItem.title||'Faixa Desconhecida',artist:invItem.author||'Artista Desconhecido',duration:durationSec,formattedDuration:(0,_trackMetadata.formatDurationSeconds)(durationSec),thumbnailUrl:`https://i.ytimg.com/vi/${invItem.videoId}/hqdefault.jpg`});}return tracks;}
},
"src/use-cases/artistAndAlbum.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.createArtistAndAlbumUseCases=createArtistAndAlbumUseCases;var _trackMetadata=require("src/contract/trackMetadata.ts");var _browseParsers=require("src/parsers/browseParsers.ts");var _searchParsers=require("src/parsers/searchParsers.ts");function createArtistAndAlbumUseCases({innerTube,searchArtists,searchTracks,caches,hooks}){async function getArtistTopTracks(browseId,params,fallbackArtist='Artista',timeoutMs=4000){if(!browseId)return[];const cacheKey=`${browseId}::${params||''}`;const cached=caches.artistTopTracks.get(cacheKey);if(cached)return cached;try{const data=await innerTube.postYtmBrowse(browseId,params,timeoutMs);if(!data)return[];const sections=(0,_browseParsers.extractBrowseSections)(data);const tracks=[];const seenIds=new Set();for(const section of sections){var _section$musicPlaylis,_section$musicShelfRe;const items=(section===null||section===void 0||(_section$musicPlaylis=section.musicPlaylistShelfRenderer)===null||_section$musicPlaylis===void 0?void 0:_section$musicPlaylis.contents)||(section===null||section===void 0||(_section$musicShelfRe=section.musicShelfRenderer)===null||_section$musicShelfRe===void 0?void 0:_section$musicShelfRe.contents);if(!Array.isArray(items))continue;for(const entry of items){const track=(0,_browseParsers.parseMusicListTrackItem)(entry===null||entry===void 0?void 0:entry.musicResponsiveListItemRenderer,fallbackArtist);if(track&&!seenIds.has(track.id)){seenIds.add(track.id);tracks.push(track);if(tracks.length>=50)break;}}if(tracks.length>=50)break;}const capped=tracks.slice(0,50);if(capped.length>0){caches.artistTopTracks.set(cacheKey,capped);}return capped;}catch{return[];}}async function getAlbumDetail(browseId,fallbackMeta){const cleanBrowseId=(browseId||'').trim();if(cleanBrowseId){const cached=caches.albumDetail.get(cleanBrowseId);if(cached)return cached;}let title=(fallbackMeta===null||fallbackMeta===void 0?void 0:fallbackMeta.title)||'Álbum';let artist=(fallbackMeta===null||fallbackMeta===void 0?void 0:fallbackMeta.artist)||'Artista';let year=fallbackMeta===null||fallbackMeta===void 0?void 0:fallbackMeta.year;let type=(fallbackMeta===null||fallbackMeta===void 0?void 0:fallbackMeta.type)||'album';let thumbnailUrl=(fallbackMeta===null||fallbackMeta===void 0?void 0:fallbackMeta.thumbnailUrl)||'';let tracks=[];if(cleanBrowseId){try{const data=await innerTube.postYtmBrowse(cleanBrowseId,undefined,7000);if(data){const parsed=(0,_browseParsers.parseAlbumBrowsePayload)(data,{title,artist,year,type,thumbnailUrl});title=parsed.title;artist=parsed.artist;year=parsed.year;type=parsed.type;thumbnailUrl=parsed.thumbnailUrl;tracks=parsed.tracks;}}catch{}}if(tracks.length===0&&fallbackMeta!==null&&fallbackMeta!==void 0&&fallbackMeta.title){try{var _hooks$getSearchTrack;const searchFn=(hooks===null||hooks===void 0||(_hooks$getSearchTrack=hooks.getSearchTracks)===null||_hooks$getSearchTrack===void 0?void 0:_hooks$getSearchTrack.call(hooks))||searchTracks;const query=fallbackMeta.artist?`${fallbackMeta.artist} ${fallbackMeta.title}`:fallbackMeta.title;const found=await searchFn(query);tracks=(found||[]).filter(t=>(0,_trackMetadata.isValidMusicTrack)(t,{allowShort:true})).slice(0,12);}catch{tracks=[];}}if(!thumbnailUrl&&tracks.length>0){thumbnailUrl=tracks[0].thumbnailUrl;}const totalDuration=tracks.reduce((sum,t)=>sum+(t.duration||0),0);const album={browseId:cleanBrowseId,title,artist,year,type,thumbnailUrl,trackCount:tracks.length,totalDuration,tracks};if(cleanBrowseId&&tracks.length>0){caches.albumDetail.set(cleanBrowseId,album);}return album;}async function getArtistProfile(artistName,channelId){const rawName=(artistName||'Artista').trim()||'Artista';const initialCacheKey=`${rawName.toLowerCase()}::${channelId||''}`;const cached=caches.artistProfile.get(initialCacheKey);if(cached)return cached;let cleanName=rawName;let resolvedChannelId=(channelId===null||channelId===void 0?void 0:channelId.trim())||undefined;let searchArtistMeta;let hadNetworkFailure=false;const findMatchingArtist=async queryName=>{var _hooks$getSearchArtis;const artistSearchFn=(hooks===null||hooks===void 0||(_hooks$getSearchArtis=hooks.getSearchArtists)===null||_hooks$getSearchArtis===void 0?void 0:_hooks$getSearchArtis.call(hooks))||searchArtists;const matches=await artistSearchFn(queryName,5);if(!Array.isArray(matches)||matches.length===0)return undefined;const targetNorm=(0,_searchParsers.normalizeArtistForMatch)(queryName);return matches.find(a=>(0,_searchParsers.normalizeArtistForMatch)(a.name)===targetNorm)||matches.find(a=>(0,_searchParsers.artistCandidateMatchesQuery)(a.name,queryName));};if(!resolvedChannelId&&rawName&&rawName.toLowerCase()!=='artista'){try{searchArtistMeta=await findMatchingArtist(rawName);if(searchArtistMeta!==null&&searchArtistMeta!==void 0&&searchArtistMeta.id){resolvedChannelId=searchArtistMeta.id;}else{const collaborators=(0,_trackMetadata.splitArtistCollaborators)(rawName);if(collaborators.length>=2){for(const collabName of collaborators){const collabMatch=await findMatchingArtist(collabName);if(collabMatch!==null&&collabMatch!==void 0&&collabMatch.id){searchArtistMeta=collabMatch;resolvedChannelId=collabMatch.id;cleanName=collabMatch.name||collabName;break;}}}}}catch{hadNetworkFailure=true;}}if(resolvedChannelId&&resolvedChannelId!==channelId){const resolvedCacheKey=`${cleanName.toLowerCase()}::${resolvedChannelId}`;const resolvedCached=caches.artistProfile.get(resolvedCacheKey);if(resolvedCached){caches.artistProfile.set(initialCacheKey,resolvedCached);return resolvedCached;}}let resolvedName=cleanName;let topTracks=[];let browseTracks=[];let avatarUrl=(searchArtistMeta===null||searchArtistMeta===void 0?void 0:searchArtistMeta.thumbnailUrl)||'';let bannerUrl;let bio;let subscriberCountText;let monthlyListenersText;let songsBrowseId;let songsBrowseParams;let albums=[];let singles=[];let relatedArtists=[];if(resolvedChannelId){try{const bData=await innerTube.postYtmBrowse(resolvedChannelId,undefined,7000);if(bData){var _bData$header,_bData$header2,_bData$header3,_header$title,_header$thumbnail,_header$description,_header$subscriptionB,_subBtn$longSubscribe,_subBtn$subscriberCou,_header$monthlyListen;const header=(bData===null||bData===void 0||(_bData$header=bData.header)===null||_bData$header===void 0?void 0:_bData$header.musicImmersiveHeaderRenderer)||(bData===null||bData===void 0||(_bData$header2=bData.header)===null||_bData$header2===void 0?void 0:_bData$header2.musicVisualHeaderRenderer)||(bData===null||bData===void 0||(_bData$header3=bData.header)===null||_bData$header3===void 0?void 0:_bData$header3.musicHeaderRenderer);const headerTitle=(0,_browseParsers.joinRunsText)(header===null||header===void 0||(_header$title=header.title)===null||_header$title===void 0?void 0:_header$title.runs);if(headerTitle){resolvedName=headerTitle;}const headerThumbs=header===null||header===void 0||(_header$thumbnail=header.thumbnail)===null||_header$thumbnail===void 0||(_header$thumbnail=_header$thumbnail.musicThumbnailRenderer)===null||_header$thumbnail===void 0||(_header$thumbnail=_header$thumbnail.thumbnail)===null||_header$thumbnail===void 0?void 0:_header$thumbnail.thumbnails;const bestBanner=(0,_browseParsers.pickBestThumbnail)(headerThumbs,1920);if(bestBanner){bannerUrl=bestBanner;avatarUrl=bestBanner;}const rawBio=(0,_browseParsers.joinRunsText)(header===null||header===void 0||(_header$description=header.description)===null||_header$description===void 0?void 0:_header$description.runs);if(rawBio){bio=rawBio;}const subBtn=header===null||header===void 0||(_header$subscriptionB=header.subscriptionButton)===null||_header$subscriptionB===void 0?void 0:_header$subscriptionB.subscribeButtonRenderer;subscriberCountText=(0,_browseParsers.joinRunsText)(subBtn===null||subBtn===void 0||(_subBtn$longSubscribe=subBtn.longSubscriberCountText)===null||_subBtn$longSubscribe===void 0?void 0:_subBtn$longSubscribe.runs)||(0,_browseParsers.joinRunsText)(subBtn===null||subBtn===void 0||(_subBtn$subscriberCou=subBtn.subscriberCountText)===null||_subBtn$subscriberCou===void 0?void 0:_subBtn$subscriberCou.runs)||undefined;monthlyListenersText=(0,_browseParsers.joinRunsText)(header===null||header===void 0||(_header$monthlyListen=header.monthlyListenerCount)===null||_header$monthlyListen===void 0?void 0:_header$monthlyListen.runs)||undefined;const parsed=(0,_browseParsers.parseArtistBrowsePayload)(bData,resolvedName);browseTracks=parsed.topTracks;songsBrowseId=parsed.songsBrowseId;songsBrowseParams=parsed.songsBrowseParams;albums=parsed.albums;singles=parsed.singles;relatedArtists=parsed.relatedArtists;}else{hadNetworkFailure=true;}}catch{hadNetworkFailure=true;}}if(songsBrowseId&&browseTracks.length>0){const expandedTracks=await getArtistTopTracks(songsBrowseId,songsBrowseParams,resolvedName,4000).catch(()=>[]);if(expandedTracks.length>0){browseTracks=expandedTracks;}}if(browseTracks.length>0){topTracks=browseTracks;}else{try{var _hooks$getSearchTrack2;const searchFn=(hooks===null||hooks===void 0||(_hooks$getSearchTrack2=hooks.getSearchTracks)===null||_hooks$getSearchTrack2===void 0?void 0:_hooks$getSearchTrack2.call(hooks))||searchTracks;const rawTracks=await searchFn(resolvedName);topTracks=(rawTracks||[]).filter(t=>(0,_trackMetadata.isValidMusicTrack)(t,{allowShort:true}));}catch{hadNetworkFailure=true;topTracks=[];}}const hasProfileData=Boolean(topTracks.length>0||albums.length>0||singles.length>0||bio);if(!hasProfileData&&hadNetworkFailure){throw new Error('Não foi possível carregar os dados do artista.');}if(!avatarUrl&&topTracks.length>0){avatarUrl=topTracks[0].thumbnailUrl;}if(!bannerUrl&&avatarUrl){bannerUrl=avatarUrl;}const statDetail=monthlyListenersText||(searchArtistMeta!==null&&searchArtistMeta!==void 0&&searchArtistMeta.subtitle&&searchArtistMeta.subtitle.toLowerCase()!=='artista'?searchArtistMeta.subtitle.replace(/^artista\s*[•·-]\s*/i,'').trim():undefined)||subscriberCountText;const subtitle=statDetail?`Artista • ${statDetail}`:'Artista';const profile={name:resolvedName,channelId:resolvedChannelId,avatarUrl,bannerUrl,subtitle,...(bio?{bio}:{}),...(subscriberCountText?{subscriberCountText}:{}),monthlyListenersText:monthlyListenersText||subscriberCountText||'Artista',...(songsBrowseId?{songsBrowseId}:{}),...(songsBrowseParams?{songsBrowseParams}:{}),topTracks:topTracks.slice(0,50),albums,singles,...(relatedArtists.length>0?{relatedArtists}:{})};if(hasProfileData){caches.artistProfile.set(initialCacheKey,profile);if(resolvedChannelId){caches.artistProfile.set(`${cleanName.toLowerCase()}::${resolvedChannelId}`,profile);}}return profile;}function clearArtistAndAlbumCaches(){caches.artistProfile.clear();caches.artistTopTracks.clear();caches.albumDetail.clear();}return{getArtistTopTracks,getAlbumDetail,getArtistProfile,clearArtistAndAlbumCaches};}
},
"src/use-cases/directLink.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.DEFAULT_DIRECT_LINK_BUDGET_MS=void 0;exports.createResolveDirectLinkUseCase=createResolveDirectLinkUseCase;exports.expandSingleArtistWithSimilar=expandSingleArtistWithSimilar;exports.extractDirectMediaId=extractDirectMediaId;var _trackMetadata=require("src/contract/trackMetadata.ts");var _providerMetadata=require("src/parsers/providerMetadata.ts");var _innerTubeClient=require("src/infra/innerTubeClient.ts");var _browseParsers=require("src/parsers/browseParsers.ts");var _radioParsers=require("src/parsers/radioParsers.ts");var _extractAudioStream=require("src/use-cases/extractAudioStream.ts");var _searchParsers=require("src/parsers/searchParsers.ts");const YOUTUBE_VIDEO_ID_REGEX=/^[a-zA-Z0-9_-]{11}$/;const YOUTUBE_ALLOWED_HOSTS=new Set(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be','www.youtu.be']);const YOUTUBE_BARE_HOST_PREFIX_REGEX=/^(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\//i;function extractDirectMediaId(input){const trimmed=(input||'').trim();if(!trimmed||/\s/.test(trimmed))return null;let candidateUrl=trimmed;if(!/^https?:\/\//i.test(candidateUrl)){if(!YOUTUBE_BARE_HOST_PREFIX_REGEX.test(candidateUrl)){return null;}candidateUrl=`https://${candidateUrl}`;}let parsed;try{parsed=new URL(candidateUrl);}catch{return null;}if(parsed.protocol!=='http:'&&parsed.protocol!=='https:'){return null;}const host=parsed.hostname.toLowerCase();if(!YOUTUBE_ALLOWED_HOSTS.has(host)){return null;}const segments=parsed.pathname.split('/').filter(Boolean);let videoId=null;if(host==='youtu.be'||host==='www.youtu.be'){videoId=segments.length===1?segments[0]:null;}else if(segments.length===1&&segments[0].toLowerCase()==='watch'){videoId=parsed.searchParams.get('v');}else if(segments.length>=2&&['shorts','live','embed','v'].includes(segments[0].toLowerCase())){videoId=segments[1];}return videoId&&YOUTUBE_VIDEO_ID_REGEX.test(videoId)?videoId:null;}function cleanArtistSeedName(raw){if(!raw||(0,_providerMetadata.isProviderGenericArtistName)(raw))return'';return raw.replace(/\s*-\s*Topic$/i,'').replace(/\s+/g,' ').trim();}function pickBestArtistMatch(candidates,seed,strict){const valid=(candidates||[]).filter(a=>{var _a$name;return Boolean((a===null||a===void 0?void 0:a.id)&&(a===null||a===void 0||(_a$name=a.name)===null||_a$name===void 0?void 0:_a$name.trim()));});if(valid.length===0)return null;const exactOrStrong=valid.find(a=>(0,_searchParsers.artistMatchesInferred)(a.name,seed));if(exactOrStrong)return exactOrStrong;if(strict)return null;const seedIsTribute=_searchParsers.TRIBUTE_OR_COVER_REGEX.test(seed);return valid.find(a=>seedIsTribute||!_searchParsers.TRIBUTE_OR_COVER_REGEX.test(a.name))||null;}async function expandSingleArtistWithSimilar(artists,postYtmBrowse,timeoutMs=5000){var _artists$;if(artists.length!==1||!((_artists$=artists[0])!==null&&_artists$!==void 0&&(_artists$=_artists$.id)!==null&&_artists$!==void 0&&_artists$.startsWith('UC'))){return artists;}try{const bData=await postYtmBrowse(artists[0].id,undefined,timeoutMs);if(!bData)return artists;const parsed=(0,_browseParsers.parseArtistBrowsePayload)(bData,artists[0].name);if(parsed.relatedArtists.length===0)return artists;const merged=[artists[0]];const seenIds=new Set([artists[0].id]);const seenNames=new Set([(0,_searchParsers.normalizeArtistKey)(artists[0].name)]);for(const similar of parsed.relatedArtists){if(merged.length>=_searchParsers.DEFAULT_ARTIST_SEARCH_LIMIT)break;const normName=(0,_searchParsers.normalizeArtistKey)(similar.name);if(!similar.id||!normName||seenIds.has(similar.id)||seenNames.has(normName)){continue;}seenIds.add(similar.id);seenNames.add(normName);merged.push(similar);}return merged;}catch{return artists;}}const OFFICIAL_VIDEO_TAG_STRIP_REGEX=/\s*(?:\((?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|visualizer|audio|hd|4k|hq|clipe\s*oficial|v[íi]deo\s*oficial|[áa]udio\s*oficial)\)|\[(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|visualizer|audio|hd|4k|hq|clipe\s*oficial|v[íi]deo\s*oficial|[áa]udio\s*oficial)\])/gi;const MAX_ATV_DURATION_DIFF_SEC=15;const DIRECT_LINK_UNAVAILABLE_MESSAGE='Não foi possível carregar esta música a partir do link informado. Verifique se ele está correto e disponível.';const DEFAULT_DIRECT_LINK_BUDGET_MS=exports.DEFAULT_DIRECT_LINK_BUDGET_MS=10_000;const PRIMARY_PLAYER_TIMEOUT_MS=3_500;const FALLBACK_METADATA_TIMEOUT_MS=3_000;const ATV_SEARCH_TIMEOUT_MS=1_800;const ENRICHMENT_TIMEOUT_MS=3_500;const RELATED_ARTISTS_TIMEOUT_MS=2_000;const BROWSE_SIMILAR_TIMEOUT_MS=2_000;const MIN_STAGE_BUDGET_MS=350;function withTimeout(promise,timeoutMs,fallbackValue){if(timeoutMs<=0){promise.catch(()=>undefined);return Promise.resolve(fallbackValue);}return new Promise(resolve=>{var _unref,_ref;let settled=false;const timer=setTimeout(()=>{if(!settled){settled=true;resolve(fallbackValue);}},timeoutMs);(_unref=(_ref=timer).unref)===null||_unref===void 0||_unref.call(_ref);promise.then(value=>{if(!settled){settled=true;clearTimeout(timer);resolve(value);}},()=>{if(!settled){settled=true;clearTimeout(timer);resolve(fallbackValue);}});});}function withTimeoutReject(promise,timeoutMs,errorMessage){if(timeoutMs<=0){promise.catch(()=>undefined);return Promise.reject(new Error(errorMessage));}return new Promise((resolve,reject)=>{var _unref2,_ref2;let settled=false;const timer=setTimeout(()=>{if(!settled){settled=true;reject(new Error(errorMessage));}},timeoutMs);(_unref2=(_ref2=timer).unref)===null||_unref2===void 0||_unref2.call(_ref2);promise.then(value=>{if(!settled){settled=true;clearTimeout(timer);resolve(value);}},err=>{if(!settled){settled=true;clearTimeout(timer);reject(err);}});});}async function tryResolveAtvCounterpart(primaryTrack,postYtmSearch,timeoutMs=ATV_SEARCH_TIMEOUT_MS){if(!postYtmSearch||timeoutMs<MIN_STAGE_BUDGET_MS)return primaryTrack;if((0,_providerMetadata.isProviderGenericArtistName)(primaryTrack.artist))return primaryTrack;const rawTitleWithoutOfficial=(primaryTrack.title||'').replace(/\s*\|\s*.*$/,'').replace(OFFICIAL_VIDEO_TAG_STRIP_REGEX,'').trim();if(!rawTitleWithoutOfficial||(0,_searchParsers.queryRequestsVideoVariant)(rawTitleWithoutOfficial)){return primaryTrack;}const meta=(0,_trackMetadata.extractTrackMetadata)(primaryTrack.title,primaryTrack.artist);const targetTitleNorm=(0,_searchParsers.normalizeArtistForMatch)(meta.cleanTitle||'');const targetArtist=cleanArtistSeedName(meta.primaryArtist||primaryTrack.artist);if(!targetTitleNorm||!targetArtist)return primaryTrack;try{const data=await withTimeout(postYtmSearch(`${targetArtist} ${meta.cleanTitle}`,_innerTubeClient.YTM_SONGS_SEARCH_PARAMS,timeoutMs),timeoutMs,null);if(!data)return primaryTrack;const candidates=(0,_searchParsers.parseYtmSearchTracksResponse)(data,new Set(),{kind:'song'}).tracks.slice(0,5);for(const atv of candidates){const atvMeta=(0,_trackMetadata.extractTrackMetadata)(atv.title,atv.artist);const atvTitleNorm=(0,_searchParsers.normalizeArtistForMatch)(atvMeta.cleanTitle||atv.title);if(atvTitleNorm!==targetTitleNorm)continue;const artistMatched=(0,_searchParsers.artistCandidateMatchesQuery)(atv.artist,targetArtist)||(0,_searchParsers.artistCandidateMatchesQuery)(atvMeta.primaryArtist||'',targetArtist);if(!artistMatched)continue;if(atv.duration>0&&primaryTrack.duration>0&&Math.abs(atv.duration-primaryTrack.duration)>MAX_ATV_DURATION_DIFF_SEC){continue;}return atv;}}catch{}return primaryTrack;}function createResolveDirectLinkUseCase({getAudioStream,hasMockedAudioStream,getCachedStream,cacheStream,postPlayer,fetchOEmbed,postYtmNext,getRelatedTracks,hasMockedRelatedTracks,searchArtists,postYtmBrowse,postYtmSearch,budgetMs=DEFAULT_DIRECT_LINK_BUDGET_MS}){function buildTrackFromStream(videoId,stream){const initialId=stream.videoId||videoId;const duration=Math.max(0,Math.floor(stream.duration||0));return{id:initialId,title:stream.title||'Faixa Desconhecida',artist:stream.artist||'Artista Desconhecido',duration,formattedDuration:(0,_trackMetadata.formatDurationSeconds)(duration),thumbnailUrl:stream.thumbnailUrl||`https://i.ytimg.com/vi/${initialId}/hqdefault.jpg`};}async function resolveInitialTrack(videoId,remainingMs){var _nextData$contents,_tabs$;if(hasMockedAudioStream!==null&&hasMockedAudioStream!==void 0&&hasMockedAudioStream()||!postPlayer){const metadataBudget=Math.min(6_000,remainingMs());try{const stream=await withTimeoutReject(Promise.resolve().then(()=>getAudioStream(videoId)),metadataBudget,'Direct link metadata timeout');return{initialTrack:buildTrackFromStream(videoId,stream),prefetchedRelated:null};}catch{throw new Error(DIRECT_LINK_UNAVAILABLE_MESSAGE);}}const cached=getCachedStream===null||getCachedStream===void 0?void 0:getCachedStream(videoId);if(cached){return{initialTrack:buildTrackFromStream(videoId,cached),prefetchedRelated:null};}const primaryTimeout=Math.min(PRIMARY_PLAYER_TIMEOUT_MS,remainingMs());if(primaryTimeout>=MIN_STAGE_BUDGET_MS){var _pData$playabilitySta;const pData=await withTimeout(Promise.resolve().then(()=>postPlayer(videoId,primaryTimeout)).catch(()=>null),primaryTimeout,null);const videoDetails=pData===null||pData===void 0?void 0:pData.videoDetails;const playabilityStatus=pData===null||pData===void 0||(_pData$playabilitySta=pData.playabilityStatus)===null||_pData$playabilitySta===void 0?void 0:_pData$playabilitySta.status;if(playabilityStatus!=='ERROR'&&typeof(videoDetails===null||videoDetails===void 0?void 0:videoDetails.title)==='string'&&videoDetails.title.trim()){if(cacheStream&&playabilityStatus==='OK'){try{cacheStream(videoId,(0,_extractAudioStream.parseInnerTubeAudioStream)(videoId,pData));}catch{}}const title=videoDetails.title.trim();const duration=Math.max(0,parseInt(videoDetails.lengthSeconds||'0',10)||0);const artist=(0,_providerMetadata.resolveStreamArtist)(videoDetails.author,title,videoDetails.shortDescription);return{initialTrack:{id:videoId,title,artist,duration,formattedDuration:(0,_trackMetadata.formatDurationSeconds)(duration),thumbnailUrl:`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`},prefetchedRelated:null};}}const fallbackTimeout=Math.min(FALLBACK_METADATA_TIMEOUT_MS,remainingMs());if(fallbackTimeout<150){throw new Error(DIRECT_LINK_UNAVAILABLE_MESSAGE);}const[oembedSettled,nextSettled]=await Promise.allSettled([fetchOEmbed?withTimeout(Promise.resolve().then(()=>fetchOEmbed(videoId,fallbackTimeout)).catch(()=>null),fallbackTimeout,null):Promise.resolve(null),postYtmNext?withTimeout(Promise.resolve().then(()=>postYtmNext(videoId,undefined,fallbackTimeout)).catch(()=>null),fallbackTimeout,null):Promise.resolve(null)]);const oembed=oembedSettled.status==='fulfilled'?oembedSettled.value:null;const nextData=nextSettled.status==='fulfilled'?nextSettled.value:null;const tabs=nextData===null||nextData===void 0||(_nextData$contents=nextData.contents)===null||_nextData$contents===void 0||(_nextData$contents=_nextData$contents.singleColumnMusicWatchNextResultsRenderer)===null||_nextData$contents===void 0||(_nextData$contents=_nextData$contents.tabbedRenderer)===null||_nextData$contents===void 0||(_nextData$contents=_nextData$contents.watchNextTabbedResultsRenderer)===null||_nextData$contents===void 0?void 0:_nextData$contents.tabs;const currentTab=tabs===null||tabs===void 0||(_tabs$=tabs[0])===null||_tabs$===void 0||(_tabs$=_tabs$.tabRenderer)===null||_tabs$===void 0||(_tabs$=_tabs$.content)===null||_tabs$===void 0||(_tabs$=_tabs$.musicQueueRenderer)===null||_tabs$===void 0||(_tabs$=_tabs$.content)===null||_tabs$===void 0||(_tabs$=_tabs$.playlistPanelRenderer)===null||_tabs$===void 0?void 0:_tabs$.contents;const parsedNext=currentTab?(0,_radioParsers.parsePlaylistPanelItems)(currentTab,videoId):null;const seedTrack=parsedNext===null||parsedNext===void 0?void 0:parsedNext.seedTrack;const oembedTitle=typeof(oembed===null||oembed===void 0?void 0:oembed.title)==='string'?oembed.title.trim():'';if(!oembedTitle&&!seedTrack){throw new Error(DIRECT_LINK_UNAVAILABLE_MESSAGE);}const oembedArtist=oembedTitle?(0,_providerMetadata.resolveStreamArtist)(oembed===null||oembed===void 0?void 0:oembed.author_name,oembedTitle,null):'';const title=oembedTitle||seedTrack.title;const artist=seedTrack!==null&&seedTrack!==void 0&&seedTrack.artist&&!(0,_providerMetadata.isProviderGenericArtistName)(seedTrack.artist)?(0,_providerMetadata.pickPreferredTrackArtist)(seedTrack.artist,oembedArtist,{trackTitle:seedTrack.title,streamTitle:oembedTitle||undefined,streamAuthor:oembed===null||oembed===void 0?void 0:oembed.author_name,isOfficialArtTrack:false}):oembedArtist||(seedTrack===null||seedTrack===void 0?void 0:seedTrack.artist)||'Artista Desconhecido';const duration=Math.max(0,Math.floor((seedTrack===null||seedTrack===void 0?void 0:seedTrack.duration)||0));const thumbnailUrl=(seedTrack===null||seedTrack===void 0?void 0:seedTrack.thumbnailUrl)||`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;return{initialTrack:{id:videoId,title,artist,duration,formattedDuration:(0,_trackMetadata.formatDurationSeconds)(duration),thumbnailUrl},prefetchedRelated:parsedNext&&parsedNext.tracks.length>0?parsedNext.tracks:null};}return async function resolveDirectLink(videoId){var _artists$2;const deadline=Date.now()+budgetMs;const remainingMs=()=>Math.max(0,deadline-Date.now());const{initialTrack,prefetchedRelated}=await resolveInitialTrack(videoId,remainingMs);const remForAtv=remainingMs();const primaryTrack=remForAtv>=2_200?await tryResolveAtvCounterpart(initialTrack,postYtmSearch,Math.min(ATV_SEARCH_TIMEOUT_MS,remForAtv-1_200)):initialTrack;const resolvedId=primaryTrack.id;const extractedMeta=(0,_trackMetadata.extractTrackMetadata)(primaryTrack.title,primaryTrack.artist);const titleDashParts=(primaryTrack.title||'').split(_searchParsers.TITLE_DASH_SEPARATOR_REGEX);const rightSideTitleCandidate=titleDashParts.length>=2?cleanArtistSeedName(titleDashParts[1].replace(/\s*[\(\[].*?[\)\]]/g,'')):'';const channelArtistSeed=cleanArtistSeedName(primaryTrack.artist);const isCompactedChannelHandle=/(?:vevo|official)$/i.test(channelArtistSeed)||channelArtistSeed.length>=6&&!/\s/.test(channelArtistSeed);const primarySeeds=[];const primarySeedKeys=new Set();const addPrimarySeed=(rawName,strict)=>{const cleaned=cleanArtistSeedName(rawName);const key=(0,_searchParsers.normalizeArtistKey)(cleaned);if(!key||_searchParsers.GENERIC_ARTIST_NAME_REGEX.test(cleaned)||primarySeedKeys.has(key)){return;}primarySeedKeys.add(key);primarySeeds.push({name:cleaned,strict});};addPrimarySeed(channelArtistSeed,!isCompactedChannelHandle);addPrimarySeed(extractedMeta.primaryArtist||'',true);if(rightSideTitleCandidate){addPrimarySeed(rightSideTitleCandidate,true);}const canReusePrefetchedRelated=Boolean(prefetchedRelated&&resolvedId===initialTrack.id&&!(hasMockedRelatedTracks!==null&&hasMockedRelatedTracks!==void 0&&hasMockedRelatedTracks()));const enrichBudget=Math.min(ENRICHMENT_TIMEOUT_MS,remainingMs());let rawRelated=[];let primaryArtistBatches=[];if(enrichBudget>=MIN_STAGE_BUDGET_MS){const relatedPromise=canReusePrefetchedRelated?Promise.resolve(prefetchedRelated):withTimeout(Promise.resolve().then(()=>getRelatedTracks(resolvedId,primaryTrack.title,primaryTrack.artist,enrichBudget)).catch(()=>[]),enrichBudget,[]);const primaryArtistPromises=primarySeeds.map(({name})=>withTimeout(Promise.resolve().then(()=>searchArtists(name,4,enrichBudget)).catch(()=>[]),enrichBudget,[]));const[relatedSettled,...primaryArtistSettled]=await Promise.allSettled([relatedPromise,...primaryArtistPromises]);rawRelated=relatedSettled.status==='fulfilled'?relatedSettled.value||[]:[];primaryArtistBatches=primaryArtistSettled.map(res=>res.status==='fulfilled'?res.value||[]:[]);}else if(canReusePrefetchedRelated){rawRelated=prefetchedRelated;}const seenIds=new Set([primaryTrack.id]);const uniqueRelated=[];for(const item of rawRelated){if(!(item!==null&&item!==void 0&&item.id)||seenIds.has(item.id))continue;seenIds.add(item.id);uniqueRelated.push(item);}const relatedArtistCounts=new Map();for(const item of uniqueRelated){const itemMeta=(0,_trackMetadata.extractTrackMetadata)(item.title,item.artist);const candidateName=cleanArtistSeedName(itemMeta.primaryArtist||item.artist);const key=(0,_searchParsers.normalizeArtistKey)(candidateName);if(!key||primarySeedKeys.has(key)||_searchParsers.GENERIC_ARTIST_NAME_REGEX.test(candidateName)){continue;}const existing=relatedArtistCounts.get(key);if(existing){existing.count+=1;}else{relatedArtistCounts.set(key,{name:candidateName,count:1});}}const relatedSeeds=Array.from(relatedArtistCounts.values()).sort((a,b)=>b.count-a.count).slice(0,6).map(entry=>entry.name);const remRelatedArtists=remainingMs();let relatedArtistBatches=[];if(relatedSeeds.length>0&&remRelatedArtists>=MIN_STAGE_BUDGET_MS){const relatedArtistsTimeout=Math.min(RELATED_ARTISTS_TIMEOUT_MS,remRelatedArtists);const settledRelatedArtists=await Promise.allSettled(relatedSeeds.map(seed=>withTimeout(Promise.resolve().then(()=>searchArtists(seed,4,relatedArtistsTimeout)).catch(()=>[]),relatedArtistsTimeout,[])));relatedArtistBatches=settledRelatedArtists.map(res=>res.status==='fulfilled'?res.value||[]:[]);}const artists=[];const seenArtistIds=new Set();const seenArtistNames=new Set();const appendArtist=candidate=>{var _candidate$name;if(!(candidate!==null&&candidate!==void 0&&candidate.id)||!((_candidate$name=candidate.name)!==null&&_candidate$name!==void 0&&_candidate$name.trim()))return;if(artists.length>=_searchParsers.DEFAULT_ARTIST_SEARCH_LIMIT)return;const normName=(0,_searchParsers.normalizeArtistKey)(candidate.name);if(!normName||seenArtistIds.has(candidate.id)||seenArtistNames.has(normName)){return;}seenArtistIds.add(candidate.id);seenArtistNames.add(normName);artists.push(candidate);};primarySeeds.forEach(({name,strict},idx)=>{appendArtist(pickBestArtistMatch(primaryArtistBatches[idx]||[],name,strict));});relatedSeeds.forEach((seed,idx)=>{appendArtist(pickBestArtistMatch(relatedArtistBatches[idx]||[],seed,true));});const remBrowse=remainingMs();const expandedArtists=artists.length===1&&(_artists$2=artists[0])!==null&&_artists$2!==void 0&&(_artists$2=_artists$2.id)!==null&&_artists$2!==void 0&&_artists$2.startsWith('UC')&&remBrowse>=MIN_STAGE_BUDGET_MS?await withTimeout(expandSingleArtistWithSimilar(artists,postYtmBrowse,Math.min(BROWSE_SIMILAR_TIMEOUT_MS,remBrowse)),Math.min(BROWSE_SIMILAR_TIMEOUT_MS,remBrowse),artists):artists;return{tracks:[primaryTrack,...uniqueRelated],artists:expandedArtists,continuationToken:null};};}
},
"src/use-cases/externalImport.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.SPOTIFY_SOURCE_ID=exports.SPOTIFY_LIKED_SONGS_ID=exports.SPOTIFY_IMPORT_SOURCE=exports.SPOTIFY_IMPORT_SCRIPT_CODE=void 0;exports.createExternalImportUseCases=createExternalImportUseCases;var _externalImportIcons=require("src/use-cases/externalImportIcons.ts");const SPOTIFY_SOURCE_ID=exports.SPOTIFY_SOURCE_ID='spotify';const SPOTIFY_LIKED_SONGS_ID=exports.SPOTIFY_LIKED_SONGS_ID='__liked_songs__';const SPOTIFY_IMPORT_SOURCE=exports.SPOTIFY_IMPORT_SOURCE={id:SPOTIFY_SOURCE_ID,name:'Spotify',description:'Importe suas playlists públicas, privadas e Músicas Curtidas.',loginUrl:'https://accounts.spotify.com/pt-BR/login?continue=https%3A%2F%2Fopen.spotify.com%2F',readyUrlPrefixes:['https://open.spotify.com/'],userAgent:'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',iconBase64:_externalImportIcons.SPOTIFY_ICON_BASE64};const SPOTIFY_IMPORT_SCRIPT_CODE=exports.SPOTIFY_IMPORT_SCRIPT_CODE=`(function(){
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
})();`;function createExternalImportUseCases(){async function getExternalImportSources(){return[{...SPOTIFY_IMPORT_SOURCE,readyUrlPrefixes:[...SPOTIFY_IMPORT_SOURCE.readyUrlPrefixes]}];}async function getExternalImportScript(sourceId){if(typeof sourceId!=='string'||sourceId.trim()!==SPOTIFY_SOURCE_ID){return null;}return{sourceId:SPOTIFY_SOURCE_ID,scriptCode:SPOTIFY_IMPORT_SCRIPT_CODE};}return{getExternalImportSources,getExternalImportScript};}
},
"src/use-cases/externalImportIcons.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.SPOTIFY_ICON_BASE64=void 0;const SPOTIFY_ICON_BASE64=exports.SPOTIFY_ICON_BASE64='iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAABIfSURBVHhe7V19lFzlWV8i2qrYYttISOZ93t00pSX2aEuwtFRJgYOipVohAQ/Z3ffjzu4mLQngsVKqsPRDPAWKtForLVD1qClUorGt0FaJFJNTqUma7M79vjObzVcTIKXHpBCScj3Pc+dOZt6d3Z3Zmdmd/fid8/tnPt577/N+PZ/v7ehYwAImAi+Ic8FXK5kvrwJX9DBX/iFz5MeZLe8DVz0AtniAOfLT4Io7wBMbWaCuZ1H2N9i+vjeff7D/58z2FjABVv1v/09DIC/iobUBAvVl8OT3wJPPgafiztG+uPPwQNx5ZH3CH5Sx/LNDAzEfycbgyNPgqwPgq6d5qD4Hvupevn/gLeY15z2WR/2v5wX9QR7qh8BXAQ91IkgU9mhfzCMrxg4AV6JQayP+1lcxz1tx5/7+Unvgq1MQqN0Q6vt4wXofdrh5P/MGLFK/zgL9IAT6MI5aFBIvZBNhmwJtFrFT9vXFXUfWx3y0L4ZAe5DXn2JB9pfN+5ubwCUmsrp5pLfzfVlaNnCUjhHUdNCVtFR1HV2PHXEaImsri6yrzFueGxjsWASRsnhk5Tp/MBB3HuiPwW3hSK+XvkqWvP19MUR6Gw/Vb5uPMGsBkbqGR9ZOGu37+sY+fDvRlXHnwX4aIDxvfR1seZH5PLMGfLfohMh6NH2gMQ/bzsSOODyAnXCah9a9i7etPcd8vrYGuDLL89kXcNS31VJTD20Z80DHXc9tiCGyHMiJK83nbDvwbeJcCPQ/0XJTsOghxjzYbKMtaW/ADZsF+hPmM7cNeK7nnThSaMTUo7PPBuJAwtnwPM4G/cSSXWqx+fwzCm7La3nBOo7r/ZwY9RMQ1Vae18Gyvb2/YsphRgC2+DAaNWREzXHhE3FJwoGWt34I3+++wpTHtILZ8jbU69F9MC+EnxI3aFSpC9ZJGOq5xpTLtIAN995OWk6gx97gfCB2wkgWZ/5p2Cveb8qnpYDh3pvQdwP+PBV+ymInwIj1cmZP72WmnFoC2NO7hixFXHbMG5qPxE5Ax15k/ZDv7LnQlFdTAXvkRVCwXp4zOn6zmG7Mgfb5bnGuKbemAPbe+IsQ6AK5FRaEP5Y2qqgbYuaIb5iyawrAFls7j25YEP4kREOU5Xo/ZsqvIbBc7waycKtccIGVRP8RL1ivZoZ732XKcUoATy3nof4xhQarXHCBBnE/ONAfM1fmVsVNCHmCLZ4klXNh6amduB88j0uRuMuUZ10AR1yHlu6cc65NA0lND/VJNtT7ZlOuNWGFv/E1zJZ50nGrXGCBkxCXoiPrcRY8bsq2JsCw2NiUjTdNEQk1WY3oW0+zIM7k8wwkMdlD/UlIsJz4W/wu/X2asoLfoRMwb9HG19JsiqnSwyyMbLws132JKd8JgRll4IqDxQSn2okXxFycA8VcHCQGul0ZM0ceA1d64MhnWE5sYbZ8EFx1N+TEH6OWxTzVy3LyBu7Ja3HpS6jWgCPWcUdq5sibwZF/Co64H1z5d+DIJ5irdoIrRsGVJ1BJoM7CTsJw4r6+ZBmY4Ygc3gvLiSdNGU8I5qoNpPNXaXAMi6E72itoJMqD4MqnwVNfQKFhhgEvWBcutXve2BEPLjKv1Sh4Qbw24/Uuy3jWuzKe+APw1Z3gqa8wV+0GV75Isy7tFBxQ0z1TcFDSQBarzHuvjnhwEcsJt6a1H4WPcYBQv8QCdVdnXv3qeYe7f95scqaw4pBajAlgEKpN4KvN4Cuf0hyLyxjlJE2DgkF7gd37D+b9VQV3xdXk16jSkEma4pF1HBx5qdlOO2L1tsGzM6F+O4SqH3z9KOaOUs4pxrBxlLZouSruUT9mjl5q3tMY4K5NeZRVGjLZeXh9jGu42cZsAc5WCPWVEKrP8EDncDZT2iLO6ibPjOKS/kfmPVRgia8Wg6uO1+Jqxl5lrnwZ11+znVmJeHARL+j3YGdAqEJSJHCZalLACZURZotd5mUrwBwtyeqt0oBJXD9ZThzJ7Fjzs2Y7sx1oA0Go3w+R2gyBPk6zol6N0CRuxqGOM3b3283rlQC23Iqq3Jg/VyGNDFe+vMzPZsx25hI685rzSH8MQu2R/UF5rWPlUQs7j9JmfLt5DcIKf93rwBYv1ON0w9mCsWGzrbmIlcNrf4aH1o081NvJmERFpc5NO4mliO+YbRO4oy9HjaCe3iXrNq9PZDw9YTx0dTx4Ntunl0KYXcUC/bvM1+tRbQVPfR4cuRmDGMyVTzFH7ABbfI85YicSbPk/YItnmC2+DY7cAq78MjjiM8yVtzFPCnD1lbzQ/zYsYzKv2UrwwLoaQv2tUkdUkU01FrNHjldN7AJb3IFTxPzThDxjB5wEX93NHH0xuq9RLWWhNYACZr76D+bKCBx5gqpfUivZdCvg5/hAqBaWEytc8LvUJZG6L3CDTAeMK58HT+0BX24BHwsu1PUwMrASjTTzOZsJqlsL9TZatmucDfiMGUf+ltlWB3PE12pd/yuYWsJnNIZT5I5IXREYwC9kW+OvSf1MkUU+l5IrAp8Dr+WrEfDVVuarj2Lh3lsd/QvmczcD3Ff31Co7SuWxxZ2VLcSrz2a2yNNorvKnmkkP3QJBT4WpX+rQQKLbYw6Prw5BoLfg7MwE1opKITQG5sgdOFvH3IfBpKPEloo/d+Zu5OCIV5ql87YlsSSp2CFJTpN8BQL9DIT6I515/dYKgUwBWEJbiwGLM5U5Ilfx50yu97LEFB/7hzlLLEvC/QWXBF+d4qH+No+0Xnqg540VwqkRnZ66JLGgJ579uA8yW/6InJMpwFXdtfReQyyt12ZcYJza35Tl37UqDoCdge3izAj1UQitz6PGViHhSQC2uqYmjQjv11OVBhkl2eJIMH88VbrJxkhCRgGXxQXAlS+AJ12KCzjicZYTX2KuuBc3JnDER8ARm8ARG5HM7r2V2fJ25opPMlt+jnny78GWT5CK6ohRcCQlC5RvvjjFi0bi2Puqgdge7RloD4XqmyyyPlAh6XEAObm5po0Yl0JM7C2vuMGy/6Z0gJtUGyb1vvI55qntzFVfRHcw6c6+WpkZtt7QEcdnVdz9FJDGAVioLya1k+IA8lHw5BAGaKjzsVPSNMp6OwTd1tixOKpD/SwaYR1xR9X7xsBRPbEGbJfleq8vNcBs+RAFVKr8uGZS+K0v5r7+EoTWe6fbOCpHZnRgGffk7/BAf4L76j+Zp46l9kc9giJiwR52Ji7RobULfL1uedj9S+gDW5aTb+G++iQP9au4tNaaOZLIWvSXbpg5cnOjewDGc8GWgxWSaBNccLD/TehcY4H+LATKxv2j5GCrY2aQYYg5P7b8EdjyANjiFMnNVzULn9pBF44tbindIHPFV2tav8YhLjnMloXxpmhbAd3OfvbdEOq7qTNQqDgzanDBl56XXDDWlNPzabl31Zk4SqMdQGuaIyuNi9mAeHARjGSvgEg/wgJ1jCJj01BMTh2QK+sAdIg1sgRRsCEntlc83CxDV2Sdx0N1C4R6mDbfBtzOk5GWoJy8uXRxsMXDDW3Cidl/qp6EVDqmxhGd3BPv4E7v5cyXH2CuvIEOZXKERGJKCmkYrrgaAnkp96wLeUEsaamT7bG1PwWRvg4i62nauMntXOWZGyANdlv0la6JLt5G1VDUvyG0RlADKjUcd5yFAQ3m699kvroFU1XAU99ijrTBkc8xV56kbGJ0pJV7PFMW1UAqlMaikEQQmASwnw5zctXjzJOfZp6WnXl1ydIDH56SFTseMKUGIuup1PirZ6OdiLTcu3Jt6ULMFh9ttAPAFkknYKzYFtuxnoA5wsa4cUknT72j6BhDQyd13CUG2tg2U9L3iQVJHYY+Hdw8yxOxMETqqWPgqx3M15+FvLUWO79ColMEC+Tv8UgPJwGVKvdXD4uGGMZfSheAXG2OpJqIBkzRzUBqXgNWaV1E6xvjDWlno2LgqZcg0N8FX/0ZjPRd2rFt9dkVkq0DK7677nUQ6L0Nb9KosnoKDbEzh0RlbLW6Xp14NpDiFPuLJ2TRYFAupaAUsu+ukG6NwJrgRjfnxBknXiSPQApap21xaqp67awgzhA8ISvN+wn1s5C3NvFhsaRCyhMA7L7zWa4xtz0t044crmgYD69DQ6rhgEw9xFGUrukY0ULvJu4N6ExLmRRCJ9+hoYTTdxJ3b01En1U6M0J9DEL9112RNenZD3yveBsE6id1uTIMJjZTlZR15sivN2KMTUh0QxeyJZdv6h2l6ejIk+CIF8AW+8EWAdhyGBwxhERtCSN1zJGHwRb/B7Z8ldop23ypHbRKpygU2jeSjvgJz1uP8UC/x5RNCsiJ+xvdK0nZscUdZttoC9zZsCaUEuPEqKmgkFCP9uQr4MoAfPUN8OT93FcbKGva1+/E5Q9LYEm3r5I9jRkVi4c/dE7XXuu8Ljt7AbjivcxV12NmBHjqYebI/2auOpxmaNPZFfU63JAYE8D/0ozTX62IB6Bt4ImNjXQ0sejYy1QLyoMrr6g3LaUqiwccga/2gS/v46H6fdinljeigUyGlUc+dA5mZoOvLAjUw8yTOdLGcKYd7K8vvZD+R0H9V8ER/wW2fIzZwqbNF/fIBtTQCdNSMDGL2eJYPYlZ1UhqWqD2nO/2v8m8xrQh7jgLzwKFyLoJfP0k+OpEaoPUNIJRyDgjisZhw2mJRSZ2xDiJWQiwxb81ug/QiBvqudZseyaxPOoHHur1mMNDJ1/N0HmlE6YmIupJzq3KoqqXceWvmW23C2ipCvX9EOrD1BGJWth61pKcm6Sny5rS08djUUv4c7PtcmRGrTfASHIiOtaGUSzYVXeznPwr5sgvgiP+FmzxCNjib8CRfwGuHARP3gS+WoO+JhjJdmVGb20oKxsNIQitTZR0i/GAFncEeYwnS09HMFv+c0OqFurqkXWauepW3GyoU0N9JQv1beCrr4Arvw8eBubHOxG9zBlXnhmRbqhJ8QRqVeiQewYC9QWqeAmzqzKj9afKr/Cvfg1EVhYiy03Og2vNSTA1FWgg+HDtJUpVSRtYkgOKJjdzxIu4MZecZmn1YuqEM/8/GdEQK52MnkSzaAQnp6yP8oBUyP5loazrqHq+TbyWR9atkLeONtPziSymz9RWolRXkd4kpNDdVDISpsKyVETax3xFmW8Mgywj2S7zMccDZgnyUEfN9Arg4GM58Y/mtcYF1u3WXKbarqzIfNMvQWT9C+X4DHaMMfZMZHI9uqFluJzFMlXm9FxsXmdcTLlQu02ZZm/T0prXe3jB2rB4ePzzoJc5vZc36vVMSR1Zb6E2omlHFbQZcWlF9RNCXWChvrlajVszfD7EYq7UMk/Vd1QBAktymCOiZuwF7UhyTWNBSqg9CHQPegIwTg2e3ohaXE0W80Q8c1jH1LNF8Ehi2tCaMBXblaSh7adkqyNgi6PN8PlQu8XjajLD3Y3VIeD6RZ3Q4A21NTFOizGJBv1gJZYObOr9uCnPugFutotH+sRM+E5mJc8cWWbjMm7Kc0pgObF+Lm7IrSBF+ApWnPFqz5GqCWCLf8VzMef0UtQE0rGVQ+JPTPk1DHql4MLBreOz1Qe3ImDPuosgv3B08RimRxfjmwBbdXRximVD4jrKbmvAZT2nWH5491CLD+9OsXB8fZEzcXx9ilI+6XzthJl8gUMK6oSFV5jMzCtMUsznl/jwod4zGc4zCRgS1/FCdt68xgrwNVY72+Q1VilIRcW46tx/kdu/L9m1ZmxiVTsAdWCIiq8ybFFwe9pZ8SpD2bhzbToAAb7M06Kqw6ZkM88Ey1/mmc/amLppPmdbg15nm7ceS2q8GsiymAmmRy5E1mkeqHvO+2b7nAZcN7D6ESJrFy1LjZb3tJqVL3T+2qx+oXMFBgfLXmleTJJtp6Wp/JXmeespPFjEfIQ5AazEgbzugcjaQaWpM5QkS8QoWBoXDvRpCK2tLLKuMu95zgJPNWeBfpAH+lBaOZMcc9PCmYEZdfuKpUnoQAuUB3n9KcxTNe9v3oAq5gP9QR7qh8idiyVDaY4oWthUT1xnGiP+1kxfxDQTT52GQO+GUN/HC9b7cEaa9zOvgeVIvJB9B+XyB/oR8NWz4MqjtDmmibzlybrlTD9LCypceZpeJuGr7/BQ/yVEVndXlL3AvOYCJsHyY/2vx9Nx6Zh5V3Vj1jXz1F3MFveCqx4AVzzAbHkPuOpOcNQmFsgbMnl9GR5L2U4vk1hAm+L/ARR2ueUZXO3SAAAAAElFTkSuQmCC';
},
"src/use-cases/extractAudioStream.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.createExtractAudioStreamUseCase=createExtractAudioStreamUseCase;exports.createFallbackInstancesAudioStrategy=createFallbackInstancesAudioStrategy;exports.createInnerTubeAudioStrategy=createInnerTubeAudioStrategy;exports.parseInnerTubeAudioStream=parseInnerTubeAudioStream;var _mediaProvider=require("src/contract/mediaProvider.ts");var _providerMetadata=require("src/parsers/providerMetadata.ts");var _innerTubeClient=require("src/infra/innerTubeClient.ts");var _searchParsers=require("src/parsers/searchParsers.ts");function parseInnerTubeAudioStream(cleanId,pData){var _pData$playabilitySta,_pData$streamingData,_pData$videoDetails,_pData$videoDetails2,_pData$videoDetails3,_pData$videoDetails4,_pData$videoDetails5,_pData$videoDetails6,_pData$videoDetails7;if(((_pData$playabilitySta=pData.playabilityStatus)===null||_pData$playabilitySta===void 0?void 0:_pData$playabilitySta.status)!=='OK'){var _pData$playabilitySta2,_pData$playabilitySta3;throw new Error(`Status do player InnerTube: ${((_pData$playabilitySta2=pData.playabilityStatus)===null||_pData$playabilitySta2===void 0?void 0:_pData$playabilitySta2.status)||'ERRO'} (${((_pData$playabilitySta3=pData.playabilityStatus)===null||_pData$playabilitySta3===void 0?void 0:_pData$playabilitySta3.reason)||'sem razão'})`);}const audioFormats=((_pData$streamingData=pData.streamingData)===null||_pData$streamingData===void 0||(_pData$streamingData=_pData$streamingData.adaptiveFormats)===null||_pData$streamingData===void 0?void 0:_pData$streamingData.filter(f=>f.mimeType&&f.mimeType.includes('audio')&&Boolean(f.url)))||[];if(audioFormats.length===0){throw new Error('Nenhum formato de áudio direto disponível no InnerTube');}const selected=audioFormats.find(f=>f.itag===140)||audioFormats.find(f=>{var _f$mimeType;return(_f$mimeType=f.mimeType)===null||_f$mimeType===void 0?void 0:_f$mimeType.includes('audio/mp4');})||audioFormats[0];if(!selected||!selected.url){throw new Error('URL de áudio não encontrada nos formatos InnerTube');}const durationSec=parseInt(((_pData$videoDetails=pData.videoDetails)===null||_pData$videoDetails===void 0?void 0:_pData$videoDetails.lengthSeconds)||'0',10);const parsedContentLength=selected.contentLength?Number(selected.contentLength):NaN;const contentLength=Number.isFinite(parsedContentLength)&&parsedContentLength>0?parsedContentLength:undefined;return{videoId:cleanId,title:((_pData$videoDetails2=pData.videoDetails)===null||_pData$videoDetails2===void 0?void 0:_pData$videoDetails2.title)||'Faixa Desconhecida',artist:(0,_providerMetadata.resolveStreamArtist)((_pData$videoDetails3=pData.videoDetails)===null||_pData$videoDetails3===void 0?void 0:_pData$videoDetails3.author,(_pData$videoDetails4=pData.videoDetails)===null||_pData$videoDetails4===void 0?void 0:_pData$videoDetails4.title,(_pData$videoDetails5=pData.videoDetails)===null||_pData$videoDetails5===void 0?void 0:_pData$videoDetails5.shortDescription),rawAuthor:(_pData$videoDetails6=pData.videoDetails)===null||_pData$videoDetails6===void 0?void 0:_pData$videoDetails6.author,isOfficialArtTrack:(0,_providerMetadata.isOfficialArtTrackDescription)((_pData$videoDetails7=pData.videoDetails)===null||_pData$videoDetails7===void 0?void 0:_pData$videoDetails7.shortDescription),duration:durationSec,thumbnailUrl:`https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,streamUrl:selected.url,mimeType:(selected.mimeType||'audio/mp4').split(';')[0],format:'m4a',bitrate:selected.bitrate||131072,...(contentLength!==undefined?{contentLength}:{}),userAgent:_innerTubeClient.INNERTUBE_USER_AGENT,headers:{..._innerTubeClient.INNERTUBE_STREAM_HEADERS}};}function createInnerTubeAudioStrategy(innerTube){return{name:'innertube-visionos',async extract(cleanId){const pData=await innerTube.postPlayer(cleanId);return parseInnerTubeAudioStream(cleanId,pData);}};}function createFallbackInstancesAudioStrategy(fallback){return{name:'fallback-instances',extract(cleanId){return fallback.fetchAudioStream(cleanId);}};}function createExtractAudioStreamUseCase({strategies,cache,onInvalidate}){const inFlightPromises=new Map();return{async execute(mediaId){const cleanId=(0,_searchParsers.extractVideoId)(mediaId);if(!cleanId){throw new Error(`ID de vídeo inválido: "${mediaId}"`);}const cached=cache.get(cleanId);if(cached){return cached;}const existingInFlight=inFlightPromises.get(cleanId);if(existingInFlight){return existingInFlight;}const requestPromise=(async()=>{const strategyErrors={};for(let idx=0;idx<strategies.length;idx++){const strategy=strategies[idx];try{const result=await strategy.extract(cleanId);cache.set(cleanId,result);return result;}catch(err){const isLast=idx===strategies.length-1;if(!isLast){console.warn(`[MediaProvider] Falha na estratégia "${strategy.name}" para "${cleanId}", acionando fallback:`,err instanceof Error?err.message:err);}if(err instanceof _mediaProvider.MediaProviderUnavailableError){Object.assign(strategyErrors,err.instanceErrors);}else{strategyErrors[strategy.name]=err instanceof Error?err.message:String(err);}}}throw new _mediaProvider.MediaProviderUnavailableError(strategyErrors);})();inFlightPromises.set(cleanId,requestPromise);try{return await requestPromise;}finally{if(inFlightPromises.get(cleanId)===requestPromise){inFlightPromises.delete(cleanId);}}},invalidateCache(mediaId){onInvalidate===null||onInvalidate===void 0||onInvalidate();if(!mediaId){cache.clear();inFlightPromises.clear();return;}const cleanId=(0,_searchParsers.extractVideoId)(mediaId);if(cleanId){cache.delete(cleanId);inFlightPromises.delete(cleanId);}},getCached(mediaId){const cleanId=(0,_searchParsers.extractVideoId)(mediaId);return cleanId?cache.get(cleanId):undefined;}};}
},
"src/use-cases/radioAndRelated.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.createRadioAndRelatedUseCases=createRadioAndRelatedUseCases;var _trackMetadata=require("src/contract/trackMetadata.ts");var _ttlCache=require("src/infra/ttlCache.ts");var _browseParsers=require("src/parsers/browseParsers.ts");var _radioParsers=require("src/parsers/radioParsers.ts");var _searchParsers=require("src/parsers/searchParsers.ts");const ARTIST_RADIO_ENDPOINT_CACHE_TTL_MS=30*60*1000;const ARTIST_RADIO_BUDGET_MS=11_000;const MIN_STAGE_BUDGET_MS=350;const NEXT_RADIO_TIMEOUT_MS=5_500;const RELATED_TAB_BROWSE_TIMEOUT_MS=3_000;const ARTIST_BROWSE_TIMEOUT_MS=4_500;const ARTIST_SEARCH_TIMEOUT_MS=3_500;function withTimeout(promise,timeoutMs,fallbackValue){if(timeoutMs<=0){promise.catch(()=>undefined);return Promise.resolve(fallbackValue);}return new Promise(resolve=>{var _unref,_ref;let settled=false;const timer=setTimeout(()=>{if(!settled){settled=true;resolve(fallbackValue);}},timeoutMs);(_unref=(_ref=timer).unref)===null||_unref===void 0||_unref.call(_ref);promise.then(value=>{if(!settled){settled=true;clearTimeout(timer);resolve(value);}},()=>{if(!settled){settled=true;clearTimeout(timer);resolve(fallbackValue);}});});}function extractNextContinuationToken(panel,parsedToken){var _panel$continuations,_panel$continuations2;return parsedToken||(panel===null||panel===void 0||(_panel$continuations=panel.continuations)===null||_panel$continuations===void 0||(_panel$continuations=_panel$continuations[0])===null||_panel$continuations===void 0||(_panel$continuations=_panel$continuations.nextRadioContinuationData)===null||_panel$continuations===void 0?void 0:_panel$continuations.continuation)||(panel===null||panel===void 0||(_panel$continuations2=panel.continuations)===null||_panel$continuations2===void 0||(_panel$continuations2=_panel$continuations2[0])===null||_panel$continuations2===void 0||(_panel$continuations2=_panel$continuations2.nextContinuationData)===null||_panel$continuations2===void 0?void 0:_panel$continuations2.continuation);}function extractPlaylistPanel(data){var _data$continuationCon,_data$contents;return(data===null||data===void 0||(_data$continuationCon=data.continuationContents)===null||_data$continuationCon===void 0?void 0:_data$continuationCon.playlistPanelContinuation)||(data===null||data===void 0||(_data$contents=data.contents)===null||_data$contents===void 0||(_data$contents=_data$contents.singleColumnMusicWatchNextResultsRenderer)===null||_data$contents===void 0||(_data$contents=_data$contents.tabbedRenderer)===null||_data$contents===void 0||(_data$contents=_data$contents.watchNextTabbedResultsRenderer)===null||_data$contents===void 0||(_data$contents=_data$contents.tabs)===null||_data$contents===void 0||(_data$contents=_data$contents[0])===null||_data$contents===void 0||(_data$contents=_data$contents.tabRenderer)===null||_data$contents===void 0||(_data$contents=_data$contents.content)===null||_data$contents===void 0||(_data$contents=_data$contents.musicQueueRenderer)===null||_data$contents===void 0||(_data$contents=_data$contents.content)===null||_data$contents===void 0?void 0:_data$contents.playlistPanelRenderer);}function createRadioAndRelatedUseCases({innerTube,searchTracks,searchArtists,getCachedStream}){const artistRadioSourceCache=(0,_ttlCache.createTtlCache)(ARTIST_RADIO_ENDPOINT_CACHE_TTL_MS);async function fetchRelatedTabCandidates(nextData,excludeId){const relatedBrowseId=(0,_radioParsers.extractRelatedTabBrowseId)(nextData);if(!relatedBrowseId||!innerTube.postYtmBrowse)return[];try{const browseData=await innerTube.postYtmBrowse(relatedBrowseId,undefined,RELATED_TAB_BROWSE_TIMEOUT_MS);return browseData?(0,_radioParsers.parseRelatedBrowseTracks)(browseData,excludeId):[];}catch{return[];}}async function getRelatedTracks(videoId,trackTitle,trackArtist,timeoutMs){const cleanId=(0,_searchParsers.extractVideoId)(videoId.trim())||videoId.trim();if(!cleanId)return[];const hasBudget=typeof timeoutMs==='number';let discoveredTitle=trackTitle;let discoveredArtist=trackArtist;if(!discoveredTitle||!discoveredArtist){const cached=getCachedStream(cleanId);if(cached){discoveredTitle=discoveredTitle||cached.title;discoveredArtist=discoveredArtist||cached.artist;}}let nextData=null;let rdamvmCandidates=[];try{if(!hasBudget||timeoutMs>150){nextData=await innerTube.postYtmNext(cleanId,undefined,hasBudget?Math.min(8000,timeoutMs):NEXT_RADIO_TIMEOUT_MS);if(nextData){const panel=extractPlaylistPanel(nextData);const parsed=(0,_radioParsers.parsePlaylistPanelItems)((panel===null||panel===void 0?void 0:panel.contents)||[],cleanId);if(parsed.seedTitle&&!discoveredTitle){discoveredTitle=parsed.seedTitle;}if(parsed.seedArtist&&!discoveredArtist){discoveredArtist=parsed.seedArtist;}rdamvmCandidates=parsed.candidates;}}}catch(err){console.warn('[InnerTube] Falha ao obter faixas relacionadas via next:',err);}const seedSongKey=discoveredTitle&&discoveredArtist?(0,_radioParsers.buildRecommendationSongKey)(discoveredTitle,discoveredArtist):undefined;if(hasBudget){return(0,_radioParsers.curateRecommendationTracks)(rdamvmCandidates,{excludeId:cleanId,excludeSongKey:seedSongKey||undefined,maxCount:_radioParsers.DEFAULT_RECOMMENDATION_POOL_SIZE,maxPerArtist:4});}const similarCandidates=nextData?await fetchRelatedTabCandidates(nextData,cleanId):[];const combined=(0,_radioParsers.curateRecommendationTracks)([...similarCandidates,...rdamvmCandidates],{excludeId:cleanId,excludeSongKey:seedSongKey||undefined,maxCount:_radioParsers.DEFAULT_RECOMMENDATION_POOL_SIZE,maxPerArtist:4});if(combined.length>0){return combined;}const hasExplicitMetadata=Boolean(discoveredTitle&&discoveredTitle.trim()||discoveredArtist&&discoveredArtist.trim());const meta=(0,_trackMetadata.extractTrackMetadata)(discoveredTitle,discoveredArtist);const validPrimaryArtist=meta.primaryArtist&&!/^artista(?:\s+desconhecido)?$/i.test(meta.primaryArtist)?meta.primaryArtist:'';try{const queries=[];if(validPrimaryArtist&&meta.cleanTitle&&meta.cleanTitle!=='Música'){queries.push(`${validPrimaryArtist} official audio`);queries.push(`${validPrimaryArtist} ${meta.cleanTitle}`);}else if(validPrimaryArtist){queries.push(`${validPrimaryArtist} official audio`);}else if(hasExplicitMetadata&&meta.cleanTitle){queries.push(`${meta.cleanTitle} official audio`);}else{queries.push(cleanId);}if(meta.secondaryArtist){queries.push(`${validPrimaryArtist||meta.cleanTitle} ${meta.secondaryArtist}`);}const fallbackCandidates=[];for(const q of queries){const results=await searchTracks(q).catch(()=>[]);for(const item of results){fallbackCandidates.push({track:item,tier:(0,_radioParsers.classifyRecommendationTier)(item)});}if(fallbackCandidates.length>=25)break;}return(0,_radioParsers.curateRecommendationTracks)(fallbackCandidates,{excludeId:cleanId,excludeSongKey:seedSongKey||undefined,maxCount:25,maxPerArtist:4});}catch{return[];}}async function getRelatedContent(videoId,trackTitle,trackArtist){const relatedTracks=await getRelatedTracks(videoId,trackTitle,trackArtist);const first=relatedTracks[0];return{videoId,relatedTracks,artistRadioPrompt:first?{title:`Rádio de ${first.artist}`,subtitle:'Descobertas e faixas similares',thumbnailUrl:first.thumbnailUrl}:undefined};}async function getTrackRadio(videoId,continuationToken,trackTitle,trackArtist){const cleanId=(0,_searchParsers.extractVideoId)(videoId.trim())||videoId.trim();if(!cleanId){return{seedId:'',title:'Rádio',tracks:[]};}try{const data=await innerTube.postYtmNext(cleanId,continuationToken,NEXT_RADIO_TIMEOUT_MS);if(data){const panel=extractPlaylistPanel(data);const parsed=(0,_radioParsers.parsePlaylistPanelItems)((panel===null||panel===void 0?void 0:panel.contents)||[],cleanId);const nextToken=extractNextContinuationToken(panel,parsed.continuationToken);const seedTitle=trackTitle||parsed.seedTitle;const seedArtist=trackArtist||parsed.seedArtist;const seedSongKey=seedTitle&&seedArtist?(0,_radioParsers.buildRecommendationSongKey)(seedTitle,seedArtist):undefined;const similarCandidates=!continuationToken?await fetchRelatedTabCandidates(data,cleanId):[];const tracks=(0,_radioParsers.curateRecommendationTracks)([...similarCandidates,...parsed.candidates],{excludeId:cleanId,excludeSongKey:seedSongKey||undefined,maxCount:_radioParsers.DEFAULT_RECOMMENDATION_POOL_SIZE,maxPerArtist:4});if(tracks.length>0){return{seedId:cleanId,title:'Rádio da Música',tracks,continuationToken:nextToken};}}}catch(err){console.warn('[Radio] Falha ao obter Track Radio via InnerTube:',err);}const fallbackTracks=await getRelatedTracks(cleanId,trackTitle,trackArtist);return{seedId:cleanId,title:'Rádio da Música',tracks:fallbackTracks};}async function resolveArtistRadioSource(cleanArtist,explicitChannelId,remainingMs){const trimmedChannelId=explicitChannelId===null||explicitChannelId===void 0?void 0:explicitChannelId.trim();const cacheKey=trimmedChannelId?`cid::${trimmedChannelId}`:`name::${(0,_searchParsers.normalizeArtistForMatch)(cleanArtist)}`;const cached=artistRadioSourceCache.get(cacheKey);if(cached)return cached;let resolvedChannelId=trimmedChannelId&&trimmedChannelId.startsWith('UC')?trimmedChannelId:undefined;if(!resolvedChannelId&&searchArtists){const searchTimeout=Math.min(ARTIST_SEARCH_TIMEOUT_MS,remainingMs());if(searchTimeout>=MIN_STAGE_BUDGET_MS){try{const matches=await withTimeout(searchArtists(cleanArtist,5,searchTimeout).catch(()=>[]),searchTimeout,[]);if(Array.isArray(matches)&&matches.length>0){var _best$id;const targetNorm=(0,_searchParsers.normalizeArtistForMatch)(cleanArtist);const best=matches.find(a=>(0,_searchParsers.normalizeArtistForMatch)(a.name)===targetNorm)||matches.find(a=>(0,_searchParsers.artistCandidateMatchesQuery)(a.name,cleanArtist));if(best!==null&&best!==void 0&&(_best$id=best.id)!==null&&_best$id!==void 0&&_best$id.startsWith('UC')){resolvedChannelId=best.id;}}}catch{}}}if(!resolvedChannelId||!innerTube.postYtmBrowse){return null;}const byChannelCached=artistRadioSourceCache.get(`cid::${resolvedChannelId}`);if(byChannelCached){artistRadioSourceCache.set(cacheKey,byChannelCached);return byChannelCached;}const browseTimeout=Math.min(ARTIST_BROWSE_TIMEOUT_MS,remainingMs());if(browseTimeout<MIN_STAGE_BUDGET_MS){return null;}try{var _parsedBrowse$topTrac;const bData=await withTimeout(innerTube.postYtmBrowse(resolvedChannelId,undefined,browseTimeout).catch(()=>null),browseTimeout,null);if(!bData)return null;const radioEndpoint=(0,_browseParsers.extractArtistRadioEndpoint)(bData)||undefined;const parsedBrowse=(0,_browseParsers.parseArtistBrowsePayload)(bData,cleanArtist);const fallbackSeedVideoId=(_parsedBrowse$topTrac=parsedBrowse.topTracks[0])===null||_parsedBrowse$topTrac===void 0?void 0:_parsedBrowse$topTrac.id;if(!radioEndpoint&&!fallbackSeedVideoId){return null;}const source={channelId:resolvedChannelId,radioEndpoint,fallbackSeedVideoId};artistRadioSourceCache.set(cacheKey,source);artistRadioSourceCache.set(`cid::${resolvedChannelId}`,source);return source;}catch{return null;}}async function getArtistRadio(artistName,channelId,trackTitle){var _source$radioEndpoint;const meta=(0,_trackMetadata.extractTrackMetadata)(trackTitle,artistName);const cleanArtist=(meta.primaryArtist&&meta.primaryArtist!=='Artista'?meta.primaryArtist:artistName).trim();if(!cleanArtist){return{seedId:channelId||'',title:'Rádio do Artista',tracks:[]};}const deadline=Date.now()+ARTIST_RADIO_BUDGET_MS;const remainingMs=()=>Math.max(0,deadline-Date.now());const source=await resolveArtistRadioSource(cleanArtist,channelId,remainingMs);const seedId=(source===null||source===void 0?void 0:source.channelId)||channelId||cleanArtist;const rdemTimeout=Math.min(NEXT_RADIO_TIMEOUT_MS,remainingMs());if(source!==null&&source!==void 0&&(_source$radioEndpoint=source.radioEndpoint)!==null&&_source$radioEndpoint!==void 0&&_source$radioEndpoint.playlistId&&rdemTimeout>=MIN_STAGE_BUDGET_MS){try{const data=await withTimeout(innerTube.postYtmNext('',undefined,rdemTimeout,{playlistId:source.radioEndpoint.playlistId,params:source.radioEndpoint.params}).catch(()=>null),rdemTimeout,null);if(data){const panel=extractPlaylistPanel(data);const parsed=(0,_radioParsers.parsePlaylistPanelItems)((panel===null||panel===void 0?void 0:panel.contents)||[]);const nextToken=extractNextContinuationToken(panel,parsed.continuationToken);const tracks=(0,_radioParsers.curateRecommendationTracks)(parsed.candidates,{maxCount:_radioParsers.DEFAULT_RECOMMENDATION_POOL_SIZE,maxPerArtist:5});if(tracks.length>0){return{seedId,title:`Rádio de ${cleanArtist}`,tracks,continuationToken:nextToken};}}}catch(err){console.warn('[Radio] Falha ao obter Artist Radio nativo (RDEM):',err);}}const fallbackNextTimeout=Math.min(NEXT_RADIO_TIMEOUT_MS,remainingMs());if(source!==null&&source!==void 0&&source.fallbackSeedVideoId&&fallbackNextTimeout>=MIN_STAGE_BUDGET_MS){try{const data=await withTimeout(innerTube.postYtmNext(source.fallbackSeedVideoId,undefined,fallbackNextTimeout).catch(()=>null),fallbackNextTimeout,null);if(data){const panel=extractPlaylistPanel(data);const parsed=(0,_radioParsers.parsePlaylistPanelItems)((panel===null||panel===void 0?void 0:panel.contents)||[]);const nextToken=extractNextContinuationToken(panel,parsed.continuationToken);const tracks=(0,_radioParsers.curateRecommendationTracks)(parsed.candidates,{maxCount:_radioParsers.DEFAULT_RECOMMENDATION_POOL_SIZE,maxPerArtist:5});if(tracks.length>0){return{seedId,title:`Rádio de ${cleanArtist}`,tracks,continuationToken:nextToken};}}}catch{}}const fallbackSearchTimeout=remainingMs();if(fallbackSearchTimeout>=1_500){try{const searchResults=await withTimeout(searchTracks(`${cleanArtist} official audio`).catch(()=>[]),fallbackSearchTimeout,[]);const candidates=(searchResults||[]).map(t=>({track:t,tier:(0,_radioParsers.classifyRecommendationTier)(t)}));const validTracks=(0,_radioParsers.curateRecommendationTracks)(candidates,{maxCount:30,maxPerArtist:6});if(validTracks.length>0){return{seedId,title:`Rádio de ${cleanArtist}`,tracks:validTracks};}}catch(err){console.warn('[Radio] Falha ao obter Artist Radio:',err);}}return{seedId,title:`Rádio de ${cleanArtist}`,tracks:[]};}return{getRelatedTracks,getRelatedContent,getTrackRadio,getArtistRadio,clearRadioCaches:()=>artistRadioSourceCache.clear()};}
},
"src/use-cases/searchCatalog.ts":function(require,module,exports){
"use strict";Object.defineProperty(exports,"__esModule",{value:true});exports.createSearchArtistsUseCase=createSearchArtistsUseCase;exports.createSearchCatalogUseCases=createSearchCatalogUseCases;var _trackMetadata=require("src/contract/trackMetadata.ts");var _providerMetadata=require("src/parsers/providerMetadata.ts");var _fallbackInstances=require("src/infra/fallbackInstances.ts");var _innerTubeClient=require("src/infra/innerTubeClient.ts");var _searchParsers=require("src/parsers/searchParsers.ts");var _directLink=require("src/use-cases/directLink.ts");const DEFAULT_SEARCH_TARGET_COUNT=30;const FAST_SEARCH_TRACKS_LIMIT=15;const FAST_SEARCH_MIN_SONGS=3;const FAST_SEARCH_HIGH_COVERAGE=0.75;const FAST_FALLBACK_TIMEOUT_MS=4500;const MAX_SEARCH_PAGES_PER_BATCH=4;const MAX_YTM_HOPS=2;const YTM_CURSOR_PREFIX='__ytm__:';const STRONG_DIVERGENCE_MIN_COUNT=4;const STRONG_DIVERGENCE_MIN_RATIO=0.5;function isHttp429Error(err){return /\b429\b/.test(err instanceof Error?err.message:String(err||''));}function encodeYtmCursor(cursor){if(!cursor.songsToken&&!cursor.videosToken)return null;return`${YTM_CURSOR_PREFIX}${JSON.stringify({songsToken:cursor.songsToken||null,videosToken:cursor.videosToken||null})}`;}function decodeYtmCursor(token){if(!token||!token.startsWith(YTM_CURSOR_PREFIX))return null;try{const parsed=JSON.parse(token.slice(YTM_CURSOR_PREFIX.length));const songsToken=typeof(parsed===null||parsed===void 0?void 0:parsed.songsToken)==='string'&&parsed.songsToken?parsed.songsToken:null;const videosToken=typeof(parsed===null||parsed===void 0?void 0:parsed.videosToken)==='string'&&parsed.videosToken?parsed.videosToken:null;if(!songsToken&&!videosToken)return null;return{songsToken,videosToken};}catch{return null;}}async function enrichArtistsFromTracks(query,tracks,primaryArtists,fetchArtists){if(tracks.length===0)return primaryArtists;const inferred=(0,_trackMetadata.inferDominantArtistFromTracks)(tracks);if(!inferred)return primaryArtists;if((0,_searchParsers.normalizeArtistKey)(inferred.name)===(0,_searchParsers.normalizeArtistKey)(query)){return primaryArtists;}const safeFetchArtists=async artistQuery=>{try{const res=await fetchArtists(artistQuery,_searchParsers.DEFAULT_ARTIST_SEARCH_LIMIT);return Array.isArray(res)?res:[];}catch{return[];}};if(primaryArtists.length===0){return safeFetchArtists(inferred.name);}if(inferred.count<STRONG_DIVERGENCE_MIN_COUNT||inferred.ratio<STRONG_DIVERGENCE_MIN_RATIO){return primaryArtists;}if(primaryArtists.some(a=>(0,_searchParsers.artistMatchesInferred)(a.name,inferred.name))){return primaryArtists;}const fallbackArtists=await safeFetchArtists(inferred.name);if(fallbackArtists.length===0){return primaryArtists;}const merged=[];const seenIds=new Set();const seenNames=new Set();for(const artist of[...fallbackArtists,...primaryArtists]){if(merged.length>=_searchParsers.DEFAULT_ARTIST_SEARCH_LIMIT)break;const normName=artist.name.trim().toLowerCase();if(!artist.id||!normName||seenIds.has(artist.id)||seenNames.has(normName)){continue;}seenIds.add(artist.id);seenNames.add(normName);merged.push(artist);}return merged;}function createSearchArtistsUseCase(innerTube){return async function searchArtists(query,limit=_searchParsers.DEFAULT_ARTIST_SEARCH_LIMIT,timeoutMs){const trimmed=query.trim();const safeLimit=Math.max(1,limit);if(!trimmed)return[];try{const data=await innerTube.postYtmSearch(trimmed,undefined,timeoutMs);if(!data)return[];return(0,_searchParsers.parseYouTubeMusicArtistsResponse)(data,safeLimit);}catch{return[];}};}function createSearchCatalogUseCases({innerTube,fallback,searchArtists,resolveDirectLink,hooks}){async function searchYtmSongFirstBatch(query,targetCount,startCursor,seenIds,onValidResponse){const collected=[];let songsToken=(startCursor===null||startCursor===void 0?void 0:startCursor.songsToken)??null;let videosToken=(startCursor===null||startCursor===void 0?void 0:startCursor.videosToken)??null;let hops=0;if(!startCursor){let rateLimitErr=null;const[songsRaw,videosRaw]=await Promise.all([innerTube.postYtmSearch(query,_innerTubeClient.YTM_SONGS_SEARCH_PARAMS,6000).catch(err=>{if(isHttp429Error(err))rateLimitErr=err;return null;}),innerTube.postYtmSearch(query,_innerTubeClient.YTM_VIDEOS_SEARCH_PARAMS,6000).catch(err=>{if(isHttp429Error(err))rateLimitErr=err;return null;})]);if(songsRaw&&typeof songsRaw==='object'||videosRaw&&typeof videosRaw==='object'){onValidResponse===null||onValidResponse===void 0||onValidResponse();}const songsPage=songsRaw?(0,_searchParsers.parseYtmSearchTracksResponse)(songsRaw,new Set(seenIds),{kind:'song'}):{tracks:[],continuationToken:null};const videosPage=videosRaw?(0,_searchParsers.parseYtmSearchTracksResponse)(videosRaw,new Set(seenIds),{kind:'video'}):{tracks:[],continuationToken:null};if(rateLimitErr&&songsPage.tracks.length===0&&videosPage.tracks.length===0){throw rateLimitErr;}const merged=(0,_searchParsers.mergeSongFirstResults)(query,songsPage.tracks,videosPage.tracks);const fetchOEmbed=innerTube.fetchOEmbed;if(fetchOEmbed&&videosPage.tracks.length>0&&merged.length>0){const videoIdSet=new Set(videosPage.tracks.map(v=>v.id));const queryTokens=(0,_searchParsers.extractQueryTokens)(query);if(videoIdSet.has(merged[0].id)&&queryTokens.length>=2){const candidatesToCure=merged.slice(0,3).filter(track=>{if(!videoIdSet.has(track.id))return false;if(_searchParsers.TITLE_DASH_SEPARATOR_REGEX.test(track.title))return false;const artistNorm=` ${(0,_searchParsers.normalizeArtistForMatch)(track.artist||'')} `;const artistMatchesQuery=queryTokens.some(tok=>artistNorm.includes(` ${tok}`));const hasLowQueryCoverage=(0,_searchParsers.computeTrackQueryCoverage)(queryTokens,track)<0.85;return!artistMatchesQuery||hasLowQueryCoverage;}).slice(0,2);if(candidatesToCure.length>0){await Promise.all(candidatesToCure.map(async track=>{const oembed=await fetchOEmbed(track.id,2500).catch(()=>null);if(!(oembed!==null&&oembed!==void 0&&oembed.title)||!(oembed!==null&&oembed!==void 0&&oembed.author_name))return;const streamArtist=(0,_providerMetadata.resolveStreamArtist)(oembed.author_name,oembed.title,null);const curedArtist=(0,_providerMetadata.pickPreferredTrackArtist)(track.artist,streamArtist,{trackTitle:track.title,streamTitle:oembed.title,streamAuthor:oembed.author_name,isOfficialArtTrack:false});if(curedArtist&&curedArtist!==track.artist){track.artist=curedArtist;delete track.artists;}const curedTitle=(0,_providerMetadata.pickPreferredTrackTitle)(track.title,oembed.title,{trackArtist:track.artist,streamAuthor:oembed.author_name,isOfficialArtTrack:false,query});if(curedTitle&&curedTitle!==track.title){track.title=curedTitle;}}));}}}for(const track of merged){if(!seenIds.has(track.id)){seenIds.add(track.id);collected.push(track);}}songsToken=songsPage.continuationToken;videosToken=videosPage.continuationToken;hops=1;if(collected.length===0){return{tracks:[],continuationToken:null};}}while(collected.length<targetCount&&hops<MAX_YTM_HOPS){if(songsToken){let rateLimitErr=null;const nextRaw=await innerTube.postYtmSearch('',undefined,6000,songsToken).catch(err=>{if(isHttp429Error(err))rateLimitErr=err;return null;});if(rateLimitErr){if(collected.length>0)break;throw rateLimitErr;}if(!nextRaw){songsToken=null;hops+=1;continue;}const nextPage=(0,_searchParsers.parseYtmSearchTracksResponse)(nextRaw,seenIds,{kind:'song'});collected.push(...nextPage.tracks);songsToken=nextPage.continuationToken;hops+=1;}else if(videosToken){let rateLimitErr=null;const nextRaw=await innerTube.postYtmSearch('',undefined,6000,videosToken).catch(err=>{if(isHttp429Error(err))rateLimitErr=err;return null;});if(rateLimitErr){if(collected.length>0)break;throw rateLimitErr;}if(!nextRaw){videosToken=null;hops+=1;continue;}const nextPage=(0,_searchParsers.parseYtmSearchTracksResponse)(nextRaw,seenIds,{kind:'video'});collected.push(...nextPage.tracks);videosToken=nextPage.continuationToken;hops+=1;}else{break;}}return{tracks:collected,continuationToken:encodeYtmCursor({songsToken,videosToken})};}async function searchInnerTubeBatch(query,targetCount,startToken,seenIds,maxPages=MAX_SEARCH_PAGES_PER_BATCH){const collected=[];let token=startToken;let hops=0;while(collected.length<targetCount&&hops<maxPages){const data=await innerTube.postSearch(query,token);const page=(0,_searchParsers.parseInnerTubeSearchResponse)(data,seenIds);collected.push(...page.tracks.filter(t=>(0,_trackMetadata.isValidMusicTrack)(t)));token=page.continuationToken;hops+=1;if(!token||page.tracks.length===0&&hops>1){break;}}return{tracks:collected,continuationToken:token};}async function searchFallbackBatch(...args){const res=await fallback.fetchSearchBatch(...args);return{...res,tracks:res.tracks.filter(t=>(0,_trackMetadata.isValidMusicTrack)(t))};}async function searchTracksPage(query,options={}){var _hooks$getSearchTrack,_hooks$getSearchArtis;const trimmed=query.trim();if(!trimmed){return{tracks:[],artists:[],continuationToken:null};}const mockedSearch=hooks===null||hooks===void 0||(_hooks$getSearchTrack=hooks.getSearchTracks)===null||_hooks$getSearchTrack===void 0?void 0:_hooks$getSearchTrack.call(hooks);const mockedArtists=hooks===null||hooks===void 0||(_hooks$getSearchArtis=hooks.getSearchArtists)===null||_hooks$getSearchArtis===void 0?void 0:_hooks$getSearchArtis.call(hooks);const hasMockedSearch=Boolean(mockedSearch);const resolveArtists=mockedArtists||searchArtists;if(!options.continuationToken&&!hasMockedSearch){const directVideoId=(0,_directLink.extractDirectMediaId)(trimmed);if(directVideoId){return resolveDirectLink(directVideoId);}}if(!options.continuationToken&&mockedSearch){const[mocked,primaryArtists]=await Promise.all([mockedSearch(trimmed),mockedArtists?Promise.resolve().then(()=>mockedArtists(trimmed,_searchParsers.DEFAULT_ARTIST_SEARCH_LIMIT)).catch(()=>[]):Promise.resolve([])]);const artists=mockedArtists&&mocked.length>0?await enrichArtistsFromTracks(trimmed,mocked,primaryArtists,mockedArtists):primaryArtists;return{tracks:mocked,artists,continuationToken:null};}const targetCount=Math.max(1,options.targetCount??DEFAULT_SEARCH_TARGET_COUNT);const seenIds=new Set(options.excludeIds??[]);const ytmCursor=decodeYtmCursor(options.continuationToken);const fallbackCursor=(0,_fallbackInstances.decodeFallbackCursor)(options.continuationToken);if(ytmCursor){return searchYtmSongFirstBatch(trimmed,targetCount,ytmCursor,seenIds);}const artistsPromise=!options.continuationToken?Promise.resolve().then(()=>resolveArtists(trimmed,_searchParsers.DEFAULT_ARTIST_SEARCH_LIMIT)).catch(()=>[]):null;let ytmSucceeded=false;let innerTubeSucceeded=false;if(!options.continuationToken){try{const ytmRes=await searchYtmSongFirstBatch(trimmed,targetCount,null,seenIds,()=>{ytmSucceeded=true;});if(ytmRes.tracks.length>0){const primaryArtists=artistsPromise?await artistsPromise:[];const enrichedArtists=await enrichArtistsFromTracks(trimmed,ytmRes.tracks,primaryArtists,resolveArtists);const artists=await(0,_directLink.expandSingleArtistWithSimilar)(enrichedArtists,innerTube.postYtmBrowse);return{...ytmRes,artists};}}catch(err){if(isHttp429Error(err)){throw err;}console.warn('[Search] Falha no motor YTM Song-First, acionando fallback InnerTube:',err instanceof Error?err.message:err);}}if(!fallbackCursor){try{const innerTubeRes=await searchInnerTubeBatch(trimmed,targetCount,options.continuationToken??null,seenIds);innerTubeSucceeded=true;if(innerTubeRes.tracks.length>0||options.continuationToken){if(!artistsPromise){return innerTubeRes;}const primaryArtists=await artistsPromise;const enrichedArtists=innerTubeRes.tracks.length>0?await enrichArtistsFromTracks(trimmed,innerTubeRes.tracks,primaryArtists,resolveArtists):primaryArtists;const artists=await(0,_directLink.expandSingleArtistWithSimilar)(enrichedArtists,innerTube.postYtmBrowse);return{...innerTubeRes,artists};}}catch(err){if(isHttp429Error(err)){throw err;}console.warn('[Search] Falha no motor primário InnerTube, acionando fallback de instâncias:',err instanceof Error?err.message:err);if(options.continuationToken){throw err;}}}if(!options.continuationToken&&(ytmSucceeded||innerTubeSucceeded)){const primaryArtists=artistsPromise?await artistsPromise:[];return{tracks:[],artists:primaryArtists,continuationToken:null};}const fallbackRes=await searchFallbackBatch(trimmed,targetCount,seenIds,fallbackCursor);if(!artistsPromise){return fallbackRes;}const primaryArtists=await artistsPromise;const enrichedArtists=fallbackRes.tracks.length>0?await enrichArtistsFromTracks(trimmed,fallbackRes.tracks,primaryArtists,resolveArtists):primaryArtists;const artists=await(0,_directLink.expandSingleArtistWithSimilar)(enrichedArtists,innerTube.postYtmBrowse);return{...fallbackRes,artists};}async function searchTracks(query){var _hooks$getSearchTrack2;const trimmed=query.trim();if(!trimmed)return[];const mockedSearch=hooks===null||hooks===void 0||(_hooks$getSearchTrack2=hooks.getSearchTracks)===null||_hooks$getSearchTrack2===void 0?void 0:_hooks$getSearchTrack2.call(hooks);if(mockedSearch){return mockedSearch(trimmed);}const directVideoId=(0,_directLink.extractDirectMediaId)(trimmed);if(directVideoId){const page=await resolveDirectLink(directVideoId);return page.tracks;}const seenIds=new Set();let songs=[];let videos=[];let ytmSucceeded=false;if((0,_searchParsers.queryRequestsVideoVariant)(trimmed)){let rateLimitErr=null;const[songsRaw,videosRaw]=await Promise.all([innerTube.postYtmSearch(trimmed,_innerTubeClient.YTM_SONGS_SEARCH_PARAMS,6000).catch(err=>{if(isHttp429Error(err)){rateLimitErr=err;}else{console.warn('[Search] Falha na busca rápida YTM songs:',err instanceof Error?err.message:err);}return null;}),innerTube.postYtmSearch(trimmed,_innerTubeClient.YTM_VIDEOS_SEARCH_PARAMS,6000).catch(err=>{if(isHttp429Error(err)){rateLimitErr=err;}return null;})]);if(songsRaw&&typeof songsRaw==='object'){ytmSucceeded=true;songs=(0,_searchParsers.parseYtmSearchTracksResponse)(songsRaw,new Set(seenIds),{kind:'song'}).tracks;}if(videosRaw&&typeof videosRaw==='object'){ytmSucceeded=true;videos=(0,_searchParsers.parseYtmSearchTracksResponse)(videosRaw,new Set(seenIds),{kind:'video'}).tracks;}if(rateLimitErr&&songs.length===0&&videos.length===0){throw rateLimitErr;}}else{try{const songsRaw=await innerTube.postYtmSearch(trimmed,_innerTubeClient.YTM_SONGS_SEARCH_PARAMS,6000);if(songsRaw&&typeof songsRaw==='object'){ytmSucceeded=true;songs=(0,_searchParsers.parseYtmSearchTracksResponse)(songsRaw,new Set(seenIds),{kind:'song'}).tracks;}}catch(err){if(isHttp429Error(err)){throw err;}console.warn('[Search] Falha na busca rápida YTM songs:',err instanceof Error?err.message:err);}if(songs.length>=FAST_SEARCH_MIN_SONGS){return songs.slice(0,FAST_SEARCH_TRACKS_LIMIT);}if(songs.length>=1){const queryTokens=(0,_searchParsers.extractQueryTokens)(trimmed);if(queryTokens.length>=2&&(0,_searchParsers.computeTrackQueryCoverage)(queryTokens,songs[0])>=FAST_SEARCH_HIGH_COVERAGE&&(0,_searchParsers.trackTitleMatchesQueryBeyondArtist)(queryTokens,songs[0])){return songs.slice(0,FAST_SEARCH_TRACKS_LIMIT);}}try{const videosRaw=await innerTube.postYtmSearch(trimmed,_innerTubeClient.YTM_VIDEOS_SEARCH_PARAMS,6000);if(videosRaw&&typeof videosRaw==='object'){ytmSucceeded=true;videos=(0,_searchParsers.parseYtmSearchTracksResponse)(videosRaw,new Set(seenIds),{kind:'video'}).tracks;}}catch(err){if(isHttp429Error(err)){if(songs.length>0){return songs.slice(0,FAST_SEARCH_TRACKS_LIMIT);}throw err;}}}if(songs.length>0||videos.length>0){return(0,_searchParsers.mergeSongFirstResults)(trimmed,songs,videos).slice(0,FAST_SEARCH_TRACKS_LIMIT);}let innerTubeSucceeded=false;try{const innerTubeRes=await searchInnerTubeBatch(trimmed,FAST_SEARCH_TRACKS_LIMIT,null,seenIds,1);innerTubeSucceeded=true;if(innerTubeRes.tracks.length>0){return innerTubeRes.tracks.slice(0,FAST_SEARCH_TRACKS_LIMIT);}}catch(err){if(isHttp429Error(err)){throw err;}console.warn('[Search] Falha no fallback InnerTube em searchTracks:',err instanceof Error?err.message:err);}if(ytmSucceeded||innerTubeSucceeded){return[];}const fallbackRes=await searchFallbackBatch(trimmed,FAST_SEARCH_TRACKS_LIMIT,seenIds,null,{timeoutMs:FAST_FALLBACK_TIMEOUT_MS,maxPages:1});return fallbackRes.tracks.slice(0,FAST_SEARCH_TRACKS_LIMIT);}return{searchTracksPage,searchTracks};}
}};
var __cache={};
function __require(id){
  if(__cache[id])return __cache[id].exports;
  var fn=__modules[id];
  if(!fn)throw new Error("Module not found: "+id);
  var mod={exports:{}};
  __cache[id]=mod;
  fn(__require,mod,mod.exports);
  return mod.exports;
}
__require("src/extensionEntry.ts");
})();
