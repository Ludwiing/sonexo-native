import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate as flush} from 'node:timers/promises';
import {localizedModule} from './localized-module.mjs';

const script=readFileSync(new URL('../src/features/share/story-video.js',import.meta.url),'utf8');
function setup({mobile=false,language='es',broken=false,enabled=true,failMP4=false,empty=false,loadStoryMedia,
 channels=[Float32Array.from({length:25000},(_,i)=>i%2?-.25:.25)],missing=false,omit=false,stall=false}={}){
 const window=new EventTarget(),document=new EventTarget();
 const frames=[],progress=[],scheduled=new Map(),timers=new Map(),formats=[],tracks=[],gains=[],starts=[],audioLinks=[];
 const resources={};
 let time=0,id=0;
 function getStream(type){
  const track={type,enabled:true,readyState:'live',stop(){this.stopped=true}};
  tracks.push(track);
  const items=[track];
  if(type==='video')track.requestFrame=()=>resources.captured=(resources.captured||0)+1;
  return {addTrack:t=>items.push(t),getTracks:()=>items,getVideoTracks:()=>items.filter(t=>t.type==='video'),
   getAudioTracks:()=>missing?[]:items.filter(t=>t.type==='audio')};
 }
 class Canvas{
  getContext(){return {save(){},scale(x,y){resources.scale=[x,y]},restore(){}}}
  captureStream(fps){
   resources.video=[this.width,this.height,fps];
   return getStream('video');
  }
 }
 class Recorder{
  static isTypeSupported(){return enabled}
  constructor(stream,{mimeType}){
   this.mimeType=mimeType;
   this.state='inactive';
   this.stream=stream;
   formats.push(mimeType);
   resources.recorder=this;
  }
  start(){
   if(failMP4&&this.mimeType.startsWith('video/mp4'))throw Error('Unavailable encoder');
   this.state='recording';
  }
  stop(){
   this.state='inactive';
   queueMicrotask(()=>{
    let data='clip';
    if(this.stream.getAudioTracks().length&&!omit)
     data=this.mimeType.startsWith('video/mp4')?'hdlr\0\0\0\0\0\0\0\0soun':'A_OPUS';
    this.ondataavailable?.({data:new Blob(empty?[]:[data],{type:this.mimeType})});
    this.onstop?.();
   });
  }
 }
 window.matchMedia=()=>({matches:mobile});
 window.AudioContext=class {
  get currentTime(){return stall?2:2+time/1000}
  async resume(){resources.resumed=true}
  async decodeAudioData(){
   if(broken)throw Error();
   return {duration:25,sampleRate:1000,length:25000,numberOfChannels:channels.length,getChannelData:i=>channels[i]};
  }
  createBufferSource(){return {
   connect:node=>audioLinks.push(node),
   start:(...values)=>starts.push(values),
   stop(){resources.sourceStopped=true},disconnect(){}
  }}
  createGain(){return resources.gain={
   gain:{setValueAtTime:(...a)=>gains.push(a),linearRampToValueAtTime:(...a)=>gains.push(a)},
   connect:node=>audioLinks.push(node)
  }}
  createMediaStreamDestination(){return resources.output={stream:getStream('audio')}}
  async close(){resources.closed=true}
 };
 if(loadStoryMedia){
  window.VideoEncoder=window.VideoFrame=window.AudioEncoder=class {};
  window.OfflineAudioContext=class extends window.AudioContext{
   constructor(...args){super();resources.offline=args}
   async startRendering(){return 'PCM'}
  };
 }
 document.createElement=()=>resources.canvas=new Canvas();
 const env={
  window,document,navigator:{},MediaRecorder:Recorder,HTMLCanvasElement:Canvas,loadStoryMedia,
  performance:{now:()=>time},
  requestAnimationFrame:fn=>{scheduled.set(++id,fn);return id},
  cancelAnimationFrame:i=>scheduled.delete(i),
  setTimeout:(fn,ms)=>{timers.set(++id,{fn,at:time+ms});return id},
  clearTimeout:i=>timers.delete(i)
 };
 function advance(ms){
  time+=ms;
  for(const [k,fn] of [...scheduled]){scheduled.delete(k);fn(time)}
  for(const [k,{fn,at}] of [...timers])if(at<=time){timers.delete(k);fn()}
 }
 const api=localizedModule({language},...Object.keys(env),script+'\nreturn storyVideo')(...Object.values(env));
 const start=opts=>api.record({draw:(_,t)=>frames.push(t),onProgress:value=>progress.push(value),...opts});
 function clean(){
  assert.equal(timers.size+scheduled.size,0);
  assert.ok(tracks.every(t=>t.stopped));
  if(resources.canvas)assert.equal(resources.canvas.width+resources.canvas.height,0);
  if(resources.recorder)assert.equal(resources.recorder.state,'inactive');
  if(resources.resumed)assert.equal(resources.closed,true);
 }
 return {start,api,advance,frames,progress,formats,resources,tracks,gains,starts,audioLinks,clean,document};
}
const audioFile=new Blob(['audio local']);

