import {spanishModule} from './localized-module.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';

const source=readFileSync(new URL('../src/core/versions.js',import.meta.url),'utf8')+'\n'+
 ['previews','next-in-loop','affinity-loop','loop-motion','music-services','audio-session','player'].map(name=>
 readFileSync(new URL('../src/features/player/'+name+'.js',import.meta.url),'utf8')
).join('\n');

test('La portada comparte el alto de las filas de la canción, sin incluir los visores externos',()=>{
 const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
 const html=read('index.html'),css=read('features/player/transport-dock.css');
 const rows=html.slice(html.indexOf('id="playerRows"'),html.indexOf('id="volumePanel"'));
 assert.match(rows,/id="playerMain".*id="playerArt".*id="playerTools"/s);
 assert.doesNotMatch(rows,/id="(?:spotifyFrame|soundcloudFrame|youtubeDock)"/);
 assert.match(css,/#playerRows\s*\{\s*display: contents/);
 assert.match(css,/#youtubeDock\[hidden\].*#playerRows\s*\{[^}]*position: relative/s);
 assert.match(css,/#playerMain #playerArt\s*\{[^}]*position: absolute[^}]*inset: 0 auto 0 0/);
});

function setup({auto,spotifyEmbed,compare,fetchTracks,idleOrbit,myOrbit,connected=true,fail=false,mobile=false,fixedVolume=false,appleToken='',hostname='localhost',apple=async()=>[],pendingService=null,appleSessionProblem=()=>''}={}){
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
   id,hidden:true,attrs:{},dataset:{},value:0,classList:{toggle(k,v){this[k]=v}},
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
 $('player').getBoundingClientRect=()=>({width:600,right:900,top:550});
 $('nextSongInfo').style={setProperty(){}};
 $('album').sampleItem=item(album);
 $('album').dataset.sample=$('album').sampleItem.id;
 const decks=[];
 class Audio{
  paused=true;duration=30;currentTime=0;volume=1;ended=false;
  constructor(){
   decks.push(this);
   if(fixedVolume)Object.defineProperty(this,'volume',{get:()=>1,set(){throw new Error('volumen físico')}});
  }
  async play(){this.paused=false;this.onplay?.();this.onplaying?.()}
  pause(){this.paused=true;this.onpause?.()}
  removeAttribute(name){delete this[name]}
  load(){this.currentTime=0}
 }
 const calls=[],moves=[],messages=[],seek=[],finished=[];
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
 const videos=[],prepared=[],cancelled=[],stopped=[],offers=[];
 const videoList={offer(v,issue){offers.push({v,issue})},closeOffer(){offers.push(null)},focusOffer(){}};
 const youtubePlayback={
  search:v=>'https://www.youtube.com/results?search_query='+encodeURIComponent(v.title),allowPreviewFallback:false,url:'https://www.youtube.com/watch?v=0123456789a',
  async play(v,cb){videos.push({v,cb});cb.playing()},
  prepare(v){prepared.push(v.id)},cancelPreparation(){cancelled.push(true)},
  stop(v){stopped.push(v?.id)},pause(){videos.at(-1).cb.pause()},resumeAudio(){videos.at(-1).cb.playing()}
 };
 const graph={records:[]};
 const storage=new Map();
 const env={
  read:key=>storage.get(key)??[],save:(key,data)=>storage.set(key,data),
  soundcloudPlayback:{...provider,service:'soundcloud'},idleOrbit,myOrbit,picture:album=>album.title,loadArt(){},finishOrbitZoom:v=>finished.push(v),
  spotifyEmbed,providers:{apple:provider,youtube:youtubePlayback,spotify:{}},
  musicDestinations:v=>({applePage:()=>v.a.url,spotifyPage:'https://open.spotify.com/search/'+v.title}),
  $,document,Audio,videoList,innerWidth:1200,innerHeight:720,navigator:{onLine:true,maxTouchPoints:mobile?5:0,language:'es-DO'},
  services:{appleToken},location:{hostname},apple,fetchTracks,clean,idFor,app:{classList:{toggle(){}}},
  cur:tracks[0],graph,moves,albums:[album],item,keyOf:v=>v.id,related:()=>[],
  affinityOtherArtist:false,allowsSong:()=>true,qualifies:m=>m.criteria.length>=2,match:compare||(()=>({criteria:["style","tempo"]})),
  overlay:{hidden:true},notify:msg=>messages.push(msg),cancelClick(){},ic:k=>k,
  validUrl:url=>url?.startsWith('https://'),names:{apple:'Apple Music',youtube:'YouTube',soundcloud:'SoundCloud'},serviceName:'apple',youtubePlayback,
  automaticVideo:auto==null?undefined:{enabled:()=>auto},currentService:()=>connected?provider:null,pendingService,appleSessionProblem
 };
 const api=spanishModule(...Object.keys(env),source+`
 function go(v,_,start,disc,origin){moves.push([v.id,origin?.id]);cur=v}
 function accountPanel(){notify(fullProblem)}
 return {playFromService,playAt,loopMotion,playQueue,playSample,followServiceSelection,toggleQueuedNext,loopCandidate,
  samples,audio,activeDeck:()=>audio,isRunning,current:()=>currentSample,choosePreview:()=>playAt(position,1,true)};
 `)(...Object.values(env));
 if(!mobile)for(const v of tracks)api.samples.set(v.id,{url:'https://audio.example/'+v.t,link:album.url});
 const tapButton=b=>handlers.click({target:{closest:()=>b},stopPropagation(){},preventDefault(){}});
 const startAlbum=()=>tapButton($('album')),tap=v=>tapButton({sampleItem:v});
 return {...api,$,tracks,graph,visibility:()=>handlers.visibilitychange(),finished,calls,messages,moves,seek,startAlbum,tap,provider,document,decks,navigator:env.navigator,
  prepared,cancelled,stopped,videos,offers,overlay:env.overlay,youtubePlayback,tapYouTube:()=>tapButton($('playYouTube'))};
}

test('La barra de Spotify conserva el control del audio sin fundidos, animación sincronizada ni conteos de escucha',async()=>{
 const changes=[],orbit=[];
 const player=setup({myOrbit:{sync(){},played(){orbit.push('listen')}},idleOrbit:{sync(){},seek(){orbit.push('seek')},cancelSeek(){}}});
 const {provider,startAlbum,calls,$,loopMotion,finished}=player;
 provider.service='spotify';
 provider.setLoopGain=n=>changes.push(n);
 startAlbum();await flush();
 $('playerLoop').onclick();
 calls[0].cb.progress(.99,180);
 assert.equal($('seek').value,99);
 assert.equal(loopMotion.duration,0);
 $('seek').value=50;$('seek').oninput();
 assert.deepEqual(player.seek,[.5]);
 assert.deepEqual(changes,[]);
 assert.deepEqual(orbit,[]);
 $('playerLoop').onclick();
 calls[0].cb.ended();
 assert.deepEqual(finished,[]);
});

test('Cerrar YouTube recupera la barra en reposo sin iniciar otro video',async()=>{
 const {tapYouTube,videos,$,current}=setup({auto:true});
 tapYouTube();await flush();
 $('closeAudio').onclick();
 assert.equal(current(),null);
 assert.equal($('seek').disabled,true);
 assert.equal(Number($('seek').value),0);
 assert.equal($('playYouTube').getAttribute('aria-current'),'true');
 assert.equal($('playYouTube').getAttribute('aria-pressed'),'false');
 assert.equal($('activeSource').hidden,true);
 $('closeAudio').onclick();
 assert.equal($('player').classList.minimized,true);
 $('closeAudio').onclick();
 assert.equal($('player').classList.minimized,false);
 assert.equal(videos.length,1);
 tapYouTube();await flush();
 assert.equal($('seek').disabled,false);
});

test('YouTube sustituye la canción actual sin perder el álbum ni la cuenta usada en la siguiente',async()=>{
 const {startAlbum,tapYouTube,videos,calls,$,tracks,isRunning}=setup();
 startAlbum();await flush();
 tapYouTube();await flush();
 assert.equal(videos.length,1);
 assert.deepEqual(videos[0].v,tracks[0]);
 assert.match($('by').textContent,/1\/3.*YouTube/);
 assert.match($('storeLink').href,/youtube\.com/);
 assert.equal($('playYouTube').getAttribute('aria-pressed'),'true');
 assert.equal($('activeSource').dataset.service,'youtube');
 assert.equal($('playYouTube').getAttribute('aria-current'),'true');
 tapYouTube();assert(!isRunning());
 tapYouTube();assert(isRunning());
 assert.equal(videos.length,1);
 videos[0].cb.ended();await flush();
 assert.equal(calls.length,2);
 assert.equal(calls[1].v.id,tracks[1].id);
 assert.match($('by').textContent,/2\/3.*Apple Music/);
 assert.equal($('playYouTube').getAttribute('aria-pressed'),'false');
 assert.equal($('activeSource').dataset.service,'apple');
 assert.equal($('playApple').getAttribute('aria-current'),'true');
 assert.equal($('playYouTube').getAttribute('aria-current'),'false');
});

test('Un fallo 150 pasa al fragmento de Apple con aviso y conserva el selector de videos',async()=>{
 const {tapYouTube,videos,$,audio,calls,messages,offers,isRunning,current,tracks}=setup({mobile:true,pendingService:new Promise(()=>{})});
 tapYouTube();await flush();
 videos[0].cb.error('Abre YouTube','embed',150);await flush();
 assert.deepEqual(offers,[]);
 assert.match(messages.at(-1),/YouTube.*Apple Music/);
 assert.match(audio.src,/preview/);assert.equal(isRunning(),true);
 assert.match($('by').textContent,/Fragmento · Apple Music/);
 assert.equal($('listenMore').textContent,'Videos');
 assert.equal($('listenMore').hidden,false);
 assert.equal($('seek').disabled,false);
 assert.equal(calls.length,0);
 $('toggleAudio').onclick();
 videos[0].cb.playing();videos[0].cb.ended();videos[0].cb.error('Tardío');
 assert.equal(isRunning(),false);assert.equal(current(),tracks[0]);
 $('closeAudio').onclick();assert.equal(current(),null);
});

test('Si fallan video y fragmento queda el selector con la misma pista',async()=>{
 const {tapYouTube,videos,offers,audio,tracks,$}=setup({mobile:true});
 tapYouTube();await flush();
 videos[0].cb.error('Sin video','embed',150);await flush();
 await audio.onerror();await flush();
 if(audio.onerror)await audio.onerror();
 assert.deepEqual(offers,[{v:tracks[0],issue:{reason:'embed',code:150}}]);
 assert.equal($('seek').disabled,true);
 $('closeAudio').onclick();assert.equal(offers.at(-1),null);
});

test('Una búsqueda vacía inicia la muestra de la pista elegida y mantiene el álbum',async()=>{
 const {startAlbum,tapYouTube,youtubePlayback,offers,tracks,calls,audio,$}=setup();
 startAlbum();await flush();
 youtubePlayback.play=async()=>{throw Error('Sin coincidencias')};
 youtubePlayback.issue=()=>({reason:'noMatch'});
 tapYouTube();await flush();
 assert.deepEqual(offers,[]);
 assert.equal(audio.src,'https://audio.example/Uno');
 $('nextAudio').onclick();await flush();
 assert.deepEqual(calls[1].v,tracks[1]);
 assert.equal($('seek').disabled,false);
});

test('Al preparar YouTube, el mapa y la barra vuelven a ofrecer Play juntos y un toque basta',async()=>{
 const {tracks,playSample,youtubePlayback,$,isRunning}=setup({connected:false,auto:true});
 const button=$('album');
 button.dataset.sample=tracks[0].id;
 let callbacks,requests=0;
 youtubePlayback.play=(v,cb)=>{callbacks=cb;requests++};
 youtubePlayback.resumeAudio=()=>callbacks.playing();
 await playSample(tracks[0]);
 for(const control of [button,$('toggleAudio')]){
  assert.equal(control.disabled,true);
  assert.equal(control.getAttribute('aria-busy'),'true');
 }
 callbacks.blocked();
 for(const control of [button,$('toggleAudio')]){
  assert.equal(control.disabled,false);
  assert.equal(control.getAttribute('aria-busy'),'false');
 }
 $('toggleAudio').onclick();
 assert(isRunning());assert.equal(requests,1);
});

test('YouTube automático sigue la selección con la sesión iniciada y descarta errores de videos anteriores',async()=>{
 const {tracks,playSample,followServiceSelection,videos,calls,audio,current,$,offers}=setup({connected:false,auto:true});
 await followServiceSelection(tracks[0]);
 assert.equal(videos.length,0);
 await playSample(tracks[0]);await followServiceSelection(tracks[0]);
 assert.equal(videos.length,1);
 videos[0].cb.blocked();assert.equal(audio.src,undefined);
 assert.equal($('toggleAudio').disabled,false);
 await followServiceSelection(tracks[1]);
 videos[0].cb.error('Error de la primera pista');
 assert.equal(current(),tracks[1]);assert.equal(videos.length,2);
 assert.deepEqual(offers,[]);
 assert.equal(audio.src,undefined);assert.equal(calls.length,0);
 videos[1].cb.error('Error');await flush();
 assert.equal(audio.paused,false);assert.equal(audio.src,'https://audio.example/Dos');
 await followServiceSelection(tracks[2]);assert.equal(videos.length,3);
 assert.deepEqual(offers,[]);
 assert.equal(audio.paused,true);
});

test('Cerrar el video vuelve a la portada y permite explorar sin abrir otro visor',async()=>{
 const {tracks,playSample,followServiceSelection,videos,current,$}=setup({connected:false,auto:true});
 await playSample(tracks[0]);
 $('closeAudio').onclick();
 await followServiceSelection(tracks[1]);
 assert.equal(current(),null);
 assert.equal(videos.length,1);
 assert.equal($('player').classList.servicesOnly,true);
 await playSample(tracks[1]);
 assert.equal(videos.length,2);
 assert.equal(current(),tracks[1]);
});

test('Con YouTube automático desactivado, un video manual no reproduce otro al navegar',async()=>{
 const {tracks,followServiceSelection,tapYouTube,videos}=setup({connected:false,auto:false});
 await followServiceSelection(tracks[0]);assert.equal(videos.length,0);
 tapYouTube();await flush();await followServiceSelection(tracks[1]);assert.equal(videos.length,1);
});

test('El loop prepara una sola vez el video que corresponde y lo entrega al visor al terminar',async()=>{
 const {tracks,graph,$,playSample,prepared,stopped,videos,navigator,document}=setup({connected:false,auto:true});
 const [one,two,three]=tracks;
 graph.records=[{v:two,depth:0,parent:-1,score:6},{v:three,depth:0,parent:-1,score:9}];
 await playSample(one);$('playerLoop').onclick();
 const cb=videos[0].cb;
 cb.progress(.2,215);
 document.hidden=true;cb.progress(.45,215);document.hidden=false;
 navigator.connection={saveData:true};cb.progress(.5,215);navigator.connection.saveData=false;
 assert.deepEqual(prepared,[]);
 cb.progress(.55,215);cb.progress(.9,215);
 assert.deepEqual(prepared,[three.id]);assert.equal(videos.length,1);
 cb.ended();await flush();
 assert.equal(stopped.at(-1),three.id);assert.equal(videos[1].v,three);
});

test('Desactivar el loop cancela la preparación sin detener el video',async()=>{
 const {tracks,graph,$,playSample,prepared,cancelled,videos,isRunning}=setup({connected:false,auto:true});
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:6}];
 await playSample(tracks[0]);$('playerLoop').onclick();
 videos[0].cb.progress(.7,180);$('playerLoop').onclick();
 assert.equal(prepared.length,1);assert.equal(cancelled.length,1);assert.ok(isRunning());
});

test('Elegir otra canción cambia la precarga de YouTube y el loop continúa desde esa canción',async()=>{
 const {tracks,graph,$,playSample,toggleQueuedNext,prepared,cancelled,videos,moves,isRunning}=setup({connected:false,auto:true});
 const [one,two,three]=tracks;
 const four={...three,id:'disc:cuatro',t:'Cuatro',title:'Cuatro'};
 graph.records=[{v:three,depth:0,parent:-1,score:9}];
 await playSample(one);$('playerLoop').onclick();
 const cb=videos[0].cb;
 cb.progress(.6,180);
 toggleQueuedNext(two);
 cb.progress(.7,180);
 assert.deepEqual(prepared,[three.id,two.id]);assert.equal(cancelled.length,1);
 assert.equal(videos.length,1);assert(isRunning());assert.deepEqual(moves,[]);
 cb.ended();await flush();
 assert.equal(videos[1].v,two);assert($('queuedNext').hidden);
 graph.records=[{v:four,depth:0,parent:-1,score:8}];
 videos[1].cb.ended();await flush();
 assert.equal(videos[2].v,four);
 assert.deepEqual(moves,[[two.id,one.id],[four.id,two.id]]);
});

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
 assert.equal($('player').hidden,false);assert.equal($('player').classList.servicesOnly,true);
 assert.equal($('album').getAttribute('aria-pressed'),'false');
});

