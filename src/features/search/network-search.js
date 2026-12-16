// El buscador de la cabecera sigue al mapa activo. Los nombres de sus
// nodos no se convierten en discos ni en canciones del historial.
function networkTrackCount(n){
 return n+(n===1?tr(' canción',' song'):tr(' canciones',' songs'));
}
function networkChoices(kind,net,term){
 const q=clean(term),tokens=q.split(' ').filter(Boolean);
 let rows=net.list;
 if(tokens.length){
  rows=rows.filter(node=>tokens.every(t=>node.search.includes(t)));
  const rank=node=>{
   const name=clean(node.name);
   return name===q||node.key===q?0:name.startsWith(q)?1:name.includes(q)?2:3;
  };
  const reach=node=>kind==='artists'&&typeof searchPopularity!=='undefined'?searchPopularity.artists.get(clean(node.name))||0:0;
  rows.sort((a,b)=>rank(a)-rank(b)||reach(b)-reach(a)||b.tracks.length-a.tracks.length);
 }
 return rows.slice(0,kind==='artists'?60:rows.length).map(node=>({id:kind+'|'+node.key,networkKind:kind,node}));
}
const genreCountId=key=>'genreCount-'+encodeURIComponent(key);
function networkOption({networkKind,node,featured},i){
 const artist=networkKind==='artists';
 const art=artist?picture(node.tracks[0]?.a,node.name):'<span class="networkGlyph">'+ic(networkKind)+'</span>';
 // Antes de consultar un género solo conocemos la selección de esta sesión.
 const count=node.tracks.length?networkTrackCount(node.tracks.length)+(artist?'':tr(' en la sesión',' in this session')):
  tr('Explorar conexiones','Explore connections');
 const note=featured?tr('Artista · Ver canciones','Artist · View songs'):node.lookupLabel||count;
 const id=artist?'':' id="'+genreCountId(node.key)+'"';
 return '<button role="option" id="opt'+i+'" aria-selected="false" class="result networkOption" data-num="'+i+'">'+
  art+'<span class="desc"><b>'+esc(node.name)+'</b><small'+id+'>'+esc(note)+'</small></span>'+ic('next')+'</button>';
}

const artistSearchIndex=new WeakMap();
// El teclado en pantalla puede provocar que ResizeObserver reconstruya
// el grafo, sin que haya cambiado la selección ni la consulta.
function sameNetwork(atlas){
 return graph?.atlas?.kind===atlas.kind&&graph.atlas.node.key===atlas.node.key;
}
function searchNetwork(atlas,term,current){
 const {kind}=atlas,net=artistSearchIndex.get(atlas)||atlas.net,q=clean(term),artist=kind==='artists';
 const local=networkChoices(kind,net,term);
 const label=artist?tr('Artistas','Artists'):tr('Géneros','Genres');
 const empty=tr('Sin coincidencias para «','No matches for “')+term+tr('»','”');
 const online=artist&&q.length>=2&&!local.some(({node})=>node.key===q);
 const hint=online?tr('Buscando artistas en iTunes…','Looking up artists on iTunes…'):'';
 display(local,local.length?label:hint||empty,local.length?hint:'','','network');
 if(!online)return;
 // No reemplazar el mapa mientras se escribe. Al seleccionar un artista
 // nuevo se reconstruye la red con los temas que devolvió el catálogo.
 const dead=()=>current!==job||results.hidden||!sameNetwork(atlas);
 pending=true;
 later=setTimeout(async()=>{
  if(dead())return;
  let found=local,info='';
  try{
   await searchApple(term,dead);
   if(dead())return;
   const fresh=musicNetwork(kind);
   artistSearchIndex.set(graph.atlas,fresh);
   found=networkChoices(kind,fresh,term);
  }catch{
   if(dead())return;
   info=tr('iTunes no está disponible ahora.','iTunes is unavailable right now.');
  }
  pending=false;
  if(enterAfterSearch&&found.length){choose(found[0]);return}
  display(found,found.length?label:empty,info,'','network');
 },550);
}

