import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';

const source=['previews','next-in-loop','affinity-loop','loop-motion','player'].map(name=>
 readFileSync(new URL('../src/features/player/'+name+'.js',import.meta.url),'utf8')
).join('\n');

function setup({connected=true,fail=false,mobile=false,appleToken='',hostname='localhost',apple=async()=>[],pendingService=null,appleSessionProblem=()=>''}={}){
 const album={id:'disc',title:'Tres',artist:'Grupo',complete:true,tracks:['Uno','Dos','Tres'],url:'https://music.apple.com/album/1'};
 if(mobile)Object.assign(album,{
  id:'1122782080',title:'Parachutes',artist:'Coldplay',tracks:['Parachutes','Yellow','Sparks'],
  url:'https://music.apple.com/us/album/parachutes/1122782080'
 });
 const clean=s=>s.toLowerCase(),idFor=(a,t)=>a.id+':'+clean(t);
 const item=(a,t='')=>({id:idFor(a,t),title:t||a.title,artist:a.artist,a,t});
 const tracks=album.tracks.map(t=>item(album,t));
 const elements=new Map();
 function $(id){
  if(!elements.has(id))elements.set(id,{
   id,hidden:true,attrs:{},dataset:{},value:0,
   setAttribute(k,v){this.attrs[k]=String(v)},
   getAttribute(k){return this.attrs[k]}
  });
  return elements.get(id);
 }
 const handlers={};
 const document={
  addEventListener(name,fn){handlers[name]=fn},
  querySelectorAll(selector){
   if(selector==='.loopButton')return [$('playerLoop')];
   if(selector==='[data-sample]')return [$('album')];
   return [];
  }
 };
 $('album').sampleItem=item(album);
 $('album').dataset.sample=$('album').sampleItem.id;
 class Audio{
  paused=true;duration=30;currentTime=0;
  async play(){this.paused=false;this.onplay?.();this.onplaying?.()}
  pause(){this.paused=true;this.onpause?.()}
  removeAttribute(name){delete this[name]}
  load(){this.currentTime=0}
 }
 const calls=[],moves=[],messages=[],seek=[];
 const provider={
  async play(v,cb){
   calls.push({v,cb});
   if(fail)throw Error('Servicio no disponible.');
   cb.playing();return true;
  },
  stop(){},
  pause(){calls.at(-1).cb.pause()},
  resumeAudio(){calls.at(-1).cb.playing()},
  seek(f){seek.push(f)}
 };
 const graph={records:[]};
 const env={
  $,document,Audio,navigator:{onLine:true,maxTouchPoints:mobile?5:0,language:'es-DO'},
  services:{appleToken},location:{hostname},apple,clean,idFor,app:{classList:{toggle(){}}},
  cur:tracks[0],graph,moves,albums:[album],item,keyOf:v=>v.id,related:()=>[],
  overlay:{hidden:true},notify:msg=>messages.push(msg),cancelClick(){},ic:k=>k,
  validUrl:url=>url?.startsWith('https://'),names:{apple:'Apple Music'},serviceName:'apple',
  currentService:()=>connected?provider:null,pendingService,appleSessionProblem
 };
 const api=Function(...Object.keys(env),source+`
 function go(v,_,start,disc,origin){moves.push([v.id,origin?.id]);cur=v}
 function accountPanel(){notify(fullProblem)}
 return {playQueue,playSample,samples,audio,isRunning,current:()=>currentSample,choosePreview:()=>playAt(position,1,true)};
 `)(...Object.values(env));
 if(!mobile)for(const v of tracks)api.samples.set(v.id,{url:'https://audio.example/'+v.t,link:album.url});
 const tapButton=b=>handlers.click({target:{closest:()=>b},stopPropagation(){}});
 const startAlbum=()=>tapButton($('album')),tap=v=>tapButton({sampleItem:v});
 return {...api,$,tracks,graph,calls,messages,moves,seek,startAlbum,tap,provider,document,navigator:env.navigator};
}

