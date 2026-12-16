// El servidor resuelve identificadores y metadatos públicos. La reproducción y la
// comprobación de disponibilidad corresponden al iframe oficial de YouTube.
import {catalogVideoInfo,catalogVideos,orderVideoCandidates,videoIdentity,videoText as normalize} from '../src/data/youtube.js';

const recordingId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const videoId = /^[\w-]{11}$/;
const maxVideos=10;
const cache = new Map(), searches = [];
let nextMB = 0, retryMB = 0, retryYT = 0;

function query(raw) {
  if (typeof raw !== 'string' || raw.length > 3200) return;
  const params = new URL(raw, 'http://localhost').searchParams;
  for (const [k,v] of params) {
    if (!['artist','title','artistId','mbid','details','exclude','more','search'].includes(k) || params.getAll(k).length !== 1 ||
        (k==='artistId' && !/^[1-9]\d{0,14}$/.test(v)) ||
        ((k==='details'||k==='more'||k==='search') && v!=='1') ||
        v.length > 200 || /[\x00-\x1f\x7f\ufffd]/.test(v)) return;
  }
  const excluded=params.has('exclude')?params.get('exclude').split(','):[];
  if (excluded.length>(params.has('more')?maxVideos:5) || excluded.some(id=>!videoId.test(id))) return;
  const song=videoIdentity(params.get('artist'),params.get('title'));
  const mbid=params.get('mbid')?.toLowerCase() ?? null;
  if (song.artist && song.title && (mbid === null || recordingId.test(mbid))) {
    const terms=params.has('search')?[params.get('title'),params.get('artist')].join(' ').replace(/["“”]/g,' ').replace(/\s+/g,' ').trim():'';
    return {terms,song:{...song,mbid,artistId:params.get('artistId')},displayTitle:params.get('title'),details:params.has('details'),more:params.has('more'),exclude:new Set(excluded)};
  }
}

function linkedVideo(resource) {
  let u;
  try { u=new URL(resource); } catch { return; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return;
  let id;
  if (u.hostname === 'youtu.be') id=u.pathname.slice(1);
  if (/^(?:www\.)?youtube\.com$/.test(u.hostname) && u.pathname.startsWith('/embed/')) id=u.pathname.slice(7);
  if (/^(?:(?:www|music|m)\.)?youtube\.com$/.test(u.hostname) &&
      u.pathname === '/watch' && u.searchParams.getAll('v').length === 1) id=u.searchParams.get('v');
  if (id && videoId.test(id)) return id;
}

const sameGuest=(a,b)=>!a.guest||!b.guest||a.guest===b.guest;
const label=s=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,200):'';
const unescapeTitle=s=>label(s).replace(/&(?:amp|quot|#39|apos|lt|gt);/g,
  x=>({'&amp;':'&','&quot;':'"','&#39;':"'",'&apos;':"'",'&lt;':'<','&gt;':'>'})[x]);
// Comparar palabras del tema separadas de los créditos y de la edición.
// Conservar nombres como «Live Forever» y títulos de una sola palabra.
function baseTitle(text) {
  return text.replace(/\s+(?:\d{4} )?(?:re ?master(?:ed|izad[ao])?|live(?: at| from| in)?|en vivo|en directo|acoustic|acustic[oa]|remix|radio edit|album version|single version|version original|videoclip|music video|lyrics?|letra|subtitulos|sub espanol|hd|4k|1080p|official (?:audio|video)|(?:audio|video) oficial|visuali[zs]er)\b.*$/,'')||text;
}
function nearWord(a,b) {
  if(a===b)return true;
  if(Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1)return false;
  if(a.length>b.length)return nearWord(b,a);
  let i=0;
  while(i<a.length&&a[i]===b[i])i++;
  if(a.length!==b.length)return a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1)||
    a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2);
}
function similarTitle(a,b) {
  if(!a||!b)return false;
  if(a===b)return true;
  a=baseTitle(a);b=baseTitle(b);
  if(a===b||a.replaceAll(' ','')===b.replaceAll(' ',''))return true;
  const tokens=a.split(' '),wanted=b.split(' ');
  if(Math.abs(tokens.length-wanted.length)>1)return false;
  let matches=0;
  for(const word of wanted){
    const index=tokens.findIndex(t=>nearWord(word,t));
    if(index>=0){matches++;tokens.splice(index,1)}
  }
  // Un sufijo cualquiera no convierte un título corto en la misma canción.
  return matches===wanted.length&&!tokens.length||
    matches>=3&&matches>=Math.max(wanted.length,tokens.length+matches)*.75&&
      !a.startsWith(b+' ')&&!b.startsWith(a+' ');
}
function sameTrack(row, song) {
  const credits=row?.['artist-credit'];
  if (!Array.isArray(credits)) return false;
  const names=credits.map(c=>c.name || c.artist?.name || '');
  const credit=names.map((name,i)=>name+(credits[i].joinphrase || '')).join('');
  const match=videoIdentity(credit,row.title);
  return similarTitle(match.title,song.title) && sameGuest(song,match) &&
    [match.artist,normalize(names[0]),normalize(names.join(' '))].includes(song.artist) &&
    !/\b(karaoke|teaser|excerpt|preview)\b/i.test(row.disambiguation || '');
}

async function request(url, headers, deadline, timeout) {
  const ms=Math.min(timeout,deadline-Date.now());
  if (ms <= 0) throw Error();
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(ms),headers});
  if (!response.ok) throw Object.assign(Error(),{status:response.status,retryAfter:response.headers?.get('Retry-After')});
  return response;
}
async function json(...args) {
  return (await request(...args)).json();
}

