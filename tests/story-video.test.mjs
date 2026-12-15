import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate as flush} from 'node:timers/promises';
import {localizedModule} from './localized-module.mjs';

const script=readFileSync(new URL('../src/features/share/story-video.js',import.meta.url),'utf8');
function setup({mobile=false,language='es',broken=false,enabled=true,failMP4=false,empty=false,
 channels=[Float32Array.from({length:25000},(_,i)=>i%2?-.25:.25)],missing=false,omit=false,stall=false}={}){
 const window=new EventTarget(),document=new EventTarget();
 const frames=[],progress=[],scheduled=new Map(),timers=new Map(),formats=[],tracks=[],gains=[],starts=[],audioLinks=[];
 const resources={};
 let time=0,id=0;
 function getStream(type){
  const track={type,enabled:true,readyState:'live',stop(){this.stopped=true}};
  tracks.push(track);
  const items=[track];
  return {addTrack:t=>items.push(t),getTracks:()=>items,getAudioTracks:()=>missing?[]:items.filter(t=>t.type==='audio')};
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
 document.createElement=()=>resources.canvas=new Canvas();
 const env={
  window,document,navigator:{},MediaRecorder:Recorder,HTMLCanvasElement:Canvas,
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
 assert.deepEqual(resources.video,[1080,1920,24]);
 assert.deepEqual(resources.scale,[1,1]);
 assert.equal(resources.recorder.stream.getTracks().length,1);
 assert.deepEqual(frames,[0,.5,10.3,15]);
 assert.equal(progress[0],0);assert.equal(progress.at(-1),1);
 clean();
});

test('El MP4 móvil incorpora solo el audio elegido, recortado y con fundidos',async()=>{
 const {start,advance,resources,formats,audioLinks,starts,gains,clean}=setup({mobile:true});
 const result=start({audioFile,startSeconds:4});
 assert.ok(resources.resumed);
 await flush();
 assert.deepEqual(resources.video,[720,1280,24]);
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
