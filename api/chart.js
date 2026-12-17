const source = 'https://kworb.net/spotify/country/global_daily.html';
const entities = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ',
  rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—',
};

export function plainText(html) {
  return html.replace(/<[^>]*>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, entity) => {
      if (entity[0] !== '#') return entities[entity.toLowerCase()] ?? match;
      const code = Number(entity.slice(1).replace(/^x/i, '0x'));
      return String.fromCodePoint(code);
    })
    .replace(/\s+/g, ' ').trim();
}

export function parseChart(html) {
  const table = /<table\b[^>]*\bid\s*=\s*["']spotifydaily["'][^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!table) throw Error('Falta la tabla diaria de Spotify');

  // La fecha del informe suele ir por detrás de la fecha de consulta.
  const heading = plainText(html.slice(0, table.index));
  const match = heading.match(/Spotify Daily Chart\s*[-–]\s*Global\s*[-–]\s*(\d{4}[/-]\d{2}[/-]\d{2})\b/i);
  const date = match?.[1].replaceAll('/', '-');
  if (!date || new Date(date).toISOString().slice(0, 10) !== date)
    throw Error('Fecha de la lista global no válida');

  const tracks = new Map();
  for (const row of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    if (!cells.length) continue;
    const position = plainText(cells[0][1]);
    if (!/^(?:[1-9]|[1-4]\d|50)$/.test(position)) continue;
    const rank = Number(position);

    // Los enlaces identifican el título y el artista principal aunque cambien
    // de orden, tengan guiones o aparezcan más artistas invitados.
    const links = [...row[1].matchAll(/<a\b[^>]*\bhref\s*=\s*["'][^"']*?\/(artist|track)\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi)];
    const name = type => plainText(links.find(link => link[1].toLowerCase() === type)?.[2] ?? '');
    const title = name('track');
    const artist = name('artist');
    if (!title || !artist || tracks.has(rank)) throw Error('Puesto global no válido');
    const spotifyTrack=links.find(link=>link[1].toLowerCase()==='track')?.[0].match(/\/track\/([a-zA-Z0-9]{22})(?:\.html|["'])/)?.[1];
    tracks.set(rank,{rank,title,artist,...(spotifyTrack?{spotifyTrack}:{})});
    if (tracks.size===50) break;
  }
  if (tracks.size!==50 || new Set([...tracks.values()].map(t=>t.artist+'|'+t.title)).size!==50)
    throw Error('Top 50 global incompleto');
  // El CDN comparte una sola lista. Cada dispositivo hace su propio sorteo.
  // Mantener título y artista del primer puesto para clientes anteriores.
  const {title,artist}=tracks.get(1);
  return {title,artist,date,source,tracks:[...tracks.values()].sort((a,b)=>a.rank-b.rank)};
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
  try {
    const response = await fetch(source, {
      signal: AbortSignal.timeout(6000),
      headers: {Accept: 'text/html'},
      redirect: 'error',
    });
    if (!response.ok) throw Error('Lista no disponible');
    const chart = parseChart(await response.text());
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=3600');
    res.statusCode = 200;
    return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(chart));
  } catch {
    res.statusCode = 503;
    return res.end(req.method === 'HEAD' ? undefined : JSON.stringify({error: 'Lista global no disponible'}));
  }
}