// Cada fuente tiene su propio presupuesto. Compartir resultados y peticiones
// en curso por canción incluso si cambian el MBID o los vídeos excluidos.
function publicLookup(search,keyOf=song=>JSON.stringify([song.artist,song.title,song.guest])) {
  const saved=new Map(),requests=[];
  let retry=0;
  function failed(error) {
    if(error?.status===429 || error?.status===503)retry=Date.now()+60000;
  }
  return (song,deadline)=>{
    const now=Date.now(),key=keyOf(song);
    const cached=saved.get(key);
    if(cached?.expires>now)return cached.promise;
    while(requests.length && requests[0]<=now-60000)requests.shift();
    if(now<retry || deadline-now<250 || requests.length>=12 || requests.at(-3)>now-2000)return [];
    requests.push(now);
    if(saved.size>=128)saved.delete(saved.keys().next().value);
    const entry={expires:now+60000};
    entry.promise=search(song,deadline,failed).then(rows=>{
      if(rows.length)entry.expires=Date.now()+900000;
      return rows;
    }).catch(error=>{failed(error);return []});
    saved.set(key,entry);
    return entry.promise;
  };
}

const fromAudioDB=publicLookup(async(song,deadline)=>{
  const params=new URLSearchParams({s:song.artist,t:baseTitle(song.title)});
  const result=await json('https://www.theaudiodb.com/api/v1/json/123/searchtrack.php?'+params,
    {Accept:'application/json'},deadline,1400);
  const links=new Map();
  if(!Array.isArray(result?.track))return [];
  for(const row of result.track){
    const match=videoIdentity(row?.strArtist,row?.strTrack);
    if(match.artist!==song.artist || !sameGuest(match,song))continue;
    const id=linkedVideo(row.strMusicVid);
    if(!id)continue;
    if(!similarTitle(match.title,song.title))continue;
    if(!links.has(id))links.set(id,{id,title:label(row.strTrack),channel:''});
    if(links.size>=maxVideos*2)break;
  }
  return [...links.values()];
});

// Una referencia de Wikipedia puede corresponder a otro tema. Extraer solo
// IDs y confirmar el título y el canal con YouTube, sin seguir esos enlaces.
const fromWikipedia=publicLookup(async(song,deadline,failed)=>{
  const params=new URLSearchParams({
    action:'query',generator:'search',gsrsearch:baseTitle(song.title)+' '+song.artist,
    gsrlimit:'4',prop:'extlinks',elprotocol:'https',elquery:'www.youtube.com/watch',
    ellimit:'12',redirects:'1',formatversion:'2',format:'json'
  });
  const headers={'User-Agent':'Sonexo/1.0 (https://www.sonexo.app)',Accept:'application/json'};
  const ids=new Set();
  for(const lang of ['en','es']){
    if(ids.size||deadline-Date.now()<250)break;
    const data=await json('https://'+lang+'.wikipedia.org/w/api.php?'+params,headers,deadline,1200);
    const pages=data?.query?.pages;
    if(!Array.isArray(pages))continue;
    for(const page of pages.sort((a,b)=>a.index-b.index)){
      for(const link of page?.extlinks||[]){
        const id=linkedVideo(link?.url);
        if(id)ids.add(id);
      }
    }
  }
  const rows=await Promise.all([...ids].slice(0,song.more?5:2).map(async id=>{
    const params=new URLSearchParams({url:'https://www.youtube.com/watch?v='+id,format:'json'});
    const meta=await json('https://www.youtube.com/oembed?'+params,headers,deadline,1000).catch(failed);
    if(!videoMatches(meta?.title,meta?.author_name,song))return;
    return {id,title:label(meta.title),channel:label(meta.author_name)};
  }));
  return rows.filter(Boolean);
});