test('El botón del álbum controla la sesión, el progreso y el avance de la cola',async()=>{
 const {startAlbum,$,calls,tracks,current,isRunning,seek}=setup();
 startAlbum();await flush();
 assert.equal(current().id,tracks[0].id);
 assert.equal(calls[0].v.id,tracks[0].id);
 assert.equal($('album').getAttribute('aria-pressed'),'true');
 assert.match($('by').textContent,/1\/3.*Apple Music/);
 assert.equal($('prevAudio').disabled,true);
 $('toggleAudio').onclick();assert(!isRunning());
 $('toggleAudio').onclick();assert(isRunning());
 calls[0].cb.progress(.45);assert.equal($('seek').value,45);
 $('seek').value=60;$('seek').oninput();assert.deepEqual(seek,[.6]);
 $('nextAudio').onclick();await flush();
 assert.equal(current().id,tracks[1].id);
 assert.equal($('prevAudio').disabled,false);
 calls[0].cb.ended();calls[0].cb.pause();calls[0].cb.progress(.92);calls[0].cb.error('obsoleto');
 assert.equal($('seek').value,0);assert(isRunning());
 assert.equal(calls.length,2);
 calls[1].cb.ended();await flush();
 assert.equal(current().id,tracks[2].id);
 assert.equal($('nextAudio').disabled,true);
 calls[2].cb.ended();
 assert.equal(current(),null);assert(!isRunning());
 assert.equal($('player').hidden,true);
 assert.equal($('album').getAttribute('aria-pressed'),'false');
});

test('Affinity Loop continúa por la rama de mayor afinidad y mueve el mapa una sola vez',async()=>{
 const {playSample,tracks,graph,calls,current,$,moves}=setup();
 const [one,two,three]=tracks;
 graph.records=[{v:two,depth:0,parent:-1,score:6},{v:three,depth:0,parent:-1,score:9}];
 await playSample(one);
 $('playerLoop').onclick();
 assert.equal($('playerLoop').getAttribute('aria-pressed'),'true');
 calls[0].cb.ended();await flush();
 assert.equal(current(),three);
 assert.deepEqual(moves,[[three.id,one.id]]);
 calls[0].cb.ended();
 assert.equal(calls.length,2);
 assert.match($('by').textContent,/Affinity Loop/);
 $('closeAudio').onclick();calls[1].cb.ended();
 assert.equal(current(),null);assert.equal(calls.length,2);
});

for(const mode of ['sin sesión','rechazo al iniciar','fallo durante la canción']){
 test('Reproducción de fragmentos ('+mode+')',async()=>{
  const {playQueue,tracks,audio,calls,$,current,isRunning}=setup({
   connected:mode!=='sin sesión',fail:mode==='rechazo al iniciar'
  });
  playQueue(tracks,'mix');await flush();
  if(mode==='fallo durante la canción'){calls[0].cb.error('Servicio interrumpido');await flush()}
  assert.equal(audio.src,'https://audio.example/Uno');
  assert(isRunning());assert.match($('by').textContent,/Fragmento/);
  $('toggleAudio').onclick();assert(audio.paused);
  $('toggleAudio').onclick();assert(!audio.paused);
  $('seek').value=50;$('seek').oninput();assert.equal(audio.currentTime,15);
  calls[0]?.cb.ended();assert.equal(current(),tracks[0]);
  const ended=audio.onended;
  ended();await flush();assert.equal(current(),tracks[1]);
  ended();assert.equal(current(),tracks[1]);
  $('closeAudio').onclick();
  assert(audio.paused);assert.equal(current(),null);
 });
}

const mobilePlayer=options=>setup({connected:false,mobile:true,...options});

test('Apple Music espera la recuperación de la sesión y descarta una pulsación ya sustituida',async()=>{
 let done;
 const pendingService=new Promise(resolve=>done=resolve);
 const {audio,calls,tracks,tap,isRunning}=setup({pendingService});
 tap(tracks[0]);tap(tracks[1]);
 assert.equal(calls.length,0);assert.equal(audio.src,undefined);
 done();await flush();
 assert.equal(calls.length,1);assert.equal(calls[0].v.id,tracks[1].id);
 assert.equal(audio.src,undefined);assert(isRunning());
});

