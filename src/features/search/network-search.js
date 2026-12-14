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
  rows.sort((a,b)=>rank(a)-rank(b)||b.tracks.length-a.tracks.length);
 }
 return rows.slice(0,kind==='artists'?60:rows.length).map(node=>({id:kind+'|'+node.key,networkKind:kind,node}));
}
function networkOption({networkKind,node},i){
 const artist=networkKind==='artists';
 const art=artist&&node.tracks.length?picture(node.tracks[0].a):'<span class="networkGlyph">'+ic(networkKind)+'</span>';
 const note=node.tracks.length?networkTrackCount(node.tracks.length):tr('Explorar conexiones','Explore connections');
 return '<button role="option" id="opt'+i+'" aria-selected="false" class="result networkOption" data-num="'+i+'">'+
  art+'<span class="desc"><b>'+esc(node.name)+'</b><small>'+note+'</small></span>'+ic('next')+'</button>';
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
 display(local,local.length?label:hint||empty,local.length?hint:'','',true);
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
  display(found,found.length?label:empty,info,'',true);
 },550);
}

// Una búsqueda por etiqueta puede incluir coincidencias parciales. Exigir
// la etiqueta completa de la grabación antes de asociarla con un género.
async function loadGenreTracks(node,dead){
 const tag=node.tag||node.name;
 const data=await mb('recording',{query:'tag:"'+tag+'"',limit:30},dead);
 if(dead())return [];
 const key=clean(tag);
 for(const result of data.recordings||[]){
  if(!result.tags?.some(t=>clean(t.name)===key&&!(t.count<=0)))continue;
  const v=trackFromMB(result);
  if(!v?.t)continue;
  const genres=v.a.trackGenres??=Object.create(null),title=clean(v.t);
  genres[title]=unique([...(genres[title]||[]),tag]);
 }
 return musicNetwork('genres').list.find(g=>g.key===node.key)?.tracks||[];
}

// El panel solo se abre al pedir las canciones del nodo central.
function openNetworkTracks(){
 const atlas=graph?.atlas;
 if(!atlas)return;
 const {node,kind,net}=atlas,tracks=node.tracks;
 if(!tracks.length){
  const related=net.neighbors(node).filter(r=>r.node.tracks.length).map(r=>r.node);
  const alternatives=related.length?related:net.roots.filter(r=>r.tracks.length);
  const note=tr('Todavía no hay canciones de este género en el catálogo.','The catalog has no tracks for this genre yet.');
  const label=related.length?tr('Géneros relacionados','Related genres'):tr('Otros géneros con canciones','Other genres with songs');
  const rows=alternatives.map((n,i)=>'<button class="result" data-network-key="'+i+'">'+ic(kind)+
   '<span class="desc"><b>'+esc(n.name)+'</b><small>'+networkTrackCount(n.tracks.length)+'</small></span>'+ic('next')+'</button>').join('');
  const lookup=kind==='genres'&&node.key?'<button class="smallLink" id="genreLookup">'+tr('Buscar canciones en MusicBrainz','Find songs on MusicBrainz')+'</button>':'';
  const version=showPanel(node.name,kind,'<p class="networkNote" role="status">'+note+'</p>'+lookup+
   (rows?'<div class="sectionTitle">'+label+'</div>'+rows:''));
  if(lookup)$('genreLookup').onclick=async ev=>{
   const button=ev.currentTarget,status=panel.querySelector('.networkNote');
   const dead=()=>panelVersion!==version||!sameNetwork(atlas);
   button.disabled=true;
   status.textContent=tr('Buscando canciones de ','Looking up songs tagged ')+node.name+'…';
   try{
    const hits=await loadGenreTracks(node,dead);
    if(dead())return;
    if(hits.length){
     graph.atlas.node.tracks=hits;
     openNetworkTracks();
     return;
    }
    status.textContent=tr('No encontramos grabaciones con esta etiqueta.','No recordings matched this tag.');
   }catch{
    if(dead())return;
    status.textContent=tr('MusicBrainz no está disponible ahora.','MusicBrainz is unavailable right now.');
   }
   button.disabled=false;
  };
  panel.querySelectorAll('[data-network-key]').forEach((b,i)=>b.onclick=()=>{
   dismiss();enterNetwork(kind,alternatives[i].key);
  });
  return;
 }
 const hint=tr('Buscar canción, artista o álbum','Search for a song, artist or album');
 showPanel(node.name,kind,'<div class="networkFilter"><label>'+ic('search')+
  '<input type="search" autocomplete="off" placeholder="'+hint+'" aria-label="'+hint+'"></label>'+
  '<span role="status" id="networkCount"></span></div><div id="networkTracks"></div>');
 const input=panel.querySelector('.networkFilter input'),list=$('networkTracks');
 const catalog=tracks.map(v=>({v,search:clean(v.title+' '+v.artist+' '+v.a.title)}));
 let visible,limit=24;
 function render(){
  const page=visible.slice(0,limit);
  $('networkCount').textContent=visible.length?networkTrackCount(visible.length):tr('Sin resultados','No results');
  list.innerHTML=page.map(({v},i)=>'<div class="audioRow"><button class="result" data-network-track="'+i+'">'+
   picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+' · '+esc(v.a.title)+'</small></span>'+ic('map')+
   '</button>'+sampleButton(v)+'</div>').join('')+
   (visible.length>page.length?'<button class="smallLink" id="networkMore">'+tr('Ver más','Show more')+'</button>':'');
  list.querySelectorAll('[data-sample]').forEach((button,i)=>button.sampleItem=page[i].v);
  loadArt(list);syncPlayer();
 }
 function filter(){
  limit=24;
  const parts=clean(input.value).split(' ').filter(Boolean);
  visible=parts.length?catalog.filter(row=>parts.every(t=>row.search.includes(t))):catalog;
  render();$('details').scrollTop=0;
 }
 input.oninput=filter;
 list.onclick=ev=>{
  const song=ev.target.closest('[data-network-track]');
  if(song){go(visible[+song.dataset.networkTrack].v);return}
  if(ev.target.closest('#networkMore')){
   const first=limit;limit+=24;render();
   list.querySelector('[data-network-track="'+first+'"]')?.focus({preventScroll:true});
  }
 };
 filter();
}