// Una consulta por artista, compartida entre todas sus pistas. Solo se
// interpolan los identificadores validados de Apple Music o MusicBrainz.
const artistIndex=publicLookup(async(id,deadline)=>{
  const property=recordingId.test(id)?'P434':'P2850';
  const query='SELECT ?channel ?name ?video WHERE { ?artist wdt:'+property+' "'+id+'" . '+
    '{ ?artist wdt:P2397 ?channel } UNION { ?song wdt:P175 ?artist ; wdt:P1651 ?video ; '+
    'rdfs:label ?name . FILTER (LANG(?name) IN ("en","es")) } } LIMIT 500';
  const data=await json('https://query.wikidata.org/sparql?'+new URLSearchParams({format:'json',query}),
    {'User-Agent':'Sonexo/1.0 (https://www.sonexo.app)',Accept:'application/sparql-results+json'},deadline,2450);
  const rows=[];
  for(const row of data?.results?.bindings||[]){
    const channel=row?.channel?.value,video=row?.video?.value;
    if(typeof channel==='string'&&/^UC[\w-]{22}$/.test(channel))rows.push({channel});
    if(typeof video==='string'&&videoId.test(video)&&label(row.name?.value))
      rows.push({id:video,title:label(row.name.value),channel:''});
  }
  return rows;
},id=>id);

// El feed Atom del canal incluye las últimas publicaciones en orden.
// No seguir enlaces ni usar descripciones o avances como títulos.
const channelUploads=publicLookup(async(channel,deadline)=>{
  const response=await request('https://www.youtube.com/feeds/videos.xml?channel_id='+channel,
    {Accept:'application/atom+xml'},deadline,1550);
  const xml=await response.text();
  if(xml.length>262144)return [];
  const rows=[];
  for(const [,body] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)){
    const id=body.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    if(!id||!body.includes('<yt:channelId>'+channel+'</yt:channelId>')||
       /<link\b[^>]*href="https:\/\/www\.youtube\.com\/shorts\//.test(body))continue;
    const title=unescapeTitle(body.match(/<title>([^<]*)<\/title>/)?.[1]);
    const name=unescapeTitle(body.match(/<name>([^<]*)<\/name>/)?.[1]);
    if(title)rows.push({id,title,channel:name});
    if(rows.length===15)break;
  }
  return rows;
},channel=>channel);

async function artistVideos(song,artistId,deadline,exclude) {
  const index=await artistIndex(artistId,deadline);
  const matches=new Map(),channels=new Set();
  function add(row){
    // El identificador vincula al intérprete incluso si el canal usa
    // otro nombre. Respetar el orden de las publicaciones compatibles.
    if(!matches.has(row.id)&&videoMatches(row.title,song.artist,song))matches.set(row.id,row);
  }
  for(const row of index){
    if(row.id)add(row);
    else channels.add(row.channel);
  }
  for(const channel of [...channels].slice(0,2)){
    if([...matches.keys()].some(id=>!exclude.has(id)))break;
    for(const row of await channelUploads(channel,deadline))add(row);
  }
  return [...matches.values()];
}

// Un único turno por segundo y por proceso, sin colas largas en ráfagas.
async function musicBrainz(path, params, deadline) {
  const now=Date.now(), at=Math.max(nextMB,now);
  if (now<retryMB || at-now>1300 || at>=deadline) throw Error();
  nextMB=at+1050;
  if (at>now) await new Promise(resolve=>setTimeout(resolve,at-now));
  if (Date.now()<retryMB) throw Error();
  const url='https://musicbrainz.org/ws/2/recording'+path+'?'+new URLSearchParams({...params,fmt:'json'});
  try {
    return await json(url,{'User-Agent':'Sonexo/1.0 (https://www.sonexo.app)',Accept:'application/json'},deadline,1850);
  } catch(error) {
    if (error?.status===429 || error?.status===503) {
      const delay=error.retryAfter;
      const until=/^\d+$/.test(delay) ? Date.now()+Number(delay)*1000 : Date.parse(delay);
      retryMB=Number.isFinite(until) && until>Date.now() ? until : Date.now()+15000;
    }
    throw error;
  }
}

