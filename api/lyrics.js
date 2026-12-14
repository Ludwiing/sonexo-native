// Una consulta por canción. El primer resultado de LRCLIB puede ser un
// directo, una remezcla o una versión de otro artista con el mismo título.
const endpoint = 'https://lrclib.net/api/';
const clean = text => text.normalize('NFKD').toLowerCase()
  .replace(/[\u0300-\u036f’'‘]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const valid = text => typeof text === 'string' && text.length <= 256 && !/[\x00-\x1f\x7f\ufffd]/.test(text);
const release = text => clean(text.replace(/\s+[-–—]\s+(?:single|ep)$/i, ''));

function query(raw) {
  if (typeof raw !== 'string' || raw.length > 4096) return;
  const params = new URL(raw, 'http://localhost').searchParams;
  for (const [key, value] of params) {
    if (!['artist','title','album'].includes(key) || params.getAll(key).length !== 1 || !valid(value)) return;
  }
  const artist = params.get('artist')?.trim(), title = params.get('title')?.trim();
  if (!artist || !title || !clean(artist) || !clean(title)) return;
  return {artist, title, album:params.get('album')?.trim() || ''};
}

// Algunos catálogos colocan al invitado junto al título y otros junto al
// artista. Mantener sus créditos y los calificativos de versión al comparar.
function identity(artist, title) {
  const base = title.replace(/\s+[(\[]?(?:feat(?:uring)?|ft)\.?\s+([^()\[\]]+)[)\]]?$/i, (_,guest) => {
    artist += ' ' + guest;
    return '';
  });
  const credit = clean(artist.replace(/\s+(?:feat(?:uring)?|ft)\.?\s+/ig,' '));
  return {key:credit+'|'+clean(base), base};
}

function plain(text) {
  if (typeof text !== 'string' || text.length > 64000) return '';
  return text.replace(/\r\n?/g,'\n')
    .replace(/^\s*\[(?:ar|ti|al|by|length|offset|re|ve):[^\]\n]*\][ \t]*$/gim,'')
    .replace(/\[\d{1,3}:\d\d(?:[.:]\d{1,3})?\]|<\d{1,3}:\d\d(?:[.:]\d{1,3})?>/g,'')
    .replace(/^[ \t]+|[ \t]+$/gm,'').replace(/\n{3,}/g,'\n\n').trim();
}

export function selectLyrics(rows, song) {
  const key = identity(song.artist,song.title).key;
  const album = release(song.album || '');
  let best, score = -1;
  for (const row of rows.slice(0,20)) {
    if (!Number.isSafeInteger(row?.id) || row.id < 1 ||
        !valid(row.artistName) || !valid(row.trackName) || !valid(row.albumName ?? '') ||
        identity(row.artistName,row.trackName).key !== key) continue;
    const name = release(row.albumName || '');
    const exact = album && album === name;
    if (!exact && /\b(?:live|en vivo|en directo|unplugged|karaoke|acoustic|acustic[oa]|remix(?:es)?|instrumental|demo|tribute|cover)\b/.test(name)) continue;
    const instrumental = row.instrumental === true;
    const lyrics = instrumental ? '' : plain(row.plainLyrics) || plain(row.syncedLyrics);
    if (!instrumental && !lyrics) continue;
    const rank = (exact ? 2 : 0) + (lyrics ? 1 : 0);
    if (rank > score) {
      best = {lyrics, instrumental, source:endpoint+'get/'+row.id};
      score = rank;
    }
  }
  return best;
}

// Solo las solicitudes simultáneas comparten respuesta. No se guarda un
// archivo de letras. Espaciar las búsquedas por instancia y respetar las
// pausas del proveedor aunque la petición siguiente sea para otra canción.
const pending = new Map();
let tail = Promise.resolve(), next = 0, blockedUntil = 0, blockedStatus = 429;
const busy = (status, seconds) => ({status, seconds, data:{error:'retry_later'}});

async function lookup(song, deadline) {
  const wait = next - Date.now();
  if (wait > 0) await new Promise(resolve => setTimeout(resolve,wait));
  const now = Date.now();
  if (blockedUntil > now) return busy(blockedStatus, Math.ceil((blockedUntil-now)/1000));
  if (deadline-now < 500) return busy(503,2);
  const params = new URLSearchParams({artist_name:song.artist, track_name:identity(song.artist,song.title).base});
  const response = await fetch(endpoint+'search?'+params, {
    redirect:'error', signal:AbortSignal.timeout(Math.min(5000,deadline-now)),
    headers:{'User-Agent':'Sonexo/1.0 (https://www.sonexo.app)', Accept:'application/json'}
  });
  if (response.status === 429 || response.status === 503) {
    const pause = response.headers.get('retry-after');
    const delay = /^\d{1,8}$/.test(pause) ? Math.max(1,Number(pause)) : response.status === 429 ? 60 : 2;
    blockedUntil = Date.now() + Math.ceil(delay*(1000 + Math.random()*200));
    blockedStatus = response.status;
    return busy(blockedStatus, Math.ceil((blockedUntil-Date.now())/1000));
  }
  if (response.status === 404) return {status:404,data:{error:'not_found'}};
  if (!response.ok || !/^application\/json\b/i.test(response.headers.get('content-type'))) throw Error();
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > 4*1024*1024) throw Error();
    chunks.push(chunk);
  }
  const rows = JSON.parse(Buffer.concat(chunks).toString());
  if (!Array.isArray(rows)) throw Error();
  const data = selectLyrics(rows,song);
  return data ? {status:200,data} : {status:404,data:{error:'not_found'}};
}

function resolveLyrics(song) {
  const key = JSON.stringify(song);
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= 6) return busy(503,2);
  const deadline = Date.now()+7100;
  const job = tail.then(()=>lookup(song,deadline)).catch(()=>({status:502,data:{error:'upstream_error'}}));
  pending.set(key,job);
  tail = job.then(()=>{
    pending.delete(key);
    next = Date.now()+225;
  });
  return job;
}

export default async function handler(req,res) {
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Expose-Headers','Retry-After');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow','GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Methods','GET, HEAD, OPTIONS');
    res.statusCode = req.method === 'OPTIONS' ? 204 : 405;
    return res.end();
  }
  res.setHeader('Content-Type','application/json; charset=utf-8');
  let song;
  try {
    if (req.query && !req.url?.includes('?')) {
      const fields = Object.entries(req.query);
      if (fields.every(([,v]) => typeof v === 'string'))
        song = query('/api/lyrics?' + new URLSearchParams(fields));
    } else song = query(req.url);
  } catch {}
  const result = song ? await resolveLyrics(song) : {status:400,data:{error:'invalid_request'}};
  if (result.seconds) res.setHeader('Retry-After',String(result.seconds));
  res.statusCode = result.status;
  return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(result.data));
}
