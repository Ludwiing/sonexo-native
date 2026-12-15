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
 const songs=searchedSongs();
 if(!songs.length){
  display(chartSearchSongs(),tr('Top 20 global de Spotify','Spotify Global Top 20')+' · '+chartDate(homeChart.date),'','','chart');
  return;
 }
 display(songs,tr('Búsquedas recientes','Recent searches'),'',tr('Borrar búsquedas recientes','Clear recent searches'));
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
function search(force=''){
 const current=++job;clearTimeout(later);enterAfterSearch=false;index=-1;
 const term=query.value.trim().slice(0,140),q=clean(term);pending=false;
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
