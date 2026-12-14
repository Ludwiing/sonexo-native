// Índice de grabaciones públicas de los informes de Kworb y del Top global.
// Una coincidencia ambigua nunca debe abrir una canción de otro artista.
const spotifyEmbed=(()=>{
 const key=(artist,title)=>clean(artist)+'|'+clean(title);
 const ids=new Map(spotifyTracks.map(([a,t,id])=>[key(a,t),id]));
 function identify(v){
  if(!v?.t)return '';
  if(typeof topSong!=='undefined'&&topSong?.id===v.id&&/^[a-zA-Z0-9]{22}$/.test(topChart?.spotifyTrack||''))return topChart.spotifyTrack;
  return ids.get(key(v.artist,v.title))||ids.get(key(v.a.artist,v.t))||'';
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
  if(!run.id)throw Error('Spotify');
  const sdk=await api();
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
 return {identify,play,stop,pause:()=>current?.controller?.pause(),resumeAudio:()=>current?.controller?.play(),
  seek:f=>{if(current?.duration)current.controller?.seek(f*current.duration)},
  get url(){return current?'https://open.spotify.com/track/'+current.id:''}};
})();
