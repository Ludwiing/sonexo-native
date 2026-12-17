// Se comparte la clasificación diaria, nunca el sorteo del oyente.
let homeChart=chartSnapshot, topChart, topSong;
const chartKey=entry=>clean(entry.artist)+'|'+clean(entry.title);
const chartSongs=new Map(chartSnapshot.tracks.filter(row=>row.song).map(row=>[chartKey(row),row.song]));
const chartAlbums=new Map();
const chartReadyLocally=row=>chartAlbums.has(chartKey(row))||chartSongs.has(chartKey(row));
const chartLookups=new Set();
let chartRotation=read('chartRotation',[]);
if(!Array.isArray(chartRotation))chartRotation=[];

function validChart(data) {
  if(data?.source!==rankingUrl || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
     data.date<chartSnapshot.date || !Number.isFinite(Date.parse(data.date)) ||
     new Date(data.date).toISOString().slice(0,10)!==data.date ||
     !Array.isArray(data.tracks) || data.tracks.length!==50)return false;
  const valid=(s,n)=>typeof s==='string'&&s.length<=n&&s.trim();
  return data.tracks.every((row,i)=>row?.rank===i+1&&valid(row.title,250)&&valid(row.artist,180))&&
    new Set(data.tracks.map(chartKey)).size===50;
}
function chartDate(day) {
  return new Date(day + 'T12:00:00Z').toLocaleDateString(tr('es-DO','en-US'), {
    day:'numeric', month:'short', year:'numeric', timeZone:'UTC'
  });
}
function chartBadge(v) {
  if (v.id !== topSong?.id) return '';
  const date=chartDate(topChart.date);
  const rank=topChart.rank;
  const label=tr('N.º '+rank+' global en Spotify según Kworb · ','#'+rank+' globally on Spotify according to Kworb · ')+date;
  return '<a class="chartBadge" target="_blank" rel="noopener noreferrer" href="' + rankingUrl +
    '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' + ic('earth') +
    '<b>#'+rank+' Global</b><span>Spotify · ' + esc(date) + '</span> ↗</a>';
}

