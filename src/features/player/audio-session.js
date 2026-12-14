// Las sesiones son opcionales. Los SDK conservan sus propios controles.
const audioSessionControls=(()=>{
 let claimedAudio=null,preview=null;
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
  const old=preview;
  preview=null;
  if(old.session.metadata!==old.metadata)return;
  for(const action of old.actions){
   try{old.session.setActionHandler(action,null)}catch{}
  }
  old.session.metadata=null;
  old.session.playbackState='none';
 }
 function syncPreview(song){
  if(preview&&preview.song!==song)release();
  if(!song)return;
  if(!preview){
   const session=navigator.mediaSession;
   if(!session||session.metadata||typeof MediaMetadata!=='function')return;
   const metadata=new MediaMetadata({title:song.title,artist:song.artist,album:song.a?.title||''});
   session.metadata=metadata;
   preview={song,session,metadata,actions:new Set()};
  }
  const current=preview,{session,actions,metadata}=current;
  if(session.metadata!==metadata){preview=null;return}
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
     if(preview===current&&currentSample===song&&!streaming&&!loadingSample&&session.metadata===metadata)handler();
    }));
    if(handler)actions.add(action);
    else actions.delete(action);
   }catch{} // Algunos navegadores solo admiten ciertas acciones.
  }
  session.playbackState=audio.paused?'paused':'playing';
 }
 function sync(){
  const ready=currentSample?.t&&!loadingSample&&streaming!==youtubePlayback;
  const song=ready&&!streaming&&audio.src?currentSample:null;
  try{syncAudio(ready&&(song||streaming)&&isRunning())}catch{}
  try{syncPreview(song)}catch{}
 }
 return {sync};
})();
