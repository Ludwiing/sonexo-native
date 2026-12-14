// El fragmento solo contiene identificadores musicales, rótulos y las
// conexiones de la primera órbita. Sin credenciales, audio ni datos de cuenta.
const galaxies=(()=>{
 function encodeTrack(v){
  const a=v.a;
  if(a.i!=null)return [a.id,v.t];
  const artwork=a.cover?.match(/^https:\/\/(is\d+[-a-z]*\.mzstatic\.com\/image\/thumb\/[\w./%-]+)$/)?.[1]||'';
  return [a.id.slice(0,120),v.t.slice(0,200),v.artist.slice(0,160),a.title.slice(0,180),
   a.year||0,artwork,a.storeIds?.[clean(v.t)]||0,musicalGenres(a).slice(0,4)];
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
  const numeric=/^[1-9]\d{0,14}$/.test(source);
  const id=numeric?source:'shared-'+clean(artist)+'-'+clean(title);
  const known=byId.get(id);
  if(known?.tracks.includes(t))return item(known,t);
  const a=known||addAlbum({id,title:title||t,artist,year,tags:genres,profileGenres:genres,
   origin:numeric?'apple':'shared',complete:false,tracks:[],cover:art?'https://'+art:'',
   url:numeric?'https://music.apple.com/us/album/'+id:''});
  if(known?.complete) return item({...a,artist},t);
  a.tracks.push(t);
  (a.artists||={})[clean(t)]=artist;
  if(store)(a.storeIds||={})[clean(t)]=store;
  return item(a,t);
 }
 function snapshot(){
  if(!cur.t||graph.atlas||graph.disc)return;
  const edges=graph.records.filter(p=>p.depth===0&&p.v.t).slice(0,8);
  return [encodeTrack(cur),edges.map(p=>[encodeTrack(p.v),Math.round(limit(p.score||0,0,24)*1000),
   !!p.origin,!!p.starEligible,(p.criteria||[]).filter(k=>Object.hasOwn(defaultWeights,k)),p.linked!==false])];
 }
 function valid(data){
  return Array.isArray(data)&&data.length===2&&validTrack(data[0])&&Array.isArray(data[1])&&data[1].length<=8&&
    data[1].every(edge=>Array.isArray(edge)&&edge.length===6&&validTrack(edge[0])&&
      Number.isInteger(edge[1])&&edge[1]>=0&&edge[1]<=24000&&
      [edge[2],edge[3],edge[5]].every(v=>typeof v==='boolean')&&Array.isArray(edge[4])&&
      edge[4].length<=8&&edge[4].every(k=>typeof k==='string'&&Object.hasOwn(defaultWeights,k)));
 }
 function link(data){
  const bytes=new TextEncoder().encode(JSON.stringify(data));
  const code=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  return location.origin+'/#g='+code;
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
 function panelView(){
  const data=snapshot();
  if(!data||!valid(data))return notify(tr('No se pudo preparar este mapa.','Could not prepare this map.'));
  const title=cur.title+' · '+cur.artist,url=link(data);
  const list=read('galaxies'),exists=list.some(x=>JSON.stringify(x.data)===JSON.stringify(data));
  const share=navigator.share?'<button class="primary" id="nativeShare">'+ic('share')+tr('Compartir enlace','Share link')+'</button>':'';
  showPanel(tr('Tu galaxia','Your galaxy'),'share','<div class="libraryPanel"><div class="galaxySong">'+
    picture(cur.a)+'<span class="desc"><b>'+esc(cur.title)+'</b><small>'+esc(cur.artist)+'</small></span></div>'+
    '<p>'+tr('El enlace incluye la canción y sus conexiones visibles. Cualquiera con el enlace puede abrir este mapa.',
    'The link includes this song and its visible connections. Anyone with the link can open this map.')+'</p>'+
    share+'<button class="chip" id="copyGalaxy">'+ic('copy')+tr('Copiar enlace','Copy link')+'</button>'+
    '<input id="galaxyUrl" aria-label="URL" readonly hidden><button class="chip" id="saveGalaxy" '+(exists?'disabled':'')+'>'+ic('bookmark')+
    (exists?tr('Galaxia guardada','Galaxy saved'):tr('Guardar galaxia','Save galaxy'))+'</button>'+
    '<button class="smallLink" id="myGalaxies">'+tr('Ver mis galaxias','View my galaxies')+'</button><small role="status" id="galaxyStatus"></small></div>');
  const status=$('galaxyStatus');
  $('copyGalaxy').onclick=async()=>{
   try{await navigator.clipboard.writeText(url);status.textContent=tr('Enlace copiado','Link copied')}
   catch{const field=$('galaxyUrl');if(field){field.value=url;field.hidden=false;field.focus();field.select()}}
  };
  if($('nativeShare'))$('nativeShare').onclick=async()=>{
   try{await navigator.share({title:'Sonexo · '+title,text:title,url})}
   catch(e){if(e.name!=='AbortError')$('copyGalaxy')?.click()}
  };
  $('saveGalaxy').onclick=async e=>{
   const button=e.currentTarget;button.disabled=true;
   const ok=save('galaxies',[{title,data},...list])&&await profileSession.flush();
   status.textContent=ok?(profileSession.name?tr('Guardada en tu cuenta.','Saved to your account.'):
    tr('Guardada en este dispositivo.','Saved on this device.')):tr('No se pudo guardar.','Could not save.');
   if(!ok)button.disabled=false;
  };
  $('myGalaxies').onclick=()=>libraryPanel();
 }
 return {panelView,fromUrl,open,encodeTrack,decodeTrack,validTrack,snapshot,link};
})();
$('shareMap').onclick=galaxies.panelView;