test('Reproducir álbum sustituye el loop, controla la pausa y conserva el orden tras un salto',async()=>{
 const {tracks,playSample,startAlbum,$,calls,tap,current,isRunning}=setup();
 const button=$('album');button.id='playAlbum';
 await playSample(tracks[2]);
 $('playerLoop').onclick();
 startAlbum();await flush();
 assert.equal($('playerLoop').getAttribute('aria-pressed'),'false');
 assert.equal(current().id,tracks[0].id);
 assert.match(button.innerHTML,/Pausar álbum/);
 startAlbum();assert(!isRunning());assert.match(button.innerHTML,/Reanudar álbum/);
 startAlbum();assert(isRunning());
 tap(tracks[1]);await flush();
 assert.match($('by').textContent,/2\/3/);
 calls.at(-1).cb.ended();await flush();
 assert.equal(current().id,tracks[2].id);
 calls.at(-1).cb.ended();
 assert.equal(current(),null);assert.match(button.innerHTML,/Reproducir álbum/);
 assert.deepEqual(calls.map(c=>c.v.t),['Tres','Uno','Dos','Tres']);
});

test('Un fallo al cargar el disco no reproduce la lista parcial de la búsqueda',async()=>{
 const {tracks,startAlbum,calls,current,messages}=setup({fetchTracks:async()=>{throw Error('offline')}});
 Object.assign(tracks[0].a,{complete:false,tracks:['Tres']});
 startAlbum();await flush();
 assert.equal(current(),null);assert.equal(calls.length,0);
 assert.match(messages.at(-1),/álbum completo/);
});

