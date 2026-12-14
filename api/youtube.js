// El servidor resuelve identificadores y metadatos públicos. La reproducción y la
// comprobación de disponibilidad corresponden al iframe oficial de YouTube.
import {catalogVideoInfo,catalogVideos,videoIdentity,videoText as normalize} from '../src/data/youtube.js';

const recordingId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const videoId = /^[\w-]{11}$/;
const maxVideos=5;
const cache = new Map(), searches = [];
let nextMB = 0, retryMB = 0, retryYT = 0;

function query(raw) {
  if (typeof raw !== 'string' || raw.length > 3200) return;
  const params = new URL(raw, 'http://localhost').searchParams;
  for (const [k,v] of params) {
    if (!['artist','title','artistId','mbid','details','exclude'].includes(k) || params.getAll(k).length !== 1 ||
        (k==='artistId' && !/^[1-9]\d{0,14}$/.test(v)) ||
        (k==='details' && v!=='1') ||
        v.length > 200 || /[\x00-\x1f\x7f\ufffd]/.test(v)) return;
  }
  const excluded=params.has('exclude')?params.get('exclude').split(','):[];
  if (excluded.length>maxVideos || excluded.some(id=>!videoId.test(id))) return;
  const song=videoIdentity(params.get('artist'),params.get('title'));
  const mbid=params.get('mbid')?.toLowerCase() ?? null;
  if (song.artist && song.title && (mbid === null || recordingId.test(mbid))) {
    return {song:{...song,mbid,artistId:params.get('artistId')},displayTitle:params.get('title'),details:params.has('details'),exclude:new Set(excluded)};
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
function sameTrack(row, song) {
  const credits=row?.['artist-credit'];
  if (!Array.isArray(credits)) return false;
  const names=credits.map(c=>c.name || c.artist?.name || '');
  const credit=names.map((name,i)=>name+(credits[i].joinphrase || '')).join('');
  const match=videoIdentity(credit,row.title);
  return match.title===song.title && sameGuest(song,match) &&
    [match.artist,normalize(names[0]),normalize(names.join(' '))].includes(song.artist) &&
    !/\b(live|remix|cover|karaoke|en vivo|directo|instrumental|acoustic|teaser|excerpt|preview|sped up|slowed)\b/i.test(row.disambiguation || '');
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
  const params=new URLSearchParams({s:song.artist,t:song.title});
  const result=await json('https://www.theaudiodb.com/api/v1/json/123/searchtrack.php?'+params,
    {Accept:'application/json'},deadline,1400);
  const links=new Map();
  if(!Array.isArray(result?.track))return [];
  for(const row of result.track){
    const match=videoIdentity(row?.strArtist,row?.strTrack);
    if(match.artist!==song.artist || !sameGuest(match,song))continue;
    const id=linkedVideo(row.strMusicVid);
    if(!id)continue;
    // Una versión explícita del mismo tema puede aparecer en la lista,
    // pero requiere que el oyente la elija, incluso si es el único enlace.
    const manual=match.title!==song.title;
    if(manual){
      if(!match.title.startsWith(song.title+' '))continue;
      const version=match.title.slice(song.title.length+1);
      if(!/^(?:live|en vivo|en directo|remix|instrumental|acoustic|acustic[oa]|radio edit)\b/.test(version))continue;
    }
    if(manual||!links.has(id))links.set(id,{id,title:label(row.strTrack),channel:'',manual});
    if(links.size>=maxVideos*2)break;
  }
  return [...links.values()];
});

// Una referencia de Wikipedia puede corresponder a otro tema. Extraer solo
// IDs y confirmar el título y el canal con YouTube, sin seguir esos enlaces.
const fromWikipedia=publicLookup(async(song,deadline,failed)=>{
  const params=new URLSearchParams({
    action:'query',generator:'search',gsrsearch:'intitle:"'+song.title+'" '+song.artist,
    gsrlimit:'4',prop:'extlinks',elprotocol:'https',elquery:'www.youtube.com/watch',
    ellimit:'12',redirects:'1',formatversion:'2',format:'json'
  });
  const headers={'User-Agent':'Sonexo/1.0 (https://www.sonexo.app)',Accept:'application/json'};
  const data=await json('https://en.wikipedia.org/w/api.php?'+params,headers,deadline,1200);
  const pages=data?.query?.pages;
  if(!Array.isArray(pages))return [];
  const ids=new Set();
  for(const page of pages.sort((a,b)=>a.index-b.index)){
    for(const link of page?.extlinks||[]){
      const id=linkedVideo(link?.url);
      if(id)ids.add(id);
    }
  }
  const rows=await Promise.all([...ids].slice(0,2).map(async id=>{
    const params=new URLSearchParams({url:'https://www.youtube.com/watch?v='+id,format:'json'});
    const meta=await json('https://www.youtube.com/oembed?'+params,headers,deadline,1000).catch(failed);
    const score=videoScore(meta?.title,meta?.author_name,song);
    if(!score)return;
    return {id,title:label(meta.title),channel:label(meta.author_name),manual:score<0};
  }));
  return rows.filter(Boolean);
});

// Una consulta por artista, compartida entre todas sus pistas. Solo se
// interpolan los identificadores validados de Apple Music o MusicBrainz.
const artistIndex=publicLookup(async(id,deadline)=>{
  const property=recordingId.test(id)?'P434':'P2850';
  const query='SELECT ?channel ?name ?video WHERE { ?artist wdt:'+property+' "'+id+'" . '+
    '{ ?artist wdt:P2397 ?channel } UNION { ?song wdt:P175 ?artist ; wdt:P1651 ?video ; '+
    'rdfs:label ?name . FILTER (LANG(?name)="en") } } LIMIT 500';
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
    // otro nombre. El título debe identificar la canción completa.
    if(!matches.has(row.id)&&videoScore(row.title,song.artist,song)>0)matches.set(row.id,row);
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
    const query='recording:"'+song.title+'" AND (artist:"'+song.artist+'" OR artistname:"'+song.artist+'") AND (video:true^8 OR video:false)';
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

// Un valor negativo indica una versión relacionada que solo se puede
// reproducir si la elige el oyente. Cero descarta el resultado.
function videoScore(title,channelTitle,song) {
  if (typeof title!=='string'||typeof channelTitle!=='string') return 0;
  const decode=s=>normalize(unescapeTitle(s));
  const artist=song.artist,wanted=song.title;
  const owner=artist.replaceAll(' ','');
  const channel=decode(channelTitle).replaceAll(' ','');
  const owns=[owner,owner+'vevo',owner+'topic',owner+'official',owner+'oficial'].includes(channel);
  const raw=decode(title);
  const presentation=s=>s.replace(/(?:\s+(?:hd|4k|1080p|remastered in 4k))+$/,'')
    .replace(/\s+(?:(?:official |oficial )?(?:music video|video musical|videoclip|video|audio|lyric(?:s)?(?: video)?|visuali[zs]er)(?: oficial)?)$/,'');
  const match=videoIdentity('',presentation(raw));
  if(!sameGuest(song,match))return 0;
  const text=presentation(match.title);
  const labelled=text===artist+' '+wanted||text===wanted+' '+artist;
  if (!labelled&&!(owns&&text===wanted)) {
    // Exigir tanto el artista como el título completo, en palabras enteras.
    // No confundir un nombre de artista con el título de su propia canción.
    const padded=' '+raw+' ';
    const track=owns?padded:padded.replace(' '+artist+' ',' ');
    if ((!owns&&track===padded)||!track.includes(' '+wanted+' '))return 0;
    if (/\b(?:reaction|reaccion|review|interview|entrevista|tutorial|trailer|teaser|playlist|full album|shorts)\b/.test(raw+' '+decode(channelTitle)))return 0;
    return -1;
  }
  // Una distribuidora puede publicar el vídeo con el nombre del artista
  // en el título. Un título homónimo de otro canal no es suficiente.
  if(!owns&&/\b(?:cover|karaoke|remix|sped up|slowed|reaction|tutorial|tribute)\b/.test(decode(channelTitle))) return 0;
  return (owns?100:40)+(labelled?4:0)+
    (/\b(?:music video|official video|video oficial|videoclip)\b/.test(raw)?14:
     /\b(?:audio|visuali[sz]er)\b/.test(raw)?8:0);
}

// El orden de search.list es el que verá el oyente. No volver a puntuar
// por canal, categoría, título o edición. Verificar solo la reproducción.
async function fromYouTube(song,key,deadline,entry) {
  const now=Date.now();
  while(searches.length && searches[0]<now-86400000) searches.shift();
  if(now>=deadline || now<retryYT || searches.length>=90 || searches.at(-8)>now-60000)return [];
  searches.push(now);
  const request=(path,p,limit)=>json('https://www.googleapis.com/youtube/v3/'+path+'?'+new URLSearchParams(p),
    {'X-Goog-Api-Key':key},deadline,limit);
  try{
    const data=await request('search',{
      part:'snippet',type:'video',order:'relevance',videoEmbeddable:'true',videoSyndicated:'true',
      q:song.artist+' '+song.title,maxResults:'15',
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

async function resolve(song,deadline,exclude,entry) {
  const key=process.env.SONEXO_YOUTUBE_API_KEY?.trim();
  if(key){
    const videos=await fromYouTube(song,key,deadline,entry);
    if(videos.length)return videos;
  }
  // Para un álbum de Apple Music se puede consultar el canal una sola vez
  // en lugar de buscar cada grabación por separado.
  if(!key&&song.artistId&&!song.mbid){
    const videos=await artistVideos(song,song.artistId,deadline,exclude);
    if(videos.some(row=>!exclude.has(row.id)))return videos;
  }
  // Reservar las demás consultas para búsquedas vacías o sin cuota.
  const state={links:new Map()};
  if(!key)entry.recordings=state;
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
  const send=(status,candidates=[],details=false,suggestions=[])=>{
    const [id=null,...alternatives]=candidates.map(row=>row.id);
    const data={id};
    if (alternatives.length) data.alternatives=alternatives;
    if (details && id) data.candidates=candidates;
    if (details && suggestions.length) data.suggestions=suggestions;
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
    // El adaptador de Node suministra req.url. Algunos adaptadores de
    // funciones separan la consulta de la ruta en req.query.
    if(req.query&&!req.url?.includes('?')) {
      const params=new URLSearchParams();
      for(const [k,value] of Object.entries(req.query)) {
        if(typeof value!=='string')return send(400);
        params.set(k,value);
      }
      input=query('/api/youtube?'+params);
    } else input=query(req.url);
  } catch {}
  if (!input) return send(400);
  const {song,details,exclude}=input;
  const publicOnly=!process.env.SONEXO_YOUTUBE_API_KEY?.trim();
  const bundled=publicOnly?catalogVideos(song).filter(id=>!exclude.has(id))
    .map(id=>({id,...(catalogVideoInfo.get(id) || {title:label(input.displayTitle),channel:''})})):[];
  function respond(candidates,suggestions){
    if(candidates.length&&!exclude.size){
      res.setHeader('Cache-Control','public, max-age=300');
      res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=900');
    }
    return send(200,candidates,details,suggestions);
  }
  // Las listas con dos referencias locales ya pueden empezar. Con un
  // MBID o tras un error se consultan las demás grabaciones disponibles.
  if(details&&!song.mbid&&!exclude.size&&bundled.length>=2)return respond(bundled);
  const deadline=Date.now()+5000;
  // La caché conserva también los IDs omitidos por este cliente. Cambiar
  // exclude no crea claves nuevas ni consume otra búsqueda de YouTube.
  const k=JSON.stringify(publicOnly?song:{...song,artistId:null});
  let entry=cache.get(k);
  if (!entry || entry.expires<=Date.now()) {
    if (cache.size>=256) cache.delete(cache.keys().next().value);
    entry={expires:Date.now()+60000};
    entry.promise=resolve(song,deadline,exclude,entry).then(candidates=>{
      if (candidates.length) entry.expires=Date.now()+900000;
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
  let candidates=(await entry.promise).filter(row=>!exclude.has(row.id)).slice(0,maxVideos);
  const suggestions=[];
  // Un MBID puede aportar solo uno de los vídeos conocidos. Conservar
  // las otras opciones del catálogo en la lista sin cambiar el primero.
  if(!candidates.length)candidates=bundled;
  else if(details&&bundled.some(b=>candidates.some(row=>row.id===b.id))){
    for(const row of bundled){
      if(candidates.length<maxVideos&&!candidates.some(c=>c.id===row.id))candidates.push(row);
    }
  }
  function addBackup(rows){
    for(const {manual,...row} of rows){
      if(exclude.has(row.id)||entry.rejected?.has(row.id))continue;
      if(manual&&(!details||!publicOnly))continue;
      if(suggestions.some(s=>s.id===row.id)||candidates.some(c=>c.id===row.id))continue;
      const list=manual?suggestions:candidates;
      if(list.length<maxVideos)list.push(row);
    }
  }
  if(!candidates.length){
    // Reservar hasta 800 ms del plazo total si se agota la búsqueda principal.
    addBackup(await fromAudioDB(song,deadline+800));
  }
  if(!candidates.length && details && publicOnly){
    // Plazo de 6400 ms desde el inicio de la petición, incluido todo lo anterior.
    addBackup(await fromWikipedia(song,deadline+1400));
    // Una edición no encontrada puede tener un original conocido. Ofrecerlo
    // por su nombre, exclusivamente en la lista y sin cambiar de artista.
    const original=input.displayTitle.replace(/(?:\s+[-–—]\s+|\s*[([]\s*)(?:(?:\d{4}\s+)?(?:remaster(?:ed)?|remasterizad[oa])(?:\s+\d{4})?|live(?:\s+at\s+[^()[\]]+)?|en vivo|en directo|acoustic|ac[uú]stic[oa]|radio edit|instrumental|remix)\s*[)\]]?\s*$/i,'').trim();
    if(!candidates.length&&original&&original!==input.displayTitle){
      const {title}=videoIdentity('',original);
      const ids=catalogVideos({...song,title});
      addBackup(ids.map(id=>({id,title:label(original),channel:'',manual:true})));
    }
  }
  return respond(candidates,suggestions);
}