test('Tras un fallo de Apple Music el fragmento requiere una elección explícita',async()=>{
 const {audio,provider,calls,tracks,tap,messages,isRunning,choosePreview,$}=setup();
 provider.allowPreviewFallback=false;
 tap(tracks[0]);await flush();
 calls[0].cb.error('Solo hay una muestra');
 assert.equal(messages.at(-1),'Solo hay una muestra');
 assert(!isRunning());assert.equal(audio.src,undefined);
 $('toggleAudio').onclick();await flush();
 assert.equal(calls.length,2);assert(isRunning());
 calls[1].cb.error('Solo hay una muestra');
 await choosePreview();
 assert.equal(audio.src,'https://audio.example/Uno');
 assert(isRunning());assert.match($('by').textContent,/Fragmento/);
});

test('Una sesión de Apple expirada no activa automáticamente el modo de fragmentos',async()=>{
 const {tracks,audio,tap,messages}=mobilePlayer({appleSessionProblem:()=> 'Conecta Apple Music de nuevo'});
 tap(tracks[0]);await flush();
 assert.equal(audio.src,undefined);
 assert.equal(messages.at(-1),'Conecta Apple Music de nuevo');
});
const parachutes={
 collectionId:1122782080,trackId:1122782286,artistName:'Coldplay',trackName:'Parachutes',
 previewUrl:'https://audio-ssl.itunes.apple.com/sample.m4a'
};

for(const sites of [true,false]){
 test('Móvil inicia el audio dentro del primer toque '+(sites?'en Sites':'con token y sin sesión'),t=>{
  const apple=t.mock.fn(async()=>[]);
  const {audio,tap,tracks,isRunning}=mobilePlayer({
   hostname:sites?'sonexo.chatgpt.site':'localhost',appleToken:sites?'':'configurado',apple
  });
  const track=tracks[0];
  if(!sites)track.a.storeIds={parachutes:parachutes.trackId};
  // Comprobar el mismo turno del evento, antes de que se resuelva una promesa.
  tap(track);
  assert(isRunning());
  assert.equal(apple.mock.callCount(),0);
  const url=new URL(audio.src,'http://localhost');
  assert.equal(url.origin,sites?'https://sonexo-music.vercel.app':'http://localhost');
  assert.equal(url.pathname,'/api/preview');
  assert.deepEqual(Object.fromEntries(url.searchParams),{
   artist:'Coldplay',title:'Parachutes',album:'Parachutes',country:'DO',play:'1',
   appleId:String(sites?parachutes.collectionId:parachutes.trackId)
  });
 });
}

test('Móvil recupera el fragmento por álbum y descarta eventos de la fuente sustituida',async t=>{
 const apple=t.mock.fn(async()=>[parachutes]);
 const {audio,tap,tracks,isRunning,current,messages,$}=mobilePlayer({apple});
 tap(tracks[0]);
 const badSource=audio.onerror,oldEnd=audio.onended;
 await badSource();await flush();
 assert.equal(apple.mock.callCount(),1);
 assert.equal(apple.mock.calls[0].arguments[0],'lookup');
 assert.equal(apple.mock.calls[0].arguments[1].id,'1122782080');
 assert.equal(audio.src,parachutes.previewUrl);
 await badSource();oldEnd();
 assert(isRunning());assert.equal(current(),tracks[0]);assert.deepEqual(messages,[]);
 audio.onended();
 assert.equal(current(),null);assert.equal($('player').hidden,true);
 tap(tracks[0]);
 assert(isRunning());assert.equal(audio.src,parachutes.previewUrl);
 assert.equal(apple.mock.callCount(),1);
});