test('Si fallan YouTube y el fragmento, el álbum pasa a la siguiente pista en orden',async()=>{
 const {tracks,startAlbum,videos,audio,current,messages,offers}=setup({auto:true,connected:false,mobile:true});
 startAlbum();await flush();
 videos[0].cb.error('No disponible','missing');await flush();
 await audio.onerror();await flush();
 assert.equal(current().id,tracks[1].id);
 assert.equal(videos[1].v.id,tracks[1].id);
 assert.match(messages.at(-1),/Se omite/);
 assert.deepEqual(offers,[]);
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

function orbitPlayer(){
 const myOrbit={active:true,sync(){},played(){},songRoute:()=>route};
 const player=setup({myOrbit});
 const [one,two,three]=player.tracks;
 const route={
  centers:new Set([two.id,one.id]),
  start:v=>player.tracks.includes(v)?v:two,
  next(seed,visited,missing){
   const links=seed===two?[three,one]:[two,one,three];
   return links.find(v=>!visited.has(v.id)&&!missing.has(v.id));
  }
 };
 const outside={...one,id:'disc:cuatro',title:'Cuatro',t:'Cuatro'};
 player.graph.records=[{v:outside,depth:0,parent:-1,score:9}];
 return {...player,myOrbit,outside};
}

test('Affinity Loop de Mi Órbita sigue los trazos, conserva el historial y termina sin mover el mapa',async()=>{
 const {tracks,playSample,$,calls,current,loopCandidate,moves,finished,messages,isRunning}=orbitPlayer();
 const [one,two,three]=tracks;
 // Una favorita ya escuchada sigue disponible para este recorrido.
 await playSample(one);$('closeAudio').onclick();
 $('playerLoop').onclick();await flush();
 assert.equal(current(),two);assert(isRunning());
 assert.equal(loopCandidate(),three);
 calls.at(-1).cb.ended();await flush();
 assert.equal(current(),three);
 $('prevAudio').onclick();await flush();
 assert.equal(current(),two);
 $('nextAudio').onclick();await flush();
 assert.equal(current(),three);
 $('nextAudio').onclick();await flush();
 assert.equal(current(),one);
 calls.at(-1).cb.ended();await flush();
 assert.deepEqual(calls.map(c=>c.v),[one,two,three,two,three,one]);
 assert.equal(current(),null);assert(!isRunning());
 assert.equal($('playerLoop').getAttribute('aria-pressed'),'false');
 assert.match(messages.at(-1),/Terminó el recorrido de Mi Órbita/);
 assert.deepEqual(moves,[]);assert.deepEqual(finished,[]);
});

test('Al entrar en Mi Órbita se puede cambiar de loop sin reiniciar la canción ni perder el progreso',async()=>{
 const {tracks,myOrbit,outside,$,calls,loopCandidate,current,isRunning,moves}=orbitPlayer();
 myOrbit.active=false;
 $('playerLoop').onclick();await flush();
 assert.equal(loopCandidate(),outside);
 calls[0].cb.progress(.4,180);
 myOrbit.active=true;
 $('playerLoop').onclick();await flush();
 assert.equal(current(),tracks[0]);assert.equal(calls.length,1);
 assert.equal($('seek').value,40);assert.equal(loopCandidate(),tracks[1]);
 calls[0].cb.ended();await flush();
 assert.equal(current(),tracks[1]);assert.deepEqual(moves,[]);
 $('playerLoop').onclick();
 assert.equal($('playerLoop').getAttribute('aria-pressed'),'false');
 assert(isRunning());assert.equal(calls.length,2);
});

test('Seleccionar una canción del mapa tras salir de Mi Órbita permite volver al loop normal',async()=>{
 const {tracks,outside,myOrbit,$,followServiceSelection,calls,current,loopCandidate,moves}=orbitPlayer();
 $('playerLoop').onclick();await flush();
 assert.equal(current(),tracks[1]);
 myOrbit.active=false;
 await followServiceSelection(tracks[0]);
 assert.equal($('playerLoop').getAttribute('aria-pressed'),'false');
 $('playerLoop').onclick();await flush();
 assert.equal(loopCandidate(),outside);
 calls.at(-1).cb.ended();await flush();
 assert.equal(current(),outside);
 assert.deepEqual(moves,[[outside.id,tracks[0].id]]);
});

test('Encolar desde una pista en pausa conserva el progreso y permite cambiar o quitar la elección',async()=>{
 const {playSample,tracks,graph,calls,current,$,isRunning,toggleQueuedNext,loopCandidate}=setup();
 const [one,two,three]=tracks;
 graph.records=[{v:two,depth:0,parent:-1,score:9}];
 await playSample(one);calls[0].cb.progress(.45,180);$('toggleAudio').onclick();
 toggleQueuedNext(three);
 assert.equal($('playerLoop').getAttribute('aria-pressed'),'true');
 assert.equal(loopCandidate(),three);assert(!$('queuedNext').hidden);
 toggleQueuedNext(two);assert.equal(loopCandidate(),two);
 assert.match($('queuedTitle').textContent,/Dos/);
 toggleQueuedNext(three);$('queuedNext').onclick();
 assert.equal(loopCandidate(),two);assert($('queuedNext').hidden);
 assert.equal(current(),one);assert.equal(calls.length,1);assert(!isRunning());
 assert.equal($('seek').value,45);
 $('nextAudio').onclick();assert.equal(current(),two);
 $('prevAudio').onclick();toggleQueuedNext(three);$('nextAudio').onclick();
 assert.equal(current(),three);
});

test('Ver siguiente canción respeta la pausa, el progreso y el orden del álbum',async()=>{
 const {startAlbum,tracks,$,current,isRunning,calls,moves}=setup();
 const button=$('peekNext'),info=$('nextSongInfo');
 startAlbum();await flush();
 calls[0].cb.progress(.45,180);$('toggleAudio').onclick();
 assert(!button.hidden&&!button.disabled);
 button.onclick();
 assert(!info.hidden);assert.equal(button.getAttribute('aria-expanded'),'true');
 assert.equal($('nextSongTitle').textContent,tracks[1].title);
 assert.equal($('nextSongArtist').textContent,tracks[1].artist);
 assert.equal(current().id,tracks[0].id);assert(!isRunning());
 assert.equal($('seek').value,45);assert.equal(calls.length,1);assert.deepEqual(moves,[]);
 button.onclick();assert(info.hidden);
 $('toggleAudio').onclick();button.onclick();
 calls[0].cb.ended();await flush();
 assert(info.hidden);assert.equal(current().id,tracks[1].id);
 button.onclick();assert.equal($('nextSongTitle').textContent,tracks[2].title);
 $('nextAudio').onclick();assert(info.hidden);assert(button.disabled);
 $('closeAudio').onclick();assert(button.hidden);
});

test('La afinidad de la próxima pista se calcula con la que suena, aunque el mapa muestre otra',async()=>{
 const pairs=[];
 const compare=(from,to,details)=>{
  pairs.push([from.title,to.title,details]);
  return {percent:76,criteria:['genre','lyrics','era'],genre:['pop'],themes:['culpa']};
 };
 const {startAlbum,$,calls}=setup({compare});
 startAlbum();await flush();
 calls[0].cb.ended();await flush();
 assert.deepEqual(pairs,[]);
 $('peekNext').onclick();
 assert.deepEqual(pairs,[['Dos','Tres',true]]);
 assert.equal($('nextSongOrigin').textContent,'Mismo álbum');
 assert.equal($('nextSongAffinity').textContent,'76% de afinidad con «Dos»');
 assert.equal($('nextSongShared').textContent,'En común · letras sobre culpa · pop');
 $('peekNext').onclick();
});

test('La consulta distingue cero afinidad de datos ausentes y respeta el orden de la playlist',async()=>{
 const {playQueue,tracks,$,calls}=setup({compare:from=>({criteria:[],percent:from.title==='Tres'?0:null})});
 playQueue([tracks[2],tracks[1],tracks[0]],'mix:test');await flush();
 $('peekNext').onclick();
 assert.equal($('nextSongOrigin').textContent,'Playlist');
 assert.equal($('nextSongAffinity').textContent,'0% de afinidad con «Tres»');
 assert.equal($('nextSongShared').textContent,'');
 calls[0].cb.ended();await flush();
 $('peekNext').onclick();
 assert.equal($('nextSongTitle').textContent,'Uno');
 assert.equal($('nextSongAffinity').textContent,'Sin datos de afinidad');
 assert.equal($('nextSongShared').textContent,'');
 $('closeAudio').onclick();
});

test('La consulta sigue la elección manual o la afinidad sin consumir la siguiente canción',async()=>{
 const {playSample,tracks,graph,calls,current,$,toggleQueuedNext,isRunning}=setup();
 const [one,two,three]=tracks;
 graph.records=[{v:two,depth:0,parent:-1,score:9}];
 await playSample(one);
 assert($('peekNext').hidden);
 $('playerLoop').onclick();$('peekNext').onclick();
 assert.equal($('nextSongTitle').textContent,two.title);
 assert.equal($('nextSongOrigin').textContent,'Affinity Loop');
 toggleQueuedNext(three);
 assert.equal($('nextSongOrigin').textContent,'Elegida por ti');
 assert.equal($('nextSongTitle').textContent,three.title);
 assert(!$('queuedNext').hidden);assert(isRunning());assert.equal(calls.length,1);
 calls[0].cb.ended();await flush();
 assert.equal(current(),three);assert($('nextSongInfo').hidden);
});

test('Mi Órbita muestra el destino automático incluso al retroceder por el historial',async()=>{
 const {tracks,$,calls,current}=orbitPlayer();
 $('playerLoop').onclick();await flush();
 $('peekNext').onclick();assert.equal($('nextSongTitle').textContent,tracks[2].title);
 calls.at(-1).cb.ended();await flush();
 $('prevAudio').onclick();await flush();
 $('peekNext').onclick();assert.equal($('nextSongTitle').textContent,tracks[0].title);
 calls.at(-1).cb.ended();await flush();
 assert.equal(current(),tracks[0]);
});

test('Al reproducir un álbum se conserva el orden de las pistas aunque se intente encolar otra',async()=>{
 const {startAlbum,tracks,toggleQueuedNext,$,calls,current}=setup();
 startAlbum();await flush();toggleQueuedNext(tracks[2]);
 assert.equal($('playerLoop').getAttribute('aria-pressed'),'false');
 calls[0].cb.ended();await flush();
 assert.equal(current().id,tracks[1].id);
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

test('Tras un fallo de Apple Music se reproduce el fragmento y se puede pausar',async()=>{
 const {audio,provider,calls,tracks,tap,messages,isRunning,$}=setup();
 provider.allowPreviewFallback=false;
 tap(tracks[0]);await flush();
 calls[0].cb.error('Solo hay una muestra');await flush();
 assert.match(messages.at(-1),/Solo hay una muestra/);
 assert.equal(audio.src,'https://audio.example/Uno');
 assert(isRunning());assert.match($('by').textContent,/Fragmento/);
 $('toggleAudio').onclick();assert(!isRunning());
});

test('Una sesión de Apple expirada también ofrece el fragmento automáticamente',async()=>{
 const {tracks,audio,tap,messages}=mobilePlayer({appleSessionProblem:()=> 'Conecta Apple Music de nuevo'});
 tap(tracks[0]);await flush();
 assert.match(audio.src,/preview/);assert(!audio.paused);
 assert.match(messages.at(-1),/Apple Music sin vincular/);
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
 assert.equal(current(),null);assert.equal($('player').hidden,false);assert.equal($('player').classList.servicesOnly,true);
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

const tick=(deck,seconds)=>{deck.currentTime=seconds;deck.ontimeupdate()};
const finish=deck=>{deck.ended=true;deck.pause();deck.onended();deck.ended=false};
function sessionChanges(navigator){
 const changes=[];
 let type='auto';
 navigator.audioSession={get type(){return type},set type(value){type=value;changes.push(value)}};
 return changes;
}

test('los fragmentos solicitan la sesión antes de play y la conservan al avanzar en segundo plano',async t=>{
 const {promise,resolve}=Promise.withResolvers();
 const {navigator,document,audio,startAlbum,samples,tracks,current,$}=setup({connected:false,apple:()=>promise});
 const changes=sessionChanges(navigator),atPlay=[];
 const play=audio.play.bind(audio);
 t.mock.method(audio,'play',()=>{atPlay.push(navigator.audioSession.type);return play()});
 samples.delete(tracks[1].id);
 startAlbum();await flush();
 document.hidden=true;
 finish(audio);await flush();
 assert.equal(current().id,tracks[1].id);
 assert.deepEqual(changes,['playback']);
 resolve([]);await flush();
 assert.deepEqual(atPlay,['playback','playback']);
 assert.deepEqual(changes,['playback']);
 $('toggleAudio').onclick();
 assert.equal(navigator.audioSession.type,'auto');
 $('toggleAudio').onclick();
 assert.deepEqual(atPlay,['playback','playback','playback']);
 $('closeAudio').onclick();
 assert.deepEqual(changes,['playback','auto','playback','auto']);
});

test('la cola de fragmentos no abre un video oculto y vuelve a respetar la preferencia al regresar',async()=>{
 const {document,audio,startAlbum,choosePreview,videos,tracks,current,isRunning}=setup({connected:false,auto:true});
 startAlbum();await flush();
 assert.equal(videos.length,1);
 await choosePreview();
 document.hidden=true;
 finish(audio);await flush();
 assert.equal(current().id,tracks[1].id);
 assert.equal(videos.length,1);
 assert(isRunning()&&!audio.paused);
 document.hidden=false;
 finish(audio);await flush();
 assert.equal(videos.length,2);
 assert.equal(videos[1].v.id,tracks[2].id);
});

test('una solicitud de play rechazada libera la sesión y permite reintentar',async t=>{
 for(const name of ['AbortError','NotAllowedError']){
  const {navigator,audio,tap,tracks,$}=setup({connected:false});
  const changes=sessionChanges(navigator);
  t.mock.method(audio,'play',async()=>{throw new DOMException('Audio',name)},{times:1});
  tap(tracks[0]);await flush();
  assert.deepEqual(changes,['playback','auto']);
  $('toggleAudio').onclick();
  assert.equal(navigator.audioSession.type,'playback');
  finish(audio);
  assert.equal(navigator.audioSession.type,'auto');
 }
});

test('el servicio de música conserva la sesión entre pistas y la suelta antes de abrir YouTube',async()=>{
 const {navigator,provider,startAlbum,calls,tapYouTube,youtubePlayback}=setup();
 const changes=sessionChanges(navigator);
 provider.play=async(v,cb)=>{calls.push({v,cb})};
 startAlbum();await flush();
 assert.deepEqual(changes,[]);
 calls[0].cb.playing();
 calls[0].cb.ended();await flush();
 assert.deepEqual(changes,['playback']);
 calls[1].cb.pause();
 assert.equal(navigator.audioSession.type,'auto');
 calls[1].cb.playing();
 assert.equal(navigator.audioSession.type,'playback');
 let onVideo;
 youtubePlayback.play=async()=>{onVideo=navigator.audioSession.type};
 tapYouTube();await flush();
 assert.equal(onVideo,'auto');
 assert.deepEqual(changes,['playback','auto','playback','auto']);
});

const closeTo=(actual,expected)=>assert(Math.abs(actual-expected)<1e-8,actual+' ≠ '+expected);
async function crossfade(){
 const player=setup({connected:false});
 const {playSample,tracks,graph,audio,$}=player;
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9},{v:tracks[2],depth:0,parent:-1,score:8}];
 audio.volume=.6;
 await playSample(tracks[0]);$('playerLoop').onclick();
 tick(audio,25);
 return player;
}

test('Al cambiar de destino durante el fundido solo se entrega la nueva muestra',async()=>{
 const {audio,decks,tracks,toggleQueuedNext,current,activeDeck,loopCandidate}=await crossfade();
 tick(audio,27);tick(audio,28.5);
 assert.equal(decks[1].src,'https://audio.example/Dos');assert(!decks[1].paused);
 toggleQueuedNext(tracks[2]);
 assert.equal(current(),tracks[0]);assert.equal(audio.currentTime,28.5);assert(!audio.paused);
 tick(audio,29);tick(audio,29.5);
 assert.equal(decks[1].src,'https://audio.example/Tres');assert(!decks[1].paused);
 closeTo(audio.volume**2+decks[1].volume**2,.6**2);
 finish(audio);await flush();
 assert.equal(current(),tracks[2]);assert.equal(activeDeck(),decks[1]);
 assert.equal(loopCandidate(),tracks[1]);
});

test('Si falla la pista elegida, el mapa y el audio continúan desde la última canción escuchada',async t=>{
 const {audio,tracks,tap,graph,toggleQueuedNext,current,moves}=mobilePlayer();
 const [one,two,three]=tracks;
 graph.records=[{v:two,depth:0,parent:-1,score:9}];
 tap(one);toggleQueuedNext(three);
 t.mock.method(audio,'play',async()=>{throw new DOMException('Audio','NotSupportedError')},{times:1});
 audio.onended();await flush();
 assert.equal(current(),two);assert(!audio.paused);
 assert.deepEqual(moves,[[two.id,one.id]]);
});

test('Se solapan las muestras sin reiniciar la entrante ni consumir otra plaza de la cola',async()=>{
 const {audio,decks,$,current,activeDeck,tracks,moves}=await crossfade();
 const next=decks[1],oldEnd=audio.onended;
 assert.equal(next.preload,'auto');assert(next.paused);assert.equal(next.volume,0);
 assert.equal(next.src,'https://audio.example/Dos');
 for(let n=0;n<=180;n++){
  tick(audio,27+n/60);
  next.currentTime=n/60;
  closeTo(audio.volume**2+next.volume**2,.6**2);
  if(n===90)closeTo(audio.volume,next.volume);
  assert(!audio.paused&&!next.paused);
  assert.equal(current(),tracks[0]);
 }
 finish(audio);oldEnd();await flush();
 assert.equal(current(),tracks[1]);assert.equal(activeDeck(),next);
 assert.equal(next.currentTime,3);assert.equal(next.volume,.6);
 assert.equal($('seek').value,10);assert(!next.paused);assert(audio.paused);
 assert.deepEqual(moves,[[tracks[1].id,tracks[0].id]]);
 tick(next,27);assert.equal(decks.length,2);
 assert.equal(audio.src,'https://audio.example/Tres');
 tick(next,28);$('nextAudio').onclick();await flush();
 assert.equal(activeDeck(),audio);assert.equal(current(),tracks[2]);
 assert.equal(audio.volume,.6);assert(next.paused);
 $('closeAudio').onclick();assert(audio.paused&&next.paused);
});

test('El volumen se conserva al pausar, rebobinar y salir del fundido',async()=>{
 const {audio,decks,$}=await crossfade();
 const next=decks[1];
 tick(audio,27);tick(audio,28.5);closeTo(audio.volume,.6*Math.SQRT1_2);
 $('toggleAudio').onclick();assert(audio.paused&&next.paused);
 closeTo(audio.volume,next.volume);
 $('toggleAudio').onclick();assert(!audio.paused&&!next.paused);
 closeTo(audio.volume,next.volume);
 $('seek').value=30;$('seek').oninput();assert.equal(audio.volume,.6);
 assert(next.paused);assert.equal(next.src,undefined);
 tick(audio,27);tick(audio,29);assert(audio.volume<.3);
 audio.volume=.4;tick(audio,29.5);
 closeTo(audio.volume**2+next.volume**2,.4**2);
 $('playerLoop').onclick();assert.equal(audio.volume,.4);assert(next.paused);
 $('closeAudio').onclick();assert(audio.paused);
});

test('Si la siguiente muestra tarda, el volumen solo baja al empezar a sonar',async t=>{
 const {audio,decks,$}=await crossfade();
 const next=decks[1];
 t.mock.method(next,'play',async()=>{next.paused=false});
 tick(audio,27);tick(audio,28);assert.equal(audio.volume,.6);assert.equal(next.volume,0);
 next.onplaying();tick(audio,29);closeTo(next.volume,audio.volume);
 next.onwaiting();assert.equal(audio.volume,.6);assert.equal(next.volume,0);
 next.onplaying();tick(audio,29.5);closeTo(next.volume,audio.volume);
 $('closeAudio').onclick();assert(audio.paused&&next.paused);
});

test('El bloqueo de una segunda salida mantiene la primera y avanza por la vía habitual',async t=>{
 const {audio,decks,current,tracks,activeDeck}=await crossfade();
 const next=decks[1];
 t.mock.method(next,'play',async()=>{throw new DOMException('Gesto','NotAllowedError')});
 tick(audio,27);await flush();tick(audio,29.99);
 assert.equal(audio.volume,.6);assert(!audio.paused);assert(next.paused);
 finish(audio);await flush();
 assert.equal(current(),tracks[1]);assert.equal(activeDeck(),audio);assert(!audio.paused);
 assert.equal(audio.volume,.6);
 tick(audio,.1);assert.equal(audio.volume,.6);
 tick(audio,27);tick(audio,29);assert.equal(next.play.mock.callCount(),1);
 assert.equal(audio.volume,.6);assert(next.paused);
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

test('Volumen físico conserva la precarga y avanza en el mismo audio sin rampa de silencio',async t=>{
 const {playSample,tracks,graph,audio,$,current,decks,activeDeck}=setup({connected:false,fixedVolume:true});
 const original=t.mock.method(audio,'play');
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9}];
 await playSample(tracks[0]);
 $('playerLoop').onclick();
 tick(audio,25);
 const secondary=t.mock.method(decks[1],'play');
 assert.equal(decks[1].preload,'auto');assert.equal(decks[1].src,'https://audio.example/Dos');
 for(const seconds of [27,28,29,29.99,30]){
  tick(audio,seconds);assert.equal(audio.volume,1);assert(!audio.paused);
 }
 finish(audio);await flush();
 assert.equal(secondary.mock.callCount(),0);assert.equal(original.mock.callCount(),2);
 assert.equal(current(),tracks[1]);assert.equal(activeDeck(),audio);
 assert.equal(audio.volume,1);assert(!audio.paused);assert.equal(audio.src,'https://audio.example/Dos');
 $('closeAudio').onclick();assert.equal(current(),null);
});

test('Móvil prepara la ruta del servidor si tarda la tienda y no duplica la precarga',async()=>{
 let resolve;
 const apple=()=>new Promise(done=>resolve=done);
 const {tap,tracks,graph,audio,$,decks}=mobilePlayer({apple,fixedVolume:true});
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9}];
 tap(tracks[0]);$('playerLoop').onclick();
 tick(audio,24.2);tick(audio,26.3);
 const url=decks[1].src;
 assert.match(url,/^\/api\/preview\?/);assert.match(url,/title=Yellow/);
 resolve([{...parachutes,trackName:'Yellow'}]);await flush();
 tick(audio,28);assert.equal(decks.length,2);assert.equal(decks[1].src,url);
 assert(decks[1].paused);assert(!audio.paused);
 $('closeAudio').onclick();
});

test('El bucle anticipa solo el fragmento siguiente, una vez y sin ahorro de datos',async t=>{
 const apple=t.mock.fn(async()=>[{...parachutes,trackName:'Yellow'}]);
 const {tap,tracks,graph,audio,$,navigator,samples,decks}=mobilePlayer({apple});
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9}];
 tap(tracks[0]);$('playerLoop').onclick();
 const first=audio.src;
 const time=seconds=>{audio.currentTime=seconds;audio.ontimeupdate()};
 time(23);assert.equal(apple.mock.callCount(),0);
 navigator.connection={saveData:true};time(24.5);assert.equal(apple.mock.callCount(),0);assert.equal(decks.length,1);
 navigator.connection.saveData=false;
 time(25);await flush();time(26);time(26.9);
 assert.equal(apple.mock.callCount(),1);
 assert.equal(audio.src,first);assert(!audio.paused);
 assert.equal(samples.get(tracks[1].id).url,parachutes.previewUrl);
 assert.equal(decks[1].src,parachutes.previewUrl);
 audio.onended();await flush();
 assert.equal(audio.src,parachutes.previewUrl);
 assert.equal(apple.mock.callCount(),1);
});