async function fromRecording(song,deadline,exclude,state) {
  const {links}=state;
  state.visited??=new Set();
  state.videos??=[];
  const fresh=()=>[...links.keys()].filter(id=>!exclude.has(id)).length;
  async function lookup(id) {
    if(state.visited.has(id)||state.visited.size>=5)return;
    state.visited.add(id);
    const row=await musicBrainz('/'+id,{inc:'artist-credits url-rels recording-rels'},deadline);
    if (row.id?.toLowerCase() !== id.toLowerCase() || !sameTrack(row,song)) return;
    const artist=row['artist-credit'][0]?.artist?.id;
    if(recordingId.test(artist))state.artistMbid=artist.toLowerCase();
    for (const rel of row.relations || []) {
      // La pista de audio puede apuntar a una ficha de videoclip separada.
      // Validar de nuevo sus créditos antes de aceptar el enlace de YouTube.
      if(!rel.ended && rel.type==='music video' && rel.direction==='forward' && recordingId.test(rel.recording?.id)){
        const target=rel.recording.id.toLowerCase();
        if(!state.visited.has(target)&&!state.videos.includes(target))state.videos.push(target);
        continue;
      }
      if (rel.ended || !['free streaming','streaming'].includes(rel.type)) continue;
      const id=linkedVideo(rel.url?.resource);
      if (id && !links.has(id)) links.set(id,{id,title:label(row.title),channel:''});
      if (links.size>=maxVideos*2) break;
    }
  }
  if (song.mbid&&!state.direct) {
    state.direct=true;
    await lookup(song.mbid).catch(()=>{});
  }
  while(!fresh()&&state.videos.length&&deadline-Date.now()>=550)
    await lookup(state.videos.shift()).catch(()=>{});
  // El mismo tema puede tener un videoclip, un visualizador y un audio
  // oficial en grabaciones distintas. No detenerse en una ficha sin vídeos.
  const available=fresh();
  if (!state.pending && (!available || (available===1 && links.size>1))) {
    // Priorizar el videoclip, conservando fichas de audio enlazadas desde
    // YouTube Music para canciones que nunca tuvieron vídeo musical.
    const terms=baseTitle(song.title).split(' ').slice(0,16).join(' ');
    const query='recording:('+terms+') AND (artist:('+song.artist+') OR artistname:('+song.artist+')) AND (video:true^8 OR video:false)';
    const {recordings=[]}=await musicBrainz('',{query,limit:'12'},deadline).catch(()=>({}));
    const ids=new Set(recordings.filter(r=>recordingId.test(r?.id)&&sameTrack(r,song))
      .sort((a,b)=>Number(b.video===true)-Number(a.video===true)).map(r=>r.id.toLowerCase()));
    ids.delete(song.mbid);
    state.pending=[...ids].slice(0,3);
  }
  // Las versiones ya probadas no cuentan como alternativas. Cada MBID
  // se consume una vez, incluso si otra petición amplía la misma búsqueda.
  while ((state.videos.length||state.pending?.length) && !fresh() && deadline-Date.now()>=550) {
    await lookup(state.videos.shift()||state.pending.shift()).catch(()=>{});
  }
  return [...links.values()];
}

// Para índices externos comprobar al artista. La API de YouTube ya ha
// ordenado su propia búsqueda y no pasa por este filtro.
function videoMatches(title,channelTitle,song) {
  const raw=normalize(unescapeTitle(title)),channel=normalize(unescapeTitle(channelTitle));
  if(!raw||/\b(reaction|reaccion|review|interview|entrevista|tutorial|trailer|teaser|playlist|full album|shorts|karaoke)\b/.test(raw))return false;
  const credit=' '+song.artist+' ',padded=' '+raw+' ';
  const artist=song.artist.replaceAll(' ','');
  const host=channel.replaceAll(' ','').replace(/(?:vevo|topic|official|oficial|music)$/,'');
  const owned=artist===host||(' '+channel+' ').includes(credit);
  if(!owned&&!padded.includes(credit))return false;
  const track=padded.replace(credit,' ').trim();
  const match=videoIdentity('',track);
  return sameGuest(song,match)&&(similarTitle(match.title,song.title)||owned&&similarTitle(raw,song.title));
}

