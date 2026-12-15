import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/features/share/story-audio.js',import.meta.url),'utf8');
const setup=Function('indexedDB','profileSession',source+'\nreturn storyAudio');
const song={artist:'Sonexo',title:'Helios'};
const buffer=(...channels)=>({
 sampleRate:8000,length:channels[0].length,numberOfChannels:channels.length,getChannelData:i=>channels[i]
});
const clip=()=>setup().cut(buffer(Float32Array.of(1,0,-1)));

test('El recorte WAV conserva los canales, el punto de inicio y los 15 s sin aplicar otro fundido',async()=>{
 const {cut}=setup();
 const left=new Float32Array(18*8000),right=left.slice(),start=1.25*8000;
 left.set([.5,-2],start);right.set([-.5,2],start);
 left[start+15*8000-1]=1;
 const wav=cut(buffer(left,right),1.25);
 assert.equal(wav.type,'audio/wav');
 assert.equal(wav.size,44+15*8000*4);
 const data=new DataView(await wav.arrayBuffer());
 const tag=(i,n)=>new TextDecoder().decode(new Uint8Array(data.buffer,i,n));
 assert.equal(tag(0,4),'RIFF');
 assert.equal(tag(8,8),'WAVEfmt ');
 assert.equal(tag(36,4),'data');
 assert.equal(data.getUint32(4,true),wav.size-8);
 assert.equal(data.getUint32(40,true),wav.size-44);
 assert.deepEqual([20,22,32,34].map(i=>data.getUint16(i,true)),[1,2,4,16]);
 assert.deepEqual([24,28].map(i=>data.getUint32(i,true)),[8000,32000]);
 assert.deepEqual([44,46,48,50,wav.size-4].map(i=>data.getInt16(i,true)),[16384,-16384,-32768,32767,32767]);
 assert.equal(left[start+1],-2);
});

test('Una pista mono corta conserva solo las muestras disponibles y descarta inicios inválidos',async()=>{
 const {cut}=setup(),mono=buffer(new Float32Array(8000));
 const wav=cut(mono,.75);
 assert.equal(wav.size,44+2000*2);
 assert.equal(new DataView(await wav.arrayBuffer()).getUint16(22,true),1);
 for(const start of [-1,NaN,1,Infinity])assert.equal(cut(mono,start),null);
 assert.equal(cut(null),null);
});

test('Se distinguen grabaciones por título, artista, versión y álbum, conservando signos y acentos',()=>{
 const {key}=setup();
 assert.equal(key(song),key({artist:'  sONEXO ',title:'HELIOS'}));
 assert.equal(key({title:'Sol'}),'');
 assert.equal(key(null),'');
 for(const change of [{artist:'Otro'},{title:'Helios (Live)'},{album:'Solar'},{title:'Hélios'}]){
  assert.notEqual(key(song),key({...song,...change}));
 }
});

// Reproducir el orden de apertura y commit de IndexedDB. Una escritura
// puede ser aceptada por el almacén y abortarse al cerrar la transacción.
function storage(){
 const rows=new Map();
 return {rows,fail:false,open(){
  const request={result:{
   close(){},
   transaction(){
    let commit;
    const tx={objectStore:()=>({
     get:id=>({result:rows.get(id)}),
     put:(value,id)=>{commit=()=>rows.set(id,value)},
     delete:id=>{commit=()=>rows.delete(id)}
    })};
    queueMicrotask(()=>{
     if(this.fail)tx.onabort();
     else{commit?.();tx.oncomplete()}
    });
    return tx;
   }
  }};
  request.result.fail=this.fail;
  queueMicrotask(()=>request.onsuccess());
  return request;
 }};
}
test('El fragmento se conserva al reabrir, se aísla por perfil y puede borrarse',async()=>{
 const db=storage(),profile={prefix(){return 'sonexo.user.'+this.name+'.'}};
 const api=setup(db,profile),guest=api.key(song),wav=clip();
 assert.equal(await api.get(guest),null);
 assert.equal(await api.set(guest,wav),true);
 assert.equal(await setup(db,profile).get(guest),wav);
 profile.name='sol';
 const user=api.key(song);
 assert.notEqual(guest,user);
 assert.equal(await api.get(guest),null);
 assert.equal(await api.get(user),null);
 assert.equal(await api.remove(guest),false);
 assert.equal(await api.set(user,wav),true);
 profile.name='sol.dos';
 assert.equal(await api.get(user),null);
 assert.equal(await api.get(api.key(song)),null);
 profile.name='sol';
 assert.equal(await api.remove(user),true);
 assert.equal(await api.get(user),null);
 profile.name='';
 assert.equal(await api.get(guest),wav);
 assert.equal(db.rows.size,1);
});

test('El modo privado, un bloqueo y la falta de cuota no interrumpen la grabación',async()=>{
 const abort=storage();abort.fail=true;
 const blocked={open(){const r={};queueMicrotask(()=>r.onblocked());return r}};
 for(const db of [undefined,{open(){throw Error('SecurityError')}},blocked,abort]){
  const api=setup(db),id=api.key(song);
  assert.equal(await api.set(id,clip()),false);
  assert.equal(await api.get(id),null);
  assert.equal(await api.remove(id),false);
 }
 const api=setup(storage());
 assert.equal(await api.set('',clip()),false);
 assert.equal(await api.set(api.key(song),new Blob(['test'])),false);
});

test('El catálogo de video recibe solo la edición solicitada y rechaza respuestas no musicales',async()=>{
 const calls=[];
 const url='/api/story-audio?artist=Sonexo&title=Helios&album=Luz+%26+Sol';
 const track={...song,album:'Luz & Sol'};
 const audio=new Blob(['fragment'],{type:'audio/mpeg'});
 const responses=[new Response(audio,{headers:{'X-Sonexo-Credit':'incompetech'}}),
  new Response(null,{status:204}),new Response('404',{status:404}),new Response('html'),
  new Response(audio,{headers:{'X-Sonexo-Credit':'unknown'}}),new Response(new Blob([],{type:'audio/mpeg'}))];
 const api=Function('fetch',source+'\nreturn storyAudio')((...args)=>{calls.push(args);return responses.shift()});
 const signal=new AbortController().signal;
 assert.equal(await api.preview({artist:'Sonexo'},signal),null);
 assert.equal(calls.length,0);
 const first=await api.preview(track,signal);
 assert.equal(first.credit,'incompetech');
 assert.equal(await first.blob.text(),'fragment');
 assert.equal(await api.preview(track,signal),null);
 for(let i=0;i<4;i++)await assert.rejects(api.preview(track,signal));
 for(const [path,options] of calls){
  assert.equal(path,url);
  assert.equal(options.credentials,'omit');
  assert.equal(options.signal,signal);
  assert.equal(options.redirect,'error');
 }
});
