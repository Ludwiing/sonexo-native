import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto as crypto} from 'node:crypto';

const script=readFileSync(new URL('../src/features/map/tv-link.js',import.meta.url),'utf8');
const pin='0012345678';
const candidate='a=candidate:1 1 UDP 123 host.local 8888 typ host\r\n';

function setup({host=true,stall=false,corrupt=false,expire=false,conflict=false}={}){
 const events=[],rows=new Map(),peers=[];
 let resolveOffer;
 const posted=new Promise(resolve=>{resolveOffer=resolve});
 async function fetch(path,options){
  assert.equal(path,'/api/galaxy?tv=1');
  assert.equal(options.credentials,'omit');
  assert.equal(options.method,'POST');
  const {action,key,data}=JSON.parse(options.body);
  assert.match(key,/^[a-f0-9]{64}$/);
  events.push({action,key,data});
  if(action==='put'){
   if(conflict||rows.has(key))return {status:409};
   assert.match(data,/^[A-Za-z0-9_-]{40,20000}$/);
   rows.set(key,data);
   resolveOffer();
  }
  if(action==='frame')rows.set(key,data);
  if(action==='remove'||action==='clear')rows.delete(key);
  const value=rows.get(key);
  return {ok:true,json:async()=>({data:corrupt&&value?(value[0]==='a'?'b':'a')+value.slice(1):value||null})};
 }
 class Channel extends EventTarget {
  readyState='connecting';
  close(){this.readyState='closed'}
  open(){this.readyState='open';this.dispatchEvent(new Event('open'))}
 }
 class Peer extends EventTarget {
  constructor(config){
   super();
   assert.equal(config.iceServers.length,0);
   peers.push(this);
  }
  createDataChannel(){return this.channel=new Channel()}
  createOffer(){return {type:'offer',sdp:'offer-private'}}
  createAnswer(){return {type:'answer',sdp:'answer-private'}}
  setLocalDescription(description){
   this.iceGatheringState='gathering';
   setImmediate(()=>{
    this.localDescription={...description,sdp:description.sdp+'\r\n'+(host===true||host===description.type?candidate:'')};
    if(stall)return;
    this.iceGatheringState='complete';
    this.dispatchEvent(new Event('icegatheringstatechange'));
   });
  }
  setRemoteDescription({type,sdp}){
   this.remoteDescription={type,sdp};
   assert.equal(sdp,type+'-private\r\n'+(host===true||host===type?candidate:''));
   if(type==='answer'&&host){
    const phone=peers[1];
    phone.channel=new Channel();
    phone.dispatchEvent(Object.assign(new Event('datachannel'),{channel:phone.channel}));
    this.channel.open();
    phone.channel.open();
   }
  }
  close(){this.closed=true}
 }
 const clock=(fn,ms)=>setTimeout(fn,expire&&ms===120000?1:ms===2500?10:ms===1200?1:ms===4500?50:ms===900?5:ms===1750?10:ms);
 const link=vm.runInNewContext(script+';tvLink',{RTCPeerConnection:Peer,crypto,btoa,atob,DOMException,Event,EventTarget,
  TextEncoder,TextDecoder,AbortController,setTimeout:clock,clearTimeout,fetch});
 return {link,rows,posted,events,peers};
}

test('La TV intercambia SDP cifrado con el móvil, conserva el cero inicial y elimina ambos mensajes',async()=>{
 const {link,rows,posted,events,peers}=setup();
 assert.equal(link.available(),true);
 assert.match(link.code(),/^\d{10}$/);
 const signal=new AbortController();
 const tv=link.connect({receiver:true,code:pin,signal:signal.signal});
 await posted;
 const [screen,phone]=await Promise.all([tv,link.connect({receiver:false,code:pin})]);
 assert.equal(screen.channel.readyState,'open');
 assert.equal(phone.channel.readyState,'open');
 const puts=events.filter(e=>e.action==='put');
 assert.equal(puts.length,2);
 assert.notEqual(puts[0].key,puts[1].key);
 assert.equal(rows.size,0);
 signal.abort();
 assert.equal(screen.channel.readyState,'closed');
 phone.close();
 assert.ok(peers.every(p=>p.closed));
});
test('Sin código válido o con un código en uso no se inicia la conexión',async()=>{
 const {link,events}=setup();
 await assert.rejects(link.connect({code:'0000'}),{name:'NotFoundError'});
 assert.equal(events.length,0);
 await assert.rejects(link.connect({code:pin}),{name:'NotFoundError'});
 assert.equal(events.length,2);
 const run=setup({conflict:true});
 await assert.rejects(run.link.connect({code:pin,receiver:true}),{name:'InvalidStateError'});
 assert.equal(run.rows.size,0);
 assert.ok(run.peers[0].closed);
});
test('La manipulación del cifrado se detecta y cancelar la TV elimina la oferta',async()=>{
 const {link,posted,rows,peers}=setup({corrupt:true});
 const controller=new AbortController();
 const tv=link.connect({code:pin,receiver:true,signal:controller.signal});
 await posted;
 await assert.rejects(link.connect({code:pin}),{name:'OperationError'});
 controller.abort();
 await assert.rejects(tv,{name:'AbortError'});
 assert.equal(rows.size,0);
 assert.ok(peers.every(p=>p.closed));
});
test('La espera caduca incluso mientras se derivan las claves',async()=>{
 const {link,peers,events}=setup({expire:true});
 await assert.rejects(link.connect({code:pin,receiver:true}),{name:'TimeoutError'});
 assert.ok(peers[0].closed);
 assert.equal(events.length,0);
});
test('Un extremo sin candidatos puede aprovechar los del otro cuando se detiene ICE',async()=>{
 const {link,posted}=setup({host:'answer',stall:true});
 const tv=link.connect({code:pin,receiver:true});
 await posted;
 const pair=await Promise.all([tv,link.connect({code:pin})]);
 for(const side of pair){
  assert.equal(side.channel.readyState,'open');
  side.close();
 }
});
test('Sin rutas locales la TV recibe un mapa cifrado sin autorizar la pestaña',async()=>{
 const {link,posted,rows,events}=setup({host:false});
 const tv=link.connect({code:pin,receiver:true});
 await posted;
 const [screen,phone]=await Promise.all([tv,link.connect({code:pin})]);
 try{
  assert.ok(screen.relay&&phone.relay);
  const received=new Promise(resolve=>{screen.channel.onmessage=e=>resolve(e.data)});
  phone.channel.send('mapa de prueba');
  assert.equal(await received,'mapa de prueba');
  assert.ok(events.every(e=>!e.data?.includes('mapa de prueba')));
 }finally{
  screen.close();
  phone.close();
 }
 assert.equal(rows.size,0);
});