test('Un destino anterior no entra en la mezcla después de rebobinar',async()=>{
 let resolve;
 const apple=()=>new Promise(done=>resolve=done);
 const {tap,tracks,graph,audio,$,decks}=mobilePlayer({apple});
 graph.records=[{v:tracks[1],depth:0,parent:-1,score:9}];
 tap(tracks[0]);$('playerLoop').onclick();
 tick(audio,25);
 $('seek').value=10;$('seek').oninput();
 resolve([{...parachutes,trackName:'Yellow'}]);await flush();
 assert.equal(decks.length,1);
 tick(audio,27);assert.equal(decks.length,2);
 tick(audio,29);assert(!decks[1].paused);
 $('closeAudio').onclick();assert(decks.every(d=>d.paused));
});

test('El enlace de la muestra abre Apple Music en la región del usuario y pausa el fragmento',async()=>{
 const {tracks,samples,tap,$,audio}=setup({connected:false});
 samples.get(tracks[0].id).appleId='1775741899';
 tap(tracks[0]);await flush();
 assert.equal($('storeLink').href,'https://music.apple.com/do/song/1775741899');
 assert.equal($('storeLink').hidden,false);
 assert.equal($('listenMore').hidden,true);
 $('storeLink').onclick();assert.equal(audio.paused,true);
 tap(tracks[1]);await flush();
 assert.equal($('storeLink').href,'https://music.apple.com/do/search?term=Dos%20Grupo');
});

