// El servidor resuelve identificadores y metadatos públicos. La reproducción y la
// comprobación de disponibilidad corresponden al iframe oficial de YouTube.
const recordingId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const videoId = /^[\w-]{11}$/;
const maxVideos=5;
const normalize = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cache = new Map(), searches = [];
let nextMB = 0, retryMB = 0, retryYT = 0;
const audioCache=new Map(),audioSearches=[];
let retryAudio=0;

function query(raw) {
  if (typeof raw !== 'string' || raw.length > 3200) return;
  const params = new URL(raw, 'http://localhost').searchParams;
  for (const [k,v] of params) {
    if (!['artist','title','mbid','details','exclude'].includes(k) || params.getAll(k).length !== 1 ||
        (k==='details' && v!=='1') ||
        v.length > 200 || /[\x00-\x1f\x7f\ufffd]/.test(v)) return;
  }
  const excluded=params.has('exclude')?params.get('exclude').split(','):[];
  if (excluded.length>maxVideos || excluded.some(id=>!videoId.test(id))) return;
  const artist=normalize(params.get('artist')), title=normalize(params.get('title'));
  const mbid=params.get('mbid')?.toLowerCase() ?? null;
  if (artist && title && (mbid === null || recordingId.test(mbid))) {
    return {song:{artist,title,mbid},details:params.has('details'),exclude:new Set(excluded)};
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

// Un crédito adicional no cambia la grabación. Mantener el resto del título,
// incluidos los nombres cortos y las versiones que distinguen dos pistas.
const primary=s=>s.replace(/\s+(?:feat(?:uring)?|ft)\s+.+$/,'');
const titleOnly=s=>primary(s).replace(/\s+(?:official (?:music )?video|video oficial|music video|videoclip)$/,'');
const label=s=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,200):'';
const unescapeTitle=s=>label(s).replace(/&(?:amp|quot|#39|apos|lt|gt);/g,
  x=>({'&amp;':'&','&quot;':'"','&#39;':"'",'&apos;':"'",'&lt;':'<','&gt;':'>'})[x]);
function sameTrack(row, song) {
  const credits=row?.['artist-credit'];
  if (!Array.isArray(credits)) return false;
  const names=credits.map(c=>c.name || c.artist?.name || '');
  const credit=names.map((name,i)=>name+(credits[i].joinphrase || '')).join('');
  const artist=primary(song.artist);
  return titleOnly(normalize(row.title))===titleOnly(song.title) &&
    [primary(normalize(credit)),normalize(names[0])].includes(artist) &&
    !/\b(live|remix|cover|karaoke|en vivo|directo|instrumental|acoustic|teaser|excerpt|preview|sped up|slowed)\b/i.test(row.disambiguation || '');
}

async function json(url, headers, deadline, timeout) {
  const ms=Math.min(timeout,deadline-Date.now());
  if (ms <= 0) throw Error();
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(ms),headers});
  if (!response.ok) throw Object.assign(Error(),{status:response.status,retryAfter:response.headers?.get('Retry-After')});
  return response.json();
}

