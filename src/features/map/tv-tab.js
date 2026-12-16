// Un único emisor, siempre por gesto. El canal de datos ya vinculado negocia
// vídeo y, solo si se autoriza, sonido de la pestaña. Nunca se usa el micrófono.
const tvTab=(()=>{
 const available=()=>typeof navigator.mediaDevices?.getDisplayMedia==='function';
 function create({receiver,peer,send,video,changed}){
  let request,closed=false,active=false,remote,remoteAudio,transceiver,sound,negotiation,answer;
  const failure=()=>tr('No se pudo duplicar la pestaña. La vista de TV sigue disponible.',
   'Could not mirror the tab. TV view is still available.');
  const wrongTab=()=>tr('Elige la pestaña actual de Sonexo.','Choose the current Sonexo tab.');
  function post(message){
   if(!closed)send(message);
  }
  function received({track}){
   if(track.kind==='video')remote=track;
   if(track.kind==='audio')remoteAudio=track;
  }
  if(receiver)peer.addEventListener('track',received);
  function clear(){
   if(request){
    const previous=request;
    request=null;
    previous.track?.stop();
    previous.audio?.stop();
    if(previous.handle){
     try{navigator.mediaDevices.setCaptureHandleConfig({})}catch{}
    }
    transceiver?.sender.replaceTrack(null).catch(()=>{});
    sound?.sender.replaceTrack(null).catch(()=>{});
   }
   if(receiver)video.srcObject=null;
   active=false;
  }
  function stop(error){
   if(closed)return;
   const notify=active;
   clear();
   if(notify)post({op:'stop'});
   changed(false,error);
  }
  function close(){
   closed=true;
   clear();
   answer?.reject();
   if(receiver)peer.removeEventListener('track',received);
  }
  async function negotiate(){
   // La conexión existente usa BUNDLE. Se reutilizan ambos canales en
   // sucesivas capturas sin volver a intercambiar descripciones.
   transceiver=peer.addTransceiver('video',{direction:'sendonly'});
   sound=peer.addTransceiver('audio',{direction:'sendonly'});
   await peer.setLocalDescription(await peer.createOffer());
   if(closed)return;
   await new Promise((resolve,reject)=>{
    answer={resolve,reject,timer:setTimeout(reject,12000)};
    post({op:'offer',sdp:peer.localDescription.sdp});
   }).finally(()=>{
    clearTimeout(answer.timer);
    answer=null;
   });
   if(transceiver.currentDirection!=='sendonly')throw Error();
  }
  async function start({audio=false}={}){
   if(receiver||closed||request||!available())return false;
   const run=request={};
   try{
    const media=navigator.mediaDevices;
    if(media.setCaptureHandleConfig&&crypto.randomUUID){
     const handle=crypto.randomUUID();
     media.setCaptureHandleConfig({handle,permittedOrigins:[location.origin]});
     run.handle=handle;
    }
    const stream=await media.getDisplayMedia({
     video:{displaySurface:'browser',frameRate:{ideal:30,max:60}},
     audio:audio===true?{suppressLocalAudioPlayback:true}:false,systemAudio:'exclude',
     preferCurrentTab:true,selfBrowserSurface:'include',surfaceSwitching:'exclude',monitorTypeSurfaces:'exclude'
    });
    const track=run.track=stream.getVideoTracks()[0];
    if(audio===true)run.audio=stream.getAudioTracks()[0];
    for(const t of stream.getTracks())if(run!==request||(t!==track&&t!==run.audio))t.stop();
    if(run!==request)return false;
    const valid=()=>track?.readyState==='live'&&track.getSettings().displaySurface==='browser'&&
     (!run.handle||track.getCaptureHandle?.()?.handle===run.handle);
    if(!valid()){stop(wrongTab());return false}
    track.addEventListener('ended',()=>{if(request===run)stop()});
    track.addEventListener('capturehandlechange',()=>{if(request===run&&!valid())stop(wrongTab())});
    await (negotiation??=negotiate());
    if(run!==request)return false;
    await transceiver.sender.replaceTrack(track);
    if(run!==request)return false;
    if(run.audio){
     try{
      if(sound.currentDirection!=='sendonly')throw Error();
      await sound.sender.replaceTrack(run.audio);
     }catch{run.audio.stop()}
     if(run!==request)return false;
    }
    const hasAudio=run.audio?.readyState==='live';
    active=true;
    post({op:'start',audio:hasAudio});
    changed(true,undefined,hasAudio);
    return true;
   }catch(e){
    if(run===request)stop(['NotAllowedError','AbortError'].includes(e?.name)?
     tr('Se canceló la captura.','Capture cancelled.'):failure());
    return false;
   }
  }
  async function receive(msg){
   if(closed||!msg)return;
   if(msg.op==='stop'||msg.op==='error'){
    if(msg.op==='error')answer?.reject();
    clear();
    changed(false,msg.op==='error'?failure():undefined);
    return;
   }
   if(receiver&&msg.op==='start'&&remote&&!active){
    active=true;
    video.muted=video.playsInline=true;
    const hasAudio=msg.audio===true&&remoteAudio?.readyState==='live';
    const source=video.srcObject=new MediaStream(hasAudio?[remote,remoteAudio]:[remote]);
    changed(true,undefined,hasAudio);
    try{await video.play()}
    catch{if(video.srcObject===source){clear();post({op:'error'});changed(false,failure())}}
    return;
   }
   if(typeof msg.sdp!=='string'||msg.sdp.length>32768)return;
   try{
    if(receiver&&msg.op==='offer'&&!remote){
     await peer.setRemoteDescription({type:'offer',sdp:msg.sdp});
     await peer.setLocalDescription(await peer.createAnswer());
     post({op:'answer',sdp:peer.localDescription.sdp});
    }else if(!receiver&&msg.op==='answer'&&answer){
     await peer.setRemoteDescription({type:'answer',sdp:msg.sdp});
     answer?.resolve();
    }
   }catch{
    answer?.reject();
    if(receiver)post({op:'error'});
   }
  }
  return {start,stop:()=>stop(),close,receive,get active(){return active}};
 }
 return {available,create};
})();
