// MusicKit v3 conserva la autorización. Sonexo solo recuerda la elección del servicio.
const applePlayback=(()=>{
 const marker='sonexo.v1.applePlayback';
 const unavailable=()=>tr('Apple Music no pudo reproducir la canción completa. Revisa tu suscripción y la compatibilidad del navegador.','Apple Music could not play the full song. Check your subscription and browser compatibility.');
 const preview=()=>tr('Apple Music solo ofrece una muestra de esta canción. Comprueba tu suscripción y los permisos de reproducción del navegador.','Only a preview is available for this song on Apple Music. Check your subscription and browser playback permissions.');
 const denied=()=>tr('Vuelve a autorizar Apple Music y comprueba tu suscripción.','Authorize Apple Music again and check your subscription.');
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
  if(services.appleServer&&!services.appleToken&&typeof refreshAppleService==='function')await refreshAppleService();
  const token=services.appleToken;
  if(!token)throw Error(tr('Falta configurar MusicKit en Sonexo.','MusicKit is not configured in Sonexo.'));
  if(connected()&&session.token===token)return true;
  const id=++revision;
  let music;
  try{
   const kit=appleExport.instance(token);
   music=kit.then?await kit:kit;
  }catch{throw Error(tr('No se pudo iniciar MusicKit. Revisa la conexión y la configuración de Apple Music.','Could not start MusicKit. Check your connection and Apple Music settings.'))}
  if(id!==revision)return false;
  let authorized;
  if(prompt){
   try{authorized=await music.authorize()}
   catch{throw Error(tr('No se completó la autorización de Apple Music. Permite la ventana de acceso y vuelve a intentarlo.','Apple Music authorization was not completed. Allow the sign-in window and try again.'))}
  }
  if(id!==revision)return false;
  if(music.isAuthorized===false||(!music.isAuthorized&&!music.musicUserToken&&!authorized)){
   remember(false);
   if(prompt)throw Error(denied());
   return false;
  }
  if(music.isPreviewOnly===true)throw Error(preview());
  let timeout;
  try{
   // La región del suscriptor puede diferir de la de la búsqueda de iTunes.
   const {data}=await Promise.race([
    music.api.music('v1/me/storefront'),
    new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('storefront')),12000)})
   ]);
   const region=data?.data?.[0]?.id;
   if(!/^[a-z]{2}$/.test(region))throw Error();
   if(id!==revision)return false;
   session={music,region,token,cache:new Map()};
   remember(true);
   return true;
  }catch(e){
   if(id!==revision)return false;
   if([401,403].includes(e?.status??e?.response?.status)){
    remember(false);
    throw Error(denied());
   }
   throw Error(tr('No se pudo verificar tu tienda de Apple Music. Comprueba la conexión e inténtalo otra vez.','Could not verify your Apple Music region. Check your connection and try again.'));
  }finally{clearTimeout(timeout)}
 }
 async function resume(){
  if(connected())return true;
  if(services.appleServer&&typeof refreshAppleService==='function'&&!await refreshAppleService())return false;
  if(!services.appleToken)return false;
  try{if(localStorage.getItem(marker)!=='1')return false}catch{return false}
  return open(false);
 }
 async function disconnect(){
  const music=session?.music;
  reset();
  if(music){
   try{await music.unauthorize()}
   catch{throw Error(tr('Se cerró la sesión en Sonexo. No se pudo confirmar la revocación del permiso en Apple Music.','Signed out of Sonexo. We could not confirm whether Apple Music access was revoked.'))}
  }
 }
 // Algunas ediciones de una tienda solo incluyen avances. Escoger primero
 // una grabación identificada con parámetros de reproducción completos.
 function forPlayback(track,rows){
  const available=rows.filter(song=>song?.attributes && song.attributes.playParams!==null &&
   song.attributes.isPreview!==true && song.attributes.isPlayable!==false);
  const playable=available.filter(song=>song.attributes.playParams?.id);
  function pick(items){
   const matched=appleExport.matchTrack(track,items);
   if(matched)return matched;
   // En algunas tiendas el invitado pasa del título al campo de artistas.
   // Conservar todo el crédito y las marcas de live, remix o instrumental.
   const fold=x=>String(x||'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
   function signature(title,artist){
    const parts=String(title||'').match(/^(.*?)\s*[([](?:feat(?:uring)?|ft)\.?\s+(.+?)[)\]]$/i);
    return fold(parts?parts[1]:title)+'|'+fold(artist+' '+(parts?.[2]||''));
   }
   const key=signature(track.title,track.artist);
   const same=items.filter(song=>song.type==='songs'&&/^\d+$/.test(song.id)&&
    signature(song.attributes.name,song.attributes.artistName)===key);
   return same.find(song=>String(track.appleId)===song.id)||
    same.find(song=>track.album&&fold(song.attributes.albumName)===fold(track.album))||
    (same.length===1?same[0]:null);
  }
  return pick(playable)||pick(available);
 }
 async function resolveSong(account,v,run){
  const {music,region,cache}=account;
  if(cache.has(v.id))return cache.get(v.id);
  const appleId=v.a.storeIds?.[clean(v.t)]||samples.get(v.id)?.appleId;
  const track={title:v.title,artist:v.artist,album:v.a.title,appleId};
  const base='v1/catalog/'+region+'/';
  let song;
  if(/^\d+$/.test(appleId)){
   try{
    const {data}=await music.api.music(base+'songs',{ids:String(appleId)});
    song=forPlayback(track,data?.data||[]);
   }catch(e){
    // El ID de otra tienda puede no existir en el catálogo del suscriptor.
    if((e?.status??e?.response?.status)!==404)throw e;
   }
  }
  if(current!==run)return;
  if(!song){
   const {data}=await music.api.music(base+'search',{types:'songs',term:v.title+' '+v.artist,limit:15});
   song=forPlayback(track,data?.results?.songs?.data||[]);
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
 function previewOnly(music){
  const item=music.nowPlayingItem;
  return music.isPreviewOnly===true||item?.isPreview===true||item?.attributes?.isPreview===true||
   item?.attributes?.playParams===null;
 }
 function isPreview(run){
  // Algunos entornos permiten escuchar solo una muestra aun después de autorizar.
  return run.music.isAuthorized===false||previewOnly(run.music)||
   (run.duration>40&&duration(run)<=91&&duration(run)<run.duration*.8);
 }
 // MusicKit controla su propio audio protegido. Solo ajustar el volumen que
 // expone el SDK y respetar cambios de volumen realizados durante el fundido.
 function getVolume(){
  const run=current,volume=run?.music?.volume;
  if(!Number.isFinite(volume))return;
  return run.baseVolume!=null&&Math.abs(volume-run.lastVolume)<.001?run.baseVolume:volume;
 }
 function setVolume(value){
  const run=current;
  if(!Number.isFinite(value)||!Number.isFinite(getVolume()))return false;
  const base=clamp(value),next=base*(run.gain??1);
  run.music.volume=next;
  if(Math.abs(run.music.volume-next)>.01)return false;
  run.baseVolume=base;run.lastVolume=run.music.volume;
  return true;
 }
 function setLoopGain(factor){
  const run=current;
  if(!run||!Number.isFinite(factor))return;
  try{
   const volume=run.music.volume;
   if(!Number.isFinite(volume))return;
   if(run.baseVolume==null||Math.abs(volume-run.lastVolume)>.001)run.baseVolume=volume;
   run.gain=clamp(factor);
   const next=clamp(run.baseVolume*run.gain);
   if(next!==volume)run.music.volume=next;
   run.lastVolume=run.music.volume;
  }catch{/* Algunos navegadores solo permiten ajustar el volumen físico. */}
 }
 function stop(){
  const run=current;
  if(!run)return;
  setLoopGain(1);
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
   if(isPreview(run))return run.fail(preview());
   const t=e?.currentPlaybackTime??music.currentPlaybackTime,d=duration(run);
   if(Number.isFinite(t)&&d>0)callbacks.progress(run.fraction=clamp(t/d),d);
  });
  on('playbackError',()=>run.fail());
 }
 async function play(v,callbacks){
  stop();
  if(!connected())throw Error(denied());
  let account=session,{music}=account;
  const run=current={music,callbacks,listeners:[],fraction:0};
  const interrupted=new Promise((_,reject)=>{
   run.cancel=()=>reject(Error(tr('Se canceló la reproducción en Apple Music.','Apple Music playback was canceled.')));
   run.fail=(reason=unavailable())=>{
    if(current!==run)return;
    account.cache.delete(v.id);
    if(music.isAuthorized===false){session=null;remember(false);reason=denied()}
    if(!run.started)return reject(Error(reason));
    stop();callbacks.error(reason);
   };
  });
  let timer;
  async function launch(){
   // En una sesión larga, renovar la firma entre pistas sin tocar la cola
   // mientras MusicKit todavía esté reproduciendo la pista anterior.
   if(services.appleServer&&typeof refreshAppleService==='function'){
    const ready=await refreshAppleService();
    if(current!==run)return;
    if(!ready)throw Error(tr('No se pudo renovar la conexión con Apple Music. Vuelve a intentarlo.','Could not reconnect to Apple Music. Try again.'));
    if(account.token!==services.appleToken){
     if(!await open(false))throw Error(denied());
     if(current!==run)return;
     account=session;
     run.music=music=account.music;
    }
   }
   let song;
   try{song=await resolveSong(account,v,run)}
   catch(e){
    if([401,403].includes(e?.status??e?.response?.status)){
     if(current===run){session=null;remember(false)}
     throw Error(denied());
    }
    throw Error(tr('No se pudo consultar el catálogo de Apple Music.','Could not search the Apple Music catalog.'));
   }
   if(current!==run)return;
   if(!song)throw Error(tr('No se encontró esta canción en el catálogo de Apple Music de tu región.','This song was not found on Apple Music in your region.'));
   if(!connected())throw Error(denied());
   if(music.isPreviewOnly===true)throw Error(preview());
   run.duration=Number(song.attributes.durationInMillis)/1000;
   run.url=song.attributes.url;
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
    if(music.isAuthorized===false)throw Error(denied());
    if(previewOnly(music)){
     run.fail(preview());return;
    }
    if(music.autoplayEnabled)music.autoplayEnabled=false;
    if(music.repeatMode)music.repeatMode=0;
    let ready;
    const started=new Promise(resolve=>ready=resolve);
    run.signal=playing=>{
     if(current!==run||run.playing===playing)return;
     if(playing&&isPreview(run))return run.fail(preview());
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
   }catch(e){
    if([401,403].includes(e?.status??e?.response?.status)||music.isAuthorized===false){
     if(current===run){session=null;remember(false)}
     throw Error(denied());
    }
    if(e?.name==='NotAllowedError')throw Error(tr('El navegador detuvo Apple Music. Pulsa reproducir de nuevo para escuchar la canción completa.','Your browser stopped Apple Music. Press play again to hear the full song.'));
    throw Error(unavailable());
   }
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
 return {connect:()=>open(true),resume,play,pause,resumeAudio,seek,stop,disconnect,setLoopGain,getVolume,setVolume,
  allowPreviewFallback:false,get url(){return current?.url},get region(){return session?.region},get connected(){return connected()}};
})();
