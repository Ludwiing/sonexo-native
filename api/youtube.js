// El servidor solo resuelve identificadores públicos. La reproducción y la
// comprobación de disponibilidad corresponden al iframe oficial de YouTube.
const recordingId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const videoId = /^[\w-]{11}$/;
const normalize = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cache = new Map(), searches = [];
let nextMB = 0, retryYT = 0;

function query(raw) {
  if (typeof raw !== 'string' || raw.length > 3200) return;
  const params = new URL(raw, 'http://localhost').searchParams;
  for (const [k,v] of params) {
    if (!['artist','title','mbid'].includes(k) || params.getAll(k).length !== 1 ||
        v.length > 200 || /[\x00-\x1f\x7f\ufffd]/.test(v)) return;
  }
  const artist=normalize(params.get('artist')), title=normalize(params.get('title'));
  const mbid=params.get('mbid')?.toLowerCase() ?? null;
  if (artist && title && (mbid === null || recordingId.test(mbid))) return {artist,title,mbid};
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
const distinct=ids=>[...new Set(ids.filter(id=>typeof id==='string'&&videoId.test(id)))].slice(0,5);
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
  if (!response.ok) throw Error();
  return response.json();
}

// Un único turno por segundo y por proceso, sin colas largas en ráfagas.
async function musicBrainz(path, params, deadline) {
  const now=Date.now(), at=Math.max(nextMB,now);
  if (at-now>1300 || at>=deadline) throw Error();
  nextMB=at+1050;
  if (at>now) await new Promise(resolve=>setTimeout(resolve,at-now));
  const url='https://musicbrainz.org/ws/2/recording'+path+'?'+new URLSearchParams({...params,fmt:'json'});
  return json(url,{'User-Agent':'Sonexo/1.0 (https://www.sonexo.app)',Accept:'application/json'},deadline,1850);
}

async function fromRecording(song, deadline) {
  const links=[];
  async function lookup(id) {
    const row=await musicBrainz('/'+id,{inc:'artist-credits url-rels'},deadline);
    if (row.id?.toLowerCase() !== id.toLowerCase() || !sameTrack(row,song)) return;
    for (const rel of row.relations || []) {
      if (rel.ended || !['free streaming','streaming'].includes(rel.type)) continue;
      const id=linkedVideo(rel.url?.resource);
      if (id) links.push(id);
    }
  }
  if (song.mbid) await lookup(song.mbid).catch(()=>{});
  // El mismo tema puede tener un videoclip, un visualizador y un audio
  // oficial en grabaciones distintas. No detenerse en una ficha sin vídeos.
  if (!links.length) {
    // Priorizar el videoclip, conservando fichas de audio enlazadas desde
    // YouTube Music para canciones que nunca tuvieron vídeo musical.
    const query='recording:"'+titleOnly(song.title)+'" AND artist:"'+primary(song.artist)+'" AND (video:true^8 OR video:false)';
    const {recordings=[]}=await musicBrainz('',{query,limit:'12'},deadline).catch(()=>({}));
    const ids=new Set(recordings.filter(r=>recordingId.test(r?.id)&&r.id!==song.mbid&&sameTrack(r,song))
      .sort((a,b)=>Number(b.video===true)-Number(a.video===true)).map(r=>r.id));
    for(const id of [...ids].slice(0,3)){
      if (deadline-Date.now()<550) break;
      await lookup(id).catch(()=>{});
      if (distinct(links).length>=2) break;
    }
  }
  return distinct(links);
}

// Conservar el título entero. Solo retirar calificadores de presentación,
// nunca un término de versión (remix, directo, karaoke, etc.).
function videoScore(item,song) {
  const {title,channelTitle,liveBroadcastContent}=item?.snippet || {};
  if (liveBroadcastContent!=='none'||typeof title!=='string'||typeof channelTitle!=='string') return 0;
  const decode=s=>normalize(s.replace(/&amp;|&quot;|&#39;|&apos;/gi,x=>x==='&amp;'?'&':"'"));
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

async function fromYouTube(song,key,deadline,linked) {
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
    const ranked=(data.items||[]).map(i=>({id:i?.id?.videoId,score:videoScore(i,song)}))
      .filter(x=>x.score>0&&typeof x.id==='string'&&videoId.test(x.id)).sort((a,b)=>b.score-a.score);
    const ids=[...new Set([...ranked.filter(x=>x.score>=100).map(x=>x.id),...linked,
      ...ranked.filter(x=>x.score<100).map(x=>x.id)])];
    if(!ids.length)return [];
    // Verificar en una sola consulta el estado actual de todos los candidatos.
    const rows=await request('videos',new URLSearchParams({
      part:'status,contentDetails',id:ids.join(','),
      fields:'items(id,status(privacyStatus,embeddable,uploadStatus),contentDetails(contentRating/ytRating))'
    }),1600);
    const usable=new Set((rows.items||[]).filter(r=>r?.status?.privacyStatus==='public'&&
      r.status.embeddable===true&&r.status.uploadStatus==='processed'&&
      r.contentDetails?.contentRating?.ytRating!=='ytAgeRestricted').map(r=>r.id));
    return distinct(ids.filter(id=>usable.has(id)));
  } catch { retryYT=Date.now()+60000; return linked; }
}

async function resolve(song) {
  const key=process.env.SONEXO_YOUTUBE_API_KEY?.trim();
  const deadline=Date.now()+5800;
  const linked=await fromRecording(song,deadline-(key?3200:0)).catch(()=>[]);
  return key ? fromYouTube(song,key,deadline,linked) : linked;
}

export default async function handler(req,res) {
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  const send=(status,ids=[])=>{
    const [id=null,...alternatives]=ids;
    res.statusCode=status;
    res.end(JSON.stringify(alternatives.length?{id,alternatives}:{id}));
  };
  if (req.method!=='GET') {res.setHeader('Allow','GET');return send(405)}
  const origin=req.headers?.origin;
  if (typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+\.chatgpt\.site$/i.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Vary','Origin');
  } else if (req.headers?.['sec-fetch-site']==='cross-site') return send(403);
  let song;
  try {
    // El adaptador de Node suministra req.url. Algunos adaptadores de
    // funciones separan la consulta de la ruta en req.query.
    if(req.query&&!req.url?.includes('?')) {
      const params=new URLSearchParams();
      for(const [k,value] of Object.entries(req.query)) {
        if(typeof value!=='string')return send(400);
        params.set(k,value);
      }
      song=query('/api/youtube?'+params);
    } else song=query(req.url);
  } catch {}
  if (!song) return send(400);
  const k=JSON.stringify(song);
  let entry=cache.get(k);
  if (!entry || entry.expires<=Date.now()) {
    if (cache.size>=256) cache.delete(cache.keys().next().value);
    entry={expires:Date.now()+60000,promise:resolve(song).then(id=>{
      if (id.length) entry.expires=Date.now()+900000;
      return id;
    })};
    cache.set(k,entry);
  }
  const ids=await entry.promise;
  if (ids.length) {
    res.setHeader('Cache-Control','public, max-age=300');
    res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=900');
  }
  return send(200,ids);
}