test('Una selección confirmada conserva el servicio y el álbum, respeta la pausa e ignora eventos anteriores',async()=>{
 const {tracks,playQueue,calls,followServiceSelection,$,audio}=setup();
 playQueue(tracks,'album');await flush();
 await followServiceSelection(tracks[1]);assert.equal(calls.length,2);
 assert.equal(calls[1].v,tracks[1]);calls[0].cb.ended();
 assert.equal(calls.length,2);assert(!$('nextAudio').disabled);
 calls[1].cb.pause();await followServiceSelection(tracks[2]);assert.equal(calls.length,2);
 assert.equal(audio.src,undefined);
});
test('Al seleccionar otra canción mientras se reproduce un video se sustituye en YouTube',async()=>{
 const {tracks,followServiceSelection,tapYouTube,calls,videos}=setup();
 tapYouTube();await flush();
 await followServiceSelection(tracks[2]);assert.equal(videos.length,2);
 assert.equal(videos[1].v,tracks[2]);assert.equal(calls.length,0);
});
test('Explorar un mapa sin audio o mientras se escucha un fragmento no inicia reproducción',async()=>{
 const {tracks,playSample,followServiceSelection,current}=setup({connected:false});
 await followServiceSelection(tracks[1]);assert.equal(current(),null);
 await playSample(tracks[1]);await followServiceSelection(tracks[2]);assert.equal(current(),tracks[1]);
});