test('Móvil busca por nombre si falta la pista y continúa con la siguiente del álbum',async t=>{
 const apple=t.mock.fn(async path=>path==='lookup'?[]:[
  {...parachutes,artistName:'Otro',previewUrl:'https://audio-ssl.itunes.apple.com/otra.m4a'},
  parachutes
 ]);
 const {startAlbum,audio,current,tracks}=mobilePlayer({apple});
 startAlbum();await audio.onerror();await flush();
 assert.deepEqual(apple.mock.calls.map(c=>c.arguments[0]),['lookup','search']);
 assert.equal(apple.mock.calls[1].arguments[1].term,'Parachutes Coldplay');
 assert.equal(audio.src,parachutes.previewUrl);
 audio.onended();await flush();
 assert.equal(current().id,tracks[1].id);
 assert.equal(new URL(audio.src,'http://localhost').searchParams.get('title'),'Yellow');
});

test('Un fallo de ambas fuentes conserva el reproductor de una sola pista para reintentar',async t=>{
 const {audio,tap,current,tracks,$,messages,isRunning}=mobilePlayer();
 t.mock.method(audio,'play',async()=>{throw new DOMException('Audio','NotSupportedError')},{times:1});
 tap(tracks[0]);await flush();
 assert.equal(current(),tracks[0]);assert(!isRunning());
 assert.equal($('player').hidden,false);assert.equal($('listenMore').hidden,false);
 assert.equal($('toggleAudio').disabled,false);
 assert.match($('by').textContent,/reintentar/i);
 assert.match(messages.at(-1),/Parachutes.*reintentar/i);
 $('toggleAudio').onclick();
 assert(isRunning());assert.equal(current(),tracks[0]);
 assert.match($('by').textContent,/Fragmento/);
});

test('NotAllowedError solicita otro toque, conserva el audio y permite reproducirlo',async t=>{
 const apple=t.mock.fn(async()=>[]);
 const {audio,tap,current,tracks,$,messages,isRunning}=mobilePlayer({apple});
 t.mock.method(audio,'play',async()=>{throw new DOMException('Safari','NotAllowedError')},{times:1});
 tap(tracks[0]);const url=audio.src;await flush();
 assert(!isRunning());assert.equal(current(),tracks[0]);
 assert.match(messages.at(-1),/pulsa reproducir/i);
 assert.equal($('toggleAudio').disabled,false);
 $('toggleAudio').onclick();
 assert(isRunning());assert.equal(audio.src,url);assert.equal(apple.mock.callCount(),0);
});

test('Un fallo tardío de la búsqueda del primer tema no detiene el segundo',async()=>{
 let reject;
 const pending=new Promise((_,fail)=>{reject=fail});
 const {audio,tap,current,tracks,messages,isRunning}=mobilePlayer({apple:()=>pending});
 tap(tracks[0]);
 const fallback=audio.onerror();
 tap(tracks[1]);const url=audio.src;
 reject(Error('Sin conexión'));await fallback;await flush();
 assert.equal(current(),tracks[1]);assert(isRunning());assert.equal(audio.src,url);
 assert.deepEqual(messages,[]);
});

test('El rechazo tardío de play() de la pista anterior no reinicia el audio actual',async t=>{
 let reject;
 const {audio,tap,current,tracks,messages,isRunning}=mobilePlayer();
 t.mock.method(audio,'play',()=>new Promise((_,fail)=>{reject=fail}),{times:1});
 tap(tracks[0]);tap(tracks[1]);const url=audio.src;
 reject(new DOMException('Audio','NotSupportedError'));await flush();
 assert.equal(current(),tracks[1]);assert(isRunning());assert.equal(audio.src,url);
 assert.deepEqual(messages,[]);
});

