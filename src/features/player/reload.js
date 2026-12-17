// Una sola recuperación por recarga. sessionStorage separa las pestañas y
// el nombre distingue los perfiles sin enviar el historial al servidor.
const playbackReload=(()=>{
 const key='sonexo.reload.v1',orbitKey='sonexo.orbit.reload.v1';
 const profile=()=>profileSession.name||'';
 const path=()=>location.pathname+(/^#(?:g|ejemplo)=/.test(location.hash)?location.hash:'');
 const authorizing=()=>/[?&](?:code|state|error|access_token)=/.test(location.search);
 function capture(){
  // La vista personal puede estar abierta incluso sin una pista cargada.
  try{
   sessionStorage.removeItem(orbitKey);
   if(!authorizing()&&typeof myOrbit!=='undefined'&&myOrbit.active&&!myOrbit.imported){
    sessionStorage.setItem(orbitKey,JSON.stringify({path:path(),profile:profile(),view:myOrbit.snapshot()}));
   }
  }catch{}
  try{
   sessionStorage.removeItem(key);
   // YouTube puede pausar al ocultarse la página antes de recibir pagehide.
   const playing=streaming===youtubePlayback?youtubePlayback.reloadPlaying:isRunning();
   if(!playing||!currentSample?.t||loadingSample||authorizing())return;
   // Una portada personal automática se vuelve a sortear al refrescar.
   // Una elección explícita, una cola o Mi Órbita conservan la reproducción.
   if(profile()&&path()==='/'&&!loopOn&&!myOrbit.active&&currentSample.id===cur.id&&
      typeof trail!=='undefined'&&trail[at]?.suggested&&trail[at]?.personalHome&&
      queue.length<=1&&!queuedNext)return;
   const root=galaxies.visibleRoot(currentSample);
   const data=galaxies.snapshot(root);
   const song=galaxies.encodeTrack(currentSample);
   if(!galaxies.valid(data)||!galaxies.validTrack(song))return;
   const source=!streaming?'preview':streaming===spotifyEmbed?'spotifyEmbed':
    streaming===soundcloudPlayback?'soundcloud':Object.keys(providers).find(k=>providers[k]===streaming);
   if(!source)return;
   const state={path:path(),profile:profile(),data,song,source,fraction:playbackFraction,
    loop:loopOn&&queueId!=='orbit:loop'&&root.id===currentSample.id,
    chart:topSong&&(root.id===topSong.id||currentSample.id===topSong.id)?chartKey(topChart):undefined};
   if(state.loop){
    state.visited=[...loopVisited];
    if(queuedNext)state.next=galaxies.encodeTrack(queuedNext);
   }
   sessionStorage.setItem(key,JSON.stringify(state));
  }catch{} // El almacenamiento privado puede no estar disponible.
 }
 function take(storageKey){
  try{
   const raw=sessionStorage.getItem(storageKey);
   if(!raw)return;
   sessionStorage.removeItem(storageKey);
   const nav=performance.getEntriesByType?.('navigation')?.[0];
   if(!(nav?nav.type==='reload':performance.navigation?.type===1)||authorizing())return;
   const state=JSON.parse(raw);
   if(state.profile===profile()&&state.path===path())return state;
  }catch{}
 }
 function restore(){
  try{
   const state=take(key);
   if(!state||!galaxies.validTrack(state.song)||
     !['youtube','apple','spotify','spotifyEmbed','soundcloud','preview'].includes(state.source)||
     !galaxies.valid(state.data))return;
   // Recuperar la insignia y la referencia de Spotify sin repetir el sorteo.
   if(state.chart){
    const entry=homeChart.tracks.find(row=>chartKey(row)===state.chart);
    const song=entry&&chartTrack(entry);
    if(song){topSong=song;topChart={...entry,date:homeChart.date}}
   }
   if(!galaxies.open(state.data,true))return;
   const track=galaxies.decodeTrack(state.song);
   const fraction=Number.isFinite(state.fraction)&&state.fraction>0&&state.fraction<1?state.fraction:0;
   const visited=Array.isArray(state.visited)?state.visited.filter(k=>typeof k==='string'):[];
   const loop=state.loop===true&&track.id===cur.id;
   const next=loop&&galaxies.validTrack(state.next)?galaxies.decodeTrack(state.next):null;
   return {track,fraction,source:state.source,visited,loop,next};
  }catch{}
 }
 async function resume({track,fraction,source,loop,visited=[],next}){
  const initial=renderId,request=sampleRequest;
  if(pendingService)await pendingService;
  if(initial!==renderId||request!==sampleRequest||currentSample)return;
  if((source==='apple'||source==='spotify')&&currentService()!==providers[source])return;
  const direct=source==='spotifyEmbed'?spotifyEmbed:source==='soundcloud'?soundcloudPlayback:
   source==='apple'||source==='spotify'?providers[source]:null;
  resetLoop();
  queue=[track];queueId=loop?'loop':track.id;
  if(loop){
   loopOn=true;loopSeed=track;
   if(next?.id&&next.id!==track.id)queuedNext=next;
   for(const key of visited)loopVisited.add(key);
   loopVisited.add(keyOf(track));
  }
  return playAt(0,1,source==='preview',source==='youtube',null,direct,fraction);
 }
 if(location.pathname!=='/tv')window.addEventListener('pagehide',capture);
 return {restore,resume,restoreOrbit:()=>take(orbitKey)?.view};
})();
