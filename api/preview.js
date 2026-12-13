// Se comparte la consulta de un álbum entre sus pistas. Solo se guardan los
// metadatos y las URL públicas de preescucha, nunca los archivos de audio.
const cache = new Map();
const fields = new Set(['artist', 'title', 'album', 'appleId', 'country', 'play']);
const validId = /^[1-9]\d{0,14}$/;
const validText = s => typeof s === 'string' && s.length <= 256 && !/[\x00-\x1f\x7f\ufffd]/.test(s);
const key = s => s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replace(/[‘’]/g, "'").replace(/[‐‑‒–—]/g, '-').replace(/\s+/gu, ' ').trim();

function query(url) {
  if (typeof url !== 'string' || url.length > 4096) return;
  const params = new URL(url, 'http://localhost').searchParams;
  for (const [name, value] of params) {
    if (!fields.has(name) || params.getAll(name).length !== 1 || !validText(value)) return;
  }
  const artist = params.get('artist')?.trim(), title = params.get('title')?.trim();
  const album = params.get('album')?.trim() || '', appleId = params.get('appleId') || '';
  const country = params.get('country') || 'US';
  if (!artist || !title || !key(artist) || !key(title) || !/^[a-z]{2}$/i.test(country)) return;
  if (appleId && !validId.test(appleId)) return;
  if (params.has('play') && params.get('play') !== '1') return;
  return {artist, title, album, appleId, country: country.toUpperCase(), play: params.has('play')};
}

function song(row) {
  if (row?.kind !== 'song' || !['number','string'].includes(typeof row.trackId) || !validId.test(String(row.trackId)) ||
      !validText(row.artistName) || !validText(row.trackName) ||
      typeof row.previewUrl !== 'string' || row.previewUrl.length > 2048) return;
  let url;
  try { url = new URL(row.previewUrl); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/^(?:[a-z0-9-]+\.)+(?:itunes\.apple\.com|mzstatic\.com|itunes\.com)$/.test(url.hostname) ||
      !/\.(?:m4a|aac|mp3)$/i.test(url.pathname)) return;
  return {
    url: url.href, appleId: String(row.trackId), artist: row.artistName, title: row.trackName,
    album: validText(row.collectionName) ? row.collectionName : ''
  };
}

async function fetchSongs(url, timeout) {
  const response = await fetch(url, {
    redirect: 'error', signal: AbortSignal.timeout(timeout), headers: {Accept: 'application/json'}
  });
  if (!response.ok) throw Error('iTunes');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 1024 * 1024) throw Error('Respuesta demasiado grande');
    chunks.push(chunk);
  }
  const {results} = JSON.parse(Buffer.concat(chunks).toString());
  if (!Array.isArray(results)) throw Error('Formato de iTunes');
  return results.slice(0, 201).map(song).filter(Boolean);
}

function songs(path, params, deadline) {
  const url = 'https://itunes.apple.com/' + path + '?' + new URLSearchParams(params);
  const hit = cache.get(url);
  if (hit?.expires > Date.now()) return hit.promise;
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw Error('Tiempo de espera agotado');
  if (cache.size >= 96) cache.delete(cache.keys().next().value);
  const entry = {expires: Date.now() + 15 * 60_000};
  entry.promise = fetchSongs(url, Math.min(remaining, 4500)).then(rows => {
    if (!rows.length) entry.expires = Date.now() + 60_000;
    return rows;
  }).catch(error => {
    if (cache.get(url) === entry) cache.delete(url);
    throw error;
  });
  cache.set(url, entry);
  return entry.promise;
}

async function resolvePreview({artist, title, album, appleId, country}) {
  const by = key(artist), track = key(title), release = key(album);
  const deadline = Date.now() + 7500;
  let failed = false;
  for (const store of new Set(['US', country])) {
    // appleId puede identificar una canción o el álbum que la contiene.
    const attempts = [];
    if (appleId) attempts.push(['lookup', {id: appleId, entity: 'song', country: store}]);
    attempts.push(['search', {term: title + ' ' + artist, entity: 'song', country: store, limit: 25}]);
    for (const [path, params] of attempts) {
      let rows;
      try { rows = await songs(path, params, deadline); } catch { failed = true; continue; }
      const matches = rows.filter(row => key(row.title) === track && key(row.artist) === by);
      if (matches.length) return matches.find(row => row.appleId === appleId) ||
        matches.find(row => release && key(row.album) === release) || matches[0];
    }
  }
  if (failed) throw Error('iTunes');
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.statusCode = req.method === 'OPTIONS' ? 204 : 405;
    return res.end();
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const send = (status, data) => {
    res.statusCode = status;
    return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(data));
  };
  let input;
  try { input = query(req.url); } catch {}
  if (!input) return send(400, {error: 'invalid_request'});
  try {
    const result = await resolvePreview(input);
    if (!result) return send(404, {error: 'not_found'});
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=900, stale-while-revalidate=300');
    // El audio se pide al tocar el botón. Apple sirve la muestra directamente
    // y admite los rangos de bytes que solicita Safari.
    if (input.play) {
      res.statusCode = 307;
      res.setHeader('Location', result.url);
      res.setHeader('Referrer-Policy', 'no-referrer');
      return res.end();
    }
    return send(200, result);
  } catch {
    return send(502, {error: 'upstream_error'});
  }
}