test('El fragmento conserva el volumen escogido al pausar, rebobinar, saltar y salir de Affinity Loop',async()=>{
 const {playSample,tracks,graph,audio,$,current}=setup({connected:false});
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9},{v:tracks[2],depth:0,parent:-1,score:8}];
 audio.volume=.6;
 await playSample(tracks[0]);
 const time=seconds=>{audio.currentTime=seconds;audio.ontimeupdate()};
 time(28.5);assert.equal(audio.volume,.6);
 $('playerLoop').onclick();
 assert(Math.abs(audio.volume-.3)<1e-8);
 $('toggleAudio').onclick();assert(audio.paused);
 assert(Math.abs(audio.volume-.3)<1e-8);
 $('seek').value=30;$('seek').oninput();assert.equal(audio.volume,.6);
 $('toggleAudio').onclick();
 time(29);assert(audio.volume<.2);
 $('playerLoop').onclick();assert.equal(audio.volume,.6);
 $('playerLoop').onclick();
 audio.volume=.4;time(29.9);assert(audio.volume<.01);
 audio.onended();await flush();
 assert.equal(current(),tracks[1]);assert.equal(audio.volume,0);
 time(.375);assert(Math.abs(audio.volume-.2)<1e-8);
 time(.75);assert.equal(audio.volume,.4);
 time(29.5);$('nextAudio').onclick();await flush();
 assert.equal(current(),tracks[2]);assert.equal(audio.volume,.4);
 time(29);$('closeAudio').onclick();assert.equal(audio.volume,.4);
});

test('Los servicios usan el tiempo real y restauran la ganancia aunque la vista esté oculta',async()=>{
 const {playSample,tracks,graph,calls,provider,document,$}=setup();
 const levels=[];
 provider.setLoopGain=factor=>levels.push(factor);
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9}];
 document.hidden=true;
 await playSample(tracks[0]);
 $('playerLoop').onclick();
 const onTrack=calls[0].cb;
 onTrack.progress(.95,240);assert.equal(levels.length,0);
 onTrack.progress(238.5/240,240);assert(Math.abs(levels.at(-1)-.5)<1e-8);
 $('seek').value=50;$('seek').oninput();assert.equal(levels.at(-1),1);
 onTrack.progress(239/240,240);assert(levels.at(-1)<.3);
 onTrack.ended();await flush();
 assert.equal(calls.length,2);
 assert(levels.at(-1)<.01);
 calls[1].cb.progress(.375/120,120);assert(Math.abs(levels.at(-1)-.5)<1e-8);
 $('playerLoop').onclick();assert.equal(levels.at(-1),1);
 onTrack.progress(1,240);assert.equal(levels.at(-1),1);
});

test('La salida con volumen fijo mantiene el avance de pistas y puede cerrar el bucle',async()=>{
 const {playSample,tracks,graph,audio,$,current}=setup({connected:false});
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9}];
 Object.defineProperty(audio,'volume',{get:()=>1,set(){throw new Error('volumen físico')}});
 await playSample(tracks[0]);
 $('playerLoop').onclick();
 audio.currentTime=29;audio.ontimeupdate();
 audio.onended();await flush();
 assert.equal(current(),tracks[1]);assert.equal(audio.volume,1);
 $('closeAudio').onclick();assert.equal(current(),null);
});

test('El bucle resuelve solo los metadatos del siguiente fragmento, una vez y sin ahorro de datos',async t=>{
 const apple=t.mock.fn(async()=>[{...parachutes,trackName:'Yellow'}]);
 const {tap,tracks,graph,audio,$,navigator,samples}=mobilePlayer({apple});
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9}];
 tap(tracks[0]);$('playerLoop').onclick();
 const first=audio.src;
 const time=seconds=>{audio.currentTime=seconds;audio.ontimeupdate()};
 time(23);assert.equal(apple.mock.callCount(),0);
 navigator.connection={saveData:true};time(24);assert.equal(apple.mock.callCount(),0);
 navigator.connection.saveData=false;
 time(25);time(26);time(27);await flush();
 assert.equal(apple.mock.callCount(),1);
 assert.equal(audio.src,first);assert(!audio.paused);
 assert.equal(samples.get(tracks[1].id).url,parachutes.previewUrl);
 audio.onended();await flush();
 assert.equal(audio.src,parachutes.previewUrl);
 assert.equal(apple.mock.callCount(),1);
});