function chartTrack(entry) {
  const key=chartKey(entry);
  const local=chartAlbums.get(key);
  if(local)return item(local,local.topicTrack);
  const row=chartSongs.get(key);
  if(!row)return null;
  const album=fromStore(row);
  const profile=chartProfiles.get(row.collectionId);
  if(album&&profile)trackTags.set(idFor(album,row.trackName),profile);
  return album?item(album,row.trackName):null;
}
// El ranking puede llegar antes que las portadas. Mantener los puestos sin
// hacer consultas por cada canción ni consumir la rotación de inicio.
function chartSearchSongs() {
  return homeChart.tracks.map(entry=>chartTrack(entry)||item({
    id:'kworb-'+chartKey(entry),artist:entry.artist,title:'',origin:'kworb',
    tags:[],tracks:[entry.title]
  },entry.title));
}
async function resolveTop(entry) {
  const key=chartKey(entry);
  if(chartLookups.has(key))return;
  chartLookups.add(key);
  const matches = await apple('search',{term:entry.title+' '+entry.artist,entity:'song',limit:15});
  const title = clean(entry.title.split(/\s+\(feat\./i)[0]);
  const artist = clean(entry.artist);
  const row = matches.find(x => {
    const who=clean(x.artistName);
    return x.kind==='song'&&Number.isSafeInteger(x.collectionId)&&x.collectionName&&
      clean(x.trackName?.split(/\s+\(feat\./i)[0])===title&&(who===artist||who.startsWith(artist+' '));
  });
  if (!row) return;
  // Conservar solo metadatos de la canción elegida, sin URL de audio temporal.
  const {trackName,artistName,artistId,collectionName,collectionArtistName,collectionId,trackId,artworkUrl100,primaryGenreName,releaseDate}=row;
  entry.song={kind:'song',trackName,artistName,artistId,collectionName,collectionArtistName,collectionId,trackId,artworkUrl100,primaryGenreName,releaseDate};
  chartSongs.set(key,entry.song);
  save('chart',homeChart);
}

// La rotación usa título e intérprete, no el puesto, que cambia cada día.
// Al agotar la lista empieza una nueva ronda sin repetir la última canción.
function pickChartEntry(tracks) {
  const unseen=tracks.filter(row=>!chartRotation.includes(chartKey(row)));
  const choices=unseen.length?unseen:tracks.filter(row=>chartKey(row)!==chartRotation.at(-1));
  return choices.length?choices[Math.floor(Math.random()*choices.length)]:null;
}
function showChartSong(edition,entry,song) {
  const key=chartKey(entry);
  const ranked=new Set(edition.tracks.map(chartKey));
  chartRotation=chartRotation.filter(id=>ranked.has(id));
  if(chartRotation.includes(key))chartRotation=[];
  chartRotation.push(key);
  save('chartRotation',chartRotation);
  topChart={...entry,date:edition.date};
  topSong=song;
  go(song,true,null,false,null,true);
  trail[at].suggested=true;
}
function readyChartSong() {
  // Siempre hay un mapa disponible, incluso en el primer arranque sin red.
  for(const edition of [homeChart,chartSnapshot]){
    const ready=edition.tracks.filter(chartReadyLocally);
    const entry=pickChartEntry(ready);
    if(!entry)continue;
    const song=chartTrack(entry);
    if(song){showChartSong(edition,entry,song);return}
  }
}
function personalHomeSong() {
  if(typeof profileSession==='undefined'||!profileSession.name)return;
  const library=orbitRanking(profileSession.orbit.filter(row=>row.liked),saved);
  if(!library.length)return;
  const pick=rows=>rows[Math.floor(Math.random()*rows.length)];
  const seed=pick(library).v;
  // Parejas en orden aleatorio por pestaña y perfil. Ningún dato se sincroniza.
  const next=read('homeNext',null),pending=typeof next==='boolean';
  const discover=pending?next:Math.random()>=.5;
  save('homeNext',pending?null:!discover);
  if(!discover)return seed;
  const known=new Set(library.map(row=>keyOf(row.v)));
  const remaining=library.map(row=>row.v).filter(v=>keyOf(v)!==keyOf(seed));
  let source=seed;
  for(let attempt=0;attempt<3;attempt++){
    // Excluir guardadas antes del recorte por álbum y por número de vecinos.
    const eligible=v=>!known.has(keyOf(v))&&(!affinityOtherArtist||otherArtist(source,v));
    const matches=rankNeighbors(source,12,eligible).filter(row=>row.linked&&row.score>0);
    if(matches.length)return pick(matches).v;
    if(!remaining.length)break;
    source=remaining.splice(Math.floor(Math.random()*remaining.length),1)[0];
  }
  return seed;
}
function showHomeSong() {
  const song=personalHomeSong();
  if(!song){readyChartSong();return false}
  topSong=topChart=undefined;
  go(song,true,null,false,null,true);
  trail[at].suggested=true;
  trail[at].personalHome=true;
  return true;
}
function openChartHome() {
  const personal=showHomeSong();
  followServiceSelection(cur);
  if(personal)return;
  prepareChartSong();
}
// Una sola búsqueda en segundo plano para ampliar la rotación cuando
// entra música nueva. No bloquear el inicio automático ni consultar 50 fichas.
function prepareChartSong() {
  const missing=homeChart.tracks.filter(row=>!chartReadyLocally(row)&&!chartLookups.has(chartKey(row)));
  const next=pickChartEntry(missing);
  if(next)resolveTop(next).catch(()=>{});
}
function startChart(restorePlayback) {
  for (const a of seasonalTracks) {
    a.topicTrack=a.tracks[0];
    const record=addAlbum(a);
    chartAlbums.set(chartKey({title:a.topicTrack,artist:a.artist}),record);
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
  const saved=read('chart',null);
  if(validChart(saved)){
    homeChart=saved;
    for(const row of saved.tracks){
      const song=row.song;
      if(song?.kind==='song'&&Number.isSafeInteger(song.collectionId)&&
         [song.trackName,song.artistName,song.collectionName].every(s=>typeof s==='string'&&s.trim())&&
         [song.primaryGenreName,song.artworkUrl100,song.collectionArtistName].every(s=>s==null||typeof s==='string'))
        chartSongs.set(chartKey(row),song);
    }
  }
  const restored=restorePlayback?.();
  const personal=!restored&&showHomeSong();
  const initial=renderId,camera=explorer3d.revision,request=sampleRequest;
  const endpoint=location.hostname.endsWith('.chatgpt.site')?
    'https://sonexo-music.vercel.app/api/chart':'./api/chart';
  return fetch(endpoint,{credentials:'omit',signal:AbortSignal.timeout(7000)})
    .then(r=>r.ok?r.json():null).catch(()=>null)
    .then(async data=>{
      if(validChart(data)&&data.date>homeChart.date){
        for(const row of data.tracks)row.song=chartSongs.get(chartKey(row));
        homeChart=data;
        save('chart',homeChart);
      }
      // Un cambio de puesto solo actualiza la insignia. No volver a sortear
      // ni reiniciar el reproductor al recibir la lista del día.
      if(restored||personal||!topChart)return;
      const active=homeChart.tracks.find(row=>chartKey(row)===chartKey(topChart));
      if(active&&(active.rank!==topChart.rank||topChart.date!==homeChart.date)){
        topChart={...active,date:homeChart.date};
        const badge=document.querySelector('.center .chartBadge');
        if(badge&&cur.id===topSong.id)badge.outerHTML=chartBadge(cur);
      }
      if(active){prepareChartSong();return}
      const next=pickChartEntry(homeChart.tracks);
      if(!chartReadyLocally(next))await resolveTop(next).catch(()=>{});
      if(typeof myOrbit!=='undefined'&&myOrbit.active)return;
      if(/^\/g[A-Za-z0-9_-]{12}$/.test(location.pathname)||initial!==renderId||request!==sampleRequest||!overlay.hidden||!results.hidden||currentSample||level||tx||ty||
          camera!==explorer3d.revision||query.value||query===document.activeElement)return;
      // La selección anterior salió del Top 50 antes de iniciar el audio.
      const song=chartTrack(next);
      if(!song&&!homeChart.tracks.some(chartReadyLocally))return;
      trail=[];at=-1;views.length=0;savedGraphs.clear();
      if(song)showChartSong(homeChart,next,song);
      else readyChartSong();
      followServiceSelection(topSong);
    });
}