test('Distingue una consulta sin resultado de un rechazo de inserción o de una falla de carga',()=>{
 const detail=spanishModule(source.slice(source.indexOf('function videoFailureText'),source.indexOf('function cancelPreviewPlan'))+';return videoFailureText')();
 assert.match(detail({reason:'noMatch'}),/Sonexo no encontró un enlace/);
 assert.match(detail({reason:'lookup'}),/consultar el catálogo/);
 assert.match(detail({reason:'identity',code:153}),/^YouTube 153.*identificar/);
 assert.match(detail({reason:'embed',code:150}),/^YouTube 150.*canal/);
 assert.match(detail({reason:'stall'}),/no avanza/);
});

test('El deslizador gobierna las dos muestras de Apple Music que suenan al mismo tiempo',async()=>{
 const {audio,decks,loopMotion,$}=await crossfade();
 const next=decks[1];
 tick(audio,27);tick(audio,28.5);
 assert.equal(loopMotion.getVolume(),.6);
 assert(loopMotion.setVolume(.4));
 closeTo(audio.volume**2+next.volume**2,.4**2);
 assert(loopMotion.setVolume(0));
 assert.equal(audio.volume,0);assert.equal(next.volume,0);
 assert(loopMotion.setVolume(.5));
 $('playerLoop').onclick();
 assert.equal(audio.volume,.5);
});

