// MusicKit v3 conserva la autorización. Sonexo solo recuerda la elección del servicio.
const applePlayback=(()=>{
 const marker='sonexo.v1.applePlayback';
 const unavailable='Apple Music no pudo reproducir la canción completa. Revisa tu suscripción y la compatibilidad del navegador.';
 const denied='Vuelve a autorizar Apple Music y comprueba tu suscripción.';
 let session=null,current=null,revision=0,queueChange=Promise.resolve();
 function remember(on){
  try{if(on)localStorage.setItem(marker,'1');else localStorage.removeItem(marker)}catch{}
 }
 function reset(){
  ++revision;
  stop();
  session=null;
  remember(false);
 }
 function connected(){
  return !!session&&session.music.isAuthorized!==false;
 }
 async function open(prompt){
  const token=services.appleToken;
  if(!token)throw Error('Falta configurar MusicKit en Sonexo.');
  if(connected())return true;
  const id=++revision;
  let music;
  try{
   const kit=appleExport.instance(token);
   music=kit.then?await kit:kit;
  }catch{throw Error('No se pudo iniciar MusicKit. Revisa la conexión y la configuración de Apple Music.')}
  if(id!==revision)return false;
  if(prompt){
   try{await music.authorize()}
   catch{throw Error('No se completó la autorización de Apple Music. Permite la ventana de acceso y vuelve a intentarlo.')}
  }
  if(id!==revision)return false;
  if(music.isAuthorized===false||(!music.isAuthorized&&!music.musicUserToken)){
   remember(false);
   if(prompt)throw Error(denied);
   return false;
  }
  try{
   // La región del suscriptor puede diferir de la de la búsqueda de iTunes.
   const {data}=await music.api.music('v1/me/storefront');
   const region=data?.data?.[0]?.id;
   if(!/^[a-z]{2}$/.test(region))throw Error();
   if(id!==revision)return false;
   session={music,region,cache:new Map()};
   remember(true);
   return true;
  }catch(e){
   if(id!==revision)return false;
   if([401,403].includes(e?.status??e?.response?.status))remember(false);
   throw Error(denied);
  }
 }
 async function resume(){
  if(connected())return true;
  if(!services.appleToken)return false;
  try{if(localStorage.getItem(marker)!=='1')return false}catch{return false}
  return open(false);
 }
 async function disconnect(){
  const music=session?.music;
  reset();
  if(music){
   try{await music.unauthorize()}
   catch{throw Error('Se cerró la sesión en Sonexo. No se pudo confirmar la revocación del permiso en Apple Music.')}
  }
 }
 async function resolveSong(account,v,run){
  const {music,region,cache}=account;
  if(cache.has(v.id))return cache.get(v.id);
  const appleId=v.a.storeIds?.[clean(v.t)]||samples.get(v.id)?.appleId;
  const track={title:v.title,artist:v.artist,album:v.a.title,appleId};
  const base='v1/catalog/'+region+'/';
  let song;
  if(/^\d+$/.test(appleId)){
   const {data}=await music.api.music(base+'songs',{ids:String(appleId)});
   song=appleExport.matchTrack(track,data?.data||[]);
  }
  if(current!==run)return;
  if(!song){
   const {data}=await music.api.music(base+'search',{types:'songs',term:v.title+' '+v.artist,limit:15});
   song=appleExport.matchTrack(track,data?.results?.songs?.data||[]);
  }
  if(song&&current===run){
   if(cache.size>=150)cache.delete(cache.keys().next().value);
   cache.set(v.id,song);
  }
  return song;
 }
 const clamp=n=>Math.min(1,Math.max(0,n));
 function duration(run){
  const seconds=run.music.currentPlaybackDuration;
  return Number.isFinite(seconds)&&seconds>0?seconds:run.duration;
 }
 function isPreview(run){
  const {music}=run;
  // Algunos entornos permiten escuchar solo una muestra aun después de autorizar.
  return music.isAuthorized===false||music.isPreviewOnly===true||music.nowPlayingItem?.isPreview===true||
   (run.duration>45&&duration(run)<run.duration*.75);
 }
 function stop(){
  const run=current;
  if(!run)return;
  current=null;
  run.cancel();
  for(const [event,fn] of run.listeners)run.music.removeEventListener(event,fn);
  if(run.startedQueue){
   try{Promise.resolve(run.music.stop()).catch(()=>{})}catch{}
  }
 }
 function listen(run){
  const {music,callbacks}=run;
  const {Events={},PlaybackStates={}}=window.MusicKit;
  function on(key,handle){
   const event=Events[key]||key;
   const guarded=e=>{if(current===run)handle(e)};
   music.addEventListener(event,guarded);
   run.listeners.push([event,guarded]);
  }
  function ended(){
   if(!run.started)return;
   stop();callbacks.ended();
  }
  function stateChange(e){
   const state=e?.state??music.playbackState;
   const is=key=>state===key||(PlaybackStates[key]!=null&&state===PlaybackStates[key]);
   if(is('playing'))run.signal(true);
   else if(is('paused')&&run.started)run.signal(false);
   else if(is('completed')||is('ended')||(is('stopped')&&run.fraction>.98))ended();
   else if(is('error'))run.fail();
  }
  on('playbackStateDidChange',stateChange);
  on('playbackTimeDidChange',e=>{
   if(!run.started)return;
   if(isPreview(run))return run.fail();
   const t=e?.currentPlaybackTime??music.currentPlaybackTime,d=duration(run);
   if(Number.isFinite(t)&&d>0)callbacks.progress(run.fraction=clamp(t/d));
  });
  on('playbackError',()=>run.fail());
 }
 async function play(v,callbacks){
  stop();
  if(!connected())throw Error(denied);
  const account=session,{music}=account;
  const run=current={music,callbacks,listeners:[],fraction:0};
  const interrupted=new Promise((_,reject)=>{
   run.cancel=()=>reject(Error('Se canceló la reproducción en Apple Music.'));
   run.fail=()=>{
    if(current!==run)return;
    if(!run.started)return reject(Error(unavailable));
    stop();callbacks.error(unavailable);
   };
  });
  let timer;
  async function launch(){
   let song;
   try{song=await resolveSong(account,v,run)}
   catch(e){
    if([401,403].includes(e?.status??e?.response?.status)){
     if(current===run){session=null;remember(false)}
     throw Error(denied);
    }
    throw Error('No se pudo consultar el catálogo de Apple Music.');
   }
   if(current!==run)return;
   if(!song)throw Error('No se encontró esta canción en el catálogo de Apple Music de tu región.');
   run.duration=Number(song.attributes.durationInMillis)/1000;
   try{
    // MusicKit comparte una única cola. Un salto rápido no debe dejar que
    // una respuesta anterior reemplace la canción que acaba de elegirse.
    const update=queueChange.then(()=>{
     if(current!==run)return;
     run.startedQueue=true;
     return music.setQueue({song:song.id});
    });
    queueChange=update.catch(()=>{});
    await update;
    if(current!==run)return;
    if(music.autoplayEnabled)music.autoplayEnabled=false;
    if(music.repeatMode)music.repeatMode=0;
    let ready;
    const started=new Promise(resolve=>ready=resolve);
    run.signal=playing=>{
     if(current!==run||run.playing===playing)return;
     if(playing&&isPreview(run))return run.fail();
     run.playing=playing;
     if(playing){run.started=true;ready();callbacks.playing()}
     else callbacks.pause();
    };
    listen(run);
    await music.play();
    if(current!==run)return;
    if(music.isPlaying!==false)run.signal(true);
    await started;
    return true;
   }catch{throw Error(unavailable)}
  }
  try{
   timer=setTimeout(run.fail,25000);
   return await Promise.race([launch(),interrupted]);
  }catch(e){
   if(current===run)stop();
   throw e;
  }finally{clearTimeout(timer)}
 }
 async function control(action){
  const run=current;
  if(!run?.started)return;
  try{await action(run)}catch{run.fail()}
 }
 function pause(){return control(async run=>{await run.music.pause();run.signal(false)})}
 function resumeAudio(){return control(async run=>{await run.music.play();run.signal(true)})}
 function seek(fraction){
  return control(run=>{
   const d=duration(run);
   if(d>0&&Number.isFinite(fraction))return run.music.seekToTime(clamp(fraction)*d);
  });
 }
 return {connect:()=>open(true),resume,play,pause,resumeAudio,seek,stop,disconnect,get connected(){return connected()}};
})();