test('La historia dura 15 s en tiempo real incluso si el navegador omite fotogramas',async()=>{
 const {api,start,advance,frames,progress,resources,clean}=setup();
 assert.ok(api.supported());
 const result=start();
 advance(30);advance(470);advance(9800);advance(4700);
 const video=await result;
 assert.equal(video.type,'video/mp4');assert.equal(video.size,4);
 assert.deepEqual(resources.video,[1080,1920,30]);
 assert.deepEqual(resources.scale,[1,1]);
 assert.equal(resources.recorder.stream.getTracks().length,1);
 assert.deepEqual(frames,[0,.5,10.3,15]);
 assert.equal(resources.captured,3);
 assert.equal(progress[0],0);assert.equal(progress.at(-1),1);
 clean();
});

test('El MP4 móvil incorpora solo el audio elegido, recortado y con fundidos',async()=>{
 const {start,advance,resources,formats,audioLinks,starts,gains,clean}=setup({mobile:true});
 const result=start({audioFile,startSeconds:4});
 assert.ok(resources.resumed);
 await flush();
 assert.deepEqual(resources.video,[720,1280,30]);
 assert.deepEqual(resources.scale,[2/3,2/3]);
 assert.match(formats[0],/avc1.*mp4a/);
 assert.deepEqual(starts,[[2,4,15]]);
 assert.deepEqual(gains,[[0,2],[1,2.32],[1,16.35],[0,17]]);
 assert.deepEqual(audioLinks,[resources.gain,resources.output]);
 assert.deepEqual(resources.recorder.stream.getTracks().map(t=>t.type),['video','audio']);
 advance(15000);
 assert.equal((await result).type,'video/mp4');
 assert.ok(resources.sourceStopped);clean();
});

test('Si el codificador MP4 falla, WebM conserva el audio disponible y la duración del video',async()=>{
 const {start,advance,starts,formats,clean}=setup({failMP4:true});
 const result=start({audioFile,startSeconds:21});
 await flush();advance(15000);
 assert.equal((await result).type,'video/webm');
 assert.match(formats.at(-1),/vp8,opus/);
 assert.deepEqual(starts,[[2,21,4]]);
 clean();
});

test('El control de silencio se aplica solo al tramo elegido y acepta sonido en el segundo canal',async()=>{
 const left=new Float32Array(25000).fill(.01);
 const right=Float32Array.from(left,(_,i)=>i>=19000?Math.sin(i):0);
 const quiet=setup({channels:[left,right]});
 await assert.rejects(quiet.start({audioFile,startSeconds:4}),/silencio/);
 assert.equal(quiet.frames.length,0);
 quiet.clean();
 const audible=setup({channels:[left,right]});
 const result=audible.start({audioFile,startSeconds:5});
 await flush();audible.advance(15000);
 assert.equal((await result).type,'video/mp4');
 audible.clean();
});

test('Una pista ausente, detenida o ignorada por el codificador no entrega un video mudo',async()=>{
 const absent=setup({missing:true});
 await assert.rejects(absent.start({audioFile}),/no grabó el audio/);
 assert.equal(absent.resources.recorder,undefined);
 absent.clean();
 for(const config of [{stall:true},{omit:true},{omit:true,failMP4:true},{mute:true}]){
  const {start,advance,tracks,clean}=setup({...config,language:'en'});
  const result=start({audioFile});
  await flush();
  if(config.mute)tracks.find(t=>t.type==='audio').muted=true;
  advance(15000);
  await assert.rejects(result,/did not record audio/);
  clean();
 }
});

test('Cancelar durante la lectura o la animación libera todos los recursos',async()=>{
 for(const duringRead of [true,false]){
  const {start,advance,frames,clean}=setup();
  const controller=new AbortController();
  const result=start({audioFile,signal:controller.signal});
  if(!duringRead){await flush();advance(2000)}
  controller.abort();
  await assert.rejects(result,{name:'AbortError'});
  await flush();advance(16000);
  assert.equal(frames.length,duringRead?0:2);
  clean();
 }
});

test('Ni la pestaña oculta ni la codificación vacía generan clips incompletos',async()=>{
 const page=setup({language:'en'});
 const result=page.start();
 page.document.hidden=true;page.document.dispatchEvent(new Event('visibilitychange'));
 await assert.rejects(result,/foreground/);page.clean();
 const empty=setup({empty:true});
 const clip=empty.start();empty.advance(15000);
 await assert.rejects(clip,/No se pudo grabar/);empty.clean();
});

test('Un archivo inválido o un navegador incompatible ofrecen un error localizado',async()=>{
 const broken=setup({broken:true});
 await assert.rejects(broken.start({audioFile}),/leer el audio/);broken.clean();
 const pastEnd=setup();
 await assert.rejects(pastEnd.start({audioFile,startSeconds:25}),/inicio/);pastEnd.clean();
 const unsupported=setup({enabled:false,language:'en'});
 assert.equal(unsupported.api.supported(),false);
 await assert.rejects(unsupported.start(),/Could not record/);unsupported.clean();
});

