// La grabación se crea a petición del usuario. No se captura la pantalla,
// el micrófono ni el reproductor. Solo se mezcla el fragmento de la historia.
const storyVideo=(()=>{
 const seconds=15,fps=30;
 function formats(sound){
  const audio=sound?',mp4a.40.2':'';
  const types=['video/mp4;codecs=avc1.42E028'+audio,'video/mp4;codecs=avc1'+audio,
   'video/webm;codecs=vp8'+(sound?',opus':''),'video/mp4','video/webm'];
  return types.filter(type=>!MediaRecorder.isTypeSupported||MediaRecorder.isTypeSupported(type));
 }
 function canCapture(){
  return typeof MediaRecorder==='function'&&typeof HTMLCanvasElement!=='undefined'&&
   typeof HTMLCanvasElement.prototype.captureStream==='function'&&formats(false).length>0;
 }
 const canEncode=()=>typeof window.VideoEncoder==='function'&&typeof window.VideoFrame==='function';
 const supported=()=>canEncode()||canCapture();
 // Aplicar el mismo recorte y los mismos fundidos al renderizar por
 // fotogramas y al grabar en tiempo real en navegadores antiguos.
 function playClip(context,buffer,offset,destination,now){
  const source=context.createBufferSource(),gain=context.createGain();
  source.buffer=buffer;
  const duration=Math.min(seconds,buffer.duration-offset);
  gain.gain.setValueAtTime(0,now);
  gain.gain.linearRampToValueAtTime(1,now+Math.min(.32,duration/3));
  gain.gain.setValueAtTime(1,now+duration-Math.min(.65,duration/3));
  gain.gain.linearRampToValueAtTime(0,now+duration);
  source.connect(gain);gain.connect(destination);
  source.start(now,offset,duration);
  return source;
 }
 // Comprobar solo el tramo que se exportará. Descontar la componente
 // continua y descartar el ruido de cuantización por debajo de -80 dBFS.
 function hasSignal(buffer,startSeconds){
  const start=Math.floor(startSeconds*buffer.sampleRate);
  const end=Math.min(buffer.length,start+seconds*buffer.sampleRate),n=end-start;
  for(let channel=0;channel<buffer.numberOfChannels;channel++){
   const data=buffer.getChannelData(channel);
   let sum=0,energy=0;
   for(let i=start;i<end;i++){sum+=data[i];energy+=data[i]*data[i]}
   if(energy/n-(sum/n)**2>1e-8)return true;
  }
  return false;
 }
 // El MIME que acepta MediaRecorder no garantiza que haya codificado el
 // sonido. Buscar el identificador de audio de WebM o el handler de MP4
 // en las cabeceras. Algunos MP4 guardan la caja moov al final.
 async function audioTrackEncoded(video){
  const limit=65536;
  const header=await video.slice(0,limit).text();
  if(video.type==='video/webm')return /A_(OPUS|VORBIS)/.test(header);
  const handler=/hdlr.{8}soun/s;
  return handler.test(header)||video.size>limit&&handler.test(await video.slice(-limit).text());
 }
 function record({draw,audioFile,signal,onProgress,onDecoded,startSeconds=0}){
  return new Promise((resolve,reject)=>{
   const failed=()=>Error(tr('No se pudo grabar el video. Vuelve a intentarlo o usa la imagen.',
    'Could not record the video. Try again or use the image.'));
   const badAudio=()=>Error(tr('No se pudo leer el audio. Prueba otro archivo.',
    'Could not read the audio. Try another file.'));
   const missingAudio=()=>Error(tr('El navegador no grabó el audio. Vuelve a intentarlo con Sonexo abierto.',
    'The browser did not record audio. Try again with Sonexo open.'));
   let canvas,stream,recorder,audio,source,output,frame,timer,encoding,done=false,stopping=false;
   const chunks=[];
   function finish(error,video){
    if(done)return;
    done=true;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    signal?.removeEventListener('abort',abort);
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('pagehide',interrupted);
    if(encoding)encoding.cancel().catch(()=>{});
    if(recorder){
     recorder.onstop=recorder.onerror=recorder.ondataavailable=null;
     if(recorder.state!=='inactive')try{recorder.stop()}catch{}
    }
    if(source)try{source.stop();source.disconnect()}catch{}
    for(const track of new Set([...(stream?.getTracks()||[]),...(output?.stream.getTracks()||[])]))track.stop();
    if(audio)audio.close().catch(()=>{});
    if(canvas)canvas.width=canvas.height=0;
    if(error)reject(error);
    else resolve(video);
   }
   function abort(){finish(new DOMException(tr('Grabación cancelada','Recording cancelled'),'AbortError'))}
   function interrupted(){
    finish(Error(tr('Vuelve a intentarlo y mantén Sonexo en primer plano hasta que termine.',
     'Try again and keep Sonexo in the foreground until the video is ready.')));
   }
   function visibility(){if(document.hidden)interrupted()}
   if(signal?.aborted)return abort();
   if(document.hidden)return interrupted();
   if(!supported())return finish(failed());
   signal?.addEventListener('abort',abort,{once:true});
   document.addEventListener('visibilitychange',visibility);
   window.addEventListener('pagehide',interrupted);
   // La posición procede del número de cuadro, no del reloj de la pantalla.
   // Esperar a que el codificador acepte cada cuadro evita saltos y limita
   // la memoria incluso cuando dibujar una galaxia densa tarda más de 33 ms.
   async function encodeFrames(paint,bitrate,buffer){
    // Mantener visible la galaxia mientras se descarga el módulo por primera vez.
    paint(0);
    const media=await Promise.race([loadStoryMedia(),new Promise(resolve=>{timer=setTimeout(resolve,8000)})]);
    clearTimeout(timer);
    if(!media||done)return;
    // Limitar solo los bloqueos del codificador. Un teléfono lento puede
    // tardar más que el clip sin que eso afecte a los tiempos de la película.
    function watchdog(){
     clearTimeout(timer);
     timer=setTimeout(()=>finish(failed()),20000);
    }
    watchdog();
    const {width,height}=canvas;
    const quality=new media.Quality({bitrate});
    const videoOptions={width,height,quality,frameRate:fps};
    const channels=buffer&&Math.min(2,buffer.numberOfChannels);
    const soundOptions=buffer&&{numberOfChannels:channels,sampleRate:buffer.sampleRate,quality:new media.Quality({bitrate:128000})};
    const compatible=async(video,sound)=>await media.canEncodeVideo(video,videoOptions)&&
     (!buffer||await media.canEncodeAudio(sound,soundOptions));
    const mp4=await compatible('avc','aac');
    const webm=!mp4&&!done&&await compatible('vp8','opus');
    if(done||!mp4&&!webm)return;
    const target=new media.BufferTarget();
    const format=mp4?new media.Mp4OutputFormat({fastStart:'in-memory'}):new media.WebMOutputFormat();
    const file=encoding=new media.Output({format,target});
    const total=seconds*fps;
    let frames=0,audioPackets=0;
    const video=new media.CanvasSource(canvas,{codec:mp4?'avc':'vp8',quality,latencyMode:'quality',
     onEncodedPacket:()=>{frames++}});
    file.addVideoTrack(video,{frameRate:fps});
    let sound;
    if(buffer){
     sound=new media.AudioBufferSource({codec:mp4?'aac':'opus',quality:soundOptions.quality,
      onEncodedPacket:()=>{audioPackets++}});
     file.addAudioTrack(sound);
    }
    await file.start();
    async function writeAudio(){
     if(!sound||done)return;
     const context=new window.OfflineAudioContext(channels,seconds*buffer.sampleRate,buffer.sampleRate);
     playClip(context,buffer,startSeconds,context.destination,0);
     const clip=await context.startRendering();
     if(done||encoding!==file)return;
     await sound.add(clip);
     sound.close();
    }
    async function writeVideo(){
     let lastYield=performance.now();
     for(let i=0;i<total;i++){
      if(done||encoding!==file)return;
      const t=i/fps;
      if(i)paint(t);
      await video.add(t,1/fps);
      if(done||encoding!==file)return;
      if(i%fps===0)watchdog();
      if(i%5===0)onProgress?.(i/total);
      // Dar tiempo al navegador para mostrar el progreso y atender Cancelar.
      if(performance.now()-lastYield>=32){
       await new Promise(resolve=>requestAnimationFrame(resolve));
       lastYield=performance.now();
      }
     }
     video.close();
    }
    await Promise.all([writeVideo(),writeAudio()]);
    if(done)return;
    await file.finalize();
    encoding=null;
    if(done||frames!==total||(sound&&!audioPackets)||!target.buffer?.byteLength)return;
    return new Blob([target.buffer],{type:mp4?'video/mp4':'video/webm'});
   }
   async function prepare(){
    let buffer;
    if(audioFile){
     // Activar Web Audio en el gesto original, antes de leer el archivo.
     timer=setTimeout(()=>finish(badAudio()),15000);
     try{
      const Context=window.AudioContext||window.webkitAudioContext;
      audio=new Context();
      await audio.resume();
      if(done)return;
      const data=await audioFile.arrayBuffer();
      if(done)return;
      buffer=await audio.decodeAudioData(data);
      if(done)return;
      if(!Number.isFinite(startSeconds)||startSeconds<0||startSeconds>=buffer.duration)
       return finish(Error(tr('El inicio debe estar dentro del audio.','Choose a start time within the audio file.')));
      if(!hasSignal(buffer,startSeconds))return finish(Error(tr('El fragmento está en silencio. Elige otro tramo.',
       'The clip is silent. Choose another section.')));
      onDecoded?.(buffer,startSeconds);
     }catch{return finish(badAudio())}
     clearTimeout(timer);
    }
    const mobile=window.matchMedia?.('(max-width: 680px), (pointer: coarse)').matches||
     navigator.deviceMemory<=2||navigator.hardwareConcurrency<=2;
    canvas=document.createElement('canvas');
    canvas.width=mobile?720:1080;
    canvas.height=mobile?1280:1920;
    const ctx=canvas.getContext('2d',{alpha:false});
    function paint(t){
     ctx.save();
     ctx.scale(canvas.width/1080,canvas.height/1920);
     draw(ctx,t);
     ctx.restore();
    }
    const bitrate=mobile?3700000:6000000;
    if(canEncode()&&(!buffer||window.AudioEncoder&&window.OfflineAudioContext)){
     let video;
     try{
      video=await encodeFrames(paint,bitrate,buffer);
     }catch{
      // Un navegador puede anunciar un códec que el equipo no puede abrir.
      if(encoding&&!done)encoding.cancel().catch(()=>{});
      encoding=null;
     }
     clearTimeout(timer);
     if(done)return;
     if(video){onProgress?.(1);return finish(null,video)}
    }
    if(!canCapture())return finish(failed());
    if(buffer)output=audio.createMediaStreamDestination();
    paint(0);
    stream=canvas.captureStream(fps);
    const picture=stream.getVideoTracks?.()[0];
    const track=output?.stream.getAudioTracks()[0];
    if(output){
     if(!track||!track.enabled||track.readyState!=='live')return finish(missingAudio());
     stream.addTrack(track);
     if(!stream.getAudioTracks().includes(track))return finish(missingAudio());
    }
    // isTypeSupported no garantiza que el codificador acepte esta captura.
    for(const mimeType of formats(!!buffer)){
     try{
      const candidate=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:bitrate,
       ...(buffer?{audioBitsPerSecond:128000}:{})});
      candidate.start();
      recorder=candidate;
      break;
     }catch{}
    }
    if(!recorder)return finish(failed());
    recorder.onerror=()=>finish(failed());
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    recorder.onstop=async()=>{
     if(!stopping||!chunks.length)return finish(failed());
     const type=(chunks[0].type||recorder.mimeType).split(';')[0];
     const video=new Blob(chunks,{type});
     if(track){
      try{
       if(!await audioTrackEncoded(video))return finish(missingAudio());
      }catch{return finish(missingAudio())}
     }
     finish(null,video);
    };
    const start=performance.now();
    const now=audio?.currentTime;
    if(buffer)source=playClip(audio,buffer,startSeconds,output,now);
    // Usar el tiempo real para no alargar el clip si se pierde un cuadro.
    let last=0,progress=0;
    function tick(){
     if(done||stopping)return;
     const elapsed=Math.min(seconds,(performance.now()-start)/1000);
     const current=Math.floor(elapsed*fps+1e-6);
     try{
      if(current!==last){
       paint(current/fps);last=current;
       picture?.requestFrame?.();
      }
      if(elapsed-progress>=.1&&elapsed<seconds){progress=elapsed;onProgress?.(elapsed/seconds)}
     }catch{return finish(failed())}
     if(!done)frame=requestAnimationFrame(tick);
    }
    onProgress?.(0);
    if(done)return;
    frame=requestAnimationFrame(tick);
    timer=setTimeout(()=>{
     stopping=true;
     cancelAnimationFrame(frame);
     if(track&&(!track.enabled||track.muted||track.readyState!=='live'||audio.currentTime<=now))
      return finish(missingAudio());
     timer=setTimeout(()=>finish(failed()),10000);
     try{recorder.stop();onProgress?.(1)}catch{finish(failed())}
    },seconds*1000);
   }
   prepare().catch(()=>finish(failed()));
  });
 }
 return {record,supported};
})();
