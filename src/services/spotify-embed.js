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
  return ids.get(key(v.artist,v.title))||'';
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
  if(!run.id)throw Error(tr('No se encontró la pista en Spotify.','Spotify track not found.'));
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
    controller.play();
   });
   controller.addListener('playback_update',({data})=>{
    if(current!==run||data.isBuffering)return;
    const {position,duration,isPaused}=data;
    if(duration>0){
     run.duration=duration/1000;
     cb.progress(position/duration,run.duration);
    }
    if(isPaused&&run.playing&&duration>0&&position>=duration-150){
     run.playing=false;cb.ended();return;
    }
    if(run.playing===!isPaused)return;
    run.playing=!isPaused;
    if(isPaused)cb.pause();else cb.playing();
   });
  });
 }
 return {service:'spotify',allowPreviewFallback:false,identify,linkId,play,stop,pause:()=>current?.controller?.pause(),resumeAudio:()=>current?.controller?.resume(),
  seek:f=>{if(current?.duration)current.controller?.seek(f*current.duration)},
  get url(){return current?'https://open.spotify.com/track/'+current.id:''}};
})();
