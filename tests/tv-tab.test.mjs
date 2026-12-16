import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../src/features/map/tv-tab.js',import.meta.url),'utf8');
function setup(grantSound=false){
 const mediaDevices={},video={play:async()=>{}};
 const api=vm.runInNewContext(source+';tvTab',{
  navigator:{mediaDevices},setTimeout,clearTimeout,tr:es=>es,
  crypto:{randomUUID:()=>'current-tab'},location:{origin:'https://sonexo.app'},
  MediaStream:class {constructor(tracks){this.tracks=tracks}}
 });
 const receiverPeer=new EventTarget(),senderPeer={};
 let offers=0,captures=0,handle,surface='browser',track,current,sound,currentSound,hasAudio;
 const started=[],errors=[];
 const metrics={};
 mediaDevices.setCaptureHandleConfig=config=>{handle=config.handle};
 mediaDevices.getDisplayMedia=async options=>{
  captures++;
  metrics.audio=options.audio;
  metrics.system=options.systemAudio;
  metrics.prefer=options.preferCurrentTab;
  track=Object.assign(new EventTarget(),{
   kind:'video',readyState:'live',
   getSettings:()=>({displaySurface:surface}),getCaptureHandle:()=>({handle}),
   stop(){this.readyState='ended'}
  });
  if(grantSound)sound={kind:'audio',readyState:'live',stop(){this.readyState='ended'}};
  return {getTracks:()=>sound?[track,sound]:[track],getVideoTracks:()=>[track],getAudioTracks:()=>sound?[sound]:[]};
 };
 senderPeer.addTransceiver=kind=>({currentDirection:'sendonly',sender:{replaceTrack:async t=>{
  if(kind==='video')current=t;else currentSound=t;
 }}});
 senderPeer.createOffer=async()=>{offers++;return {type:'offer',sdp:'offer'}};
 senderPeer.setLocalDescription=async d=>{senderPeer.localDescription=d};
 senderPeer.setRemoteDescription=async()=>{};
 receiverPeer.setRemoteDescription=async()=>{
  for(const kind of ['video','audio'])receiverPeer.dispatchEvent(Object.assign(new Event('track'),{track:{kind,readyState:'live'}}));
 };
 receiverPeer.createAnswer=async()=>({type:'answer',sdp:'answer'});
 receiverPeer.setLocalDescription=async d=>{receiverPeer.localDescription=d};
 const sender=api.create({peer:senderPeer,send:m=>receiver.receive(m),changed:(active,error)=>{if(error)errors.push(error)}});
 const receiver=api.create({peer:receiverPeer,receiver:true,video,send:m=>sender.receive(m),changed:(active,error,audio)=>{started.push(active);hasAudio=audio}});
 return {video,sender,receiver,started,errors,metrics,mediaDevices,
  get sound(){return sound},get currentSound(){return currentSound},get hasAudio(){return hasAudio},
  get track(){return track},get current(){return current},get offers(){return offers},
  get captures(){return captures},surface:s=>{surface=s},replaced:()=>{handle='other-tab'}};
}
test('Solo el emisor inicia la captura y reutiliza el vídeo sin renegociar tras detenerlo',async()=>{
 const t=setup();
 await t.receiver.start();
 assert.equal(t.captures,0);
 for(let i=0;i<2;i++){
  assert.equal(await t.sender.start(),true);
  assert.equal(t.current,t.track);
  assert.equal(t.video.srcObject.tracks[0].kind,'video');
  assert.equal(t.video.muted,true);
  t.track.dispatchEvent(new Event('ended'));
  assert.equal(t.track.readyState,'ended');
  assert.equal(t.current,null);
  assert.equal(t.video.srcObject,null);
 }
 assert.equal(t.offers,1);
 assert.deepEqual(t.metrics,{audio:false,system:'exclude',prefer:true});
 assert.deepEqual(t.started,[true,false,true,false]);
});
test('Las ventanas y las capturas que cambian de pestaña nunca se mantienen en TV',async()=>{
 const t=setup();
 for(const name of ['monitor','window',undefined]){
  t.surface(name);
  assert.equal(await t.sender.start(),false);
  assert.equal(t.track.readyState,'ended');
 }
 assert.equal(t.offers,0);
 t.surface('browser');
 await t.sender.start();
 t.replaced();
 t.track.dispatchEvent(new Event('capturehandlechange'));
 assert.equal(t.sender.active,false);
 assert.equal(t.receiver.active,false);
 assert.equal(t.current,null);
});
test('Desvincular durante el selector elimina la captura sin enviar pistas',async()=>{
 const t=setup();
 const pending=t.sender.start();
 t.sender.close();
 assert.equal(await pending,false);
 assert.equal(t.track.readyState,'ended');
 assert.equal(t.offers,0);
});
test('Cancelar el permiso deja disponible la vista de TV sin captura',async()=>{
 const t=setup();
 t.mediaDevices.getDisplayMedia=async()=>{throw new DOMException('Cancel','NotAllowedError')};
 assert.equal(await t.sender.start(),false);
 assert.equal(t.offers,0);
 assert.match(t.errors[0],/canceló/);
});

test('El audio de la pestaña exige autorización y la TV empieza silenciada',async()=>{
 const t=setup(true);
 await t.sender.start();
 assert.equal(t.sound.readyState,'ended');
 assert.equal(t.hasAudio,false);
 t.sender.stop();
 assert.equal(await t.sender.start({audio:true}),true);
 assert.equal(t.metrics.audio.suppressLocalAudioPlayback,true);
 assert.equal(t.metrics.system,'exclude');
 assert.equal(t.currentSound,t.sound);
 assert.equal(t.hasAudio,true);
 assert.equal(t.video.srcObject.tracks[1].kind,'audio');
 assert.equal(t.video.muted,true);
 t.sender.close();
 assert.equal(t.sound.readyState,'ended');
 assert.equal(t.currentSound,null);
 assert.equal(t.offers,1);
});
test('La TV recibe la imagen cuando el navegador omite el audio solicitado',async()=>{
 const t=setup();
 assert.equal(await t.sender.start({audio:true}),true);
 assert.equal(t.hasAudio,false);
 assert.equal(t.video.srcObject.tracks.length,1);
});