// Un codificador puede aceptar los cuadros con retraso. Registrar los tiempos
// que recibe el archivo, independientemente del reloj simulado del navegador.
function encoder({avc=true,wait,drop=false}={}){
 const log={timestamps:[],cancelled:0};
 const media={
  Quality:class {constructor({bitrate}){this.bitrate=bitrate}},
  canEncodeVideo:async codec=>codec==='avc'?avc:codec==='vp8',
  canEncodeAudio:async codec=>codec==='opus',
  Mp4OutputFormat:class {},WebMOutputFormat:class {},BufferTarget:class {},
  Output:class {
   constructor({target}){this.target=target}
   addVideoTrack(source,opts){log.frameRate=opts.frameRate}
   addAudioTrack(){log.audio=true}
   async start(){log.started=true}
   async finalize(){this.target.buffer=Uint8Array.of(1,2,3);log.finalized=true}
   async cancel(){log.cancelled++}
  },
  CanvasSource:class {
   constructor(canvas,options){
    log.video=[canvas.width,canvas.height,options.codec,options.quality.bitrate,options.latencyMode];
    this.packet=options.onEncodedPacket;
   }
   async add(t,d){
    log.timestamps.push([t,d]);
    if(wait)await wait(t);
    if(!drop||t!==1)this.packet();
   }
   close(){log.closed=true}
  },
  AudioBufferSource:class {
   constructor(options){this.packet=options.onEncodedPacket;log.codec=options.codec}
   async add(pcm){log.pcm=pcm;this.packet()}
   close(){log.soundClosed=true}
  }
 };
 return {log,loadStoryMedia:async()=>media};
}

test('WebCodecs genera 450 cuadros uniformes aunque el teléfono tarde en aceptar un cuadro',async()=>{
 let resume;
 const blocked=new Promise(resolve=>{resume=resolve});
 const {log,loadStoryMedia}=encoder({wait:t=>t===2?blocked:null});
 const {start,advance,frames,resources,progress,clean}=setup({mobile:true,enabled:false,loadStoryMedia});
 const result=start();
 await flush();
 assert.equal(log.timestamps.length,61);
 advance(700);resume();await flush();
 advance(17);
 const video=await result;
 assert.equal(video.type,'video/mp4');
 assert.equal(log.frameRate,30);
 assert.deepEqual(log.video,[720,1280,'avc',3700000,'quality']);
 assert.deepEqual(frames,Array.from({length:450},(_,i)=>i/30));
 assert.deepEqual(log.timestamps,frames.map(t=>[t,1/30]));
 assert.equal(log.audio,undefined);
 assert.equal(resources.resumed,undefined);
 assert.equal(resources.recorder,undefined);
 assert.equal(log.cancelled,0);
 assert(log.closed&&log.finalized);
 assert.equal(progress[0],0);
 assert.equal(progress.at(-1),1);
 clean();
});

test('Un recorte activado conserva los fundidos y pasa a WebM cuando no hay AAC',async()=>{
 const {log,loadStoryMedia}=encoder();
 const {start,starts,gains,resources,clean}=setup({loadStoryMedia,enabled:false});
 const blob=await start({audioFile,startSeconds:3});
 assert.equal(blob.type,'video/webm');
 assert.deepEqual(log.video,[1080,1920,'vp8',6000000,'quality']);
 assert.deepEqual(resources.offline,[1,15000,1000]);
 assert.deepEqual(starts,[[0,3,15]]);
 assert.deepEqual(gains,[[0,0],[1,.32],[1,14.35],[0,15]]);
 assert(log.audio&&log.soundClosed&&log.finalized);
 assert.equal(log.codec,'opus');
 assert.equal(log.pcm,'PCM');
 assert.equal(log.timestamps.length,450);
 clean();
});

test('Cancelar, ocultar o bloquear la exportación libera el codificador sin iniciar otra captura',async()=>{
 for(const cause of ['abort','hidden','stall']){
  let resume;
  const blocked=new Promise(resolve=>{resume=resolve});
  const {log,loadStoryMedia}=encoder({wait:()=>blocked});
  const {start,document,advance,resources,clean}=setup({loadStoryMedia});
  const controller=new AbortController();
  const result=start({signal:controller.signal});
  await flush();
  assert(log.started);
  if(cause==='abort')controller.abort();
  if(cause==='hidden'){document.hidden=true;document.dispatchEvent(new Event('visibilitychange'))}
  if(cause==='stall')advance(20001);
  await assert.rejects(result,cause==='abort'?{name:'AbortError'}:cause==='hidden'?/primer plano/:/No se pudo grabar/);
  resume();await flush();
  assert.equal(log.cancelled,1);
  assert.equal(log.timestamps.length,1);
  assert(!log.finalized&&!resources.recorder);
  clean();
 }
});

test('Si no se carga el módulo o falta un cuadro, se usa la captura compatible',async()=>{
 for(const loadStoryMedia of [async()=>{throw Error('offline')},encoder({drop:true}).loadStoryMedia]){
  const {start,advance,resources,clean}=setup({loadStoryMedia});
  const result=start();
  await flush();
  assert.deepEqual(resources.video,[1080,1920,30]);
  advance(15000);
  assert.equal((await result).type,'video/mp4');
  clean();
 }
});