// Leer únicamente resultados de video de la columna principal, sin ejecutar
// scripts ni incluir anuncios, carruseles, playlists o recomendaciones laterales.
async function publicVideos(terms,deadline){
  const response=await request('https://www.youtube.com/results?'+new URLSearchParams({search_query:terms}),
    {Accept:'text/html'},deadline,2500);
  const {contents}=await initialData(response)||{};
  const main=contents?.twoColumnSearchResultsRenderer?.primaryContents??contents?.singleColumnSearchResultsRenderer;
  const text=field=>label(field?.simpleText??field?.runs?.map(part=>part.text).join(''));
  const results=new Map();
  for(const section of main?.sectionListRenderer?.contents??[]){
    for(const {videoRenderer:v} of section.itemSectionRenderer?.contents??[]){
      const id=v?.videoId;
      if(typeof id!=='string'||!videoId.test(id)||results.has(id)||v.upcomingEventData||v.isPlayable===false)continue;
      results.set(id,{id,title:text(v.title),channel:text(v.ownerText??v.shortBylineText)});
      if(results.size>=maxVideos*2)return [...results.values()];
    }
  }
  return [...results.values()];
}

async function fromYouTube(song,key,deadline,entry,terms) {
  const now=Date.now();
  while(searches.length && searches[0]<now-86400000) searches.shift();
  if(now>=deadline || now<retryYT || searches.length>=90 || searches.at(-8)>now-60000)return [];
  searches.push(now);
  const request=(path,p,limit)=>json('https://www.googleapis.com/youtube/v3/'+path+'?'+new URLSearchParams(p),
    {'X-Goog-Api-Key':key},deadline,limit);
  try{
    const data=await request('search',{
      part:'snippet',type:'video',order:'relevance',videoEmbeddable:'true',videoSyndicated:'true',
      q:terms||song.artist+' '+song.title,maxResults:'15',
      fields:'items(id/videoId,snippet(title,channelTitle,liveBroadcastContent))'
    },2400);
    const results=new Map();
    for(const item of data.items||[]){
      const id=item?.id?.videoId,info=item?.snippet;
      if(typeof id!=='string'||!videoId.test(id)||results.has(id))continue;
      if(info?.liveBroadcastContent==='upcoming')continue;
      results.set(id,{id,title:unescapeTitle(info?.title),channel:unescapeTitle(info?.channelTitle)});
    }
    if(!results.size)return [];
    // videos.list puede devolver los IDs desordenados. Conservar el orden
    // de búsqueda y verificar todas las opciones en una sola petición.
    let rows;
    try{
      rows=await request('videos',{
        part:'status,contentDetails,snippet',id:[...results.keys()].join(','),
        fields:'items(id,status(privacyStatus,embeddable,uploadStatus),contentDetails(contentRating/ytRating),snippet(title,channelTitle,liveBroadcastContent))'
      },1600);
    }catch{
      // La búsqueda ya se limitó a videos insertables. Si la comprobación
      // tarda demasiado, dejar que el reproductor determine la disponibilidad.
      return [...results.values()].slice(0,maxVideos*2);
    }
    const usable=new Map((rows.items||[]).filter(r=>r?.status?.privacyStatus==='public'&&
      r.status.embeddable===true&&r.status.uploadStatus==='processed'&&
      r.contentDetails?.contentRating?.ytRating!=='ytAgeRestricted'&&
      r.snippet?.liveBroadcastContent!=='upcoming').map(r=>[r.id,r.snippet]));
    entry.rejected=new Set();
    const ordered=[];
    for(const [id,row] of results){
      if(!usable.has(id)){entry.rejected.add(id);continue}
      const info=usable.get(id);
      ordered.push({id,title:label(info?.title)||row.title,channel:label(info?.channelTitle)||row.channel});
    }
    return ordered.slice(0,maxVideos*2);
  }catch{retryYT=Date.now()+60000;return []}
}