// Una búsqueda por etiqueta puede incluir coincidencias parciales. Exigir
// la etiqueta completa de la grabación antes de asociarla con un género.
async function loadGenreTracks(node,dead,refresh=false){
 const tag=node.tag||node.name;
 const params={query:'tag:"'+tag+'"',limit:100};
 let data;
 try{data=await mb('recording',params,dead,refresh)}
 catch(error){
  // Un único reintento por fallo de red o de servidor. mb conserva el
  // intervalo entre solicitudes y no se reintenta un límite de cuota.
  const temporary=error instanceof TypeError||error.name==='AbortError'||/^HTTP 50[234]$/.test(error.message);
  if(dead()||!temporary)throw error;
  data=await mb('recording',params,dead,true);
 }
 if(dead())return [];
 if(!Array.isArray(data?.recordings))throw Error('MusicBrainz');
 const key=clean(tag),songs=[];
 for(const result of data.recordings.slice(0,100)){
  if(!result.tags?.some(t=>clean(t.name)===key&&!(t.count<=0)))continue;
  const v=trackFromMB(result);
  if(v?.t&&node.accepts?.(v)!==false)songs.push(tagGenreTrack(v,tag));
 }
 return songs;
}
function tagGenreTrack(v,tag){
 const genres=v.a.trackGenres??=Object.create(null),title=clean(v.t);
 if(!genres[title]?.includes(tag)){
  genres[title]=[...(genres[title]||[]),tag];
  if(typeof neighborsCache!=='undefined')neighborsCache.clear();
 }
 return v;
}
async function directoryTracks(node,dead,refresh){
 const tag=node.tag||node.name;
 const endpoint=location.hostname.endsWith('.chatgpt.site')?'https://sonexo-music.vercel.app/api/search':'./api/search';
 const url=endpoint+'?'+new URLSearchParams({genre:tag.toLowerCase()});
 if(refresh)memory.delete(url);
 const data=await cached(url,()=>jsonGet(url,7000));
 if(data?.tag!==tag.toLowerCase()||!Array.isArray(data.results)){
  memory.delete(url);throw Error('genre');
 }
 if(data.partial||!data.results.length)memory.delete(url);
 if(dead())return [];
 const songs=[];
 for(const row of data.results.slice(0,150)){
  let a,title;
  if(row?.source==='apple'&&row.kind==='song'&&row.trackName){
   a=fromStore(row);title=row.trackName;
  }else if(row?.source==='lb'&&uuid(row.id)&&uuid(row.release)&&row.artist&&row.album&&row.title){
   a=albumFromMB({artist:row.artist,title:row.album,release:row.release,group:row.group,year:row.year,origin:'lb',tags:[tag]});
   if(!a)continue;
   title=row.title;
   if(!a.complete&&!a.tracks.includes(title))a.tracks.push(title);
   (a.ids??={})[clean(title)]=row.id;
  }
  if(!a||!title)continue;
  const v=item(a,title);
  if(node.accepts?.(v)!==false)songs.push(tagGenreTrack(v,tag));
 }
 return songs;
}

