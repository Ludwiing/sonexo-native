const query=$('query'),results=$('results'),matches=$('matches');
const searchPageSize=20,recentSearchLimit=10;
let options=[],index=-1,job=0,later,pending=false,enterAfterSearch=false,displayedJob=-1;
// El historial del mapa incluye el inicio automático y la navegación.
// Aquí solo cuentan las canciones elegidas tras escribir una consulta.
let recentSearches;
function searchedSongs(){
 if(recentSearches)return recentSearches;
 const rows=read('recentSearches');
 recentSearches=[];
 if(Array.isArray(rows))for(const entry of rows.slice(0,recentSearchLimit)){
  if(typeof entry?.t!=='string'||!entry.t)continue;
  try{
   const v=restore(entry);
   if(v)recentSearches.push(v);
  }catch{ /* Una ficha dañada no debe impedir el resto de la búsqueda. */ }
 }
 return recentSearches;
}
function saveSearches(songs){
 recentSearches=songs.slice(0,recentSearchLimit);
 save('recentSearches',recentSearches.map(pack));
}
function showSearchStart(){
 const hint=tr('Pega un enlace de playlist de YouTube','Paste a YouTube playlist link');
 const songs=searchedSongs();
 if(!songs.length){
  display(chartSearchSongs(),tr('Top 50 global de Spotify','Spotify Global Top 50')+' · '+chartDate(homeChart.date),hint,'','chart');
  return;
 }
 display(songs,tr('Búsquedas recientes','Recent searches'),hint,tr('Borrar búsquedas recientes','Clear recent searches'));
 $('otherSource').onclick=()=>{saveSearches([]);query.focus();search()};
}
function syncInput(){
 $('clear').hidden=!query.value;$('slash').hidden=!!query.value;
 query.setAttribute('aria-expanded',String(!results.hidden));query.removeAttribute('aria-activedescendant');
}
function closeSearch(clear=false){
 job++;clearTimeout(later);pending=false;enterAfterSearch=false;results.hidden=true;
 document.querySelector('header').classList.remove('finding','shortSearch');
 if(clear)query.value='';index=-1;syncInput();
}
function choose(v){
 if(!v)return;
 if(v.t&&clean(query.value)){
  const key=searchKey(v);
  saveSearches([v,...searchedSongs().filter(song=>searchKey(song)!==key)]);
  if(typeof myOrbit!=='undefined')myOrbit.record(v,'search');
 }
 closeSearch(true);
 if(v.networkKind){
  query.blur();
  if(v.featured)enterNetwork('artists',v.node.key,0,true,v.node.tracks[0]);
  else enterNetwork(v.networkKind,v.node.key);
 }else go(v);
}
function searchOption(v,i,rank=0){
 if(v.networkKind)return networkOption(v,i);
 const option=row(v,i,true,rank);
 if(!v.t)return option;
 const name=tr('Me gusta','Like')+' · '+v.title+' · '+v.artist;
 return '<div class="searchSong">'+option+'<button type="button" class="icon heart" data-search-like="'+i+
  '" aria-label="'+esc(name)+'" aria-pressed="'+myOrbit.liked(v)+'">'+ic('heart')+'</button></div>';
}
function display(vs,caption,info='',extra='',mode='music'){
 const refresh=displayedJob===job;
 displayedJob=job;
 const previous=refresh&&options[index]?.id,scroll=refresh?matches.scrollTop:0;
 const all=mode==='music'?chart(vs):vs;
 if(mode==='music'){
  const artist=artistMatch(all,query.value.trim().slice(0,140));
  if(artist)all.unshift(artist);
 }
 const count=mode==='network'?all.length:Math.min(all.length,Math.max(searchPageSize,refresh?options.length:0));
 options=all.slice(0,count);index=-1;results.hidden=false;syncInput();
 const renderOption=(v,i)=>searchOption(v,i,mode==='chart'?i+1:0);
 matches.innerHTML=(options.length?'<div class="sectionTitle">'+esc(caption)+'</div>'+options.map(renderOption).join(''):'<div class="empty">'+esc(caption)+'</div>');
 matches.scrollTop=scroll;
 // Con el teclado horizontal se desplaza el panel entero, incluido el pie.
 if(!refresh)results.scrollTop=0;
 const more=all.length>count;
 $('searchMsg').hidden=!info&&!extra&&!more;
 $('searchMsg').innerHTML=(more?'<button class="smallLink" id="moreResults">'+tr('Ver más','Show more')+' ('+(all.length-count)+')</button>':esc(info))+(extra?'<button class="smallLink" id="otherSource">'+esc(extra)+'</button>':'');
 if(more)$('moreResults').onclick=()=>{
  const start=options.length,rows=all.slice(start,start+searchPageSize);
  options.push(...rows);
  matches.insertAdjacentHTML('beforeend',rows.map((v,i)=>renderOption(v,start+i)).join(''));
  loadArt(matches);
  $('opt'+start).scrollIntoView({block:'start'});
  const remaining=all.length-options.length;
  if(remaining)$('moreResults').textContent=tr('Ver más','Show more')+' ('+remaining+')';
  else{
   $('moreResults').replaceWith(document.createTextNode(info));
   $('searchMsg').hidden=!info&&!extra;
  }
 };
 loadArt(matches);
 if(previous){const idx=options.findIndex(x=>x.id===previous);if(idx!==-1)highlight(idx)}
}
function highlight(n){
 if(!options.length)return;
 const previous=index;
 index=(n+options.length)%options.length;query.setAttribute('aria-activedescendant','opt'+index);
 if(previous>=0&&previous!==index){
  const old=$('opt'+previous);
  old.classList.remove('hi');old.setAttribute('aria-selected','false');
 }
 const selected=$('opt'+index);
 selected.classList.add('hi');selected.setAttribute('aria-selected','true');
 selected.scrollIntoView({block:'nearest'});
}
function orderByQuery(vs,term,external=[]){
 const q=musicQuery(term),positions=new Map();
 external.forEach((v,i)=>{if(v&&!positions.has(searchKey(v)))positions.set(searchKey(v),i)});
 // Preferir fichas completas a las provisionales del informe de escuchas.
 const rows=chart([...vs.filter(v=>v.a.origin!=='kworb'),...vs.filter(v=>v.a.origin==='kworb')]);
 return rows.map(v=>({v,score:searchScore(v,q,positions.get(searchKey(v)))})).sort((a,b)=>b.score-a.score).map(r=>r.v);
}
// Compartir sólo los IDs necesarios. Los Mix parten de un video concreto.
function youtubePlaylistLink(value){
 try{
  const raw=value.trim().replace(/\\&/g,'&').replace(/&amp;/gi,'&');
  const url=new URL(/^(?:(?:(?:www|m|music)\.)?youtube\.com|youtu\.be)\//i.test(raw)?'https://'+raw:raw);
  if(!/^https?:$/.test(url.protocol)||url.port||url.username||url.password||
    !['youtube.com','www.youtube.com','music.youtube.com','m.youtube.com','youtu.be'].includes(url.hostname))return null;
  const ids=url.searchParams.getAll('list'),id=ids[0];
  if(ids.length!==1||!(id==='RDMM'||/^[\w-]{10,100}$/.test(id)))return null;
  if(!id.startsWith('RD'))return {id};
  const videos=url.searchParams.getAll('v');
  const seed=videos.length?videos[0]:url.hostname==='youtu.be'?url.pathname.slice(1):id.match(/^RD(?:MM)?([\w-]{11})$/)?.[1];
  if(videos.length>1||seed&&!/^[\w-]{11}$/.test(seed))return null;
  return seed?{id,seed}:id==='RDMM'?null:{id};
 }catch{return null}
}
function playlistTracks(videos){
 const known=new Map(),songs=new Map();
 const wanted=new Set(),entries=[];
 for(const {id,title,channel} of videos.slice(0,100)){
  if(!/^[\w-]{11}$/.test(id)||!title||!channel)continue;
  const artistName=channel.replace(/(?:\s*-\s*Topic|VEVO)$/i,'').trim()||channel;
  const credits=title.split(/\s+\|\s+/);
  if(credits.length>1&&clean(credits.at(-1))===clean(artistName))credits.pop();
  const parts=credits.join(' | ').replace(/\s*[(\[]\s*(?:(?:official|oficial|full|hd|4k|music|video|audio|lyrics?|visualizer|letra|vídeo)\s*)+[)\]]/gi,'').trim().split(/\s+[-–—]\s+/);
  const artist=parts.length>1?parts.shift().slice(0,160):artistName;
  const t=parts.join(' - ').trim()||title;
  const lookup=clean(artist)+'|'+clean(t);
  wanted.add(lookup);entries.push({artist,t,id,lookup});
 }
 // Crear fichas solo para los títulos solicitados, respetando la primera edición.
 for(const a of albums)if(a.origin!=='youtube')for(const t of a.tracks){
  const name=clean(t),key=clean(a.artists?.[name]||a.artist)+'|'+name;
  if(wanted.has(key)&&!known.has(key))known.set(key,item(a,t));
 }
 for(const {artist,t,id,lookup} of entries){
  const match=known.get(lookup);
  const v=match||item(addAlbum({id:'yt-'+id,title:t,tracks:[t],artist,tags:[],origin:'youtube',
   complete:false,cover:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg'}),t);
  const key=keyOf(v);
  if(!songs.has(key))songs.set(key,{...v,playlistVideo:id});
 }
 return [...songs.values()];
}
function playlistPrompt(link,current){
 const prompt=tr('Cada canción será un planeta y sus afines aparecerán como lunas. Hasta 100 videos.','Each song becomes a planet with related songs as moons. Up to 100 videos.');
 function offer(message){
  display([],message,'',tr('Importar playlist de YouTube','Import YouTube playlist'),'playlist');
  $('otherSource').onclick=run;
 }
 function run(){
  if(current!==job)return;
  display([],tr('Creando tu galaxia…','Building your galaxy…'),'','','playlist');
  return importYouTubePlaylist(link,()=>current===job,offer);
 }
 offer(link.seed?tr('Importa las canciones públicas del Mix. Si la cola es personal, se abrirá la radio pública de la canción o una mezcla de Sonexo.','Import the public tracks in this Mix. If the queue is personal, open the track’s public radio or a Sonexo mix.'):prompt);
}
async function importYouTubePlaylist({id,seed},active,onError){
 try{
  const data=await jsonGet('/api/youtube?playlist='+id+(seed?'&seed='+seed:''),11000);
  if(!active())return;
  const songs=playlistTracks(data.videos);
  if(!songs.length)throw Error();
  if(data.seedOnly){
   let first=songs[0];
   if(first.a.origin==='youtube'){
    const matches=await searchApple(first.artist+' '+first.title,()=>!active()).catch(()=>[]);
    if(!active())return;
    const match=matches.find(v=>v.t&&searchKey(v)===searchKey(first));
    if(match)first={...match,playlistVideo:first.playlistVideo};
   }
   const tracks=[first,...related(first,19).map(row=>row.v)];
   myOrbit.importPlaylist(tracks,'sonexo');
   notify(tracks.length>1?tr('Mezcla de Sonexo basada en la canción inicial','Sonexo mix based on the starting track'):
    tr('Solo está disponible la canción inicial.','Only the starting track is available.'));
   return;
  }
  myOrbit.importPlaylist(songs,data.publicRadio?'publicRadio':seed?'youtubeMix':'playlist');
  if(data.publicRadio){
   notify(tr('Radio pública de YouTube desde la canción inicial','Public YouTube radio from the starting track')+' · '+songs.length);
   return;
  }
  notify(songs.length+tr(' canciones únicas',' unique songs')+(data.partial?tr(' · Lista parcial',' · Partial playlist'):''));
 }catch(error){
  if(active())onError(seed&&error.message==='HTTP 404'?
   tr('YouTube no compartió los videos de este Mix. Prueba con otra canción del Mix o una playlist pública.','YouTube did not share the videos in this Mix. Try another track from the Mix or a public playlist.'):
   error.message==='HTTP 404'?
   tr('No encontramos videos accesibles. Comprueba que la lista sea pública o no listada.','No accessible videos. Check that the playlist is public or unlisted.'):
   tr('No se pudo leer la playlist. Inténtalo de nuevo.','Could not load this playlist. Try again.'));
 }
}
function showPlaylistImport(){
 const version=showPanel(tr('Importar playlist','Import playlist'),'youtube',
  '<div class="libraryPanel"><form id="playlistImportForm" novalidate>'+
  '<label>'+tr('Enlace de YouTube o YouTube Music','YouTube or YouTube Music link')+
  '<input id="playlistUrl" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" required placeholder="https://www.youtube.com/playlist?list=…" aria-describedby="playlistHelp playlistStatus"></label>'+
  '<small id="playlistHelp">'+tr('Pega una playlist pública, no listada o el enlace de un video de un Mix. Explora hasta 100 videos y sus canciones afines en una galaxia temporal.',
   'Paste a public or unlisted playlist, or a video link from a Mix. Explore up to 100 videos and related songs in a temporary galaxy.')+'</small>'+
  '<button class="primary" type="submit" id="createPlaylistGalaxy">'+ic('myOrbit')+tr('Crear galaxia','Create galaxy')+'</button>'+
  '<small role="status" id="playlistStatus"></small></form></div>');
 const input=$('playlistUrl'),button=$('createPlaylistGalaxy'),status=$('playlistStatus');
 const active=()=>version===panelVersion;
 function retry(message){
  button.disabled=false;
  input.readOnly=false;
  status.textContent=message;
  input.focus();
  input.select();
 }
 input.oninput=()=>{status.textContent='';input.removeAttribute('aria-invalid')};
 $('playlistImportForm').onsubmit=event=>{
  event.preventDefault();
  if(button.disabled||!active())return;
  const link=youtubePlaylistLink(input.value);
  if(!link){
   input.setAttribute('aria-invalid','true');
   return retry(tr('Pega un enlace de YouTube que incluya «list=».','Paste a YouTube link that includes “list=”.'));
  }
  button.disabled=true;
  input.readOnly=true;
  status.textContent=tr('Creando tu galaxia…','Building your galaxy…');
  return importYouTubePlaylist(link,active,retry);
 };
 input.focus();
}
function search(force=''){
 const current=++job;clearTimeout(later);enterAfterSearch=false;index=-1;
 const term=query.value.trim().slice(0,140),q=clean(term);pending=false;
 if(/^(?:https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(?:embed\/)?track\/|spotify:track:)/i.test(term)){
  const id=spotifyEmbed.linkId(query.value);
  if(!id)return display([],tr('Enlace de canción de Spotify no válido.','Invalid Spotify track link.'),'','','spotify');
  display([],tr('Canción de Spotify','Spotify track'),'',tr('Escuchar en Sonexo','Listen in Sonexo'),'spotify');
  $('otherSource').onclick=()=>{if(current===job){closeSearch(true);spotifyPanel(null,id)}};
  return;
 }
 const playlist=youtubePlaylistLink(query.value);
 if(playlist)return playlistPrompt(playlist,current);
 if(/^https?:\/\/\S+[?&]list=/i.test(query.value.trim()))return display([],tr('Pega un enlace válido de una playlist de YouTube.','Paste a valid YouTube playlist link.'),'','','playlist');
 if(graph?.atlas)return searchNetwork(graph.atlas,term,current);
 if(!q)return showSearchStart();
 const base=searchLocal(term),parsed=musicQuery(term);
 if(q.length<2&&!force){display(base,base.length?tr('En Sonexo','On Sonexo'):tr('Escribe al menos dos letras para buscar en línea.','Type at least two letters to search online.'));return}
 const dead=()=>current!==job||results.hidden;
 const engine=force||'iTunes';
 pending=true;
 display(base,base.length?tr('En Sonexo','On Sonexo'):tr('Buscando «','Searching for “')+term+tr('»…','”…'),tr('Consultando ','Checking ')+engine+'…');
 async function run(){
  if(dead())return;
  let external=[],message='',source=engine;
  try{
   external=engine==='MusicBrainz'?await searchMB(parsed.joined,dead):await searchApple(term,dead);
  }catch{message=engine+tr(' no está disponible ahora.',' is currently unavailable.')}
  if(dead())return;
  let sorted=orderByQuery([...base,...external],term,external);
  // No dejar que coincidencias de una sola palabra bloqueen el segundo catálogo.
  if(!force&&(!sorted.length||!searchScore(sorted[0],parsed))){
   if(sorted.length)display(sorted,tr('Resultados','Results'),tr('Consultando MusicBrainz…','Checking MusicBrainz…'));
   try{
    const more=await searchMB(parsed.joined,dead);
    if(dead())return;
    if(more.length){
     sorted=orderByQuery([...sorted,...more],term,[...external,...more]);
     source=external.length?'iTunes + MusicBrainz':'MusicBrainz';
     message='';
    }
   }catch{
    if(message)message=tr('Sin acceso a los catálogos en línea.','Online catalogs are unavailable.');
   }
  }
  if(dead())return;
  pending=false;
  if(enterAfterSearch&&sorted.length&&searchScore(sorted[0],parsed)){choose(artistMatch(sorted,term)||sorted[0]);return}
  const next=source==='MusicBrainz'?'iTunes':'MusicBrainz';
  const info=message||(external.length||source==='MusicBrainz'&&sorted.length?tr('Datos de ','Data from ')+source:tr('Sin más resultados.','No more results.'));
  display(sorted,sorted.length?tr('Resultados','Results'):tr('No se encontraron coincidencias para «','No matches found for “')+term+tr('».','”.'),info,tr('Buscar en ','Search on ')+next);
  $('otherSource').onclick=()=>search(next);
 }
 later=setTimeout(run,force?0:420);
}
// Conservar el teclado y el desplazamiento al marcar varias canciones.
matches.addEventListener('pointerdown',ev=>{
 if(ev.target.closest('[data-search-like]')&&document.activeElement===query)ev.preventDefault();
});
matches.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-num],[data-search-like]');if(!el)return;
 if(el.dataset.searchLike!=null){
  cancelClick();enterAfterSearch=false;
  myOrbit.toggle(options[+el.dataset.searchLike]);
  // Distintas ediciones de una grabación pueden compartir el corazón.
  if(!results.hidden)for(const button of matches.querySelectorAll('[data-search-like]')){
   button.setAttribute('aria-pressed',String(myOrbit.liked(options[+button.dataset.searchLike])));
  }
  return;
 }
 const v=options[+el.dataset.num];
 if(v?.networkKind)choose(v);
 else chooseRow(ev,v,()=>choose(v));
});
matches.addEventListener('dblclick',ev=>{
 const el=ev.target.closest('[data-num]'),v=el&&options[+el.dataset.num];
 if(v&&!v.t&&!v.networkKind)doubleCover(ev,v);
});
query.addEventListener('paste',event=>{
 const url=soundcloudPlayback.publicLink(event.clipboardData?.getData('text'));
 if(!url)return;
 event.preventDefault();closeSearch(true);soundcloudLibrary.open(null,url);
});
query.addEventListener('input',()=>{cancelClick();search()});query.addEventListener('focus',()=>{if(results.hidden)search()});
query.onclick=()=>{if(results.hidden)search()};
$('clear').onclick=()=>{query.value='';query.focus();search()};
query.onkeydown=ev=>{
 if(ev.isComposing)return;
 if(['ArrowDown','ArrowUp'].includes(ev.key)){ev.preventDefault();if(results.hidden)search();highlight(index<0?(ev.key==='ArrowDown'?0:options.length-1):index+(ev.key==='ArrowDown'?1:-1))}
 if(ev.key==='Enter'){
  ev.preventDefault();
  if(results.hidden){search();return}
  if(youtubePlaylistLink(query.value)||typeof spotifyEmbed!=='undefined'&&spotifyEmbed.linkId(query.value)){$('otherSource')?.click();return}
  if(index>=0){choose(options[index]);return}
  const first=options[0],term=query.value.trim().slice(0,140);
  if(first?.featured){choose(first);return}
  const score=first&&!first.networkKind&&term?searchScore(first,musicQuery(term)):0;
  if(pending&&score<550){enterAfterSearch=true;return}
  if(first&&(!term||first.networkKind||score))choose(first);
 }
};
function closeOutsideSearch(ev){
 if(!results.hidden&&!$('searchZone').contains(ev.target)&&!$('saved').contains(ev.target))closeSearch();
}
document.addEventListener('pointerdown',closeOutsideSearch);
document.addEventListener('focusin',closeOutsideSearch);
// Con el teclado abierto, mantener Mi Órbita en su sitio hasta completar el toque.
$('saved').addEventListener('click',()=>{
 if(!results.hidden){closeSearch(true);query.blur()}
});