test('Antes de avanzar la cola se completa el zoom de la pista saliente una sola vez',async()=>{
 for(const connected of [false,true]){
  const {playQueue,tracks,calls,audio,finished,current}=setup({connected});
  playQueue(tracks,'album');await flush();
  const end=connected?calls[0].cb.ended:audio.onended;
  assert.deepEqual(finished,[]);
  end();await flush();
  assert.deepEqual(finished,[tracks[0]]);
  assert.equal(current(),tracks[1]);
  end();assert.equal(finished.length,1);
 }
});

test('La barra manda sobre el reloj mientras se arrastra y también mueve el mapa con el audio pausado',async()=>{
 for(const connected of [true,false]){
  const positions=[];
  const idleOrbit={sync(){},seek:f=>positions.push(f),cancelSeek(){positions.length=0}};
  const {startAlbum,$,calls,audio,isRunning}=setup({connected,idleOrbit});
  startAlbum();await flush();
  $('toggleAudio').onclick();assert(!isRunning());
  const range=$('seek');
  range.onpointerdown();
  for(const pos of [80,50,25]){
   range.value=pos;range.oninput();
   if(connected)calls[0].cb.progress(.11,200);
   else audio.ontimeupdate();
   assert.equal(range.value,pos);
  }
  assert.deepEqual(positions,[.8,.5,.25]);
  assert(!isRunning());
  range.onpointerup();
  if(connected)calls[0].cb.progress(.32,200);
  else{audio.currentTime=audio.duration*.32;audio.ontimeupdate()}
  assert.equal(range.value,32);
  range.value=40;range.oninput();assert.equal(positions.at(-1),.4);
  $('nextAudio').onclick();await flush();
  assert.equal(positions.length,0);
 }
});

test('SoundCloud conserva su cola aunque YouTube automático esté activo y acompaña la barra de tiempo',async()=>{
 const {playQueue,tracks,calls,videos,$,moves,seek,current}=setup({auto:true});
 const rows=tracks.map((v,i)=>({...v,a:{...v.a,id:'sc-'+(i+1),origin:'soundcloud'}}));
 playQueue(rows,'sc-library');
 assert.equal(calls[0].v,rows[0]);assert.equal(videos.length,0);
 assert.equal($('playSoundCloud').attrs['aria-current'],'true');
 assert.equal($('activeSource').dataset.service,'soundcloud');
 $('seek').value=63;$('seek').oninput();assert.deepEqual(seek,[.63]);
 calls[0].cb.ended();
 assert.equal(current(),rows[1]);assert.equal(calls[1].v,rows[1]);
 assert.equal(moves.at(-1)[0],rows[1].id);
 $('prevAudio').onclick();assert.equal(current(),rows[0]);assert.equal(videos.length,0);
 $('closeAudio').onclick();
});

