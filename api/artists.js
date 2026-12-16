import {portraitResponse} from '../server/artist-portrait.js';
import {plainText} from './chart.js';

const source = 'https://www.billboard.com/charts/artist-100/';
// Última edición comprobada. Una respuesta fallida nunca recibe la fecha de hoy.
let latest = {
  source, date: '2026-12-12',
  artists: ['Olivia Rodrigo', 'Morgan Wallen', 'Ella Langley'],
};

function chartDate(html) {
  const picker = html.match(/<[^>]*\bid=["']chart-date-picker["'][^>]*>/i)?.[0];
  const date = picker?.match(/\bdata-date=["'](\d{4}-\d\d-\d\d)["']/i)?.[1];
  if (date && new Date(date).toISOString().slice(0, 10) === date) return date;
  const week = plainText(html.replaceAll('<', ' <')).match(/\bWeek of\s+([a-z]+) (\d{1,2}), (\d{4})\b/i);
  if (!week) throw Error('Falta la semana de la lista');
  const d = new Date(week[1] + ' ' + week[2] + ', ' + week[3] + ' UTC');
  if (d.getUTCDate() !== Number(week[2])) throw Error('Semana no válida');
  return d.toISOString().slice(0, 10);
}

export function parseArtists(html) {
  // Separar las filas antes de buscar puestos y títulos impide emparejar
  // el número de una fila incompleta con el artista de la siguiente.
  const [header, ...rows] = html.split(/<ul\b[^>]*\bclass\s*=\s*["'][^"']*\bo-chart-results-list-row(?=[\s"'])[^"']*["'][^>]*>/i, 4);
  if (!/<(?:title|h1|h2)\b[^>]*>[^<]*\bArtist 100\b/i.test(header) || rows.length !== 3)
    throw Error('Falta la lista Artist 100');
  const date = chartDate(header);
  const artists = rows.map((row, i) => {
    const position = row.match(/<li\b[^>]*>([\s\S]*?)<\/li>/i)?.[1] || '';
    const title = row.match(/<h3\b[^>]*\bid=["']title-of-a-story["'][^>]*>([\s\S]*?)<\/h3>/i)?.[1] || '';
    const artist = plainText(title);
    if (plainText(position) !== String(i + 1) || !artist || artist.length > 180)
      throw Error('Puesto o artista no válido');
    return artist;
  });
  if (new Set(artists).size !== 3) throw Error('Artistas repetidos');
  return {source, date, artists};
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
  const params=new URL(req.url||'/api/artists','http://localhost').searchParams;
  if(params.has('portrait'))return portraitResponse(params,req,res);
  let chart;
  try {
    const response = await fetch(source, {
      signal: AbortSignal.timeout(4000),
      headers: {Accept: 'text/html'},
      redirect: 'error',
    });
    if (!response.ok) throw Error('Lista no disponible');
    const entries = parseArtists(await response.text());
    if (entries.date < latest.date) throw Error('Edición anterior a la disponible');
    chart = latest = entries;
  } catch {
    chart = {...latest, snapshot: true};
  }
  res.statusCode = 200;
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('Vercel-CDN-Cache-Control', chart.snapshot
    ? 'public, s-maxage=300'
    : 'public, s-maxage=21600, stale-while-revalidate=3600');
  return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(chart));
}