// Respaldo público de TheAudioDB. Solo se consulta tras agotar las otras
// fuentes. Compartir la petición por canción, incluso con otro MBID o filtro.
function fromAudioDB(song,deadline) {
  const now=Date.now(),key=JSON.stringify([song.artist,song.title]);
  const saved=audioCache.get(key);
  if(saved?.expires>now)return saved.promise;
  while(audioSearches.length && audioSearches[0]<=now-60000)audioSearches.shift();
  if(now<retryAudio || deadline-now<250 || audioSearches.length>=12 || audioSearches.at(-3)>now-2000)return [];
  audioSearches.push(now);
  if(audioCache.size>=128)audioCache.delete(audioCache.keys().next().value);
  const entry={expires:now+60000};
  const params=new URLSearchParams({s:song.artist,t:song.title});
  entry.promise=json('https://www.theaudiodb.com/api/v1/json/123/searchtrack.php?'+params,
    {Accept:'application/json'},deadline,1400).then(result=>{
      const links=new Map();
      if(!Array.isArray(result?.track))return [];
      for(const row of result.track){
        if(normalize(row?.strArtist)!==song.artist || normalize(row?.strTrack)!==song.title)continue;
        const id=linkedVideo(row.strMusicVid);
        if(id)links.set(id,{id,title:label(row.strTrack),channel:''});
        if(links.size>=maxVideos*2)break;
      }
      if(links.size)entry.expires=Date.now()+900000;
      return [...links.values()];
    }).catch(error=>{
      if(error?.status===429 || error?.status===503)retryAudio=Date.now()+60000;
      return [];
    });
  audioCache.set(key,entry);
  return entry.promise;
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
  const fresh=()=>[...links.keys()].filter(id=>!exclude.has(id)).length;
  async function lookup(id) {
    const row=await musicBrainz('/'+id,{inc:'artist-credits url-rels'},deadline);
    if (row.id?.toLowerCase() !== id.toLowerCase() || !sameTrack(row,song)) return;
    for (const rel of row.relations || []) {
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
  // El mismo tema puede tener un videoclip, un visualizador y un audio
  // oficial en grabaciones distintas. No detenerse en una ficha sin vídeos.
  const available=fresh();
  if (!state.pending && (!available || (available===1 && links.size>1))) {
    // Priorizar el videoclip, conservando fichas de audio enlazadas desde
    // YouTube Music para canciones que nunca tuvieron vídeo musical.
    const query='recording:"'+titleOnly(song.title)+'" AND artist:"'+primary(song.artist)+'" AND (video:true^8 OR video:false)';
    const {recordings=[]}=await musicBrainz('',{query,limit:'12'},deadline).catch(()=>({}));
    const ids=new Set(recordings.filter(r=>recordingId.test(r?.id)&&sameTrack(r,song))
      .sort((a,b)=>Number(b.video===true)-Number(a.video===true)).map(r=>r.id.toLowerCase()));
    ids.delete(song.mbid);
    state.pending=[...ids].slice(0,3);
  }
  // Las versiones ya probadas no cuentan como alternativas. Cada MBID
  // se consume una vez, incluso si otra petición amplía la misma búsqueda.
  while (state.pending?.length && fresh()<2 && deadline-Date.now()>=550) {
    await lookup(state.pending.shift()).catch(()=>{});
  }
  return [...links.values()];
}

// Conservar el título entero. Solo retirar calificadores de presentación,
// nunca un término de versión (remix, directo, karaoke, etc.).
function videoScore(item,song) {
  const {title,channelTitle,liveBroadcastContent}=item?.snippet || {};
  if (liveBroadcastContent!=='none'||typeof title!=='string'||typeof channelTitle!=='string') return 0;
  const decode=s=>normalize(unescapeTitle(s));
  const artist=primary(song.artist),wanted=titleOnly(song.title);
  const owner=artist.replaceAll(' ','');
  const channel=decode(channelTitle).replaceAll(' ','');
  const owns=[owner,owner+'vevo',owner+'topic',owner+'official',owner+'oficial'].includes(channel);
  const raw=decode(title);
  const text=raw.replace(/(?:\s+(?:hd|4k|1080p|remastered in 4k))+$/,'')
    .replace(/\s+(?:(?:official |oficial )?(?:music video|video musical|videoclip|video|audio|lyric(?:s)?(?: video)?|visuali[zs]er)(?: oficial)?)$/,'')
    .replace(/\s+(?:feat(?:uring)?|ft)\s+.+$/,'');
  const labelled=text===artist+' '+wanted||text===wanted+' '+artist;
  if (!labelled&&!(owns&&text===wanted)) return 0;
  // Una distribuidora puede publicar el vídeo con el nombre del artista
  // en el título. Un título homónimo de otro canal no es suficiente.
  if(!owns&&/\b(?:cover|karaoke|remix|sped up|slowed|reaction|tutorial|tribute)\b/.test(decode(channelTitle))) return 0;
  return (owns?100:40)+(labelled?4:0)+
    (/\b(?:music video|official video|video oficial|videoclip)\b/.test(raw)?14:
     /\b(?:audio|visuali[sz]er)\b/.test(raw)?8:0);
}

async function fromYouTube(song,key,deadline,linked,entry) {
  const now=Date.now();
  while (searches.length && searches[0]<now-86400000) searches.shift();
  if (now>=deadline || now<retryYT || searches.length>=90 || searches.at(-8)>now-60000) return linked;
  searches.push(now);
  const params=new URLSearchParams({
    part:'snippet',type:'video',videoCategoryId:'10',videoEmbeddable:'true',videoSyndicated:'true',
    q:primary(song.artist)+' '+titleOnly(song.title),maxResults:'15',
    fields:'items(id/videoId,snippet(title,channelTitle,liveBroadcastContent))'
  });
  const request=(path,p,limit)=>json('https://www.googleapis.com/youtube/v3/'+path+'?'+p,
    {'X-Goog-Api-Key':key},deadline,limit);
  try {
    const data=await request('search',params,2400);
    const ranked=(data.items||[]).map(i=>({id:i?.id?.videoId,score:videoScore(i,song),snippet:i?.snippet}))
      .filter(x=>x.score>0&&typeof x.id==='string'&&videoId.test(x.id)).sort((a,b)=>b.score-a.score);
    // La ficha de MusicBrainz prima sobre canales ajenos al artista. Si
    // coincide también la búsqueda, conserva sus datos de título y canal.
    const candidates=new Map();
    for (const row of ranked) if(row.score>=100) candidates.set(row.id,row);
    for (const row of await linked) if(!candidates.has(row.id)) candidates.set(row.id,row);
    for (const row of ranked) if(!candidates.get(row.id)?.snippet) candidates.set(row.id,row);
    if(!candidates.size)return [];
    // Verificar en una sola consulta el estado actual de todos los candidatos.
    const rows=await request('videos',new URLSearchParams({
      part:'status,contentDetails,snippet',id:[...candidates.keys()].join(','),
      fields:'items(id,status(privacyStatus,embeddable,uploadStatus),contentDetails(contentRating/ytRating),snippet(title,channelTitle,liveBroadcastContent))'
    }),1600);
    const usable=new Map((rows.items||[]).filter(r=>r?.status?.privacyStatus==='public'&&
      r.status.embeddable===true&&r.status.uploadStatus==='processed'&&
      r.contentDetails?.contentRating?.ytRating!=='ytAgeRestricted'&&
      (!r.snippet?.liveBroadcastContent||r.snippet.liveBroadcastContent==='none')).map(r=>[r.id,r.snippet]));
    entry.rejected=new Set([...candidates.keys()].filter(id=>!usable.has(id)));
    return [...candidates.values()].filter(row=>usable.has(row.id)).slice(0,maxVideos*2).map(row=>{
      const snippet=usable.get(row.id);
      return {
        id:row.id,
        title:label(snippet?.title)||unescapeTitle(row.snippet?.title)||row.title||'',
        channel:label(snippet?.channelTitle)||unescapeTitle(row.snippet?.channelTitle)
      };
    });
  } catch { retryYT=Date.now()+60000; return linked; }
}

async function resolve(song,deadline,exclude,entry) {
  const key=process.env.SONEXO_YOUTUBE_API_KEY?.trim();
  // Ambas búsquedas pueden iniciarse en paralelo. Solo la verificación final
  // necesita esperar los enlaces de MusicBrainz.
  const state={links:new Map()};
  if(!key)entry.recordings=state;
  const linked=fromRecording(song,deadline-(key?2400:0),exclude,state).catch(()=>[]);
  return key ? fromYouTube(song,key,deadline,linked,entry) : linked;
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
  const deadline=Date.now()+5000;
  // La caché conserva también los IDs omitidos por este cliente. Cambiar
  // exclude no crea claves nuevas ni consume otra búsqueda de YouTube.
  const k=JSON.stringify(song);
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
  if (state && !entry.expanded && (!state.pending || state.pending.length) && found.length &&
      found.every(row=>exclude.has(row.id)) && deadline-Date.now()>=550) {
    entry.expanded=true;
    entry.promise=fromRecording(song,deadline,exclude,state).catch(()=>found);
  }
  let candidates=(await entry.promise).filter(row=>!exclude.has(row.id)).slice(0,maxVideos);
  if(!candidates.length) {
    // Reservar hasta 800 ms del plazo total si se agota la búsqueda principal.
    const backup=await fromAudioDB(song,deadline+800);
    candidates=backup.filter(row=>!exclude.has(row.id)&&!entry.rejected?.has(row.id)).slice(0,maxVideos);
  }
  if (candidates.length && !exclude.size) {
    res.setHeader('Cache-Control','public, max-age=300');
    res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=900');
  }
  return send(200,candidates,details);
}