// El centro y el panel comparten la consulta incluso si cambia el tamaño
// del mapa. Actualizar la etiqueta sin mover la cámara ni abrir el panel.
function genreLabel(label){
 graph.root.artist=label;
 graph.atlas.node.lookupLabel=label;
 // Si ya estaba desplegada la búsqueda, conservar la selección y el scroll.
 const result=$(genreCountId(graph.atlas.node.key));
 if(result)result.textContent=label;
 const button=graph.centerEl.querySelector('.coverlink');
 button.querySelector('.label span').textContent=label;
 button.setAttribute('aria-label',graph.root.title+' · '+label);
}
function lookupGenre(atlas,retry=false){
 const {step,node}=atlas;
 function sync(state){
  const tracks=[...state.tracks.values()];
  graph.atlas.node.tracks=tracks;
  genreLabel(tracks.length?networkTrackCount(tracks.length):
   state.pending?tr('Buscando canciones…','Finding songs…'):
   state.failed?tr('Consulta fallida','Lookup failed'):tr('Sin coincidencias','No matches'));
  state.updatePanel?.();
 }
 if(!retry&&step.genre){
  sync(step.genre);
  return step.genre.first;
 }
 const tracks=new Map(node.tracks.map(v=>[keyOf(v),v]));
 const state=step.genre={tracks,pending:true,sources:new Set()};
 const dead=()=>!sameNetwork(atlas)||graph.atlas.step!==step||step.genre!==state;
 let ready;
 state.first=new Promise(resolve=>{ready=resolve});
 sync(state);
 // Una fuente lenta no bloquea las otras ni las canciones que ya había.
 function merge(songs,source){
  if(dead())return;
  for(const v of songs){
   if(!v?.t||/^(intro|skit|outro)\b/i.test(v.t))continue;
   const key=keyOf(v);
   if(!tracks.has(key))tracks.set(key,v);
   state.sources.add(source||(v.a.origin==='apple'?'iTunes':'ListenBrainz'));
  }
  if(tracks.size){sync(state);ready('ready')}
 }
 step.genreLookup=Promise.allSettled([
  loadGenreTracks(node,dead,retry).then(songs=>merge(songs,'MusicBrainz')),
  directoryTracks(node,dead,retry).then(songs=>merge(songs))
 ]).then(replies=>{
  if(dead()){
   delete state.updatePanel;
   if(step.genre===state)delete step.genre;
   ready('cancelled');return;
  }
  state.pending=false;
  state.failed=replies.some(r=>r.status==='rejected');
  sync(state);
  delete state.updatePanel;
  ready(tracks.size?'ready':state.failed?'error':'empty');
 });
 return state.first;
}

const genreStreamsSource='https://kworb.net/spotify/songs.html';
const streamsEndpoint=()=>location.hostname.endsWith('.chatgpt.site')?
 'https://sonexo-music.vercel.app/api/streams':'./api/streams';
