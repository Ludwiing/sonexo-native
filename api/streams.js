import {readFileSync} from 'node:fs';
import {plainText} from './chart.js';

const source = 'https://kworb.net/spotify/songs.html';
const reports = JSON.parse(readFileSync(new URL('../src/data/stream-reports.json', import.meta.url), 'utf8'));
const names = new Map(Object.entries(reports).map(([artist,report]) => [report.id,artist]));
const artistURL = id => 'https://kworb.net/spotify/artist/' + id + '_songs.html';

function reportDate(html,artist) {
  const header = plainText(html.slice(0,32768).replaceAll('<', ' <'));
  const normalize = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}+/gu,'').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!(' ' + normalize(header) + ' ').includes(' ' + normalize(artist) + ' spotify top songs '))
    throw Error('Titular del informe no válido');
  const date = header.match(/Last updated:\s*(\d{4}[/-]\d\d[/-]\d\d)\b/i)?.[1].replaceAll('/', '-');
  if (!date || new Date(date).toISOString().slice(0,10) !== date)
    throw Error('Fecha del informe no válida');
  return date;
}

// El informe global no indica la hora de corte. "date" es el día UTC de
// consulta y se mantiene intacto aunque el CDN sirva una copia en caché.
export function parseStreams(html,id=null) {
  const artist = names.get(id);
  if (id !== null && !artist)
    throw Error('Falta el informe del artista');
  if (!artist && !/Spotify\s+most\s+streamed\s+songs\s+of\s+all\s+time/i.test(html))
    throw Error('Falta la clasificación histórica de Spotify');
  const heading = artist ? /^song title$/i : /^artist and title$/i;
  const date = artist ? reportDate(html,artist) : new Date().toISOString().slice(0,10);
  for (const [,table] of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    let label = -1, total = -1;
    const tracks = [];
    for (const [,row] of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const columns = [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)];
      const cells = columns.map(m => plainText(m[1]));
      if (total < 0 || label < 0) {
        // La columna "Daily" mide únicamente el último día.
        total = cells.findIndex(s => /^streams$/i.test(s));
        label = cells.findIndex(s => heading.test(s));
        continue;
      }
      // Un asterisco delante del enlace señala una colaboración.
      const pair = artist ? null : cells[label]?.match(/^(.+?)\s+[-–]\s+(.+)$/);
      const title = artist ? cells[label]?.replace(/^\*\s*/, '') : pair?.[2];
      if (!title || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(cells[total])) continue;
      const streams = Number(cells[total].replaceAll(',', ''));
      if (!Number.isSafeInteger(streams) || streams <= 0) continue;
      // Only keep an exact track link from the title cell. A starred guest
      // credit alone does not identify the lead recording.
      const cell = columns[label][1];
      const link = cell.match(/<a\b[^>]*\shref\s*=\s*["'](?:https:\/\/open\.spotify\.com\/track\/([a-zA-Z0-9]{22})|(?:https:\/\/kworb\.net\/spotify\/|\/spotify\/|\.\.\/|\.\/)?track\/([a-zA-Z0-9]{22})\.html)["']/i);
      const spotifyTrack = !cells[label].startsWith('*') && (link?.[1] || link?.[2]);
      tracks.push({artist:artist || pair[1], title, streams, ...(spotifyTrack ? {spotifyTrack} : {})});
    }
    if (tracks.length) {
      tracks.sort((a,b) => b.streams - a.streams);
      return {source:artist ? artistURL(id) : source, date, tracks};
    }
  }
  throw Error('No hay totales mundiales válidos');
}

// Una sola consulta en vuelo por informe, incluso en el servidor local.
const pending = new Map();
async function fetchChart(id) {
  const response = await fetch(id ? artistURL(id) : source, {
    signal: AbortSignal.timeout(6000),
    headers: {Accept:'text/html'},
    redirect: 'error',
  });
  if (!response.ok) throw Error('Lista no disponible');
  return JSON.stringify(parseStreams(await response.text(),id));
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
  const ids = new URL(req.url || '/api/streams', 'http://localhost').searchParams.getAll('artist');
  if (ids.length && (ids.length !== 1 || !names.has(ids[0]))) {
    res.statusCode = 400;
    return res.end(req.method === 'HEAD' ? undefined : JSON.stringify({error:'Artista sin informe'}));
  }
  const id = ids[0] || null;
  try {
    if (!pending.has(id)) pending.set(id,fetchChart(id).finally(() => pending.delete(id)));
    const data = await pending.get(id);
    res.setHeader('Cache-Control', 'public, max-age=900');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=3600');
    res.statusCode = 200;
    return res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.statusCode = 503;
    return res.end(req.method === 'HEAD' ? undefined : JSON.stringify({error:'Totales mundiales no disponibles'}));
  }
}
