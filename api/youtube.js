// El servidor solo resuelve identificadores públicos. La reproducción y la
// comprobación de disponibilidad corresponden al iframe oficial de YouTube.
const recordingId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const videoId = /^[\w-]{11}$/;
const normalize = s => String(s ?? '').normalize('NFKC').toLowerCase()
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
  if (/^(?:(?:www|music|m)\.)?youtube\.com$/.test(u.hostname) &&
      u.pathname === '/watch' && u.searchParams.getAll('v').length === 1) id=u.searchParams.get('v');
  if (id && videoId.test(id)) return id;
}

function sameTrack(row, song) {
  const credit=row?.['artist-credit']?.map(c=>(c.name || c.artist?.name || '') + (c.joinphrase || '')).join('');
  return normalize(row?.title) === song.title && normalize(credit) === song.artist &&
    !/\b(live|remix|cover|karaoke|en vivo|directo|instrumental|acoustic|teaser|excerpt|preview)\b/i.test(row.disambiguation || '');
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
  async function lookup(id) {
    const row=await musicBrainz('/'+id,{inc:'artist-credits url-rels'},deadline);
    if (row.id?.toLowerCase() !== id.toLowerCase() || !sameTrack(row,song)) return null;
    for (const rel of row.relations || []) {
      if (rel.ended || !['free streaming','streaming'].includes(rel.type)) continue;
      const id=linkedVideo(rel.url?.resource);
      if (id) return id;
    }
    return null;
  }
  if (song.mbid) {
    const known=await lookup(song.mbid);
    if (known) return known;
  }
  // La grabación de estudio y su videoclip suelen tener MBID distintos.
  const query='recording:"'+song.title+'" AND artist:"'+song.artist+'" AND video:true';
  const {recordings}=await musicBrainz('',{query,limit:'6'},deadline);
  const match=recordings?.find(r=>recordingId.test(r.id) && r.id!==song.mbid && sameTrack(r,song));
  return match ? lookup(match.id) : null;
}

function artistVideo(item, song) {
  const {title,channelTitle,liveBroadcastContent}=item?.snippet || {};
  if (liveBroadcastContent!=='none' || typeof title!=='string' || typeof channelTitle!=='string') return false;
  const channel=normalize(channelTitle).replaceAll(' ','');
  const owner=song.artist.replaceAll(' ','');
  if (![owner,owner+'vevo',owner+'topic',owner+'official',owner+'oficial'].includes(channel)) return false;
  const text=normalize(title.replace(/&amp;|&quot;|&#39;|&apos;/gi,s=>s==='&amp;'?'&':"'"))
    .replace(/\s+(?:(?:official |oficial )?(?:music video|video musical|video|audio|lyric video|visualizer)(?: oficial)?)(?: hd| 4k)?$/,'');
  return text===song.title || text===song.artist+' '+song.title;
}

async function fromYouTube(song,key,deadline) {
  // Presupuesto conservador por instancia. La cuota global la controla Google.
  const now=Date.now();
  while (searches.length && searches[0]<now-86400000) searches.shift();
  if (now>=deadline || now<retryYT || searches.length>=90 || searches.at(-8)>now-60000) return null;
  searches.push(now);
  const params=new URLSearchParams({
    part:'snippet',type:'video',videoCategoryId:'10',videoEmbeddable:'true',videoSyndicated:'true',
    q:song.artist+' '+song.title+' official',maxResults:'8',
    fields:'items(id/videoId,snippet(title,channelTitle,liveBroadcastContent))'
  });
  try {
    const data=await json('https://www.googleapis.com/youtube/v3/search?'+params,
      {'X-Goog-Api-Key':key},deadline,2400);
    return data.items?.find(i=>typeof i?.id?.videoId==='string' &&
      videoId.test(i.id.videoId) && artistVideo(i,song))?.id.videoId || null;
  } catch { retryYT=Date.now()+60000; return null; }
}

async function resolve(song) {
  const key=process.env.SONEXO_YOUTUBE_API_KEY?.trim();
  const deadline=Date.now()+5800;
  const linked=await fromRecording(song,deadline-(key?2000:0)).catch(()=>null);
  return linked || (key ? fromYouTube(song,key,deadline) : null);
}

export default async function handler(req,res) {
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  const send=(status,id=null)=>{res.statusCode=status;res.end(JSON.stringify({id}))};
  if (req.method!=='GET') {res.setHeader('Allow','GET');return send(405)}
  if (req.headers?.['sec-fetch-site']==='cross-site') return send(403);
  let song;
  try {song=query(req.url)} catch {}
  if (!song) return send(400);
  const k=JSON.stringify(song);
  let entry=cache.get(k);
  if (!entry || entry.expires<=Date.now()) {
    if (cache.size>=256) cache.delete(cache.keys().next().value);
    entry={expires:Date.now()+60000,promise:resolve(song).then(id=>{
      if (id) entry.expires=Date.now()+900000;
      return id;
    })};
    cache.set(k,entry);
  }
  const id=await entry.promise;
  if (id) {
    res.setHeader('Cache-Control','public, max-age=300');
    res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=900');
  }
  return send(200,id);
}