const artistReports=new Map();
function genreStreamsSnapshot(){
 if(typeof streamSources==='undefined'||!streamSources)return null;
 const tracks=[];
 let latest='';
 for(const [artist,{id,date,totals}] of Object.entries(streamSources)){
  const source='https://kworb.net/spotify/artist/'+id+'_songs.html';
  if(date>latest)latest=date;
  for(const [title,streams] of Object.entries(totals))tracks.push({artist,title,streams,date,source});
 }
 return {date:latest,source:genreStreamsSource,tracks};
}
// Para grabaciones fuera del top mundial, consultar los informes de los
// artistas presentes en el panel. Compartir la descarga entre géneros.
function refreshArtistTotals(artist,entry){
 const {id,date}=entry,old=artistReports.get(id);
 if(old?.expires>Date.now())return old.job;
 const job=(async()=>{
  try{
   const data=await jsonGet(streamsEndpoint()+'?artist='+id,8500);
   const source='https://kworb.net/spotify/artist/'+id+'_songs.html';
   if(data?.source!==source||!streamDate(data.date)||data.date<date||!Array.isArray(data.tracks))return;
   const tracks=data.tracks.filter(t=>t?.artist===artist).map(t=>({...t,source}));
   if(typeof spotifyEmbed!=='undefined')spotifyEmbed.indexReport?.(tracks);
   const report=indexGenreStreams({...data,source:genreStreamsSource,tracks},true);
   if(!report)return;
   for(const [key,info] of report.counts){
    const prev=streamArchive.counts.get(key);
    if(!prev||info.date>=prev.date)streamArchive.counts.set(key,info);
   }
  }catch{} // Siempre se conserva el último informe fechado.
 })();
 artistReports.set(id,{job,expires:Date.now()+3600000});
 return job;
}
let streamReport,streamRequest,streamArchive;
// Un título a secas puede corresponder a varios intérpretes. Conservar
// también los subtítulos de versión para distinguir un directo del original.
function streamIdentity(artist,title){
 const text=s=>clean(s.replace(/['’]/g,'').replace(/\s+[([]\s*(?:feat(?:uring)?|ft)\.?\s[^)\]]+[)\]]/ig,'').replace(/\s+(?:feat(?:uring)?|ft)\.?\s[^–-]+$/i,''));
 const a=text(artist),t=text(title);
 return a&&t?a+'|'+t:'';
}
function streamDate(value){
 if(!/^\d{4}-\d\d-\d\d$/.test(value))return null;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value?date:null;
}
function indexGenreStreams(data,archive=false){
 const date=streamDate(data?.date);
 if(!date||data.source!==genreStreamsSource||!Array.isArray(data.tracks))return null;
 const counts=new Map();
 for(const row of data.tracks){
  if(typeof row?.artist!=='string'||typeof row.title!=='string'||!Number.isSafeInteger(row.streams)||row.streams<=0)continue;
  const key=streamIdentity(row.artist,row.title);
  if(!key||(counts.get(key)?.streams||0)>=row.streams)continue;
  if(archive){
   const stamp=streamDate(row.date??data.date),source=row.source??data.source;
   if(!stamp||source!==genreStreamsSource&&!/^https:\/\/kworb\.net\/spotify\/artist\/[a-zA-Z0-9]+_songs\.html$/.test(source))continue;
   counts.set(key,{streams:row.streams,date:stamp,source});
  }else counts.set(key,{streams:row.streams});
 }
 return counts.size?{date,counts}:null;
}
async function genreStreamReport(){
 if(streamReport?.expires>Date.now())return streamReport;
 if(streamRequest)return streamRequest;
 streamRequest=(async()=>{
  let report;
  try{
   const data=await jsonGet(streamsEndpoint(),8500);
   report=indexGenreStreams(data);
   if(report&&typeof spotifyEmbed!=='undefined')spotifyEmbed.indexReport?.(data.tracks);
  }catch{}
  if(report)streamReport={...report,expires:Date.now()+3600000};
  return report;
 })();
 try{return await streamRequest}finally{streamRequest=null}
}

// El panel solo se abre al pedir las canciones del nodo central.
function openNetworkTracks(){
 const atlas=graph?.atlas;
 if(!atlas)return;
 const {node,kind,net}=atlas;
 // El árbol puede conocer éxitos que todavía no tienen edición local.
 // La lista comparte las mismas grabaciones, sin incorporarlas como discos.
 const hits=kind==='artists'?(atlas.step?.hits?.length?atlas.step.hits:artistHits(node)):[];
 const identity=v=>recordingKey({artist:node.name,t:v.t});
 const featured=new Set(hits.map(hit=>identity(hit.v)));
 const top=new Map(hits.filter(hit=>hit.streams).map(hit=>[identity(hit.v),hit]));
 const tracks=featured.size?[...hits.map(hit=>hit.v),...node.tracks.filter(v=>!featured.has(identity(v)))]:node.tracks;
 if(!tracks.length){
  const related=net.neighbors(node).filter(r=>r.node.tracks.length).map(r=>r.node);
  const alternatives=related.length?related:net.roots.filter(r=>r.tracks.length);
  const lookup=kind==='genres'&&node.key;
  const searching=tr('Buscando canciones en los catálogos…','Searching music catalogs…');
  const note=lookup?searching:tr('No hay canciones disponibles.','No songs available.');
  const label=related.length?tr('Géneros relacionados','Related genres'):tr('Otros géneros con canciones','Other genres with songs');
  const rows=alternatives.map((n,i)=>'<button class="result" data-network-key="'+i+'">'+ic(kind)+
   '<span class="desc"><b>'+esc(n.name)+'</b><small>'+networkTrackCount(n.tracks.length)+'</small></span>'+ic('next')+'</button>').join('');
  const retry=lookup?'<button class="smallLink" id="genreLookup" hidden>'+tr('Volver a buscar','Search again')+'</button>':'';
  const version=showPanel(node.name,kind,'<p class="networkNote" role="status">'+note+'</p>'+retry+
   (rows?'<div id="genreAlternatives"'+(lookup?' hidden':'')+'><div class="sectionTitle">'+label+'</div>'+rows+'</div>':''));
  panel.querySelectorAll('[data-network-key]').forEach((b,i)=>b.onclick=()=>{
   dismiss();enterNetwork(kind,alternatives[i].key);
  });
  if(!lookup)return;
  const button=$('genreLookup'),status=panel.querySelector('.networkNote');
  async function searchGenre(refresh){
   button.hidden=true;
   if(rows)$('genreAlternatives').hidden=true;
   status.textContent=searching;
   const result=await lookupGenre(atlas,refresh);
   if(result==='cancelled'||panelVersion!==version||!sameNetwork(atlas))return;
   if(result==='ready')return openNetworkTracks();
   status.textContent=result==='empty'?tr('No encontramos grabaciones con esta etiqueta.','No recordings matched this tag.'):
    tr('No se pudieron consultar todos los catálogos.','Some catalogs are unavailable right now.');
   button.hidden=false;
   if(rows)$('genreAlternatives').hidden=false;
  }
  button.onclick=()=>searchGenre(true);
  return searchGenre(false);
 }
 const hint=tr('Buscar canción, artista o álbum','Search for a song, artist or album');
 const genre=kind==='genres'&&atlas.step?.genre;
 const status=(genre?'<div id="genreSources" role="status"></div>':'')+'<div id="networkStreams" role="status">'+
  tr('Consultando reproducciones mundiales de Spotify…','Loading worldwide Spotify streams…')+'</div>';
 showPanel(node.name,kind,'<div class="networkFilter"><label>'+ic('search')+
  '<input type="search" autocomplete="off" placeholder="'+hint+'" aria-label="'+hint+'"></label>'+
  '<span role="status" id="networkCount"></span>'+status+'</div><div id="networkTracks"></div>');
 const input=panel.querySelector('.networkFilter input'),list=$('networkTracks');
 function catalogRow(v){
  const key=streamIdentity(v.artist,v.title),artistKey=kind==='artists'?streamIdentity(node.name,v.title):key;
  const hit=top.size&&top.get(identity(v));
  return {v,key,artistKey,hit:hit&&{streams:hit.streams,source:hit.source,date:streamDate(hit.date)},
   search:clean(v.title+' '+v.artist+' '+v.a.title)};
 }
 const catalog=tracks.map(catalogRow);
 const locale=tr('es-DO','en-US'),numbers=new Intl.NumberFormat(locale);
 const dates=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 let visible,limit=24,ranked=false;
 function render(){
  const page=visible.slice(0,limit);
  $('networkCount').textContent=genre&&visible!==catalog?
   visible.length+tr(' de ',' of ')+networkTrackCount(catalog.length):
   visible.length?networkTrackCount(visible.length):tr('Sin resultados','No results');
  list.innerHTML=page.map(({v,info},i)=>{
   const unlisted=ranked&&!info&&(!i||page[i-1].info);
   const divider=unlisted?'<div class="sectionTitle">'+tr('Sin recuento disponible','Stream counts unavailable')+'</div>':'';
   const total=info?'<small class="streamCount">'+ic('genres')+numbers.format(info.streams)+tr(' reproducciones',' streams')+'</small>':'';
   const date=info?.date?'<a class="streamDate" href="'+esc(info.source)+'" target="_blank" rel="noopener noreferrer" aria-label="'+
    esc('Kworb · '+v.title+' · '+dates.format(info.date))+'">'+esc(dates.format(info.date))+' ↗</a>':'';
   return divider+'<div class="audioRow"><button class="result" data-network-track="'+i+'">'+
    picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+(v.a.title?' · '+esc(v.a.title):'')+'</small>'+total+'</span>'+(date?'':ic('map'))+
    '</button>'+date+sampleButton(v)+'</div>';
  }).join('')+
   (visible.length>page.length?'<button class="smallLink" id="networkMore">'+tr('Ver más','Show more')+'</button>':'');
  list.querySelectorAll('[data-sample]').forEach((button,i)=>button.sampleItem=page[i].v);
  loadArt(list);syncPlayer();
 }
 function filter(){
  const parts=clean(input.value).split(' ').filter(Boolean);
  visible=parts.length?catalog.filter(row=>parts.every(t=>row.search.includes(t))):catalog;
  render();
 }
 input.oninput=()=>{limit=24;filter();$('details').scrollTop=0};
 list.onclick=ev=>{
  const song=ev.target.closest('[data-network-track]');
  if(song){go(visible[+song.dataset.networkTrack].v);return}
  if(ev.target.closest('#networkMore')){
   const first=limit;limit+=24;render();
   list.querySelector('[data-network-track="'+first+'"]')?.focus({preventScroll:true});
  }
 };
 const note=$('networkStreams');
 if(streamArchive===undefined)streamArchive=indexGenreStreams(genreStreamsSnapshot(),true);
 function rank(report){
  // El total vigente gana siempre. Cada cifra de respaldo conserva la
  // fecha y la fuente de su informe, no la fecha de la consulta global.
  for(const row of catalog){
   const saved=streamArchive?.counts.get(row.artistKey)??streamArchive?.counts.get(row.key);
   const fallback=row.hit&&(!saved||row.hit.date>=saved.date)?row.hit:saved;
   row.info=report?.counts.get(row.key)??report?.counts.get(row.artistKey)??fallback;
  }
  const latest=report?tr('Consulta del ','Checked ')+esc(dates.format(report.date)):tr('Datos guardados','Saved data');
  note.innerHTML=tr('Reproducciones acumuladas en Spotify global','All-time worldwide Spotify streams')+
   ' · <a target="_blank" rel="noopener noreferrer" href="'+genreStreamsSource+'">Kworb ↗</a> · '+latest+
   (report&&catalog.some(row=>row.info?.date)?tr('. Los datos guardados llevan su fecha.','. Saved totals show their own dates.'):'');
  // Orden estable, sin sustituir los datos ausentes por ceros ni alterar
  // el orden original del género en la red o el historial.
  catalog.sort((a,b)=>(b.info?.streams||0)-(a.info?.streams||0));
  ranked=true;
  filter();
 }
 const current=()=>list===$('networkTracks')&&sameNetwork(atlas);
 const cached=streamReport?.expires>Date.now()?streamReport:null;
 if(cached||streamArchive||top.size)rank(cached);else filter();
 let expanded;
 if(genre){
  const sources=$('genreSources');
  function describe(){
   sources.textContent=genre.pending?tr('Buscando más canciones…','Finding more songs…'):
    [...genre.sources].join(' · ')||(genre.failed?tr('Catálogos externos no disponibles','External catalogs unavailable'):'');
  }
  describe();
  if(genre.pending){
   expanded=atlas.step.genreLookup;
   // Actualizar al llegar cada fuente sin esperar al catálogo más lento.
   genre.updatePanel=()=>{
    if(!current()||genre!==atlas.step.genre)return;
    describe();
    if(catalog.length===genre.tracks.size)return;
    const existing=new Set(catalog.map(row=>keyOf(row.v)));
    for(const [key,v] of genre.tracks)if(!existing.has(key))catalog.push(catalogRow(v));
    const report=streamReport?.expires>Date.now()?streamReport:null;
    if(report||streamArchive)rank(report);else filter();
   };
  }
 }
 const totals=genreStreamReport().then(async report=>{
  if(!current())return;
  if(report&&report!==cached)rank(report);
  else if(!report&&!streamArchive&&!top.size)note.textContent=tr('Recuentos de Spotify no disponibles. Se muestra el catálogo.','Spotify counts unavailable. Showing catalog order.');
  if(!streamArchive)return;
  const artists=new Set();
  for(const row of catalog){
   const name=Object.hasOwn(streamSources,row.v.artist)?row.v.artist:row.v.a.artist||row.v.artist;
   if(!report?.counts.has(row.key)&&Object.hasOwn(streamSources,name))artists.add(name);
  }
  const queue=[...artists].filter(name=>{
   const source=streamSources[name];
   return !artistReports.has(source.id)||artistReports.get(source.id).expires<=Date.now();
  });
  if(!queue.length)return;
  async function update(){
   while(queue.length&&current()){
    const artist=queue.shift();
    await refreshArtistTotals(artist,streamSources[artist]);
   }
  }
  await Promise.all([update(),update()]);
  if(current())rank(report);
 });
 return Promise.all([totals,expanded]);
}