async function resolve(song,deadline,exclude,entry,terms,bundled) {
  const key=process.env.SONEXO_YOUTUBE_API_KEY?.trim();
  if(key){
    const videos=await fromYouTube(song,key,deadline,entry,terms);
    if(videos.length)return videos;
  }
  if(terms&&!key){
    const videos=await publicVideos(terms,deadline).catch(()=>[]);
    if(videos.length)return videos;
    if(bundled.length)return [];
  }
  const state={links:new Map()};
  if(!key)entry.recordings=state;
  // Para un álbum de Apple Music se puede consultar el canal una sola vez
  // en lugar de buscar cada grabación por separado.
  if(!key&&song.artistId&&!song.mbid){
    const videos=await artistVideos(song,song.artistId,deadline,exclude);
    if(videos.some(row=>!exclude.has(row.id))){
      for(const row of videos)state.links.set(row.id,row);
      return videos;
    }
  }
  // Reservar las demás consultas para búsquedas vacías o sin cuota.
  const rows=await fromRecording(song,deadline,exclude,state).catch(()=>[]);
  const artistId=song.artistId||state.artistMbid;
  if(!key&&artistId&&(song.mbid||!song.artistId)&&!rows.some(row=>!exclude.has(row.id))){
    const videos=await artistVideos(song,artistId,deadline,exclude);
    for(const row of videos)state.links.set(row.id,row);
    return [...state.links.values()];
  }
  return rows.filter(row=>!entry.rejected?.has(row.id));
}

export default async function handler(req,res) {
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  const send=(status,candidates=[],details=false)=>{
    const [id=null,...alternatives]=candidates.map(row=>row.id);
    const data={id};
    if (alternatives.length) data.alternatives=alternatives;
    if (details && id) data.candidates=candidates;
    res.statusCode=status;
    res.end(JSON.stringify(data));
  };
  if (req.method!=='GET') {res.setHeader('Allow','GET');return send(405)}
  const origin=req.headers?.origin;
  if (typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+\.chatgpt\.site$/i.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Vary','Origin');
  } else if (req.headers?.['sec-fetch-site']==='cross-site') return send(403);
  let input;
  try {
    const params=new URL(req.url,"http://localhost").searchParams;
    if(params.has("playlist"))return playlistResponse(params,res);
    // El adaptador de Node suministra req.url. Algunos adaptadores de
    // funciones separan la consulta de la ruta en req.query.
    if(req.query&&!req.url?.includes('?')) {
      const params=new URLSearchParams();
      for(const [k,value] of Object.entries(req.query)) {
        if(typeof value!=='string')return send(400);
        params.set(k,value);
      }
      if(params.has('playlist'))return playlistResponse(params,res);
      input=query('/api/youtube?'+params);
    } else input=query(req.url);
  } catch {}
  if (!input) return send(400);
  const {song,details,exclude,more,terms}=input;
  const limit=more||terms?maxVideos:5;
  const publicOnly=!process.env.SONEXO_YOUTUBE_API_KEY?.trim();
  const included=publicOnly?catalogVideos(song,similarTitle):[];
  const bundled=included.filter(id=>!exclude.has(id))
    .map(id=>({id,...(catalogVideoInfo.get(id) || {title:label(input.displayTitle),channel:''})}));
  function respond(candidates){
    if(candidates.length&&!exclude.size){
      res.setHeader('Cache-Control','public, max-age=300');
      res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=900');
    }
    // Comparar antes de recortar la lista, incluso si el original llegó al final.
    return send(200,orderVideoCandidates(song,candidates).slice(0,limit),details);
  }
  // Las listas con dos referencias locales ya pueden empezar. Con un
  // MBID o tras un error se consultan las demás grabaciones disponibles.
  if(!terms&&!more&&details&&!song.mbid&&!exclude.size&&bundled.length>=2)return respond(bundled);
  const deadline=Date.now()+5000;
  // La caché conserva también los IDs omitidos por este cliente. Cambiar
  // exclude no crea claves nuevas ni consume otra búsqueda de YouTube.
  const k=JSON.stringify([terms,publicOnly?song:{...song,artistId:null}]);
  let entry=cache.get(k);
  if (!entry || entry.expires<=Date.now()) {
    if (cache.size>=256) cache.delete(cache.keys().next().value);
    entry={expires:Date.now()+60000};
    entry.promise=resolve(song,deadline,exclude,entry,terms,bundled).then(candidates=>{
      if (candidates.length) entry.expires=Date.now()+900000;
      else if(terms)entry.expires=Date.now()+5000;
      return candidates;
    });
    cache.set(k,entry);
  }
  const found=await entry.promise;
  const state=entry.recordings;
  // Si ya se abrió la lista antes del fallo, reanudar como máximo una
  // vez y solo si se agotaron todos los IDs de esa misma canción.
  if (state && !entry.expanded && (!state.pending || state.pending.length || state.videos.length) && found.length &&
      found.every(row=>exclude.has(row.id)) && deadline-Date.now()>=550) {
    entry.expanded=true;
    entry.promise=fromRecording(song,deadline,exclude,state).catch(()=>found);
  }
  const candidates=(await entry.promise).filter(row=>!exclude.has(row.id));
  function append(rows){
    for(const row of rows){
      if(candidates.length>=limit)break;
      if(exclude.has(row.id)||entry.rejected?.has(row.id)||candidates.some(c=>c.id===row.id))continue;
      candidates.push(row);
    }
  }
  // En la búsqueda del reproductor el cliente ya agrega el catálogo al
  // final. Evitar que un respaldo desplace al primer resultado de YouTube.
  if(!candidates.length||details&&!terms)append(bundled);
  if(more&&details&&publicOnly&&candidates.length<limit&&deadline>Date.now()){
    // Búsqueda ampliada solicitada por el oyente. No retrasar el primer play.
    const extra=await Promise.all([fromAudioDB(song,deadline+800),fromWikipedia({...song,more:true},deadline+800)]);
    for(const source of extra)append(source);
  }else{
    if(!candidates.length)append(await fromAudioDB(song,deadline+800));
    if(!candidates.length&&details&&publicOnly)append(await fromWikipedia(song,deadline+1400));
  }
  return respond(candidates);
}