test('Reproducir una canción individual de SoundCloud en Mi Órbita conserva la vista personal',async()=>{
 const {tracks,playSample,myOrbit,moves,current}=orbitPlayer();
 const plays=[];
 myOrbit.played=v=>plays.push(v);
 const song={...tracks[1],a:{...tracks[1].a,id:'sc-2',origin:'soundcloud'}};
 await playSample(song);
 assert.equal(current(),song);
 assert.deepEqual(plays,[song]);
 assert.deepEqual(moves,[]);
});

test('Pasar al fragmento tras una interrupción del servicio mantiene el identificador de la escucha',async()=>{
 const ids=[];
 const myOrbit={sync(){},played(v,id){ids.push(id)}};
 const {playQueue,tracks,calls,audio}=setup({myOrbit});
 playQueue(tracks,'disc');await flush();
 calls[0].cb.error('Servicio interrumpido');await flush();
 assert.equal(ids.length,2);
 assert.equal(ids[0],ids[1]);
 audio.onended();await flush();
 assert.notEqual(ids.at(-1),ids[0]);
});

test('Restaurar un fragmento tras recargar conserva la escucha incluso si falló el servicio original',async()=>{
 for(const fail of [false,true]){
  const plays=[];
  const myOrbit={sync(){},played(v,id,restored){plays.push([v,id,restored])}};
  const {playQueue,tracks,playAt,$}=setup({connected:fail,fail,myOrbit});
  playQueue(tracks,'disc');await flush();
  assert.equal(plays.length,1);
  const [[v,id,restored]]=plays;
  assert.equal(v,tracks[0]);assert.equal(restored,false);
  $('toggleAudio').onclick();$('toggleAudio').onclick();await flush();
  assert.deepEqual(plays.at(-1),[v,id,false]);
  for(const fraction of [0,.4]){
   await playAt(0,1,!fail,false,null,null,fraction);await flush();
   assert.equal(plays.at(-1)[2],true);
  }
  await playAt(1);await flush();
  assert.equal(plays.at(-1)[2],false);
  assert.equal(plays.at(-1)[0],tracks[1]);
 }
});

test('Al recargar, el salto se aplica una vez al recibir la duración y respeta un arrastre manual',async()=>{
 const {playAt,playQueue,tracks,calls,seek,$}=setup();
 playQueue(tracks,'disc');
 await playAt(0,1,false,false,null,null,.43);
 const {cb}=calls.at(-1);
 cb.progress(0,0);
 assert.deepEqual(seek,[]);
 cb.progress(0,200);
 cb.progress(.45,200);
 assert.deepEqual(seek,[.43]);
 await playAt(0,1,false,false,null,null,.7);
 $('seek').value=25;
 $('seek').oninput();
 $('seek').onchange();
 calls.at(-1).cb.progress(.26,200);
 assert.deepEqual(seek,[.43,.25]);
});

test('Si se oculta la pestaña durante una búsqueda, la barra y la cámara dejan de esperar la suelta',async()=>{
 const {playSample,tracks,calls,$,document,visibility}=setup();
 await playSample(tracks[0]);
 const {cb}=calls[0],bar=$('seek');
 cb.progress(.25,180);bar.onpointerdown();cb.progress(.45,180);
 assert.equal(bar.value,25);
 document.hidden=true;visibility();
 document.hidden=false;visibility();cb.progress(.5,180);
 assert.equal(bar.value,50);
});

test('Spotify loop skips an unresolved match and stays on Spotify with automatic video enabled',async()=>{
 const calls=[];
 const spotifyEmbed={
  service:'spotify',identify:()=>true,stop(){},
  async play(v,cb){
   calls.push({v,cb});
   if(v.t==='Dos')return cb.error('No match','noMatch');
   cb.playing();
  }
 };
 const app=setup({auto:true,connected:false,spotifyEmbed});
 const [first,missing,last]=app.tracks;
 app.graph.records=[missing,last].map((v,i)=>({v,score:99-i,depth:0,parent:-1}));
 await app.playFromService(first,'spotify');
 app.$('playerLoop').onclick();
 assert.equal(app.loopCandidate(),missing);
 calls[0].cb.ended();
 await flush();
 assert.deepEqual(calls.map(c=>c.v.t),['Uno','Dos','Tres']);
 assert.equal(app.current(),last);
 assert.equal(app.videos.length,0);
 assert.equal(app.$('playerLoop').attrs['aria-pressed'],'true');
 calls[0].cb.ended();
 assert.equal(app.current(),last);
 app.$('prevAudio').onclick();
 assert.equal(app.current(),first);
});

test('A YouTube playlist prepares one next track across pause and resume, without a second player',async()=>{
 const {tracks,playQueue,prepared,stopped,videos,navigator,document,audio}=setup({connected:false,auto:true});
 let loads=0;
 audio.load=()=>loads++;
 playQueue(tracks,'playlist');
 const cb=videos[0].cb;
 document.hidden=true;cb.progress(.45,200);document.hidden=false;
 navigator.connection={saveData:true};cb.progress(.55,200);navigator.connection.saveData=false;
 assert.deepEqual(prepared,[]);
 cb.progress(.6,200);cb.pause();cb.playing();cb.progress(.8,200);
 assert.deepEqual(prepared,[tracks[1].id]);
 assert.equal(videos.length,1);
 cb.ended();await flush();
 assert.equal(stopped.at(-1),tracks[1].id);
 assert.equal(videos[1].v,tracks[1]);
 videos[1].cb.progress(.9,180);videos[1].cb.ended();await flush();
 videos[2].cb.progress(.95,150);
 assert.deepEqual(prepared,[tracks[1].id,tracks[2].id]);
 assert.equal(loads,0);
});
test('Compact credits keep the artist visible when Loop is active and restore desktop detail on rotation',()=>{
 const media={matches:true,addEventListener(name,fn){this.change=fn}};
 const by={};
 const code=source.slice(source.indexOf('let playerNote;'),source.indexOf('function syncPlayer('));
 const create=Function('window','$','tr','loopOn','queue','position','streaming','names','playbackSource','awaitingVideo',code+'\nreturn credit;');
 const credit=create({matchMedia:()=>media},()=>by,(es,en)=>en,true,[1,2],1,false,{},()=>'',false);
 credit({artist:'Loathe'});
 assert.equal(by.textContent,'Loathe · Preview');
 media.matches=false;media.change();
 assert.equal(by.textContent,'Preview · Apple Music · ∞ Affinity Loop · Loathe');
 media.matches=true;media.change();
 assert.equal(by.textContent,'Loathe · Preview');
 const video=create({matchMedia:()=>media},()=>by,(es,en)=>es,false,[1,2],0,true,{youtube:'YouTube'},()=>'youtube',false);
 video({artist:'Loathe'});
 assert.equal(by.textContent,'Loathe · 1/2');
});
