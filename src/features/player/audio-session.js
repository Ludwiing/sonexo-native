// Las sesiones son opcionales. Los SDK conservan sus propios controles.
const audioSessionControls=(()=>{
 let claimedAudio=null,owned=null;
 function syncAudio(active){
  if(claimedAudio&&!active){
   const session=claimedAudio;
   claimedAudio=null;
   if(session.type==='playback')session.type='auto';
  }
  if(!active||claimedAudio)return;
  const session=navigator.audioSession;
  if(session?.type==='auto'){
   session.type='playback';
   claimedAudio=session;
  }
 }
 function release(){
  const old=owned;
  owned=null;
  if(old.session.metadata!==old.metadata)return;
  for(const action of old.actions){
   try{old.session.setActionHandler(action,null)}catch{}
  }
  old.session.metadata=null;
  if(!old.provider)old.session.playbackState='none';
 }
 // Usar la portada que ya carga el mapa, incluso si llegó por una fuente
 // alternativa. La cola puede estar reproduciendo otro disco que el del centro.
 function artworkLoaded(album){
  if(!owned||!album||owned.song!==currentSample||owned.provider!==streaming||
     owned.song.a?.id!==album.id||loadingSample)return;
  try{
   if(owned.session.metadata!==owned.metadata)return;
   const src=artSources(album)[0];
   if(!src||src===owned.src)return;
   owned.metadata.artwork=[{src}];
   owned.src=src;
  }catch{} // Conservar los controles si el navegador rechaza la imagen.
 }
 function syncMedia(song){
  if(owned&&(owned.song!==song||owned.provider!==streaming))release();
  if(!song)return;
  if(!streaming)audio.title=song.title;
  if(!owned){
   const session=navigator.mediaSession;
   if(!session||session.metadata||typeof MediaMetadata!=='function'||streaming&&!isRunning())return;
   const metadata=new MediaMetadata({title:song.title,artist:song.artist,album:song.a?.title||''});
   session.metadata=metadata;
   owned={song,session,metadata,provider:streaming,actions:new Set()};
  }
  const current=owned,{session,actions,metadata}=current;
  if(session.metadata!==metadata){owned=null;return}
  artworkLoaded(song.a);
  // Si el SDK dejó libre la ficha, completar solo los datos de la pista.
  if(streaming)return;
  const handlers={
   play:()=>{if(audio.paused)toggleAudio()},
   pause:()=>{if(!audio.paused)toggleAudio()},
   stop:stopSample,
   previoustrack:$('prevAudio').disabled?null:()=>$('prevAudio').click(),
   nexttrack:$('nextAudio').disabled?null:()=>$('nextAudio').click()
  };
  for(const [action,handler] of Object.entries(handlers)){
   if(actions.has(action)===!!handler)continue;
   try{
    session.setActionHandler(action,handler&&(()=>{
     if(owned===current&&currentSample===song&&!streaming&&!loadingSample&&session.metadata===metadata)handler();
    }));
    if(handler)actions.add(action);
    else actions.delete(action);
   }catch{} // Algunos navegadores solo admiten ciertas acciones.
  }
  session.playbackState=audio.paused?'paused':'playing';
 }
 function sync(startingPreview=false){
  const eligible=currentSample?.t&&streaming!==youtubePlayback;
  const song=eligible&&!loadingSample&&(streaming||audio.src)?currentSample:null;
  // Retirar los controles de la pista anterior durante la carga, pero
  // conservar la sesión que ya usamos hasta que arranque la siguiente.
  const continuing=eligible&&loadingSample&&claimedAudio;
  try{syncAudio(continuing||song&&(isRunning()||startingPreview&&!streaming))}catch{}
  try{syncMedia(song)}catch{}
 }
 return {sync,artworkLoaded};
})();
