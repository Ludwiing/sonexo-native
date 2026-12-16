// El fragmento solo contiene identificadores musicales, rótulos y las
// conexiones de la primera órbita. Sin credenciales, audio ni datos de cuenta.
const galaxies=(()=>{
 function encodeTrack(v){
  const a=v.a;
  if(a.i!=null)return [a.id,v.t];
  const artwork=a.cover?.match(/^https:\/\/(is\d+[-a-z]*\.mzstatic\.com\/image\/thumb\/[\w./%-]+)$/)?.[1]||'';
  return [a.id.slice(0,120),v.t.slice(0,200),v.artist.slice(0,160),a.title.slice(0,180),
   releaseYear(a,v.t),artwork,a.storeIds?.[clean(v.t)]||0,musicalGenres(a,v.t).slice(0,4)];
 }
 function validTrack(track){
  if(!Array.isArray(track))return false;
  const [id,t,artist,album,year,art,store,genres]=track;
  const text=(value,n)=>typeof value==='string'&&value.length<=n&&!/[\x00-\x1f]/.test(value);
  if(!text(id,120)||!text(t,200)||!t.trim())return false;
  if(track.length===2)return byId.get(id)?.i!=null&&byId.get(id).tracks.includes(t);
  return track.length===8&&text(artist,160)&&artist.trim()&&text(album,180)&&Number.isInteger(year)&&year>=0&&year<=2200&&
   text(art,320)&&(!art||/^is\d+[-a-z]*\.mzstatic\.com\/image\/thumb\/[\w./%-]+$/.test(art)&&!art.includes('..'))&&
   Number.isSafeInteger(store)&&store>=0&&Array.isArray(genres)&&genres.length<=4&&genres.every(s=>text(s,60));
 }
 function decodeTrack(track){
  const [source,t,artist,title,year,art,store,genres]=track;
  if(track.length===2)return item(byId.get(source),t);
  if(/^sc-\d+$/.test(source)&&typeof soundcloudLibrary!=='undefined'){
   const local=soundcloudLibrary.find(source);
   if(local?.t===t&&local.artist===artist)return local;
  }
  const numeric=/^[1-9]\d{0,14}$/.test(source);
  const id=numeric?source:'shared-'+clean(artist)+'-'+clean(title);
  const known=byId.get(id);
  if(known?.tracks.includes(t))return item(known,t);
  const a=known||addAlbum({id,title:title||t,artist,tags:genres,profileGenres:genres,
   origin:numeric?'apple':'shared',complete:false,tracks:[],cover:art?'https://'+art:'',
   url:numeric?'https://music.apple.com/us/album/'+id:''});
  if(known?.complete) return item({...a,artist},t);
  a.tracks.push(t);
  if(year)(a.releaseDates??=Object.create(null))[clean(t)]=String(year);
  if(genres.length){
   (a.storeGenres??=Object.create(null))[clean(t)]=genres[0];
   if(genres.length>1)(a.trackGenres??=Object.create(null))[clean(t)]=genres.slice(1);
  }
  (a.artists||={})[clean(t)]=artist;
  if(store)(a.storeIds||={})[clean(t)]=store;
  return item(a,t);
 }
 const onMap=v=>v.id===cur.id&&!graph.atlas&&!graph.disc;
 // El oyente puede estar explorando otro mapa sin cambiar de canción.
 const connections=v=>onMap(v)?graph.records.filter(p=>p.depth===0&&p.v.t).slice(0,8):related(v,8);
 function snapshot(v=cur,edges){
  if(!v.t)return;
  edges??=connections(v);
  return [encodeTrack(v),edges.map(p=>[encodeTrack(p.v),Math.round(limit(p.score||0,0,24)*1000),
   !!p.origin,!!p.starEligible,(p.criteria||[]).filter(k=>Object.hasOwn(defaultWeights,k)),p.linked!==false])];
 }
 function valid(data){
  return Array.isArray(data)&&data.length===2&&validTrack(data[0])&&Array.isArray(data[1])&&data[1].length<=8&&
    data[1].every(edge=>Array.isArray(edge)&&edge.length===6&&validTrack(edge[0])&&
      Number.isInteger(edge[1])&&edge[1]>=0&&edge[1]<=24000&&
      [edge[2],edge[3],edge[5]].every(v=>typeof v==='boolean')&&Array.isArray(edge[4])&&
      edge[4].length<=8&&edge[4].every(k=>typeof k==='string'&&Object.hasOwn(defaultWeights,k)));
 }
 async function link(data,layout){
  const accent=getComputedStyle(document.documentElement).getPropertyValue('--red').trim();
  const color=['#44d9ff','#1ed760'].includes(accent)?accent:'#fa2848';
  const card={...galaxyLayout(data,layout),color};
  const response=await fetch('/api/galaxy',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({data,card}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error();
  const {id}=await response.json();
  if(typeof id!=='string'||!/^g[A-Za-z0-9_-]{12}$/.test(id))throw Error();
  return location.origin+'/'+id;
 }
 async function fromShortLink(){
  const code=location.pathname?.match(/^\/(g[A-Za-z0-9_-]{12})$/)?.[1];
  if(!code)return false;
  const initial=renderId,request=sampleRequest;
  try{
   const embedded=document.getElementById('sharedGalaxy');
   let data;
   if(embedded?.dataset.code===code)data=JSON.parse(embedded.textContent);
   else{
    const response=await fetch('/api/galaxy?id='+code,{credentials:'omit',signal:AbortSignal.timeout(9000)});
    if(!response.ok)throw Error();
    ({data}=await response.json());
   }
   if(renderId!==initial||request!==sampleRequest||!overlay.hidden||!results.hidden||query.value)return false;
   if(open(data,true))return true;
  }catch{}
  notify(tr('No se pudo abrir la galaxia compartida.','Could not open the shared galaxy.'),5000);
  return false;
 }
 function open(data,initial=false){
  if(!valid(data))return false;
  const root=decodeTrack(data[0]);
  const edges=data[1].map(([track,score,origin,starEligible,criteria,linked])=>{
   const v=decodeTrack(track);
   return {...match(root,v),score:score/1000,origin,starEligible,criteria,linked};
  });
  go(root,true,null,false,null,true,edges);
  if(!initial)followServiceSelection(root);
  return true;
 }
 function fromUrl(){
  const hash=location.hash;
  if(!hash.startsWith('#g='))return false;
  try{
   if(/^#g=[\w-]{1,20000}$/.test(hash)){
    const buf=atob(hash.slice(3).replaceAll('-','+').replaceAll('_','/'));
    if(open(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(buf,c=>c.charCodeAt(0)))),true))return true;
   }
  }catch{}
  notify(tr('Este enlace de galaxia está incompleto.','This galaxy link is incomplete.'));
  return false;
 }
 function visibleRoot(song){
  return cur?.t&&!graph?.atlas&&!graph?.disc?cur:song;
 }
 function saveChoice(song){
  if(!song?.t)return;
  panelView(visibleRoot(song),song);
 }
 function draft(v){
  if(!v.t)return;
  const edges=connections(v),data=snapshot(v,edges);
  if(!valid(data))return;
  const layout=onMap(v)?galaxyCards.capture():undefined;
  const list=galaxyCards.records(),key=JSON.stringify(data);
  const same=row=>JSON.stringify(row.data)===key;
  const existing=list.find(same);
  const suggested=existing?.title||galaxyCards.suggestion(data,list);
  async function store(title){
   const maps=galaxyCards.records().filter(row=>!same(row));
   return save('galaxies',[{title,data,layout},...maps])&&await profileSession.flush();
  }
  return {data,edges,layout,existing,suggested,store};
 }
 function panelView(v=cur,song=null,map=draft(v)){
  if(!map)return notify(tr('No se pudo preparar este mapa.','Could not prepare this map.'));
  const {data,layout,existing,suggested}=map;
  const title=v.title+' · '+v.artist;
  const share=navigator.share?'<button class="primary" id="nativeShare">'+ic('share')+tr('Compartir enlace','Share link')+'</button>':'';
  const heading=song?tr('¿Qué quieres guardar?','What would you like to save?'):tr('Tu galaxia','Your galaxy');
  const songButton=song?'<button id="saveOnlySong" class="profileEntry">'+picture(song.a)+
   '<span><b>'+(isSaved(song)?tr('Quitar canción de guardados','Remove saved song'):tr('Guardar canción','Save song'))+'</b>'+
   '<small>'+esc(song.title+' · '+song.artist)+'</small></span>'+ic('bookmark')+'</button>':'';
  const preview=galaxyCards.preview({data,layout});
  const shareTools=song?'':'<div class="galaxySong">'+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span></div>'+
   preview+'<button id="galaxyStory" class="chip" aria-haspopup="dialog">'+ic('film')+
   tr('Imagen o video para redes','Social image or video')+ic('next')+'</button>'+
   '<p>'+tr('El enlace incluye la canción y sus conexiones. Cualquiera con el enlace puede abrir este mapa.',
    'The link includes this song and its connections. Anyone with the link can open this map.')+'</p>'+
   share+'<button class="chip" id="copyGalaxy">'+ic('copy')+tr('Copiar enlace','Copy link')+'</button>'+
   '<button class="chip" id="shareYouTubeQueue">'+ic('youtube')+'YouTube Queue · '+tr('20 canciones afines','20 similar songs')+'</button>'+
   '<small role="status" id="shareQueueStatus" hidden></small>'+
   '<input id="galaxyUrl" aria-label="URL" readonly hidden>';
  const mapHeader=song?'<div class="saveMapHeader">'+preview+'<span><b>'+tr('Galaxia','Galaxy')+'</b><small>'+esc(title)+'</small></span></div>':'';
  showPanel(heading,song?'bookmark':'share','<div class="libraryPanel">'+songButton+shareTools+
   '<form id="saveGalaxyForm">'+mapHeader+'<label>'+tr('Nombre de la galaxia','Galaxy name')+
   '<input name="title" id="galaxyName" maxlength="80" value="'+esc(suggested)+'"></label>'+
    '<button class="chip" type="submit" id="saveGalaxy">'+ic('bookmark')+
    (existing?tr('Actualizar galaxia','Update galaxy'):tr('Guardar galaxia','Save galaxy'))+'</button></form>'+
    '<button class="smallLink" id="myGalaxies">'+tr('Ver mis galaxias','View my galaxies')+'</button><small role="status" id="galaxyStatus"></small></div>');
  galaxyCards.bindImages();
  const status=$('galaxyStatus');
  let pending;
  function url(){
   return pending??=link(data,layout).catch(e=>{
    pending=null;
    status.textContent=tr('No se pudo crear el enlace. Vuelve a intentarlo.','Could not create the link. Try again.');
    throw e;
   });
  }
  function reveal(href){
   const field=$('galaxyUrl');
   if(!field||status!==$('galaxyStatus'))return;
   field.value=href;field.hidden=false;field.focus();field.select();
  }
  // El enlace público solo se crea si se pide expresamente, incluso
  // cuando se quiere pegar en el sticker de una historia.
  async function copyLink(){
   const ready=url();
   try{
    if(navigator.clipboard?.write&&typeof ClipboardItem!=='undefined'){
     await navigator.clipboard.write([new ClipboardItem({'text/plain':ready.then(href=>new Blob([href],{type:'text/plain'}))})]);
    }else await navigator.clipboard.writeText(await ready);
   }catch{return ready}
  }
  if(song)$('saveOnlySong').onclick=()=>{
   dismiss();toggleSave(song);
  };
  if(!song)$('galaxyStory').onclick=()=>{
   const name=$('galaxyName').value;
   storyShare.open(storyData.galaxy(v,map.edges,layout,onMap(v)?graph.records:map.edges),()=>{
    panelView(v,null,map);
    $('galaxyName').value=name;
    $('galaxyStory').focus();
   },copyLink);
  };
  if(!song)$('shareYouTubeQueue').onclick=()=>shareAffinityQueue(v,onMap(v)?graph.records.filter(p=>!p.depth):[]);
  if(!song)$('copyGalaxy').onclick=async()=>{
   try{
    const manual=await copyLink();
    if(manual)reveal(manual);
    else status.textContent=tr('Enlace copiado','Link copied');
   }catch{} // url() ya muestra el error en el panel.
  };
  if($('nativeShare'))$('nativeShare').onclick=async()=>{
   let href;
   try{
    href=await url();
    if(status===$('galaxyStatus')){
     const name=v.title+"'s Galaxy";
     await navigator.share({title:name,text:name,url:href});
    }
   }catch(e){if(href&&e.name!=='AbortError')reveal(href)}
  };
  $('saveGalaxyForm').onsubmit=async e=>{
   e.preventDefault();
   const button=$('saveGalaxy');button.disabled=true;
   const name=$('galaxyName').value.trim()||suggested;
   $('galaxyName').value=name;
   const ok=await map.store(name);
   if(song&&ok&&status===$('galaxyStatus')){
    dismiss();notify(tr('Galaxia guardada · ','Galaxy saved · ')+name);return;
   }
   status.textContent=ok?(profileSession.name?tr('Guardada en tu cuenta.','Saved to your account.'):
    tr('Guardada en este dispositivo.','Saved on this device.')):tr('No se pudo guardar.','Could not save.');
   if(!ok)button.disabled=false;
   else $('galaxyName')?.addEventListener('input',()=>{button.disabled=false},{once:true});
  };
  $('myGalaxies').onclick=()=>libraryPanel();
 }
 return {panelView,draft,saveChoice,visibleRoot,fromUrl,open,valid,encodeTrack,decodeTrack,validTrack,snapshot,link,fromShortLink};
})();
