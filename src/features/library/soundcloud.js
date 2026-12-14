// La colección es local a este navegador y a este perfil de Sonexo.
const soundcloudLibrary=(()=>{
 const key='soundcloudLibrary';
 const stored=read(key,[]);
 const tracks=new Map();
 if(Array.isArray(stored))for(const row of stored){
  if(!row||typeof row!=='object')continue;
  const track=soundcloudPlayback.record({...row,user:{username:row.artist},permalink_url:row.url,artwork_url:row.cover,created_at:String(row.year)});
  if(track)tracks.set(track.id,track);
 }
 function song(track){
  const {id,title,artist,url,genre,cover,year}=track;
  const a=addAlbum({id:'sc-'+id,origin:'soundcloud',complete:true,artist,title,url,year,cover,
   tags:genre?[genre]:[],tracks:[title]});
  return item(a,title);
 }
 function list(query=''){
  const words=clean(query).split(' ');
  return Array.from(tracks.values()).filter(t=>{
   const label=clean(t.title+' '+t.artist+' '+t.genre);
   return words.every(w=>label.includes(w));
  });
 }
 function store(){
  if(!save(key,Array.from(tracks.values())))notify(tr('Solo se conservará durante esta sesión.','Only available during this session.'));
 }
 function start(rows,index=0){
  if(!rows.length)return;
  dismiss();resetLoop();
  queue=rows.map(song);queueId='sc-library';
  playAt(index);
 }
 function open(v=currentSample||cur,address='',issue=''){
  const search=v?[v.title,v.artist].join(' '):'';
  const searchUrl='https://soundcloud.com/search/sounds?q='+encodeURIComponent(search);
  const version=showPanel('SoundCloud','soundcloud',
   '<div class="instructions scLibrary"><form id="scImport">'+
   '<label for="scURL">'+tr('Enlace público de canción o playlist','Public track or playlist link')+'</label>'+
   '<input type="url" class="findPair" id="scURL" required autocomplete="off" placeholder="https://soundcloud.com/…" value="'+esc(address)+'">'+
   '<div class="scActions"><button id="scAdd" class="primary">'+ic('play')+tr('Añadir y reproducir','Add and play')+'</button>'+
   anchor(searchUrl,tr('Buscar en SoundCloud ↗','Search SoundCloud ↗'))+'</div></form>'+
   '<p role="status" id="scStatus">'+esc(issue)+'</p><div id="scProbe" inert></div>'+
   '<h3>'+tr('Mi biblioteca','My library')+' <span id="scCount"></span></h3>'+
   '<p>'+tr('Guardada en este navegador. Las playlists se añaden como canciones individuales.',
    'Saved in this browser. Playlists are added as individual tracks.')+'</p>'+
   '<input type="search" class="findPair" autocomplete="off" id="scFilter" aria-label="'+tr('Filtrar biblioteca','Filter library')+
   '" placeholder="'+tr('Canción, artista o género','Track, artist or genre')+'">'+
   '<div id="scRows"></div></div>');
  const filter=$('scFilter'),box=$('scRows'),status=$('scStatus'),host=$('scProbe');
  const button=$('playSoundCloud');
  button.setAttribute('aria-expanded','true');
  let loading;
  const observer=new MutationObserver(()=>{
   if(host.isConnected)return;
   observer.disconnect();
   loading?.abort();
   if(!$('scImport'))button.setAttribute('aria-expanded','false');
  });
  observer.observe(panel,{childList:true});
  function render(){
   const rows=list(filter.value);
   $('scCount').textContent=tracks.size;
   filter.hidden=!tracks.size;
   box.innerHTML=rows.length?rows.map((r,i)=>
    '<div class="book"><button class="result" data-sc-play="'+i+'">'+ic('play')+
    '<span class="desc"><b>'+esc(r.title)+'</b><small>'+esc(r.artist)+(r.genre?' · '+esc(r.genre):'')+'</small></span></button>'+
    '<button class="icon" data-sc-remove="'+i+'" aria-label="'+tr('Quitar de la biblioteca ','Remove from library ')+esc(r.title)+'">'+ic('x')+'</button></div>'
   ).join(''):'<p class="empty">'+(tracks.size?tr('Sin coincidencias.','No matches.'):tr('Pega tu primer enlace para empezar.','Paste your first link to get started.'))+'</p>';
   box.onclick=e=>{
    const play=e.target.closest('[data-sc-play]'),remove=e.target.closest('[data-sc-remove]');
    if(play)start(rows,+play.dataset.scPlay);
    if(remove){tracks.delete(rows[+remove.dataset.scRemove].id);store();render()}
   };
  }
  filter.oninput=render;render();
  $('scImport').onsubmit=async e=>{
   e.preventDefault();
   const submit=$('scAdd'),url=soundcloudPlayback.publicLink($('scURL').value);
   if(submit.disabled)return;
   if(!url){status.textContent=tr('Usa el enlace público de una pista o playlist de SoundCloud.','Use a public SoundCloud track or playlist link.');return}
   submit.disabled=true;
   status.textContent=tr('Cargando desde SoundCloud…','Loading from SoundCloud…');
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
   loading=controller;
   try{
    const rows=await soundcloudPlayback.inspect(url,host,controller.signal);
    if(version!==panelVersion||controller.signal.aborted)return;
    const selection=new Map(rows.map(track=>[track.id,track]));
    for(const [id,track] of selection)tracks.set(id,track);
    store();start(Array.from(selection.values()));
   }catch{
    if(version===panelVersion)status.textContent=tr('No se pudo importar. Prueba con la dirección completa de una pista o playlist pública que permita reproducción externa.',
     'Import failed. Try the full URL of a public track or playlist that allows embedding.');
   }finally{
    loading=null;clearTimeout(timer);submit.disabled=false;
   }
  };
 }
 function find(id){
  const track=tracks.get(id.slice(3));
  if(track)return song(track);
 }
 return {open,list,find};
})();