async function initialData(response){
  const decoder=new TextDecoder();
  let html='',bytes=0;
  for await(const chunk of response.body){
    if((bytes+=chunk.length)>4*1024*1024)return null;
    html+=decoder.decode(chunk,{stream:true});
  }
  const match=/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/i.exec(html+decoder.decode());
  if(!match)return null;
  return JSON.parse(match[1]);
}

// Leer sólo la lista compartida, nunca el historial ni las credenciales del visitante.
const playlistRequests=[];
function addPlaylistVideo(videos,id,title,channel){
  title=label(title);channel=label(channel).slice(0,160);
  if(typeof id==='string'&&videoId.test(id)&&title&&channel&&!videos.has(id)&&
     !/^\[?(private|deleted) video\]?$/i.test(title))videos.set(id,{id,title,channel});
}

async function readMixPanel(id,watch,deadline){
  const videos=new Map();
  try{
    const response=await request(watch+'&list='+id+'&start_radio=1',
      {Accept:'text/html','Accept-Language':'en-US,en;q=0.8'},deadline,2800);
    const data=await initialData(response);
    const main=data?.contents;
    const next=main?.twoColumnWatchNextResults||main?.singleColumnWatchNextResults;
    const panel=next?.playlist?.playlist||next?.playlist?.playlistPanelRenderer||
      data?.engagementPanels?.map(p=>p.engagementPanelSectionListRenderer?.content?.playlistPanelRenderer).find(Boolean);
    const text=field=>field?.simpleText??field?.runs?.map(r=>r.text).join('');
    for(const row of panel?.contents||[]){
      const v=row.playlistPanelVideoRenderer||row.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
      if(v&&v.isPlayable!==false)addPlaylistVideo(videos,v.videoId,text(v.title),text(v.shortBylineText??v.longBylineText));
      if(videos.size>=100)break;
    }
  }catch{}
  return videos;
}

async function readMix(id,seed,deadline){
  const watch='https://www.youtube.com/watch?v='+seed;
  const videos=await readMixPanel(id,watch,deadline);
  if(videos.size>1)return {videos:[...videos.values()],partial:true};
  // RDMM depende del oyente. La radio pública del video tiene su propia cola.
  const radioId='RD'+seed;
  if(id!==radioId){
    const radio=await readMixPanel(radioId,watch,deadline);
    if(radio.size>1)return {videos:[...radio.values()],partial:true,publicRadio:true};
    if(!videos.size&&radio.has(seed))videos.set(seed,radio.get(seed));
  }
  if(videos.size&&!videos.has(seed))return {videos:[...videos.values()],partial:true};
  if(!videos.has(seed)){
    // Una radio personalizada puede carecer de panel fuera de la sesión del oyente.
    // Resolver la canción de partida sin enviar cookies ni el enlace de la mezcla.
    const query=new URLSearchParams({url:watch,format:'json'});
    for(const endpoint of ['https://www.youtube.com/oembed','https://noembed.com/embed']){
      try{
        const meta=await json(endpoint+'?'+query,{Accept:'application/json'},deadline,2200);
        addPlaylistVideo(videos,seed,meta?.title,meta?.author_name);
        if(videos.has(seed))break;
      }catch{}
    }
  }
  return {videos:[...videos.values()],partial:true,seedOnly:videos.size===1&&videos.has(seed)};
}

