import {genreCatalog} from '../server/genre-catalog.js';
// Catálogo móvil y respaldo si el navegador no puede consultar iTunes directamente.
const cache = new Map();
const validText = s => typeof s === 'string' && s.length <= 512 && s.trim() && !/[\x00-\x1f\x7f\ufffd]/.test(s);
const positive = n => Number.isSafeInteger(n) && n > 0;

function query(url) {
  if (typeof url !== 'string' || url.length > 2048) return;
  const params = new URL(url, 'http://localhost').searchParams;
  if (params.size !== 1) return;
  const [[key, raw]] = params;
  if (key === 'genre' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &'.+/-]{0,63}$/u.test(raw))
    return {genre: raw.trim().replace(/ +/g, ' ').toLowerCase()};
  if (key === 'id' || key === 'artistId') {
    if (/^[1-9]\d{0,14}$/.test(raw)) return {[key]: raw};
    return;
  }
  if (!['term', 'artist'].includes(key) || !validText(raw)) return;
  const term = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (term.length >= 2 && term.length <= 140) return {[key]: term};
}

// Conservar solo los campos que usan el catálogo, las portadas y las muestras.
function metadata(row, entity, id) {
  if (!positive(row?.collectionId) || (id && String(row.collectionId) !== id) ||
      !validText(row.artistName) || !validText(row.collectionName)) return;
  const item = {collectionId: row.collectionId, collectionName: row.collectionName, artistName: row.artistName};
  if (entity === 'song') {
    if (row.kind !== 'song' || !positive(row.trackId) || !validText(row.trackName)) return;
    Object.assign(item, {kind: 'song', trackId: row.trackId, trackName: row.trackName});
  } else {
    if (row.wrapperType !== 'collection' || (row.collectionType && row.collectionType !== 'Album')) return;
    item.wrapperType = 'collection';
  }
  for (const key of ['artistId', 'discNumber', 'trackNumber', 'trackTimeMillis', 'trackCount'])
    if (positive(row[key])) item[key] = row[key];
  for (const key of ['collectionArtistName', 'primaryGenreName', 'releaseDate'])
    if (validText(row[key])) item[key] = row[key];
  for (const key of ['artworkUrl100', 'trackViewUrl', 'previewUrl']) {
    const value = row[key];
    if (typeof value === 'string' && value.length <= 2048 &&
        /^https:\/\/(?:[a-z0-9-]+\.)+(?:apple\.com|mzstatic\.com|itunes\.com)\/[^\s]+$/i.test(value))
      item[key] = value;
  }
  return item;
}

async function fetchRows(url, entity, id, limit) {
  const response = await fetch(url, {
    redirect: 'error', signal: AbortSignal.timeout(4500), headers: {Accept: 'application/json'}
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
  const rows = results.slice(0, limit + 1).map(row => metadata(row, entity, id)).filter(Boolean).slice(0, limit);
  // El lookup móvil devuelve solo pistas. Conservar también la fecha de
  // la edición solicitada sin confundirla con la de cada grabación.
  if (id) {
    const album = results.find(r => r?.wrapperType === 'collection' && String(r.collectionId) === id);
    const date = metadata(album, 'album', id)?.releaseDate;
    if (date) for (const row of rows) row.collectionReleaseDate = date;
  }
  return rows;
}

function catalog(input, entity) {
  const id = input.id || input.artistId;
  const limit = input.id ? 200 : input.artistId ? 15 : input.artist ? 100 : entity === 'song' ? 40 : 20;
  const filter = id ? {id} : input.artist ? {term: input.artist, attribute: 'artistTerm'} : {term: input.term};
  const params = new URLSearchParams({country: 'US', media: 'music', ...filter, entity, limit});
  const url = 'https://itunes.apple.com/' + (id ? 'lookup' : 'search') + '?' + params;
  const hit = cache.get(url);
  if (hit?.expires > Date.now()) return hit.promise;
  if (cache.size >= 64) cache.delete(cache.keys().next().value);
  const entry = {expires: Date.now() + 300_000};
  function forget() { if (cache.get(url) === entry) cache.delete(url); }
  entry.promise = fetchRows(url, entity, input.id, limit).then(rows => {
    if (!rows.length) forget();
    return rows;
  }, error => { forget(); throw error; });
  cache.set(url, entry);
  return entry.promise;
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
  function send(status, data) {
    res.statusCode = status;
    return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(data));
  }
  let input;
  try { input = query(req.url); } catch {}
  if (!input) return send(400, {error: 'invalid_request'});
  if (input.genre) {
    let data;
    try { data = await genreCatalog(input.genre, metadata); }
    catch { return send(502, {error: 'upstream_error'}); }
    if (!data.partial && data.results.length) {
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=900');
    }
    return send(200, data);
  }
  const entities = input.term ? ['song', 'album'] : [input.artistId ? 'album' : 'song'];
  const replies = await Promise.allSettled(entities.map(entity => catalog(input, entity)));
  const ok = replies.filter(r => r.status === 'fulfilled');
  if (!ok.length) return send(502, {error: 'upstream_error'});
  const results = ok.flatMap(r => r.value);
  if (ok.length !== entities.length) return send(200, {results, partial: true});
  if (results.length) {
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=300');
  }
  return send(200, {results});
}
