// Respaldo fechado del ranking diario. La fecha de publicación nunca se
// sustituye por el reloj del navegador al fallar la conexión.
const rankingUrl = 'https://kworb.net/spotify/country/global_daily.html';
const chartSnapshot = {title:'Last Christmas', artist:'Wham!', date:'2026-12-11', source:rankingUrl};
let topChart = chartSnapshot;
let topSong;
function validChart(data) {
  return data && data.source === rankingUrl && typeof data.title === 'string' &&
    typeof data.artist === 'string' && data.title.length > 0 && data.title.length <= 250 &&
    data.artist.length > 0 && data.artist.length <= 180 && /^\d{4}-\d{2}-\d{2}$/.test(data.date) &&
    Number.isFinite(Date.parse(data.date)) && data.date >= chartSnapshot.date;
}
function chartBadge(v) {
  if (v.id !== topSong?.id) return '';
  const date = new Date(topChart.date + 'T12:00:00Z').toLocaleDateString(tr('es-DO','en-US'), {
    day:'numeric', month:'short', year:'numeric', timeZone:'UTC'
  });
  const label = tr('N.º 1 global en Spotify según Kworb · ','#1 globally on Spotify according to Kworb · ') + date;
  return '<a class="chartBadge" target="_blank" rel="noopener noreferrer" href="' + rankingUrl +
    '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' + ic('earth') +
    '<b>#1 Global</b><span>Spotify · ' + esc(date) + '</span> ↗</a>';
}
function chartTrack(entry) {
  const local = seasonalTracks.find(a=>a.artist===entry.artist && a.topicTrack===entry.title);
  if (local) return item(byId.get(local.id),entry.title);
  if (entry.song?.trackName && Number.isSafeInteger(entry.song.collectionId)) {
    const album = fromStore(entry.song);
    if (album) return item(album,entry.song.trackName);
  }
  return null;
}
async function resolveTop(entry) {
  const known = chartTrack(entry);
  if (known) return known;
  const matches = await apple('search',{term:entry.title+' '+entry.artist, entity:'song', limit:15});
  const title = clean(entry.title.split(/\s+\(feat\./i)[0]);
  const artist = clean(entry.artist.split(/, | & | feat\. /i)[0]);
  const row = matches.find(x => {
    const who = clean(x.artistName);
    return clean(x.trackName?.split(/\s+\(feat\./i)[0])===title &&
      (who === clean(entry.artist) || who === artist || who.startsWith(artist+' '));
  });
  if (!row) return null;
  // No conservar en local las URL temporales de los fragmentos.
  const {trackName,artistName,collectionName,collectionId,trackId,artworkUrl100,primaryGenreName,releaseDate} = row;
  entry.song = {kind:'song',trackName,artistName,collectionName,collectionId,trackId,artworkUrl100,primaryGenreName,releaseDate};
  return item(fromStore(row),row.trackName);
}
function startChart() {
  for (const a of seasonalTracks) {
    a.topicTrack=a.tracks[0];
    const record=addAlbum(a);
    if (record!==a) {
      // Mantener la lista completa obtenida en una visita anterior y actualizar
      // los perfiles editoriales aunque la edición ya figure en el historial.
      Object.assign(record, {
        topicTrack:a.topicTrack, topics:a.topics, profileGenres:a.profileGenres,
        tags:a.tags, storeGenre:a.storeGenre, year:a.year, cover:a.cover,
        storeIds:{...record.storeIds,...a.storeIds}
      });
      if (!record.tracks.includes(a.topicTrack)) {
        const i=record.tracks.findIndex(t=>record.storeIds[clean(t)]===a.storeIds[clean(a.topicTrack)]);
        if (i>=0) record.tracks[i]=a.topicTrack;
        else record.tracks.push(a.topicTrack);
      }
    }
  }
  const saved = read('chart',null);
  if (validChart(saved)) {
    const song = chartTrack(saved);
    if (song) { topChart=saved; topSong=song; }
  }
  topSong ||= chartTrack(chartSnapshot);
  go(topSong);
  const endpoint = location.hostname.endsWith('.chatgpt.site') ?
    'https://sonexo-music.vercel.app/api/chart' : './api/chart';
  const initial = renderId, camera = explorer3d.revision;
  return fetch(endpoint,{credentials:'omit', signal:AbortSignal.timeout(7000)})
    .then(r=>r.ok?r.json():null)
    .then(async entry=>{
      if (!validChart(entry) || entry.date < topChart.date) return;
      const same = entry.title===topChart.title && entry.artist===topChart.artist;
      const song = same ? topSong : await resolveTop(entry);
      if (!song) return;
      if (same && topChart.song) entry.song=topChart.song;
      save('chart',entry);
      topChart=entry;topSong=song;
      const badge=document.querySelector('.chartBadge');
      if (badge) badge.outerHTML=chartBadge(cur);
      // Empezar en 3D permite actualizar el número uno. Una respuesta
      // tardía respeta el giro o el cambio de vista que ya hizo el usuario.
      if (!same && initial===renderId && overlay.hidden && results.hidden &&
          !currentSample && !level && !tx && !ty && camera===explorer3d.revision && !query.value) {
        trail=[]; at=-1; views.length=0; savedGraphs.clear();
        go(song);
      }
    }).catch(()=>{});
}