async function readPlaylist(id,seed){
  const deadline=Date.now()+8500;
  if(seed)return readMix(id,seed,deadline);
  const key=process.env.SONEXO_YOUTUBE_API_KEY?.trim();
  const videos=new Map();
  if(key){
    let pageToken='';
    try{
      for(let page=0;page<2;page++){
        const params=new URLSearchParams({part:'snippet',playlistId:id,maxResults:'50',
          fields:'nextPageToken,items(snippet(title,videoOwnerChannelTitle,resourceId/videoId))'});
        if(pageToken)params.set('pageToken',pageToken);
        const data=await json('https://www.googleapis.com/youtube/v3/playlistItems?'+params,
          {'X-Goog-Api-Key':key},deadline,3500);
        for(const {snippet:s} of data.items||[])addPlaylistVideo(videos,s?.resourceId?.videoId,s?.title,s?.videoOwnerChannelTitle);
        pageToken=data.nextPageToken;
        if(!pageToken)break;
      }
      return {videos:[...videos.values()],partial:!!pageToken};
    }catch(error){
      if(videos.size)return {videos:[...videos.values()],partial:true};
      if(error.status===404)return {videos:[]};
    }
  }
  // Las páginas de escritorio y móvil colocan la lista en secciones
  // diferentes. Limitar la lectura al contenido principal de la lista.
  let partial=false,data;
  try{
    const response=await request('https://www.youtube.com/playlist?list='+id,
      {Accept:'text/html','Accept-Language':'en-US,en;q=0.8'},deadline,4000);
    data=await initialData(response);
    const text=field=>field?.simpleText??field?.runs?.map(r=>r.text).join('');
    function scan(node,depth=0){
      if(!node||typeof node!=='object'||depth>18)return;
      if(node.playlistVideoRenderer){
        const v=node.playlistVideoRenderer;
        if(v.isPlayable!==false)addPlaylistVideo(videos,v.videoId,text(v.title),text(v.shortBylineText??v.longBylineText??v.ownerText));
        return;
      }
      if(node.continuationItemRenderer){partial=true;return}
      for(const [field,child] of Object.entries(node)){
        if(field==='secondaryContents'||field==='sidebar'||field==='recommendations')continue;
        if(videos.size>=100){partial=true;break}
        scan(child,depth+1);
      }
    }
    const main=data?.contents;
    const tabs=main?.twoColumnBrowseResultsRenderer?.tabs??main?.singleColumnBrowseResultsRenderer?.tabs;
    scan(tabs?(tabs.find(t=>t.tabRenderer?.selected)||tabs[0])?.tabRenderer?.content:main);
    if(videos.size)return {videos:[...videos.values()],partial};
  }catch{}
  // Atom solo ofrece una ventana de elementos y no garantiza la lista completa.
  try{
    const feed=await request('https://www.youtube.com/feeds/videos.xml?playlist_id='+id,
      {Accept:'application/atom+xml'},deadline,2400);
    const xml=await feed.text();
    if(xml.length<=524288)for(const [,body] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)){
      addPlaylistVideo(videos,body.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1],
        unescapeTitle(body.match(/<title>([^<]*)<\/title>/)?.[1]),
        unescapeTitle(body.match(/<name>([^<]*)<\/name>/)?.[1]));
      if(videos.size>=100)break;
    }
    return {videos:[...videos.values()],partial:true};
  }catch(error){
    if(error.status===404||data?.alerts?.length)return {videos:[]};
    throw error;
  }
}
async function playlistResponse(params,res){
  function finish(status,data={}){
    res.statusCode=status;
    res.end(JSON.stringify(data));
  }
  const id=params.get('playlist'),seed=params.get('seed');
  if(params.getAll('playlist').length!==1||!(id==='RDMM'||/^[\w-]{10,100}$/.test(id)))return finish(400);
  if(seed===null){
    if(params.size!==1||id==='RDMM')return finish(400);
  }else if(params.size!==2||!id.startsWith('RD')||!videoId.test(seed))return finish(400);
  const now=Date.now();
  while(playlistRequests.length&&playlistRequests[0]<now-60000)playlistRequests.shift();
  if(playlistRequests.length>=30)return finish(429);
  playlistRequests.push(now);
  try{
    const data=await readPlaylist(id,seed);
    return finish(data.videos.length?200:404,data);
  }catch{return finish(503)}
}
