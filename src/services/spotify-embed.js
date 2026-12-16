// Índice de grabaciones públicas de los informes de Kworb y del Top global.
// Una coincidencia ambigua nunca debe abrir una canción de otro artista.
const spotifyEmbed=(()=>{
 const key=(artist,title)=>clean(artist)+'|'+clean(title);
 const ids=new Map();
 const valid=id=>typeof id==='string'&&/^[a-zA-Z0-9]{22}$/.test(id);
 for(const [artist,title,id] of spotifyTracks){
  if(!valid(id))continue;
  const song=key(artist,title);
  ids.set(song,ids.has(song)&&ids.get(song)!==id?'':id);
 }
 function linkId(value){
  const raw=String(value||'').trim();
  // Aceptar solo pistas del reproductor oficial. No reenviar parámetros de enlaces compartidos.
  const uri=raw.match(/^spotify:track:([a-zA-Z0-9]{22})$/);
  if(uri)return uri[1];
  try{
   const url=new URL(raw);
   if(url.origin!=='https://open.spotify.com'||url.username||url.password)return '';
   return url.pathname.match(/^\/(?:intl-[a-z]{2}\/)?(?:embed\/)?track\/([a-zA-Z0-9]{22})\/?$/)?.[1]||'';
  }catch{return ''}
 }
 function identify(v){
  if(!v?.t)return '';
  if(valid(v.spotifyTrack))return v.spotifyTrack;
  if(typeof topSong!=='undefined'&&topSong?.id===v.id&&valid(topChart?.spotifyTrack))return topChart.spotifyTrack;
  const song=key(v.artist,v.title);
  return ids.get(song)??reported.get(song)??'';
 }
 // Los informes ya cargados por la búsqueda sirven también al reproductor.
 const reported=new Map();
 let retryGlobalAt=0;
 function indexReport(rows){
  for(const {artist,title,spotifyTrack:id} of rows){
   if(!valid(id)||typeof artist!=='string'||typeof title!=='string')continue;
   const song=key(artist,title);
   if(!ids.has(song))reported.set(song,reported.has(song)&&reported.get(song)!==id?'':id);
  }
 }
 async function lookup(v){
  const known=identify(v);
  if(known||!v?.t||typeof streamSources==='undefined')return known;
  const name=Object.keys(streamSources).find(a=>clean(a)===clean(v.artist));
  if(name)await refreshArtistTotals(name,streamSources[name]);
  if(!identify(v)&&Date.now()>=retryGlobalAt){
   if(!await genreStreamReport())retryGlobalAt=Date.now()+60000;
  }
  return identify(v);
 }
 let loading,current;
 function api(){
  if(loading)return loading;
  loading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   const fail=()=>{clearTimeout(timer);script.remove();loading=null;reject(Error('Spotify'))};
   const timer=setTimeout(fail,9000);
   window.onSpotifyIframeApiReady=controller=>{clearTimeout(timer);resolve(controller)};
   script.src='https://open.spotify.com/embed/iframe-api/v1';
   script.onerror=fail;
   document.head.append(script);
  });
  return loading;
 }
 function stop(){
  const run=current;
  if(!run)return;
  current=null;
  clearTimeout(run.timer);
  try{run.controller?.destroy()}catch{}
  $('spotifyFrame').hidden=true;
  $('spotifyFrame').replaceChildren();
 }
 async function play(v,cb){
  stop();
  const run=current={id:identify(v)};
  if(!run.id)run.id=await lookup(v);
  if(current!==run)return;
  if(!run.id)return cb.error(tr('No se encontró la pista en Spotify.','Spotify track not found.'),'noMatch');
  const sdk=await api().catch(()=>{throw Error(tr('No se pudo cargar el reproductor de Spotify.','Could not load the Spotify player.'))});
  if(current!==run)return;
  const host=$('spotifyFrame'),target=document.createElement('div');
  host.hidden=false;host.replaceChildren(target);
  run.timer=setTimeout(()=>{if(current===run)cb.error(tr('Spotify no respondió.','Spotify did not respond.'))},10000);
  sdk.createController(target,{uri:'spotify:track:'+run.id,width:'100%',height:152},controller=>{
   if(current!==run){controller.destroy();return}
   run.controller=controller;
   controller.addListener('ready',()=>{
    if(current!==run)return;
    clearTimeout(run.timer);
    cb.ready('Pulsa ▶ en Spotify','Press ▶ in Spotify');
    // Un navegador puede exigir otro gesto al cambiar de iframe.
    run.timer=setTimeout(()=>{
     if(current===run&&!run.started&&typeof notify==='function')
      notify(tr('Pulsa ▶ en Spotify para continuar.','Press ▶ in Spotify to continue.'));
    },3500);
    controller.play();
   });
   controller.addListener('playback_update',({data})=>{
    if(current!==run||run.ended)return;
    const {position,duration,isPaused}=data;
    // Spotify puede enviar el último avance y luego volver directamente
    // a cero en pausa. Un salto manual al inicio no debe terminar la pista.
    const length=duration>0?duration:run.duration*1000;
    const reset=position===0&&!run.seeking&&run.nearEnd&&Date.now()-run.nearEnd<8500;
    if(isPaused&&run.started&&length>0&&(position>=length-150||reset)){
     run.ended=true;
     cb.progress(1,length/1000);
     cb.ended();return;
    }
    if(data.isBuffering)return;
    if(duration>0){
     run.duration=duration/1000;
     cb.progress(position/duration,run.duration);
    }
    if(!isPaused&&!run.started){run.started=true;clearTimeout(run.timer)}
    // El widget puede notificar un cero transitorio antes de confirmar
    // la pausa. Conservar el último avance real hasta la confirmación.
    if(position>0)run.nearEnd=position>=length-Math.min(6500,length*.2)?Date.now():0;
    run.seeking=false;
    if(run.playing===!isPaused)return;
    run.playing=!isPaused;
    if(isPaused)cb.pause();else cb.playing();
   });
  });
 }
 return {service:'spotify',allowPreviewFallback:false,identify,lookup,indexReport,linkId,play,stop,pause:()=>current?.controller?.pause(),resumeAudio:()=>current?.controller?.resume(),
  seek:f=>{if(current?.duration){current.seeking=true;current.nearEnd=false;current.controller?.seek(f*current.duration)}},
  get url(){return current?'https://open.spotify.com/track/'+current.id:''}};
})();
