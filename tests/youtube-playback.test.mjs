import {localizedModule,spanishModule} from './localized-module.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';
import {videoIdentity,catalogVideos,catalogVideoInfo,orderVideoCandidates} from '../src/data/youtube.js';

const source=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
const {clean,item,albums}=Function('SEED',source('core/catalog.js')+'\nreturn {clean,item,albums}')(JSON.parse(source('data/catalog.json')));
const scripts=source('shared/panel.js')+'\n'+source('features/player/floating-video.js')+'\n'+source('features/player/picture-in-picture.js')+'\n'+source('services/youtube-playback.js');
const track=item(albums.find(a=>a.artist==='Coldplay'&&a.title==='Parachutes'),'Yellow');
const other={artist:'José & Luz',title:'Otra',t:'Otra',a:{ids:{otra:'f5aec138-4f54-41cb-b10e-8e2b2ff55c72'}}};
const video='yKNxeF4KMsY',custom='Test_id-123';
const watch=id=>'https://www.youtube.com/watch?v='+id;
const response=id=>({ok:true,json:async()=>({id})});

test('El centro del mapa solo tiene un indicador de origen junto a Play',()=>{
 const locale={language:'es'};
 const env={graph:{records:[{depth:0}]},cur:track,mode:'style',esc:t=>t,cap:t=>t,ic:k=>'['+k+']',
  fav:()=>'',chartBadge:()=>'',picture:()=>'',sampleButton:()=>'<button>Play</button>'};
 const box=localizedModule(locale,...Object.keys(env),source('features/map/render.js')+'\nreturn box')(...Object.values(env));
 const center=()=>box(track,-1,150,200,90,70);
 assert.match(center(),/Play<\/button><span id="activeSource" role="status"/);
 locale.language='en';
 assert.doesNotMatch(center(),/playYouTube|playApple|playSpotify/);
 assert.doesNotMatch(box(track,0,150,200,90,70),/playYouTube/);
 assert.doesNotMatch(box(item(track.a),-1,150,200,90,70),/playYouTube/);
});

function setup({fetch=async()=>response(null),store=new Map(),youtubeSearch=false,mobile=false}={}){
 const nodes={},listeners={},players=[],events=[],scriptsAdded=[],requests=[];
 const $=id=>nodes[id]??={hidden:true,setAttribute(k,v){this[k]=String(v)},style:{removeProperty(key){delete this[key]}},
  offsetWidth:202,offsetHeight:240,classList:{toggle(k,v){this[k]=v},add(k){this[k]=true},remove(k){this[k]=false}},focus(){document.activeElement=this},replaceChildren(...children){this.children=children}};
 const document={
  hidden:false,addEventListener:(type,fn)=>listeners[type]=fn,querySelector:()=>({}),
  createElement:tag=>({tag,remove(){this.removed=true}}),head:{append:tag=>scriptsAdded.push(tag)}
 };
 class Player{
  constructor(frame,{events}){this.frame=frame;this.events=events;this.calls=[];players.push(this)}
  playVideo(){this.calls.push('play')}
  pauseVideo(){this.calls.push('pause')}
  getDuration(){return 240}
  getCurrentTime(){return 60}
  seekTo(...args){this.calls.push(args)}
  destroy(){this.calls.push('destroy')}
  state(data){this.events.onStateChange({data,target:this})}
  ready(){this.events.onReady({target:this})}
 }
 const window={YT:{Player},innerHeight:844,addEventListener(type,fn){if(type==='focus')listeners.focus=fn},removeEventListener(){}};
 const overlay=Object.assign($('backdrop'),{addEventListener(){},querySelector:()=>null});
 if(mobile){
  window.innerWidth=390;
  window.matchMedia=()=>({matches:false});
 }
 const callbacks=Object.fromEntries(['ready','playing','pause','progress','ended','error'].map(name=>[name,(...args)=>events.push([name,...args])]));
 const timers=new Set(),schedule=fn=>{timers.add(fn);return fn},clear=fn=>timers.delete(fn);
 const env={
  $,clean,ic:key=>key,getComputedStyle:()=>({getPropertyValue:()=>0}),window,document,videoIdentity,catalogVideos,catalogVideoInfo,orderVideoCandidates,services:{youtubeSearch},location:{origin:'https://sonexo.app'},
  app:{},cancelClick(){},resumeLanguage(){},
  limit:(n,min,max)=>Math.max(min,Math.min(n,max)),read:(k,fallback)=>store.get(k)??fallback,save:(k,v)=>store.set(k,v),
  setTimeout:schedule,clearTimeout:clear,setInterval:schedule,clearInterval:clear,
  fetch:(url,opts)=>{requests.push([new URL(url,'https://sonexo.app'),opts]);return fetch(url,opts)}
 };
 const {api,youtubeId,dismiss}=spanishModule(...Object.keys(env),scripts+'\nconst streaming=youtubePlayback;return {api:youtubePlayback,youtubeId,dismiss}')(...Object.values(env));
 return {api,youtubeId,$,window,document,listeners,overlay,dismiss,players,events,callbacks,requests,timers,scriptsAdded};
}

test('YouTube acepta enlaces HTTPS propios y rechaza hosts falsos, credenciales e identificadores inválidos',()=>{
 const {youtubeId}=setup();
 for(const link of [watch(video),'https://music.youtube.com/watch?list=a&v='+video,
  'https://youtu.be/'+video+'?t=35','https://www.youtube-nocookie.com/embed/'+video,'https://m.youtube.com/shorts/'+video])
  assert.equal(youtubeId(link),video,link);
 for(const link of [video,'http://youtu.be/'+video,'https://youtube.com.example/watch?v='+video,
  'https://youtube.com@evil.example/watch?v='+video,'https://user@youtu.be/'+video,
  'https://youtu.be:8080/'+video,watch('short'),watch(video+'!'),watch('x%2F123456789')])
  assert.equal(youtubeId(link),'',link);
});

test('El catálogo distingue artista y canción. Un enlace elegido se conserva solo para esa pista',()=>{
 const store=new Map(),{api}=setup({store});
 assert.equal(api.link({...track,artist:'COLDPLAY'}),watch(video));
 assert.equal(api.link({...track,artist:'Otro grupo'}),'');
 assert.equal(api.link({...track,title:'Yellow (Live)'}),'');
 assert.equal(api.assign(track,'https://example.org/'+custom),false);
 assert.equal(api.assign({...track,t:''},watch(custom)),false);
 assert.equal(api.assign(track,'https://youtu.be/'+custom),true);
 assert.equal(setup({store}).api.link(track),watch(custom));
 assert.equal(api.link(other),'');
});

test('La exportación reutiliza la selección manual, el catálogo y los resultados previos sin alterar el visor',async()=>{
 const {api,callbacks,requests,players}=setup({fetch:async()=>response(custom)});
 assert.equal(api.playlistVideo(track),video);
 assert.equal(api.playlistVideo(other),'');
 assert.equal(requests.length,0);
 await api.play(track,callbacks);
 await api.candidates(other);
 assert.equal(api.playlistVideo(other),custom);
 assert.equal(api.playlistVideo(track),video);
 api.assign(track,watch(custom));
 assert.equal(api.playlistVideo(track),custom);
 assert.equal(requests.length,1);
 assert.equal(players.length,1);
 assert.equal(api.url,watch(video));
 api.stop();
});

test('El reproductor visible informa duración completa, progreso, pausa y fin, y libera el iframe al cerrar',async()=>{
 const {api,callbacks,players,requests,$,events,timers}=setup();
 await api.play(track,callbacks);
 assert.equal(requests.length,0);
 const [p]=players,url=new URL(p.frame.src);
 assert.equal(url.origin+url.pathname,'https://www.youtube-nocookie.com/embed/'+video);
 assert.equal(url.searchParams.get('origin'),'https://sonexo.app');
 for(const key of ['controls','playsinline','enablejsapi','autoplay'])assert.equal(url.searchParams.get(key),'1');
 assert.equal($('youtubeDock').hidden,false);
 assert.equal($('youtubeOpen').href,watch(video));
 assert.equal(api.url,watch(video));
 p.ready();p.state(1);
 assert.deepEqual(events.slice(-2),[['playing'],['progress',.25,240]]);
 api.seek(.5);api.seek(2);api.seek(NaN);api.pause();p.state(2);api.resumeAudio();p.state(0);
 assert.deepEqual(p.calls,['play',[120,true],[240,true],'pause','play']);
 assert.deepEqual(events.slice(-2),[['pause'],['ended']]);
 api.stop();api.stop();
 assert.equal(p.calls.filter(x=>x==='destroy').length,1);
 assert.equal(timers.size,0);
 assert.equal(api.url,'');
 assert.equal($('youtubeDock').hidden,true);
 assert.deepEqual($('youtubeFrame').children,[]);
});

test('Al ocultar la app se pausa el video y el bloqueo de autoplay deja la reproducción manual disponible',async()=>{
 const {api,callbacks,players,document,listeners,overlay,events}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 p.ready();p.events.onAutoplayBlocked();
 assert.equal(events.at(-1)[0],'ready');
 document.hidden=true;listeners.visibilitychange();api.resumeAudio();
 document.hidden=false;overlay.hidden=false;api.resumeAudio();p.state(1);
 assert.deepEqual(p.calls,['play','pause','pause']);
 assert(!events.some(([name])=>name==='playing'));
 api.stop();
});

test('Busca por artista, canción y MBID, reutiliza el resultado y comunica las restricciones sin pasar a fragmentos',async()=>{
 const {api,callbacks,players,requests,events}=setup({fetch:async()=>response(custom)});
 await api.play(other,callbacks);
 const [[url,options]]=requests;
 assert.equal(url.pathname,'/api/youtube');
 assert.deepEqual(Object.fromEntries(url.searchParams),{artist:other.artist,title:other.title,mbid:other.a.ids.otra,details:'1',search:'1'});
 assert.equal(options.credentials,'omit');
 assert.equal(api.url,watch(custom));
 assert.equal(api.allowPreviewFallback,false);
 await players[0].events.onError({data:150});
 assert.equal(events.at(-1)[0],'error');
 assert.match(events.at(-1)[1],/YouTube/);
 assert.equal(events.at(-1)[2],'embed');
 assert.equal(requests.length,2);
 assert.equal(requests[1][0].searchParams.get('exclude'),custom);
 assert.equal(players.length,1);
 assert.equal((await api.candidates(other))[0].id,custom);
 assert.equal(requests.length,2);
 api.stop();
});

test('Una búsqueda fallida o un identificador malformado no cargan el reproductor',async()=>{
 for(const fetch of [async()=>response(null),async()=>response('https://example.org'),async()=>{throw Error('red')}]){
  const {api,callbacks,players,timers,$}=setup({fetch});
  await assert.rejects(api.play(other,callbacks),/YouTube/);
  assert.equal(players.length,0);
  assert.equal($('youtubeDock').hidden,true);
  assert.equal(timers.size,0);
 }
});

test('La búsqueda y la API empiezan juntas. Un toque inicia UNSTARTED aunque ya muestre la URL',async()=>{
 let finish;
 const {api,callbacks,window,requests,players,scriptsAdded,timers,events}=setup({
  youtubeSearch:true,fetch:()=>new Promise(resolve=>finish=resolve)
 });
 const sdk=window.YT;delete window.YT;
 const starting=api.play(track,callbacks);
 assert.equal(requests.length,1);assert.equal(scriptsAdded.length,1);
 window.YT=sdk;window.onYouTubeIframeAPIReady();
 assert.equal(players.length,0);
 finish(response(custom));await starting;
 const [p]=players;
 assert.equal(new URL(p.frame.src).searchParams.get('autoplay'),'1');
 p.getVideoUrl=()=>watch(custom);
 p.getPlayerState=()=>-1;
 p.unMute=()=>p.calls.push('sound');
 p.loadVideoById=id=>p.calls.push(['load',id]);
 p.state(3);p.state(2);p.events.onAutoplayBlocked();
 assert.deepEqual(events,[]);
 p.ready();
 api.resumeAudio();
 assert.deepEqual(p.calls,['sound',['load',custom]]);
 assert.equal(requests.length,1);assert.equal(players.length,1);
 p.state(1);api.stop();assert.equal(timers.size,0);
});

test('El SDK se puede reintentar tras un error y cerrar durante la carga no abre un video tardío',async()=>{
 const {api,callbacks,window,scriptsAdded,players,timers}=setup();
 const sdk=window.YT;delete window.YT;
 const first=api.play(track,callbacks);
 await flush();
 assert.equal(scriptsAdded[0].src,'https://www.youtube.com/iframe_api');
 scriptsAdded[0].onerror();
 await assert.rejects(first,/YouTube/);
 assert(scriptsAdded[0].removed);
 const second=api.play(track,callbacks);
 await flush();
 assert.equal(scriptsAdded.length,2);
 api.stop();window.YT=sdk;window.onYouTubeIframeAPIReady();await second;
 assert.equal(players.length,0);
 assert.equal(timers.size,0);
});

test('Las búsquedas y los eventos de una pista anterior no interrumpen la siguiente',async()=>{
 let resolve;
 const {api,callbacks,players,events,requests,timers}=setup({fetch:()=>new Promise(done=>resolve=done)});
 const pending=api.play(other,callbacks);
 await api.play(track,callbacks);
 assert(requests[0][1].signal.aborted);
 resolve(response(custom));await pending;
 assert.equal(players.length,1);
 assert.equal(api.link(other),'');
 assert.equal(api.url,watch(video));
 const [old]=players;
 old.ready();old.state(1);
 await api.play(track,callbacks);
 events.length=0;
 old.ready();old.state(0);old.state(1);old.events.onError({data:101});old.events.onAutoplayBlocked();
 assert.deepEqual(events,[]);
 assert.deepEqual(old.calls,['play','destroy']);
 api.stop();
 assert.equal(timers.size,0);
});

test('Un video que carga sin avanzar ofrece una salida, sin confundir la espera con una pausa',async()=>{
 const {api,callbacks,players,timers,events}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 p.ready();p.state(3);
 const [alarm]=timers;
 p.state(3);
 assert.equal(timers.size,1);
 assert(timers.has(alarm));
 alarm();await flush();
 assert.equal(events.at(-1)[0],'error');
 assert.match(events.at(-1)[1],/directamente en YouTube/);
 assert.equal(api.link(track),watch(video));
 api.stop();
});

test('Los bloqueos de autoplay, el inicio de la canción y las pausas cancelan la espera de YouTube',async()=>{
 const {api,callbacks,players,timers}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 p.ready();p.events.onAutoplayBlocked();
 assert.equal(timers.size,0);
 api.resumeAudio();
 assert.equal(timers.size,1);
 p.state(1);p.state(2);
 assert.equal(timers.size,0);
 p.state(3);api.pause();
 assert.equal(timers.size,0);
 api.stop();
});

test('Avanza por alternativas únicas al recibir restricciones y descarta los eventos de visores anteriores',async()=>{
 const {api,callbacks,players,events,requests,timers}=setup({fetch:async()=>({
  ok:true,json:async()=>({id:custom,alternatives:[custom,'x',video,'another_id2']})
 })});
 await api.play(other,callbacks);
 const first=players[0];
 first.ready();first.events.onError({data:101});
 assert.equal(api.url,watch(video));assert.equal(players.length,2);
 assert.equal(first.calls.at(-1),'destroy');first.state(0);first.events.onError({data:101});
 assert(!events.some(([type])=>type==='error'||type==='ended'));
 assert.deepEqual((await api.candidates(other)).map(row=>row.id),[custom,video,'another_id2']);
 players[1].events.onError({data:100});
 assert.equal(players.length,3);
 assert.equal(api.url,watch('another_id2'));
 players[2].ready();players[2].state(1);
 await api.play(other,callbacks);
 assert.equal(requests.length,1);assert.equal(api.url,watch('another_id2'));
 api.stop();assert.equal(timers.size,0);
});

test('Si el vídeo incluido falla, busca otra edición en el servidor una sola vez y permite cancelar',async()=>{
 let resolve;
 const {api,callbacks,players,requests,events}=setup({fetch:()=>new Promise(done=>resolve=done)});
 await api.play(track,callbacks);
 players[0].events.onError({data:150});
 const owner={},pending=api.candidates(track,owner);
 assert.equal(requests.length,1);
 api.cancelCandidates(owner);assert(!requests[0][1].signal.aborted);
 api.stop();assert(requests[0][1].signal.aborted);
 resolve(response(custom));await pending;
 assert.equal(players.length,1);assert.equal(events.filter(([type])=>type==='error').length,0);
 assert.equal(api.link(track),watch(video));
});

test('Un error de identificación de página no inicia reintentos de otros videos',async()=>{
 const {api,callbacks,players,requests,events}=setup();
 await api.play(track,callbacks);
 players[0].events.onError({data:153});
 assert.equal(requests.length,0);assert.match(events.at(-1)[1],/identificar/);
 api.stop();
});

test('Drake conserva una segunda edición si el canal restringe el videoclip principal',async()=>{
 const {api,callbacks,players,requests}=setup();
 const song={artist:'Drake',title:'God’s Plan',t:'God’s Plan',a:{}};
 await api.play(song,callbacks);
 assert.equal(api.url,watch('xpVfcZ0ZcFM'));
 players[0].events.onError({data:150});
 assert.equal(players.length,2);
 assert.equal(api.link(song),watch('xpVfcZ0ZcFM'));
 assert.equal(api.url,watch('FrsOnNxIrg8'));
 assert.equal(requests.length,0);
 api.stop();
});

test('Ante una espera a cero, la lista de otras versiones se puede consultar sin iniciarlas',async()=>{
 const {api,callbacks,players,timers,requests,events}=setup({fetch:async()=>response(custom)});
 await api.play(track,callbacks);
 players[0].ready();players[0].state(3);
 assert.equal(api.buffering,true);
 assert.match(events.at(-1)[1],/Cargando video/);
 const [alarm]=timers;alarm();await flush();
 assert.equal(requests.length,0);assert.equal(api.issue(track).reason,'stall');
 assert.deepEqual((await api.candidates(track)).map(row=>row.id),[custom,video]);
 assert.equal(requests.length,1);
 assert.equal(players.length,1);assert.equal(api.url,'');
 assert(!api.buffering);assert.equal(events.at(-1)[0],'error');
 api.stop();
});

test('La lista reúne enlaces manuales, API, catálogo y reserva sin crear reproductores ni aceptar URLs del servidor',async()=>{
 const song={artist:'Drake',title:'God’s Plan',t:'God’s Plan',a:{}};
 const {api,players,requests,scriptsAdded}=setup({fetch:async()=>({ok:true,json:async()=>({
  id:custom,alternatives:[video,'inválido',custom],
  candidates:[{id:video,title:'  Video oficial ',channel:'  Canal ',url:'https://example.org'},
   {id:custom,title:{text:'Falso'}},{id:'unknown1234',title:'Intruso'}]
 })})});
 assert.equal(api.assign(song,watch(custom)),true);
 assert.equal(api.choose(song,'unknown1234'),false);
 assert.equal(requests.length,0);
 const items=await api.candidates(song);
 assert.deepEqual(items.map(item=>item.id),[custom,video,'xpVfcZ0ZcFM','FrsOnNxIrg8']);
 assert.deepEqual(items[0],{id:custom,title:song.title,channel:'',url:watch(custom)});
 assert.deepEqual(items[1],{id:video,title:'Video oficial',channel:'Canal',url:watch(video)});
 assert.deepEqual(await api.candidates(song),items);
 assert.equal(requests.length,1);assert.equal(players.length,0);assert.equal(scriptsAdded.length,0);
});

test('Una selección es temporal y espera otra elección tras un segundo error',async()=>{
 const store=new Map();
 const {api,players,callbacks,timers}=setup({store,fetch:async()=>({ok:true,json:async()=>({
  id:custom,alternatives:[video,'another_id2']
 })})});
 await api.candidates(other);
 assert.equal(api.choose(other,video),true);
 api.stop();
 await api.play(other,callbacks);assert.equal(api.url,watch(video));
 players.at(-1).ready();players.at(-1).state(1);
 await api.play(other,callbacks);assert.equal(api.url,watch(custom));
 players.at(-1).events.onError({data:100});
 assert.deepEqual(api.failedIds(other),[custom]);
 assert.deepEqual(api.failedIds(track),[]);
 assert.equal(api.choose(other,'another_id2'),true);
 await api.play(other,callbacks);
 assert.equal(api.url,watch('another_id2'));
 players.at(-1).events.onError({data:150});
 assert.equal(api.url,'');assert.equal(players.length,4);
 assert.deepEqual(api.failedIds(other),[custom,'another_id2']);
 assert.equal(store.size,0);
 api.stop();assert.equal(timers.size,0);
});

test('Affinity Loop prepara una sola búsqueda y el SDK, sin otro iframe, cuando se solicita',async()=>{
 const {api,requests,window,players,scriptsAdded,timers,$}=setup({fetch:async()=>response(custom)});
 const sdk=window.YT;delete window.YT;
 const first=api.prepare(other),second=api.prepare(other);
 assert.equal(first,second);
 const list=api.candidates(other);
 await flush();
 assert.equal(requests.length,1);assert.equal(scriptsAdded.length,1);
 window.YT=sdk;window.onYouTubeIframeAPIReady();
 assert.equal(await first,true);assert.equal((await list)[0].id,custom);
 assert.equal(players.length,0);assert.equal($('youtubeDock').hidden,true);
 await api.prepare(other);
 assert.equal(requests.length,1);assert.equal(scriptsAdded.length,1);assert.equal(timers.size,0);
});

test('Una preparación se puede cancelar, compartir con la lista o transferir al inicio de reproducción',async()=>{
 let resolve;
 const {api,requests,callbacks,players,timers}=setup({fetch:()=>new Promise(done=>resolve=done)});
 const abandoned=api.prepare(other);
 api.cancelPreparation();assert(requests[0][1].signal.aborted);
 resolve(response(custom));assert.equal(await abandoned,false);
 assert.equal(api.link(other),'');
 const active=api.prepare(other);
 api.stop(other);
 const now=api.play(other,callbacks);
 assert.equal(requests.length,2);
 assert(!requests[1][1].signal.aborted);
 resolve(response(video));await Promise.all([now,active]);
 assert.equal(api.url,watch(video));assert.equal(players.length,1);
 const next={...other,title:'Otro tema'};
 const pending=api.prepare(next);
 const list=api.candidates(next);
 api.cancelPreparation();assert(!requests[2][1].signal.aborted);
 resolve(response(custom));await pending;
 assert.equal((await list)[0].id,custom);assert.equal(api.url,watch(video));
 api.stop();assert.equal(timers.size,0);
});

test('No hay preparación especulativa con ahorro de datos, conexión ausente o pestaña oculta',async()=>{
 const {api,window,document,requests,scriptsAdded}=setup();
 window.navigator={connection:{saveData:true}};
 assert.equal(await api.prepare(other),false);
 window.navigator={onLine:false};
 assert.equal(await api.prepare(other),false);
 window.navigator={};document.hidden=true;
 assert.equal(await api.prepare(track),false);
 assert.equal(requests.length,0);assert.equal(scriptsAdded.length,0);
});

test('Un bloqueo de autoplay sigue esperando al usuario aunque lleguen estados de carga tardíos',async()=>{
 const {api,callbacks,players,timers,events,requests}=setup();
 callbacks.blocked=()=>events.push(['blocked']);
 await api.play(track,callbacks);
 const [p]=players;
 p.ready();p.events.onAutoplayBlocked();p.state(3);p.state(2);
 assert.equal(events.at(-2)[0],'blocked');assert.match(events.at(-1)[1],/Pulsa/);
 assert.equal(timers.size,0);assert.equal(requests.length,0);assert.deepEqual(api.failedIds(track),[]);
 p.state(1);assert.equal(events.at(-2)[0],'playing');
 api.stop();assert.equal(timers.size,0);
});

test('Un iframe debe superar la mitad visible antes de cargar el video y antes de reproducir',async()=>{
 const {api,callbacks,document,window,players,listeners,timers,$}=setup();
 let left=200,check;
 Object.assign(window,{innerWidth:300,innerHeight:400,IntersectionObserver:class{
  constructor(fn){check=fn}observe(){}disconnect(){check=null}
 }});
 document.hidden=true;
 await api.play(track,callbacks);
 const [frame]=$('youtubeFrame').children;
 assert.equal(frame.src,undefined);assert.equal(players.length,0);
 frame.getBoundingClientRect=()=>({left,top:0,right:left+200,bottom:200,width:200,height:200});
 document.hidden=false;listeners.visibilitychange();
 assert.equal(frame.src,undefined);assert.equal(players.length,0);
 left=190;check();assert.equal(players.length,1);assert.equal(check,null);
 left=201;players[0].ready();assert.deepEqual(players[0].calls,[]);
 left=0;check();assert.deepEqual(players[0].calls,['play']);assert.equal(check,null);
 api.stop();assert.equal(timers.size,0);
});

test('El visor se conserva al acabar un video o elegir otro, sin adelantar el cambio en el loop',async()=>{
 const {api,callbacks,players,events,timers,requests}=setup({fetch:async()=>response(custom)});
 await api.play(track,callbacks);
 const [p]=players;
 let actual=video;
 p.getVideoUrl=()=>watch(actual);
 p.loadVideoById=id=>p.calls.push(['load',id]);
 p.ready();p.state(1);
 await api.prepare(other);
 assert.deepEqual(p.calls,['play']);assert.equal(api.url,watch(video));assert.equal(players.length,1);
 p.state(0);api.stop(other);await api.play(other,callbacks);
 assert.deepEqual(p.calls,['play',['load',custom]]);
 assert.equal(api.url,watch(custom));assert.equal(players.length,1);assert.equal(requests.length,1);
 assert.match(p.frame.title,/Otra/);
 events.length=0;
 p.state(0);p.state(1);
 assert.deepEqual(events,[]);
 actual=custom;p.state(1);assert.equal(events.at(-2)[0],'playing');
 api.stop(track);await api.play(track,callbacks);
 assert.equal(players.length,1);assert.deepEqual(p.calls.at(-1),['load',video]);
 api.stop();assert.equal(timers.size,0);assert.equal(p.calls.at(-1),'destroy');
});

test('El visor se libera al abandonar el relevo y se sustituye si el SDK no acepta el siguiente ID',async()=>{
 for(const abandon of [true,false]){
  const {api,callbacks,players,timers,$}=setup();
  await api.play(track,callbacks);
  const [p]=players;
  p.loadVideoById=()=>{throw Error('Fallo del SDK')};
  p.ready();p.state(1);p.state(0);api.stop(track);
  if(abandon)await flush();else await api.play(track,callbacks);
  assert.equal(players.length,abandon?1:2);assert.equal(p.calls.at(-1),'destroy');
  assert.equal($('youtubeDock').hidden,abandon);
  api.stop();assert.equal(timers.size,0);
 }
});

test('Afinidad móvil permite iniciar el video con la ficha abierta y lo devuelve al reproductor al cerrar',async()=>{
 const {api,callbacks,players,$,overlay,dismiss}=setup({mobile:true});
 overlay.hidden=false;
 overlay.querySelector=selector=>selector==='[data-panel-video]'?$('affinityDetail'):null;
 await api.play(track,callbacks);
 assert.equal(overlay.hidden,false);
 assert.equal(players.length,1);
 assert.equal($('panel')['aria-modal'],'false');
 assert.equal($('youtubeDock').classList.inPlayer,false);
 players[0].ready();players[0].state(1);
 dismiss();
 assert.equal(overlay.hidden,true);
 assert.equal($('youtubeDock').classList.inPlayer,true);
 assert.deepEqual(players[0].calls,['play']);
 api.stop();
});

for(const mobile of [false,true])test('Cerrar un panel reanuda el inicio pendiente en '+(mobile?'móvil':'escritorio'),async()=>{
 const {api,callbacks,players,window,overlay,timers}=setup({mobile});
 let panel;
 window.MutationObserver=class{
  constructor(fn){panel=fn}observe(){}disconnect(){panel=null}
 };
 overlay.hidden=false;await api.play(track,callbacks);
 assert.equal(players.length,0);
 overlay.hidden=true;panel();assert.equal(players.length,1);assert.equal(panel,null);
 overlay.hidden=false;players[0].ready();
 const late=panel;
 api.stop();assert.equal(panel,null);assert.equal(timers.size,0);
 overlay.hidden=true;late();assert.deepEqual(players[0].calls,['destroy']);
});

test('Un bloqueo espera un toque en Reproducir con sonido sin intentar reproducir en silencio',async()=>{
 const {api,callbacks,players,$,timers,events}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 p.mute=()=>p.calls.push('mute');p.unMute=()=>p.calls.push('sound');
 p.ready();p.events.onAutoplayBlocked();
 assert.deepEqual(p.calls,['sound','play']);
 assert.equal($('youtubeSound').hidden,false);
 assert.match(events.at(-1)[1],/Reproducir con sonido/);
 assert.equal(timers.size,0);
 $('youtubeSound').onclick();
 assert.deepEqual(p.calls,['sound','play','sound','play']);
 p.state(1);
 assert.equal($('youtubeSound').hidden,true);
 assert.equal($('youtubeOpen').hidden,false);
 api.stop();assert.equal(timers.size,0);
});

test('El bloqueo anterior a onReady permite un gesto en Play sin recrear el visor',async()=>{
 const {api,callbacks,players,timers,events}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 p.mute=()=>p.calls.push('mute');p.unMute=()=>p.calls.push('sound');
 p.loadVideoById=id=>p.calls.push(['load',id]);
 p.events.onAutoplayBlocked();p.ready();
 p.events.onAutoplayBlocked();p.events.onAutoplayBlocked();
 assert.deepEqual(p.calls,[]);
 assert.equal(timers.size,0);assert.match(events.at(-1)[1],/Pulsa/);
 api.resumeAudio();
 assert.deepEqual(p.calls.slice(-2),['sound',['load',video]]);
 assert.equal(players.length,1);p.state(1);assert.equal(events.at(-2)[0],'playing');
 api.stop();assert.equal(timers.size,0);
});

test('Un 3 → 2 inicial no puede cancelar la vigilancia ni repetir Play indefinidamente',async()=>{
 const {api,callbacks,players,timers,events}=setup();
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(3);p.state(2);
 assert.equal(timers.size,1);
 assert.deepEqual(p.calls,['play','play']);
 p.state(2);assert.equal(timers.size,0);assert.match(events.at(-1)[1],/Pulsa/);
 p.state(3);p.state(2);assert.deepEqual(p.calls,['play','play']);
 api.stop();
});

test('Un toque dentro del reproductor bloqueado reanuda la vigilancia de la carga',async()=>{
 const {api,callbacks,players,timers,document}=setup();
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.events.onAutoplayBlocked();
 document.activeElement=p.frame;
 p.state(3);assert.equal(timers.size,1);
 p.state(1);p.state(2);assert.equal(timers.size,0);
 api.stop();
});

test('No duplica el arranque nativo ni reanuda una pausa explícita al cargar',async()=>{
 for(const state of [1,3,-1]){
  const {api,callbacks,players,timers}=setup();
  await api.play(track,callbacks);
  const [p]=players;
  p.getPlayerState=()=>state;p.ready();
  if(state===-1){api.pause();p.state(2)}
  const kick=[...timers].at(-1);
  if(kick)kick();
  assert.ok(!p.calls.includes('play'));
  api.stop();assert.equal(timers.size,0);
 }
});

test('Una búsqueda pendiente conserva un único visor pausado y cerrarlo también cancela la consulta',async()=>{
 let resolve;
 const {api,callbacks,players,timers,requests}=setup({fetch:()=>new Promise(r=>resolve=r)});
 await api.play(track,callbacks);
 const [p]=players;
 p.loadVideoById=id=>p.calls.push(['load',id]);
 p.ready();p.state(1);
 const wait=api.play(other,callbacks);
 assert.equal(p.calls.at(-1),'pause');
 api.stop();assert.equal(p.calls.at(-1),'destroy');assert.ok(requests[0][1].signal.aborted);
 resolve(response(custom));await wait;
 assert.equal(players.length,1);assert.equal(timers.size,0);
});

test('Una pausa antes de onReady permite volver con Play sin reproducir a escondidas',async()=>{
 const {api,callbacks,players,events,timers}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 api.pause();p.ready();
 assert.deepEqual(p.calls,['pause']);assert.equal(timers.size,0);
 assert.equal(events.at(-1)[0],'ready');assert.match(events.at(-1)[1],/Pulsa/);
 api.resumeAudio();assert.equal(p.calls.at(-1),'play');
 api.stop();assert.equal(timers.size,0);
});

test('PLAYING con duración desconocida o reloj congelado tampoco queda esperando',async()=>{
 for(const [duration,time] of [[0,0],[185,.12],[200,40]]){
  const {api,callbacks,players,timers,events}=setup();
  await api.play(track,callbacks);
  const [p]=players;
  p.getDuration=()=>duration;p.getCurrentTime=()=>time;
  p.ready();p.state(1);
  const [tick]=timers;tick();
  assert.equal(api.buffering,true);
  const alarm=[...timers].find(f=>f!==tick);
  timers.delete(alarm);alarm();await flush();
  assert.equal(events.at(-1)[0],'error');
  assert.equal(events.at(-1)[2],'stall');assert.equal(timers.size,0);
 }
});

test('El avance del reloj cancela el aviso de atasco y un segundo atasco se vigila',async()=>{
 const {api,callbacks,players,timers}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 let time=0;
 p.getCurrentTime=()=>time;
 p.ready();p.state(1);
 const [tick]=timers;tick();assert(api.buffering);
 time=1;tick();assert(!api.buffering);
 tick();assert(api.buffering);
 p.state(2);assert.equal(timers.size,0);
 api.stop();
});

test('YouTube arranca con sonido incluso si hereda el silencio o el volumen cero',async()=>{
 for(const muted of [true,false]){
  const {api,callbacks,players,$,timers}=setup();
  await api.play(track,callbacks);
  const [p]=players;
  let silent=muted,vol=muted?65:0;
  p.isMuted=()=>silent;p.unMute=()=>silent=false;
  p.getVolume=()=>vol;p.setVolume=v=>vol=v;p.getPlayerState=()=>1;
  p.ready();p.state(1);
  assert(!silent);assert.equal(vol,muted?65:55);
  assert.equal($('youtubeSound').hidden,true);
  // El botón del iframe sigue pudiendo silenciar la reproducción a voluntad.
  silent=true;
  const [tick]=timers;tick();
  assert(silent);assert.equal($('youtubeSound').hidden,false);
  $('youtubeSound').onclick();tick();
  assert(!silent);assert.equal($('youtubeSound').hidden,true);
  api.stop();assert.equal(timers.size,0);
 }
});

test('Un inicio forzado en silencio se pausa hasta que el navegador acepta la orden del usuario',async()=>{
 const {api,callbacks,players,$,events,timers}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 let muted=true,allowed=false;
 p.isMuted=()=>muted;p.unMute=()=>{if(allowed)muted=false};
 p.ready();p.state(1);p.state(2);
 assert.equal(p.calls.at(-1),'pause');
 assert.equal(events.some(([name])=>name==='playing'),false);
 assert.equal($('youtubeSound').hidden,false);
 assert.equal(timers.size,0);
 allowed=true;
 $('youtubeSound').onclick();p.state(1);
 assert.equal(p.calls.at(-1),'play');
 assert.equal(muted,false);assert.equal($('youtubeSound').hidden,true);
 assert.equal(events.at(-2)[0],'playing');
 api.stop();
});

test('Al cambiar de canción con el mismo iframe se activa el sonido antes de cargar el nuevo video',async()=>{
 const {api,callbacks,players}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 p.unMute=()=>p.calls.push('sound');
 p.loadVideoById=id=>p.calls.push(['load',id]);
 p.ready();p.state(1);
 const next={artist:'Drake',title:"God's Plan",t:"God's Plan",a:{}};
 await api.play(next,callbacks);
 assert.equal(players.length,1);
 assert.deepEqual(p.calls,['sound','play','sound',['load','xpVfcZ0ZcFM']]);
 api.stop();
});

test('La primera respuesta en pausa del SDK recibe la orden de inicio aunque no envíe el evento 2',async()=>{
 const {api,callbacks,players,timers}=setup();
 await api.play(track,callbacks);
 const [p]=players;
 p.getPlayerState=()=>2;p.ready();
 const kick=[...timers].at(-1);kick();
 assert.deepEqual(p.calls,['play']);
 api.stop();assert.equal(timers.size,0);
});

test('Sin aviso de bloqueo, un video sin iniciar pide un toque sin perder el iframe ni marcarlo fallido',async()=>{
 for(const state of [-1,2,5]){
  const {api,callbacks,players,timers,events,$}=setup();
  await api.play(track,callbacks);
  const [p]=players;
  p.getPlayerState=()=>state;
  p.ready();
  const kick=[...timers].at(-1);kick();
  const check=[...timers].at(-1);check();
  assert.deepEqual(p.calls,['play']);
  assert.equal(timers.size,0);
  assert.equal($('youtubeSound').hidden,false);
  assert.equal($('youtubeDock').hidden,false);
  assert.equal(api.issue(track),null);
  assert.deepEqual(api.failedIds(track),[]);
  assert.match(events.at(-1)[1],/Reproducir con sonido/);
  $('youtubeSound').onclick();
  p.state(1);
  assert.equal(players.length,1);
  assert.equal($('youtubeSound').hidden,true);
  assert.equal(events.at(-2)[0],'playing');
  api.stop();assert.equal(timers.size,0);
 }
});

test('Cada toque de sonido en el mismo video preparado pide Play sin recargar el identificador',async()=>{
 for(const state of [2,5]){
  const {api,callbacks,players,timers,$}=setup();
  await api.play(track,callbacks);
  const [p]=players;
  p.getPlayerState=()=>state;
  p.unMute=()=>p.calls.push('sound');
  p.loadVideoById=()=>p.calls.push('load');
  p.ready();p.events.onAutoplayBlocked();
  $('youtubeSound').onclick();
  assert.equal($('youtubeSound').hidden,false);
  $('youtubeSound').onclick();
  assert.deepEqual(p.calls,['sound','sound','play','sound','play']);
  p.state(1);
  assert.equal($('youtubeSound').hidden,true);
  api.stop();assert.equal(timers.size,0);
 }
});

test('Si el dispositivo impide consultar o cambiar el volumen, sigue disponible el inicio con sonido',async()=>{
 for(const method of ['getVolume','setVolume','isMuted','unMute']){
  const {api,callbacks,players,timers,events,$}=setup();
  await api.play(track,callbacks);
  const [p]=players;
  let volume=method==='setVolume'?0:55;
  p.getVolume=()=>volume;
  p[method]=()=>{throw Error('Volumen físico')};
  p.ready();
  assert.equal(p.calls.at(-1),'play');
  assert.equal(api.buffering,true);
  p.state(1);
  if(!volume){
   assert.equal($('youtubeSound').hidden,false);
   assert.equal(p.calls.at(-1),'pause');
   volume=50;$('youtubeSound').onclick();p.state(1);
  }
  assert.equal(events.at(-2)[0],'playing');
  api.stop();assert.equal(timers.size,0);
 }
});

test('La pausa inicial al reutilizar el iframe pide un gesto y no confunde buffering con bloqueo',async()=>{
 for(const state of [2,3]){
  const {api,callbacks,players,timers,$}=setup({fetch:async()=>response(custom)});
  await api.play(track,callbacks);
  const [p]=players;
  p.ready();p.state(1);
  p.loadVideoById=id=>p.calls.push(['load',id]);
  p.getPlayerState=()=>state;
  await api.play(other,callbacks);
  const check=[...timers].at(-1);check();
  assert.equal(players.length,1);
  assert.equal($('youtubeSound').hidden,state===3);
  assert.equal(api.buffering,state===3);
  assert.equal(api.issue(other),null);
  api.stop();assert.equal(timers.size,0);
 }
});

test('Un toque en Play concede un nuevo plazo y un error tardío no retira el video nuevo',async()=>{
 const {api,callbacks,players,timers}=setup({fetch:async()=>response(custom)});
 await api.play(track,callbacks);
 const [p]=players;
 p.getVideoUrl=()=>watch(video);p.loadVideoById=id=>p.calls.push(['load',id]);
 p.ready();p.state(3);
 const [initial]=timers;
 api.resumeAudio();assert(!timers.has(initial));assert(api.buffering);
 p.state(1);
 await api.play(other,callbacks);
 p.events.onError({data:150,target:p});
 assert.equal(api.url,watch(custom));assert.deepEqual(api.failedIds(other),[]);
 api.stop();assert.equal(timers.size,0);
});

test('La búsqueda descarta las dos ediciones agotadas sin perder enlaces ni bloquear una reasignación',async()=>{
 const song={artist:'Wham!',title:'Last Christmas',t:'Last Christmas',a:{}};
 const {api,callbacks,players,requests}=setup({fetch:async()=>response(custom)});
 await api.play(song,callbacks);
 const first=api.url;
 players.at(-1).events.onError({data:150});
 assert(api.choose(song,'STuLEs-QOi4'));await api.play(song,callbacks);
 await players.at(-1).events.onError({data:101});await flush();
 assert((await api.candidates(song)).some(row=>row.id===custom));
 assert.equal(requests.length,1);
 assert.equal(requests[0][0].searchParams.get('exclude'),'E8gmARGvPlI,STuLEs-QOi4');
 assert.equal(api.url,'');
 assert.equal(api.assign(song,first),true);
 await api.play(song,callbacks);assert.equal(api.url,first);
 api.stop();
});

test('Una falla de identidad permite solicitar el reproductor estándar solo tras el reintento',async()=>{
 const {api,callbacks,players}=setup();
 await api.play(track,callbacks);
 assert.equal(players[0].frame.referrerPolicy,'strict-origin-when-cross-origin');
 players[0].events.onError({data:153});
 assert.equal(api.issue(track).code,153);assert.equal(api.issue(other),null);
 assert.equal(api.retry(track),true);
 await api.play(track,callbacks);
 assert.equal(new URL(players[1].frame.src).origin,'https://www.youtube.com');
 assert.equal(api.issue(track),null);
 api.stop();
 await api.play(track,callbacks);
 assert.equal(new URL(players[2].frame.src).origin,'https://www.youtube-nocookie.com');
 api.stop();
});

test('Si el host estándar repite el error 153, el segundo reintento busca opciones y conserva el enlace externo',async()=>{
 const {api,callbacks,players,requests}=setup({fetch:async()=>response(custom)});
 await api.play(track,callbacks);
 players[0].events.onError({data:153});
 assert.equal(requests.length,0);
 assert(api.retry(track));
 await api.play(track,callbacks);
 players[1].events.onError({data:153});
 assert.equal(api.issue(track).standard,true);
 assert.deepEqual(api.failedIds(track),[video]);
 assert.equal(api.url,'');
 assert(api.retry(track));
 const rows=await api.candidates(track,{},true);
 assert.deepEqual(rows.map(row=>row.url),[watch(custom),watch(video)]);
 assert.equal(requests[0][0].searchParams.get('exclude'),video);
 assert.equal(players.length,2);
 await api.play(track,callbacks);
 assert.equal(api.url,watch(custom));
 assert.equal(new URL(players[2].frame.src).origin,'https://www.youtube-nocookie.com');
 api.stop();
});

test('Volver a buscar conserva las sugerencias seleccionables si se corta la red',async()=>{
 let first=true;
 const {api,callbacks,players,requests}=setup({fetch:async()=>{
  if(!first)throw Error('Sin conexión');
  first=false;
  return {ok:true,json:async()=>({id:null,suggestions:[{id:custom,title:'Otra (Live)',channel:'Grupo'},{id:video,title:'Otra'}]})};
 }});
 await api.play(other,callbacks);
 players[0].events.onError({data:150});
 assert.equal(api.url,watch(video));
 await players[1].events.onError({data:150});
 const before=await api.candidates(other);
 assert(api.retry(other));
 assert.deepEqual(await api.candidates(other,{},true),before);
 assert.equal(requests.length,3);assert.equal(players.length,2);
 assert(api.choose(other,custom));
 await api.play(other,callbacks);
 assert.equal(api.url,watch(custom));
 api.stop();
});

test('Una búsqueda vacía se puede repetir y un MBID malformado no impide buscar por título',async()=>{
 const invalid={...other,a:{ids:{otra:'1111'}}};
 let attempt=0;
 const {api,callbacks,requests}=setup({fetch:async()=>response(attempt++?custom:null)});
 await assert.rejects(api.play(invalid,callbacks),/YouTube/);
 assert.equal(api.issue(invalid).reason,'noMatch');
 assert(!requests[0][0].searchParams.has('mbid'));
 assert(api.retry(invalid));
 await api.play(invalid,callbacks);
 assert.equal(api.url,watch(custom));assert.equal(requests.length,2);
 api.stop();
});

test('El catálogo integrado reconoce Moves incluso cuando el servicio de búsqueda falla',async()=>{
 const {api,callbacks,requests}=setup();
 await api.play({artist:'Shubh',title:'Moves',t:'Moves',a:{}},callbacks);
 assert.equal(requests.length,0);assert.equal(api.url,watch('raaqmralEZw'));
 api.stop();
});

test('En móvil el video empieza en la portada y conserva el tamaño elegido al cambiar de pista',async()=>{
 const {api,callbacks,players,$,document}=setup({mobile:true});
 const dock=$('youtubeDock'),expand=$('youtubeMaximize');
 await api.play(track,callbacks);
 assert.equal(dock.classList.inPlayer,true);
 assert.equal(expand.hidden,false);
 assert.equal(expand['aria-label'],'Ampliar video');
 assert.equal(document.activeElement,undefined);
 const [p]=players;
 p.loadVideoById=id=>p.calls.push(['load',id]);
 p.ready();p.state(1);
 expand.onclick();
 const next={artist:'Drake',title:"God's Plan",t:"God's Plan",a:{}};
 await api.play(next,callbacks);
 assert.equal(dock.classList.inPlayer,false);
 assert.equal(expand.hidden,true);
 assert.equal(players.length,1);
 assert.deepEqual(p.calls.at(-1),['load','xpVfcZ0ZcFM']);
 api.stop();
 await api.play(track,callbacks);
 assert.equal(dock.classList.inPlayer,true);
 assert.equal(expand.hidden,false);
 api.stop();
});

test('Minimizar y ampliar mantienen el mismo iframe, reloj y sonido sin enviar órdenes al SDK',async()=>{
 for(const muted of [false,true]){
  const {api,callbacks,players,$,document,events,timers}=setup({mobile:true});
  await api.play(track,callbacks);
  const [p]=players;
  let silent=false,t=60;
  p.isMuted=()=>silent;p.unMute=()=>{silent=false;p.calls.push('unmute')};
  p.getCurrentTime=()=>t;
  p.ready();p.state(1);silent=muted;
  const [tick]=timers;tick();
  const calls=[...p.calls];
  $('youtubeMaximize').onclick();
  assert.equal(api.floating,false);
  $('youtubeSize').onclick();
  assert.equal(api.floating,true);
  assert.equal($('youtubeDock').hidden,false);
  assert.equal($('youtubeDock').classList.floating,true);
  assert.equal($('youtubeDock').classList.inPlayer,true);
  assert.equal($('youtubeDock').style.transform,undefined);
  assert.equal($('youtubeMaximize').hidden,false);
  assert.equal(document.activeElement,$('youtubeMaximize'));
  assert(timers.has(tick));
  t=74;tick();
  assert.deepEqual(events.at(-1),['progress',74/240,240]);
  assert.equal($('videoClock').textContent,'1:14');
  $('youtubeMaximize').onclick();
  assert.equal(api.floating,false);
  assert.equal($('youtubeDock').classList.inPlayer,false);
  assert.equal($('youtubeMaximize').hidden,true);
  assert.equal(document.activeElement,$('youtubeSize'));
  assert.equal(players.length,1);
  assert.equal($('youtubeFrame').children[0],p.frame);
  assert.deepEqual(p.calls,calls);
  assert.equal(silent,muted);
  api.stop();
 }
});
test('La pausa manual, la búsqueda y Play funcionan también en miniatura',async()=>{
 const {api,callbacks,players,$,window}=setup();window.innerWidth=390;
 await api.play(track,callbacks);
 const [p]=players;
 p.ready();p.state(1);p.state(2);
 $('youtubeSize').onclick();
 api.seek(.6);
 assert.deepEqual(p.calls,['play',[144,true]]);
 $('youtubeMaximize').onclick();
 assert.deepEqual(p.calls,['play',[144,true]]);
 $('youtubeSize').onclick();
 api.resumeAudio();
 assert.equal(api.floating,true);
 assert.equal(p.calls.at(-1),'play');
 p.state(1);api.stop();
 assert.equal(api.floating,false);
 assert.equal($('youtubeMaximize').hidden,true);
 assert.equal($('youtubeDock').hidden,true);
 assert.equal(p.calls.at(-1),'destroy');
});
test('El video puede cargar en miniatura y un fallo real sigue ofreciendo alternativas',async()=>{
 const {api,callbacks,players,$,timers,window}=setup();window.innerWidth=390;
 await api.play(track,callbacks);
 const [p]=players;
 $('youtubeSize').onclick();
 assert(timers.size>0);
 p.ready();assert.deepEqual(p.calls,['play']);
 p.state(1);assert.equal(api.floating,true);
 p.events.onError({data:153});
 assert.equal(api.issue(track).code,153);
 assert.equal(api.floating,false);
 assert.equal($('youtubeMaximize').hidden,true);
 await api.play(track,callbacks);
 assert.equal($('youtubeDock').hidden,false);
 api.stop();assert.equal(timers.size,0);
});

test('Laugh Now Cry Later admite el crédito de Lil Durk en la canción o el artista sin perder el segundo video',async()=>{
 const {api,callbacks,requests,players}=setup();
 const song=(artist,title)=>({artist,title,t:title,a:{}});
 const title='Laugh Now Cry Later';
 const v=song('Drake',title+' (feat. Lil Durk)');
 for(const variant of [v,song('Drake',title),song('Drake',title+' [ft. Lil Durk]'),
   song('Drake feat. Lil Durk',title),song('Drake & Lil Durk',title),song('Drake',title+' featuring Lil Durk')])
  assert.equal(api.link(variant),watch('JFm7YDVlqnI'));
 for(const suffix of [' (Remix)',' (Live)',' (feat. Lil Durk) (Remix)',' ft. Lil Durk - Live',' (feat. Otro)'])
  assert.equal(api.link(song('Drake',title+suffix)),'');
 assert.equal(api.link(song('Otro',v.title)),'');
 await api.play(v,callbacks);
 assert.equal(api.url,watch('JFm7YDVlqnI'));
 players[0].events.onError({data:150});
 assert.equal(players.length,2);
 assert.equal(api.url,watch('zbWpjizpJfI'));
 assert.equal(requests.length,0);
 api.stop();
});

test('El mapa de Drake tiene referencias para los temas relacionados incluso sin búsqueda externa',()=>{
 const {api}=setup();
 for(const [artist,title] of [['Drake','Wants and Needs (feat. Lil Baby)'],['Future','Life Is Good (feat. Drake)'],
  ['J. Cole','In the Morning (feat. Drake)'],['Drake & Future','Jumpman'],['Bryson Tiller','Outta Time (feat. Drake)'],
  ['Migos','Walk It Talk It (feat. Drake)'],['Meek Mill','Going Bad (feat. Drake)'],['Bulin 47','Bajo Mundo']]){
  const ids=catalogVideos(videoIdentity(artist,title));
  assert.equal(new Set(ids).size,2,title);
  assert.equal(api.link({artist,title,t:title}),watch(ids[0]));
 }
});

test('La letra permite iniciar y reanudar el mismo video',async()=>{
 const {api,callbacks,players,overlay,events}=setup();
 overlay.hidden=true; // El lector ya no activa un modal.
 await api.play(track,callbacks);
 const [p]=players;
 p.ready();p.state(1);
 assert.equal(events.at(-2)[0],'playing');
 api.pause();p.state(2);api.resumeAudio();p.state(1);
 assert.deepEqual(p.calls,['play','pause','play']);
 assert.equal(players.length,1);
 api.stop();
});

test('Al regresar se recupera solo la sesión que estaba sonando. YouTube externo conserva el segundo',async()=>{
 for(const action of ['return','paused','external']){
  const {api,callbacks,players,$,document,listeners}=setup();
  await api.play(track,callbacks);
  const [p]=players;p.ready();p.state(1);
  if(action==='external'){
   $('youtubeOpen').onclick();
   assert.equal($('youtubeOpen').href,watch(video)+'&t=60s');
  }
  if(action==='paused')api.pause();
  document.hidden=true;listeners.visibilitychange();p.state(2);
  assert.deepEqual(p.calls,['play','pause']);
  document.hidden=false;listeners.visibilitychange();
  assert.equal(p.calls.at(-1),action==='return'?'play':'pause');
  api.stop();
 }
});

test('El primer video del catálogo arranca sin consultas especulativas para completar la lista',async()=>{
 const {api,callbacks,players,requests}=setup({fetch:async()=>response(custom)});
 const lists=[];
 callbacks.options=(rows,id)=>lists.push([rows.map(row=>row.id),id]);
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 assert.deepEqual(lists,[[[video],video]]);
 assert.equal(requests.length,0);
 assert.equal(players.length,1);
 await api.candidates(track);
 assert.equal(requests.length,1);
 assert.equal(api.choose(track,custom),true);
 await api.play(track,callbacks);
 assert.equal(api.url,watch(custom));
 api.stop();
});

test('El rechazo de la primera versión comparte la búsqueda del panel y no reabre un visor cerrado',async()=>{
 for(const close of [true,false]){
  let finish;
  const {api,callbacks,requests,players,events}=setup({fetch:()=>new Promise(done=>finish=done)});
  let lists=0;
  callbacks.options=()=>lists++;
  await api.play(track,callbacks);
  players[0].events.onError({data:101});
  const owner={},list=api.candidates(track,owner),second=api.candidates(track);
  if(close){api.cancelCandidates(owner);api.stop()}
  finish(response(custom));await Promise.all([list,second]);
  assert.equal(requests.length,1);
  assert.equal(requests[0][0].searchParams.get('exclude'),video);
  assert.equal(lists,close?1:2);
  assert.equal(api.url,close?'':watch(custom));assert.equal(players.length,close?1:2);
  assert.equal(events.filter(([name])=>name==='error').length,0);
  api.stop();
 }
});

test('Se reproduce la primera sugerencia válida sin exigir coincidencia exacta ni repetir la búsqueda',async()=>{
 const {api,callbacks,requests,players}=setup({fetch:async()=>({ok:true,json:async()=>({
  id:null,suggestions:[
   {id:custom,title:'Otra (Live)',channel:'Grupo',url:'https://example.org'},
   {id:custom,title:'Duplicada'},{id:'invalido'},{id:video,title:'Otra acústica'}
  ]
 })})});
 await api.play(other,callbacks);
 assert.equal(api.issue(other),null);
 assert.equal(api.link(other),watch(custom));
 const rows=await api.candidates(other);
 assert.deepEqual(rows.map(row=>row.id),[custom,video]);
 assert.deepEqual(rows[0],{id:custom,title:'Otra (Live)',channel:'Grupo',url:watch(custom)});
 assert.equal(players.length,1);
 players[0].ready();players[0].state(1);
 assert.equal(api.url,watch(custom));
 api.stop();
 assert.equal(await api.prepare(other),true);
 await api.play(other,callbacks);
 assert.equal(api.url,watch(custom));
 assert.equal(requests.length,1);
 api.stop();
});

test('Con búsqueda oficial la primera respuesta precede al catálogo, pero respeta la selección guardada',async()=>{
 const {api,callbacks,requests}=setup({youtubeSearch:true,fetch:async()=>response(custom)});
 await api.play(track,callbacks);
 assert.equal(api.url,watch(custom));
 assert.deepEqual((await api.candidates(track)).map(x=>x.id).slice(0,2),[custom,video]);
 assert.equal(requests.length,1);
 api.stop();
 const saved=setup({youtubeSearch:true,fetch:async()=>response(custom)});
 assert(saved.api.assign(track,watch(video)));
 await saved.api.play(track,saved.callbacks);
 assert.equal(saved.api.url,watch(video));
 assert.equal(saved.requests.length,0);
 saved.api.stop();
});

test('La lista tras una búsqueda vacía o un fallo de red no repite la consulta automáticamente',async()=>{
 for(const fetch of [async()=>response(null),async()=>{throw Error('offline')}]){
  const {api,callbacks,players,requests}=setup({fetch});
  await assert.rejects(api.play(other,callbacks));
  assert.deepEqual(await api.candidates(other),[]);
  assert.equal(requests.length,1);
  assert.equal(players.length,0);
 }
});

test('El primer video y el selector prefieren la letra y respetan la búsqueda sin coincidencias',async()=>{
 const song={artist:'Drake',title:'Make Them Cry',t:'Make Them Cry',a:{}};
 for(const tag of ['Lyrics','Letra','Live']){
  const candidates=[
   {id:custom,title:'Drake - Make Them Cry en concierto desde Toronto',channel:'Festival'},
   {id:video,title:'Drake - Make Them Cry ('+tag+')',channel:'Fans'}
  ];
  const {api,callbacks,requests}=setup({youtubeSearch:true,fetch:async()=>Response.json({
   id:custom,alternatives:[video],candidates
  })});
  const expected=tag==='Live'?custom:video;
  await api.play(song,callbacks);
  assert.equal(api.url,watch(expected));
  const rows=await api.candidates(song);
  assert.equal(rows[0].id,expected);
  assert.equal(rows.at(-1).id,'uxNuuys19XE');
  assert.equal(requests.length,1);
  api.stop();
 }
});

test('Make Them Cry abre la opción breve de Drake y conserva las otras versiones para elegir',async()=>{
 const song={artist:'Drake',title:'Make Them Cry',t:'Make Them Cry',a:{}};
 const candidates=[
  {id:custom,title:'Drake - Make them cry Among us sped up 🎶 version.',channel:'Youtube100 v'},
  {id:'uxNuuys19XE',title:'Make Them Cry',channel:'Drake'},
  {id:'XSiEA19SeNE',title:'Drake - Make Them Pay',channel:'Drake'},
  {id:'instrument1',title:'Drake - Make Them Cry [ Instrumental 3rd Beat ]',channel:'2legitjay'},
  {id:'intro_part2',title:'drake - make them cry (2nd part intro)',channel:'Jay Lee'},
  {id:'lyrics_1234',title:'Drake - Make Them Cry (Lyrics)',channel:'Manvik C'},
  {id:'hour_123456',title:'Drake - Make them cry [1 HOUR]',channel:'One Hour Music'}
 ];
 const ids=candidates.map(row=>row.id);
 const {api,callbacks,players,requests}=setup({youtubeSearch:true,fetch:async()=>Response.json({
  id:ids[0],alternatives:ids.slice(1),candidates
 })});
 let rows;
 callbacks.options=options=>{rows=options};
 await api.prepare(song);
 await api.play(song,callbacks);
 assert.equal(api.url,watch(ids[1]));
 assert.equal(rows[0].id,ids[1]);
 assert.deepEqual(new Set(rows.map(row=>row.id)),new Set(ids));
 assert.equal(rows.at(-1).id,ids[2]);
 assert(api.choose(song,custom));
 await api.play(song,callbacks);
 assert.equal(api.url,watch(custom));
 await api.play(song,callbacks);
 assert.equal(api.url,watch(ids[1]));
 await players.at(-1).events.onError({data:150});
 assert.equal(api.url,watch('lyrics_1234'));
 assert.equal(requests.length,1);
 api.stop();
});

test('Una coincidencia exacta arranca primero y presenta las restantes sin otra consulta',async()=>{
 const {api,callbacks,requests,players}=setup({fetch:async()=>({ok:true,json:async()=>({
  id:custom,alternatives:[video],suggestions:[{id:'another_id2',title:'Otra (Live)'}]
 })})});
 let ids;
 callbacks.options=rows=>{ids=rows.map(row=>row.id)};
 await api.play(other,callbacks);
 assert.equal(api.url,watch(custom));
 assert.deepEqual(ids,[custom,video,'another_id2']);
 players[0].ready();players[0].events.onAutoplayBlocked();
 assert.equal(api.issue(other),null);
 assert.equal(api.url,watch(custom));
 assert.equal(requests.length,1);
 api.stop();
});

test('Letra conserva la miniatura y el estado de reproducción',async()=>{
 for(const paused of [false,true]){
  const {api,callbacks,players,$,document,overlay}=setup();
  await api.play(track,callbacks);
  const [p]=players;p.ready();p.state(1);
  if(paused)p.state(2);
  $('youtubeSize').onclick();
  overlay.hidden=true; // El lector ya no activa un modal.
  document.activeElement=$('cross');
  api.showForLyrics(true);
  assert.equal($('youtubeDock').hidden,false);
  assert.equal($('youtubeMaximize').hidden,false);
  assert.equal(document.activeElement,$('cross'));
  assert.equal(players.length,1);
  assert.equal($('youtubeFrame').children[0],p.frame);
  assert.deepEqual(p.calls,['play']);
  api.showForLyrics(true);
  assert.equal(p.calls.length,1);
  api.stop();
 }
});

test('Letra aprovecha el toque para iniciar un video bloqueado, con sonido y sin otro reproductor',async()=>{
 for(const minimized of [false,true]){
  const {api,callbacks,players,$,overlay}=setup();
  await api.play(track,callbacks);
  const [p]=players;
  p.unMute=()=>p.calls.push('sound');
  p.ready();p.events.onAutoplayBlocked();
  if(minimized)$('youtubeSize').onclick();
  overlay.hidden=true; // El lector ya no activa un modal.
  if(!minimized){api.showForLyrics(false);assert.deepEqual(p.calls,['sound','play'])}
  api.showForLyrics(true);
  assert.deepEqual(p.calls.slice(-2),['sound','play']);
  assert.equal(p.calls.filter(a=>a==='play').length,2);
  p.state(1);api.showForLyrics(true);
  assert.equal(p.calls.filter(a=>a==='play').length,2);
  assert.equal($('youtubeSound').hidden,true);
  assert.equal(players.length,1);
  api.stop();
 }
});

test('Iniciar sesión en YouTube continúa en el video actual en la página oficial',async()=>{
 const {api,callbacks,players}=setup(),link={href:'https://www.youtube.com/signin'};
 api.openExternal(link,true);
 assert.equal(link.href,'https://www.youtube.com/signin');
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 api.openExternal(link,true);
 const url=new URL(link.href);
 assert.equal(url.origin+url.pathname,'https://www.youtube.com/signin');
 assert.equal(url.searchParams.get('next'),'/watch?v='+video+'&t=60s');
 assert.equal(p.calls.at(-1),'pause');
 api.stop();
});

test('El pase a YouTube desde el visor minimizado respeta el avance y evita una segunda reproducción',async()=>{
 const {api,callbacks,players,$}=setup(),link={};
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 $('youtubeSize').onclick();
 api.seek(.75);
 assert.deepEqual(p.calls.at(-1),[180,true]);
 p.getCurrentTime=()=>180;
 api.openExternal(link);
 assert.equal(link.href,watch(video)+'&t=180s');
 $('youtubeMaximize').onclick();
 assert.equal(p.calls.filter(x=>x==='play').length,1);
 api.stop();
});

test('El visor distingue las opciones de Garrix por canal desde el inicio sin buscar metadatos',async()=>{
 const {api,callbacks,requests}=setup();
 const song={artist:'Martin Garrix',title:'This Dream of You',t:'This Dream of You',a:{}};
 let rows;
 callbacks.options=options=>{rows=options};
 await api.play(song,callbacks);
 assert.equal(requests.length,0);
 assert.equal(api.url,watch('nV2_ehKrjHg'));
 assert.deepEqual(rows.map(x=>x.channel),['Martin Garrix - Topic','WaveMusic','Colorave Records']);
 assert.match(rows[1].title,/Lyrics/);
 api.stop();
});

test('Timide de Poom abre el visualizador del artista y ofrece una segunda versión sin esperar la red',async()=>{
 const {api,callbacks,players,requests}=setup();
 let rows;callbacks.options=options=>{rows=options};
 const v={artist:'Poom',title:'Timide',t:'Timide',a:{title:'2026',artist:'Poom',storeArtist:418130355}};
 await api.play(v,callbacks);
 assert.equal(requests.length,0);
 assert.equal(api.url,watch('iKEaHPCwT-Q'));
 const url=new URL(players[0].frame.src);
 assert.equal(url.searchParams.get('autoplay'),'1');
 assert.notEqual(url.searchParams.get('mute'),'1');
 assert.deepEqual(rows.map(row=>row.id),['iKEaHPCwT-Q','_g8WkBTsp_s']);
 api.stop();
});

test('Las búsquedas de una recopilación usan el ID del artista de la pista y nunca el de otro intérprete',async()=>{
 for(const [a,expected] of [
  [{artist:other.artist,storeArtist:101},'101'],
  [{artist:'Varios',storeArtist:101,storeArtists:{otra:202}},'202'],
  [{artist:'Varios',storeArtist:101},null],
  [{artist:other.artist,storeArtist:-1},null]
 ]){
  const {api,callbacks,requests}=setup({fetch:async()=>response(custom)});
  await api.play({...other,a},callbacks);
  assert.equal(requests[0][0].searchParams.get('artistId'),expected);
  api.stop();
 }
});

test('Conserva el video que realmente sonó y su segundo al bloquear el dispositivo',async()=>{
 const {api,callbacks,players,document,listeners,$}=setup();
 const song={artist:'Wham!',title:'Everything She Wants',t:'Everything She Wants',a:{}};
 await api.play(song,callbacks);
 players[0].events.onError({data:150});
 const second=players[1];
 second.getCurrentTime=()=>83.95;
 second.ready();second.state(1);
 document.hidden=true;listeners.visibilitychange();
 assert.equal(api.lastVideo().url,watch('OtVuivhlwEg')+'&t=83s');
 assert.equal(api.lastVideo().time,83);
 assert.equal(api.lastVideo().title,song.title);
 assert.equal(second.calls.at(-1),'pause');
 api.stop();
});
test('El visor limita los reintentos automáticos sin repetir videos rechazados',async()=>{
 const ids=['abcdefgh_12','abcdefgh_13','abcdefgh_14','abcdefgh_15','abcdefgh_16'];
 const {api,callbacks,players,requests,events}=setup({fetch:async()=>Response.json({id:ids[0],alternatives:ids.slice(1)})});
 await api.play(other,callbacks);
 for(const [i,id] of ids.entries()){
  assert.equal(api.url,watch(id));
  await players[i].events.onError({data:150});
 }
 assert.equal(requests.length,1);
 assert.equal(players.length,5);
 assert.equal(events.filter(e=>e[0]==='error').length,1);
 assert.equal(api.url,'');
});

test('Otro video amplía una respuesta única sin cambiar la canción en curso ni gastar otra consulta al reabrir',async()=>{
 let count=0;
 const {api,requests,callbacks,players}=setup({fetch:async()=>response(++count===1?custom:video)});
 await api.play(other,callbacks);
 players[0].ready();players[0].state(1);
 assert.equal(requests.length,1);
 for(let i=0;i<2;i++){
  assert.deepEqual((await api.candidates(other)).map(row=>row.id),[custom,video]);
  assert.equal(api.url,watch(custom));
  assert.equal(requests.length,2);
  assert.equal(requests[1][0].searchParams.get('exclude'),custom);
 }
 assert.equal(players.length,1);
 api.stop();
});

test('El Último Polvo se inicia sin esperar, con seis grabaciones disponibles para elegir',async()=>{
 const v={artist:'Caramelos De Cianuro',title:'El Ultimo Polvo',t:'El Ultimo Polvo',a:{}};
 const {api,callbacks,requests}=setup();
 await api.play(v,callbacks);assert.equal(api.url,watch('95IqxappWs8'));
 const options=await api.candidates(v,{},false,true);
 assert.equal(options.length,6);
 assert.equal(requests.length,0);
 assert(api.choose(v,'DNTKWOcJSTo'));
 await api.play(v,callbacks);assert.equal(api.url,watch('DNTKWOcJSTo'));
 api.stop();
});
test('Cambiar video amplía dos resultados sin crear otro visor, elimina repetidos y limita a diez',async()=>{
 const ids=Array.from({length:14},(_,i)=>'clip'+String(i).padStart(7,'0'));
 const {api,callbacks,players,requests}=setup({fetch:async url=>{
  const query=new URL(url,'https://sonexo.app').searchParams;
  return {ok:true,json:async()=>query.has('more')?{id:ids[1],alternatives:ids}:{id:ids[0],alternatives:[ids[1]]}};
 }});
 await api.play(other,callbacks);
 const options=await api.candidates(other,{},false,true);
 assert.equal(new Set(options.map(x=>x.id)).size,10);
 assert.equal(options[0].id,ids[0]);assert.equal(players.length,1);
 assert.equal(requests.length,2);api.stop();
});

test('Verano tiene cinco opciones, con el capítulo del álbum limitado a la primera pista',async()=>{
 const v={artist:'Caramelos de Cianuro',title:'Verano',t:'Verano',a:{}};
 const {api,callbacks,requests,players,events}=setup();
 await api.play(v,callbacks);
 assert.equal(api.url,watch('b10jbEc-1jo'));
 const rows=await api.candidates(v,{},false,true);
 assert.equal(new Set(rows.map(m=>m.id)).size,5);
 assert.equal(requests.length,0);
 assert(api.choose(v,'zxsw8j3hHFA'));
 await api.play(v,callbacks);
 assert.equal(api.playlistVideo(v),'b10jbEc-1jo');
 const p=players.at(-1);
 assert.equal(new URL(p.frame.src).searchParams.get('end'),'184');
 p.ready();p.state(1);
 assert.deepEqual(events.at(-1),['progress',60/184,184]);
 api.seek(.5);assert.deepEqual(p.calls.at(-1),[92,true]);
 p.getCurrentTime=()=>185;p.state(1);p.state(0);
 assert.equal(events.filter(e=>e[0]==='ended').length,1);
 api.stop();
});

test('Otro video permite elegir el segundo resultado sin repetir la búsqueda',async()=>{
 const {api,callbacks,requests}=setup({youtubeSearch:true,fetch:async()=>Response.json({id:custom,alternatives:[video,'another_id2']})});
 await api.play(other,callbacks);
 assert.equal(api.url,watch(custom));
 assert.deepEqual((await api.candidates(other,{},false,true)).map(row=>row.id),[custom,video,'another_id2']);
 assert(api.choose(other,video));
 await api.play(other,callbacks);
 assert.equal(api.url,watch(video));
 assert.equal(requests.length,1);
 api.stop();
});

test('PiP nativo mantiene el visor al cambiar de pestaña',async()=>{
 const {api,callbacks,players,document,listeners}=setup();
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 document.pictureInPictureElement=p.frame;
 document.hidden=true;listeners.visibilitychange();
 assert.deepEqual(p.calls,['play']);
 api.stop();
});

test('PiP automático abre el visor en el segundo actual y respeta la pausa al volver',async()=>{
 for(const paused of [false,true]){
  const {api,callbacks,players,document,listeners,window,$}=setup();
  let enter,closed=false;
  const win={YT:window.YT,addEventListener(){},setTimeout(){},close(){closed=true},
   document:{...document,createElement:tag=>({tag,style:{}}),body:{style:{},replaceChildren(){}},head:{append(){}}}};
  window.documentPictureInPicture={requestWindow:async()=>win};
  window.navigator={mediaSession:{setActionHandler:(name,fn)=>{if(name==='enterpictureinpicture')enter=fn}}};
  await api.play(track,callbacks);
  const [p]=players;p.ready();p.state(1);
  assert.equal($('youtubePip').hidden,false);
  document.hidden=true;listeners.visibilitychange();
  await enter({enterPictureInPictureReason:'contentoccluded'});
  win.onYouTubeIframeAPIReady();
  const mini=players[1];
  assert.equal(new URL(mini.frame.src).searchParams.get('start'),'60');
  let mainLevel=45,pipLevel=100;
  p.getVolume=()=>mainLevel;p.setVolume=n=>mainLevel=n;
  mini.getVolume=()=>pipLevel;mini.setVolume=n=>pipLevel=n;
  mini.ready();mini.state(1);
  assert.equal(pipLevel,45);
  assert(api.setVolume(.73));
  assert.equal(pipLevel,73);
  assert.equal(api.getVolume(),.73);
  mini.getCurrentTime=()=>74;
  if(paused)mini.state(2);
  document.hidden=false;listeners.visibilitychange();
  assert(closed);assert.equal(mainLevel,73);
  assert.deepEqual(p.calls.slice(-2),paused?['pause',[74,true]]:[[74,true],'play']);
  api.stop();assert.equal(enter,null);
 }
});

test('El control de YouTube ajusta el iframe activo y detecta los cambios en el video',async()=>{
 const {api,callbacks,players,timers}=setup();
 const received=[];
 callbacks.volume=n=>received.push(n);
 await api.play(track,callbacks);
 assert.equal(api.setVolume(.2),false);
 const [p]=players;
 let muted=false,level=70;
 p.isMuted=()=>muted;p.unMute=()=>muted=false;p.mute=()=>muted=true;
 p.getVolume=()=>level;p.setVolume=v=>level=v;
 p.ready();p.state(1);
 assert.equal(api.getVolume(),.7);
 assert(api.setVolume(.321));assert.equal(level,32);
 assert(api.setVolume(0));assert(muted);assert.equal(api.getVolume(),0);
 assert(api.setVolume(.47));assert(!muted);assert.equal(level,47);
 const [tick]=timers;
 level=58;tick();
 assert.equal(received.at(-1),.58);
 assert.equal(players.length,1);
 api.stop();
});

test('En iPhone el acceso a PiP entrega el segundo actual y cancelar no interrumpe la pista',async()=>{
 const {api,callbacks,players,window,$}=setup();
 window.navigator={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'};
 const guide=$('pipGuide');
 guide.showModal=()=>guide.open=true;
 guide.close=()=>guide.open=false;
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 const button=$('youtubePip');
 assert.equal(button.hidden,false);
 button.onclick();
 assert(guide.open);
 assert.match($('pipInfo').textContent,/Premium/);
 assert.match($('pipInfo').textContent,/iOS/);
 $('pipCancel').onclick();
 assert(!guide.open);
 assert.deepEqual(p.calls,['play']);
 $('youtubeSize').onclick();
 button.onclick();
 assert(guide.open);
 p.getCurrentTime=()=>83.4;
 $('pipContinue').onclick();
 assert.equal($('pipContinue').href,watch(video)+'&t=83s');
 assert.equal(p.calls.at(-1),'pause');
 assert(!guide.open);
 api.stop();assert(button.hidden);
});

test('Si el navegador deniega PiP, se ofrece YouTube sin detener la canción',async()=>{
 const {api,callbacks,players,window,$}=setup();
 window.documentPictureInPicture={requestWindow:async()=>{throw Error('NotAllowedError')}};
 const guide=$('pipGuide');
 guide.showModal=()=>guide.open=true;
 guide.close=()=>guide.open=false;
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 await $('youtubePip').onclick();
 assert(guide.open);
 assert.equal($('pipContinue').href,watch(video)+'&t=60s');
 assert.deepEqual(p.calls,['play']);
 api.stop();assert(!guide.open);
});

async function iosViewer(){
 const env=setup(),{api,callbacks,players,window,$}=env;
 window.navigator={userAgent:'iPhone'};
 const dialog=$('pipGuide');
 dialog.showModal=()=>dialog.open=true;
 dialog.close=()=>dialog.open=false;
 await api.play(track,callbacks);
 const [p]=players;
 p.ready();p.state(1);
 return env;
}

test('iPhone solicita pantalla completa al mismo visor y vuelve al modo integrado desde el segundo actual',async()=>{
 const {api,players,$,requests,events,document,listeners}=await iosViewer();
 const [p]=players;
 $('youtubeSize').onclick();
 $('youtubePip').onclick();
 assert.equal($('pipScreen').hidden,false);
 p.getCurrentTime=()=>82.9;
 p.getVolume=()=>36;
 $('pipScreen').onclick();
 assert.equal(api.floating,false);
 assert.equal(p.calls.at(-1),'destroy');
 const full=players[1],url=new URL(full.frame.src);
 assert.equal(url.pathname,'/embed/'+video);
 assert.equal(url.searchParams.get('playsinline'),'0');
 assert.equal(url.searchParams.get('start'),'82');
 assert.equal(full.frame.allowFullscreen,true);
 assert.match(full.frame.allow,/picture-in-picture/);
 full.setVolume=v=>full.volume=v;
 full.ready();full.state(1);
 assert.equal(full.volume,36);
 p.state(0);p.events.onError({data:101});
 assert(!events.some(([type])=>['error','ended'].includes(type)));
 document.hidden=true;listeners.visibilitychange();
 assert(!full.calls.includes('pause'));
 document.hidden=false;listeners.visibilitychange();
 full.getCurrentTime=()=>126.8;
 $('youtubePip').onclick();
 assert.match($('pipScreen').textContent,/integrado/);
 $('pipScreen').onclick();
 const restored=new URL(players[2].frame.src);
 assert.equal(restored.searchParams.get('playsinline'),'1');
 assert.equal(restored.searchParams.get('start'),'126');
 assert.equal(requests.length,0);
 api.stop();
});

test('Cambiar el modo de iOS mantiene la pausa y el silencio incluso al reiniciar la carga',async()=>{
 const {api,players,$}=await iosViewer();
 const [p]=players;
 p.isMuted=()=>true;
 api.pause();
 $('youtubePip').onclick();$('pipScreen').onclick();
 const full=players[1];
 assert.equal(new URL(full.frame.src).searchParams.get('autoplay'),'0');
 full.mute=()=>full.calls.push('mute');
 full.unMute=()=>full.calls.push('unmute');
 full.getPlayerState=()=>-1;
 full.loadVideoById=opts=>full.calls.push(opts);
 full.ready();
 assert.deepEqual(full.calls,['mute']);
 api.resumeAudio();
 assert.deepEqual(full.calls,['mute',{videoId:video,startSeconds:60}]);
 api.stop();
});

test('El rechazo de pantalla completa restaura la canción sin marcarla como fallida ni buscar otro video',async()=>{
 const {api,players,events,requests,$}=await iosViewer();
 $('youtubePip').onclick();$('pipScreen').onclick();
 players[1].events.onError({data:101});
 assert.equal(players.length,3);
 const url=new URL(players[2].frame.src);
 assert.equal(url.searchParams.get('playsinline'),'1');
 assert.equal(url.searchParams.get('start'),'60');
 assert.equal(url.pathname,'/embed/'+video);
 assert.equal($('pipGuide').open,true);
 assert.deepEqual(api.failedIds(track),[]);
 assert.equal(requests.length,0);
 assert(!events.some(([type])=>type==='error'));
 api.stop();
});

test('Una pista nueva en iPhone no hereda pantalla completa ni el botón de la pista anterior',async()=>{
 const {api,players,callbacks,$}=await iosViewer();
 $('youtubePip').onclick();const stale=$('pipScreen').onclick;stale();
 const full=players[1];full.ready();full.state(1);
 full.loadVideoById=()=>assert.fail('No reutilizar el visor de pantalla completa');
 api.assign(other,watch(custom));
 await api.play(other,callbacks);
 stale();
 assert.equal(players.length,3);
 const url=new URL(players[2].frame.src);
 assert.equal(url.pathname,'/embed/'+custom);
 assert.equal(url.searchParams.get('playsinline'),'1');
 assert.equal(url.searchParams.has('start'),false);
 api.stop();
});

test('Recargar distingue la pausa del oyente de la pausa automática al ocultarse la pestaña',async()=>{
 const {api,callbacks,players,listeners,document}=setup();
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 assert(api.reloadPlaying);
 document.hidden=true;listeners.visibilitychange();p.state(2);
 assert(api.reloadPlaying);
 document.hidden=false;listeners.visibilitychange();p.state(1);
 api.pause();assert(!api.reloadPlaying);
 p.state(2);document.hidden=true;listeners.visibilitychange();assert(!api.reloadPlaying);
 api.stop();assert(!api.reloadPlaying);
});

function pipFixture(options){
 const f=setup(options),{window,document}=f;
 let calls=0;
 const win={YT:window.YT,addEventListener(){},setTimeout(){},close(){this.closed=true},
  document:{...document,createElement:tag=>({tag,style:{}}),body:{style:{},replaceChildren(){}},head:{append(){}}}};
 window.documentPictureInPicture={requestWindow:async()=>{calls++;return win}};
 return {...f,win,requests:()=>calls};
}

test('YouTube en PiP se carga desde el documento de Sonexo y conserva la política de referencia',async()=>{
 const {api,callbacks,players,win,$}=pipFixture();
 const order=[];
 Object.assign(win.document,{
  URL:'about:blank',
  open(){order.push('open');this.URL='https://www.sonexo.app/'},
  close(){order.push('close')},
  head:{append(script){order.push(script.src)}}
 });
 await api.play(track,callbacks);
 const [main]=players;main.ready();main.state(1);
 await $('youtubePip').onclick();
 assert.deepEqual(order,['open','close','https://www.youtube.com/iframe_api']);
 win.onYouTubeIframeAPIReady();
 assert.equal(players[1].frame.referrerPolicy,'strict-origin-when-cross-origin');
 api.stop();
});

test('Al cambiar de aplicación se pide PiP incluso si el navegador no emite la acción multimedia',async()=>{
 const {api,callbacks,players,win,document,listeners,requests,$,timers}=pipFixture();
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 document.hidden=true;listeners.visibilitychange();await flush();
 assert.equal(requests(),1);
 assert.equal($('youtubePip')['aria-pressed'],'true');
 assert.equal(p.calls.at(-1),'pause');
 win.onYouTubeIframeAPIReady();
 const mini=players[1];mini.ready();
 assert.deepEqual(mini.calls,['play']);
 mini.state(1);mini.getCurrentTime=()=>93;
 document.hidden=false;listeners.visibilitychange();
 assert(win.closed);
 assert.equal($('youtubePip')['aria-pressed'],'false');
 assert.deepEqual(p.calls.slice(-2),[[93,true],'play']);
 api.stop();assert.equal(timers.size,0);
});

test('La cola avanza con Sonexo minimizado en la misma ventana PiP y vuelve en la canción y el segundo correctos',async()=>{
 for(const paused of [true,false]){
  const {api,callbacks,players,win,document,listeners,requests,$,events,timers}=pipFixture();
  api.assign(other,watch(custom));
  await api.play(track,{...callbacks,ended(){api.stop(other);api.play(other,callbacks)}});
  const [main]=players;main.ready();main.state(1);
  document.hidden=true;listeners.visibilitychange();await flush();
  win.onYouTubeIframeAPIReady();
  const mini=players[1];
  let actual=video,volume=44;
  mini.getVideoUrl=()=>watch(actual);
  mini.loadVideoById=id=>mini.calls.push(['load',id]);
  mini.getVolume=()=>volume;mini.setVolume=value=>volume=value;
  mini.ready();mini.state(1);mini.state(0);
  assert.deepEqual(mini.calls,['play',['load',custom]]);
  assert.equal(requests(),1);assert(!win.closed);
  assert.equal(players.length,2);
  assert.equal(main.calls.at(-1),'destroy');
  assert.equal($('youtubePip')['aria-pressed'],'true');
  assert.equal(win.document.title,other.title);
  assert.equal(api.url,watch(custom));
  events.length=0;
  mini.state(0);mini.state(1);main.state(1);
  mini.events.onAutoplayBlocked({target:mini});
  mini.events.onError({data:150,target:mini});
  assert(!win.closed);
  assert.deepEqual(events,[]);
  actual=custom;mini.getCurrentTime=()=>23.7;mini.state(1);
  assert.equal(events.at(-2)[0],'playing');
  actual=video;mini.state(0);actual=custom;
  assert(!win.closed);
  assert.equal(api.getVolume(),.44);
  assert(api.setVolume(.37));
  api.seek(.5);assert.deepEqual(mini.calls.at(-1),[120,true]);
  if(paused)mini.state(2);
  document.hidden=false;listeners.visibilitychange();
  assert(win.closed);
  const inline=players[2],url=new URL(inline.frame.src);
  assert.equal(url.pathname,'/embed/'+custom);
  assert.equal(url.searchParams.get('start'),'23');
  assert.equal(url.searchParams.get('autoplay'),paused?'0':'1');
  inline.setVolume=value=>inline.calls.push(['volume',value]);
  inline.ready();
  assert.deepEqual(inline.calls,paused?[['volume',37]]:[['volume',37],'play']);
  api.stop();assert.equal(timers.size,0);
 }
});

test('La ventana mantiene los controles de sonido, pausa y reintento al cargar otro video',async()=>{
 const alt='another_id2';
 const {api,callbacks,players,win,document,listeners,$,timers,events}=pipFixture({
  fetch:async()=>Response.json({id:custom,alternatives:[alt]})
 });
 await api.play(track,callbacks);
 const [main]=players;main.ready();main.state(1);
 document.hidden=true;listeners.visibilitychange();await flush();
 win.onYouTubeIframeAPIReady();
 const mini=players[1];
 let muted=false;
 mini.getVolume=()=>65;mini.setVolume=()=>{};
 mini.isMuted=()=>muted;mini.mute=()=>muted=true;mini.unMute=()=>muted=false;
 mini.loadVideoById=id=>mini.calls.push(['load',id]);
 mini.ready();mini.state(1);
 assert(api.setVolume(0));
 await api.play(other,callbacks);
 assert.deepEqual(mini.calls.at(-1),['load',custom]);
 await mini.events.onError({target:mini,data:150});
 assert.deepEqual(mini.calls.at(-1),['load',alt]);
 assert(!win.closed);
 api.pause();mini.state(1);
 assert.equal(mini.calls.at(-1),'pause');
 assert(!api.reloadPlaying);
 api.resumeAudio();mini.state(1);
 assert(api.reloadPlaying);
 assert(muted&&$('youtubeSound').hidden);
 api.setVolume(.65);mini.state(1);
 muted=true;mini.state(1);
 assert(!$('youtubeSound').hidden);
 $('youtubeSound').onclick();assert(!muted);
 mini.state(0);
 assert.equal(events.at(-1)[0],'ended');
 assert(win.closed);
 api.stop();assert.equal(timers.size,0);
});

test('El relevo en PiP se cancela al cerrar durante la búsqueda o al abandonar la cola',async()=>{
 for(const action of ['close','stop','abandon']){
  const {promise,resolve}=Promise.withResolvers();
  const {api,callbacks,players,win,document,listeners,timers}=pipFixture({fetch:()=>promise});
  let close;
  win.addEventListener=(type,fn)=>{if(type==='pagehide')close=fn};
  await api.play(track,callbacks);
  const [main]=players;main.ready();main.state(1);
  document.hidden=true;listeners.visibilitychange();await flush();
  win.onYouTubeIframeAPIReady();
  const mini=players[1];
  mini.loadVideoById=()=>assert.fail('No reproducir en la ventana cerrada');
  mini.ready();mini.state(1);
  api.stop(other);
  if(action!=='abandon'){
   const next=api.play(other,callbacks);
   if(action==='close')close();else api.stop();
   resolve(response(custom));
   await next;
   if(action==='close'){
    document.hidden=false;listeners.visibilitychange();
    assert.equal(new URL(players[2].frame.src).pathname,'/embed/'+custom);
   }
  }
  await flush();assert(win.closed);
  assert.equal(mini.calls.at(-1),'destroy');
  assert.equal(players.length,action==='close'?3:2);
  api.stop();assert.equal(timers.size,0);
 }
});

test('PiP manual mantiene progreso, pausa, controles y enlaces en la ventana activa',async()=>{
 const {api,callbacks,players,events,win,document,listeners,requests,$,timers}=pipFixture();
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 await $('youtubePip').onclick();
 win.onYouTubeIframeAPIReady();
 const mini=players[1];mini.ready();mini.getCurrentTime=()=>81;mini.state(1);
 p.state(2); // Llega tarde la pausa del visor de la página.
 assert.deepEqual(events.at(-1),['progress',81/240,240]);
 document.hidden=true;listeners.visibilitychange();
 assert.equal(api.lastVideo().time,81);
 document.hidden=false;listeners.visibilitychange();
 assert.equal(requests(),1);assert(!win.closed);
 api.pause();mini.state(2);
 assert.equal(events.at(-1)[0],'pause');
 api.resumeAudio();mini.state(1);
 assert.deepEqual(mini.calls,['play','pause','play']);
 assert(!win.closed);
 mini.getCurrentTime=()=>103;
 $('youtubeOpen').onclick();
 assert.equal($('youtubeOpen').href,watch(video)+'&t=103s');
 assert.equal(mini.calls.at(-1),'pause');
 await $('youtubePip').onclick();
 assert(win.closed);
 assert.deepEqual(p.calls.slice(-2),['pause',[103,true]]);
 api.stop();assert.equal(timers.size,0);
});

test('Activar el sonido en PiP no reinicia el video de la pestaña',async()=>{
 const {api,callbacks,players,win,$}=pipFixture();
 await api.play(track,callbacks);
 const [p]=players;p.ready();p.state(1);
 await $('youtubePip').onclick();
 win.onYouTubeIframeAPIReady();
 const mini=players[1];mini.ready();
 let muted=true;
 mini.isMuted=()=>muted;
 mini.unMute=()=>{muted=false};
 mini.state(1);
 assert.equal($('youtubeSound').hidden,false);
 $('youtubeSound').onclick();
 assert(!muted);
 assert.equal(p.calls.at(-1),'pause');
 api.stop();
});

test('Una pausa o el regreso a la pestaña invalidan la apertura automática pendiente',async()=>{
 for(const action of ['pause','return','stop','alreadyPaused']){
  const {api,callbacks,players,document,listeners,window,win}=pipFixture();
  let resolve;
  window.documentPictureInPicture.requestWindow=()=>new Promise(r=>resolve=r);
  await api.play(track,callbacks);
  const [p]=players;p.ready();p.state(1);
  if(action==='alreadyPaused')api.pause();
  document.hidden=true;listeners.visibilitychange();
  if(action==='alreadyPaused')assert.equal(resolve,undefined);
  if(action==='pause')api.pause();
  if(action==='stop')api.stop();
  if(action==='return'){document.hidden=false;listeners.visibilitychange()}
  if(resolve){resolve(win);await flush();assert(win.closed)}
  assert.equal(win.onYouTubeIframeAPIReady,undefined);
  if(document.hidden){document.hidden=false;listeners.visibilitychange()}
  assert.equal(p.calls.at(-1),action==='return'?'play':action==='stop'?'destroy':'pause');
  api.stop();
 }
});

test('Si el permiso automático falla se conserva el punto y se respeta una pausa explícita',async()=>{
 for(const paused of [true,false]){
  const {api,callbacks,players,document,listeners,window,$}=pipFixture();
  window.documentPictureInPicture.requestWindow=async()=>{throw Error('NotAllowedError')};
  await api.play(track,callbacks);
  const [p]=players;p.ready();p.state(1);
  document.hidden=true;listeners.visibilitychange();await flush();
  assert.equal(api.lastVideo().time,60);assert(!$('pipGuide').open);
  if(paused)api.pause();
  document.hidden=false;listeners.visibilitychange();
  assert.equal(p.calls.at(-1),paused?'pause':'play');
  api.stop();
 }
});

test('Un PLAYING tardío al minimizar no anula el regreso cuando el visor vuelva a ser visible',async()=>{
 for(const pause of [true,false]){
  const {api,callbacks,players,document,listeners,window,overlay,timers}=setup();
  let check;
  window.MutationObserver=class {
   constructor(fn){check=fn}
   observe(){}
   disconnect(){check=null}
  };
  await api.play(track,callbacks);
  const [main]=players;main.ready();main.state(1);
  document.hidden=true;listeners.visibilitychange();main.state(1);main.state(2);
  assert(api.reloadPlaying);
  overlay.hidden=false;
  document.hidden=false;listeners.visibilitychange();
  assert.equal(main.calls.at(-1),'pause');
  if(pause)api.pause();
  overlay.hidden=true;check?.();
  assert.equal(main.calls.at(-1),pause?'pause':'play');
  assert.equal(check,null);
  api.stop();assert.equal(timers.size,0);
 }
});

function firefoxFixture(){
 const f=pipFixture(),{window,win}=f;
 delete window.documentPictureInPicture;
 window.navigator={userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0'};
 const opened=[],handlers={};
 window.open=(...args)=>{opened.push(args);return win};
 win.document.addEventListener=(type,fn)=>handlers[type]=fn;
 win.addEventListener=(type,fn)=>handlers[type]=fn;
 return {...f,opened,handlers};
}

test('Firefox abre la miniventana solo al pulsar y respeta la visibilidad de cada ventana',async()=>{
 const {api,callbacks,players,win,$,opened,handlers,document,listeners,timers}=firefoxFixture();
 assert(api.supportsPopup);
 assert(!api.supportsPipWindow);
 await api.play(track,callbacks);
 const [main]=players;main.ready();main.state(1);
 document.hidden=true;listeners.visibilitychange();
 assert.equal(opened.length,0);
 assert.equal(main.calls.at(-1),'pause');
 document.hidden=false;listeners.visibilitychange();main.state(1);
 await $('youtubePip').onclick();
 assert.equal(opened.length,1);
 assert.match(opened[0][2],/popup/);
 assert.equal(win.opener,null);
 win.onYouTubeIframeAPIReady();
 const mini=players[1];mini.ready();mini.state(1);
 assert.equal(new URL(mini.frame.src).searchParams.get('start'),'60');
 document.hidden=true;listeners.visibilitychange();
 assert.deepEqual(mini.calls,['play']);
 win.document.hidden=true;handlers.visibilitychange();mini.state(2);
 assert.equal(mini.calls.at(-1),'pause');
 win.document.hidden=false;handlers.visibilitychange();mini.state(1);
 assert.equal(mini.calls.at(-1),'play');
 mini.getCurrentTime=()=>91;
 handlers.pagehide();
 assert.deepEqual(main.calls.at(-1),[91,true]);
 document.hidden=false;listeners.visibilitychange();
 assert.equal(main.calls.at(-1),'play');
 api.stop();assert.equal(timers.size,0);
});

test('Firefox conserva la pausa manual y la cola al cambiar de pestaña',async()=>{
 const {api,callbacks,players,win,$,opened,handlers,document,listeners}=firefoxFixture();
 api.assign(other,watch(custom));
 await api.play(track,{...callbacks,ended(){api.stop(other);api.play(other,callbacks)}});
 players[0].ready();players[0].state(1);
 await $('youtubePip').onclick();
 win.onYouTubeIframeAPIReady();
 const mini=players[1];mini.loadVideoById=id=>mini.calls.push(['load',id]);
 mini.ready();mini.state(1);
 document.hidden=true;listeners.visibilitychange();mini.state(0);
 assert.equal(opened.length,1);
 assert.deepEqual(mini.calls.at(-1),['load',custom]);
 mini.state(1);mini.getCurrentTime=()=>27;
 api.pause();mini.state(2);
 win.document.hidden=true;handlers.visibilitychange();
 win.document.hidden=false;handlers.visibilitychange();
 assert.equal(mini.calls.at(-1),'pause');
 document.hidden=false;listeners.visibilitychange();
 assert(!win.closed);
 await $('youtubePip').onclick();
 assert(win.closed);
 const url=new URL(players[2].frame.src);
 assert.equal(url.searchParams.get('start'),'27');
 assert.equal(url.searchParams.get('autoplay'),'0');
 api.stop();
});

test('Firefox bloquea la ventana sin perder el video original y Android no recibe ventanas de escritorio',async()=>{
 const {api,callbacks,players,window,$}=firefoxFixture();
 window.open=()=>null;
 const guide=$('pipGuide');
 guide.showModal=()=>guide.open=true;guide.close=()=>guide.open=false;
 await api.play(track,callbacks);
 const [main]=players;main.ready();main.state(1);
 await $('youtubePip').onclick();
 assert(guide.open);
 assert.equal($('pipContinue').href,watch(video)+'&t=60s');
 assert(!main.calls.includes('pause'));
 window.navigator.userAgent='Android Mobile Firefox/149.0';
 assert(!api.supportsPopup);
 api.stop();
});

test('Firefox solicita PiP antes de pausar y solo ofrece la ventana alternativa tras un clic',async()=>{
 const {api,callbacks,players,window,opened,document,listeners,$,win}=firefoxFixture();
 let before;
 window.documentPictureInPicture={requestWindow:async()=>{
  before=players[0].calls.at(-1);
  throw Error('NotAllowedError');
 }};
 const guide=$('pipGuide');
 guide.showModal=()=>guide.open=true;guide.close=()=>guide.open=false;
 assert(!api.supportsPopup);
 await api.play(track,callbacks);
 const [main]=players;main.ready();main.state(1);
 document.hidden=true;listeners.visibilitychange();await flush();
 assert.equal(before,'play');
 assert.equal(main.calls.at(-1),'pause');
 assert(!guide.open);
 assert.equal(opened.length,0);
 document.hidden=false;listeners.visibilitychange();main.state(1);
 await $('youtubePip').onclick();
 assert(guide.open);
 assert.equal($('pipScreen').textContent,'Abrir miniventana');
 assert.equal(opened.length,0);
 await $('pipScreen').onclick();
 assert.equal(opened.length,1);
 assert(!guide.open);
 assert.equal(main.calls.at(-1),'pause');
 api.stop();assert(win.closed);
});

for(const floating of [false,true])test('PiP automático arranca el video '+(floating?'flotante':'acoplado')+' aunque quede preparado tras el primer Play',async()=>{
 const {api,callbacks,players,win,document,listeners,$}=pipFixture();
 let retry;
 win.setTimeout=(fn,delay)=>{if(delay<2000)retry=fn};
 await api.play(track,callbacks);
 const [main]=players;main.ready();main.state(1);
 if(floating)$('youtubeSize').onclick();
 assert.equal(api.floating,floating);
 document.hidden=true;listeners.visibilitychange();await flush();
 win.onYouTubeIframeAPIReady();
 const mini=players[1];mini.getPlayerState=()=>5;mini.ready();
 assert.equal(new URL(mini.frame.src).searchParams.get('autoplay'),'1');
 assert.deepEqual(mini.calls,['play']);
 mini.state(2);retry();assert.deepEqual(mini.calls,['play','play']);
 mini.state(1);mini.state(2);retry();
 assert.equal(mini.calls.length,2);
 document.hidden=false;listeners.visibilitychange();
 assert.equal(main.calls.at(-1),'pause');
 api.stop();
});

test('PiP acepta el arranque previo al SDK, espera el búfer y respeta la pausa o un bloqueo de autoplay',async()=>{
 for(const mode of ['started','loading','paused','blocked','latePause','muted']){
  const {api,callbacks,players,window,win,document,listeners,$}=pipFixture();
  let retry,enter;
  win.setTimeout=(fn,delay)=>{if(delay<2000)retry=fn};
  window.navigator={mediaSession:{setActionHandler:(key,fn)=>{enter=fn}}};
  await api.play(track,callbacks);
  const [main]=players;main.ready();main.state(1);
  if(mode==='paused'){api.pause();main.state(2);await $('youtubePip').onclick()}
  else{
   if(mode==='muted')main.isMuted=()=>true;
   await enter({reason:'contentoccluded'});
   document.hidden=true;listeners.visibilitychange();
  }
  win.onYouTubeIframeAPIReady();
  const mini=players[1];
  mini.getPlayerState=()=>mode==='started'?1:mode==='loading'?3:2;
  assert.equal(new URL(mini.frame.src).searchParams.get('autoplay'),['paused','muted'].includes(mode)?'0':'1');
  mini.ready();
  if(mode==='blocked')mini.events.onAutoplayBlocked({target:mini});
  if(mode==='latePause')api.pause();
  retry?.();
  if(['started','loading','paused'].includes(mode))assert.deepEqual(mini.calls,[]);
  if(mode==='latePause')assert.deepEqual(mini.calls,['play','pause']);
  if(mode==='blocked')assert.deepEqual(mini.calls,['play']);
  if(mode==='paused')await $('youtubePip').onclick();
  else{document.hidden=false;listeners.visibilitychange()}
  assert(win.closed);
  if(mode==='blocked')assert.equal(main.calls.at(-1),'play');
  if(['paused','latePause'].includes(mode))assert.equal(main.calls.at(-1),'pause');
  api.stop();
 }
});

test('Firefox da tiempo al PiP nativo en los dos tamaños y cancela la espera si el usuario pausa',async()=>{
 for(const mode of ['inline','floating','denied','paused','stop']){
  const {api,callbacks,players,window,document,listeners,timers,$}=pipFixture();
  window.navigator={userAgent:'Mozilla/5.0 Firefox/162.0'};
  window.documentPictureInPicture.requestWindow=async()=>{throw Error('NotAllowedError')};
  document.pictureInPictureEnabled=true;
  await api.play(track,callbacks);
  const [main]=players;main.ready();main.state(1);
  if(mode==='floating')$('youtubeSize').onclick();
  const before=new Set(timers);
  document.hidden=true;listeners.visibilitychange();await flush();
  const [pending]=[...timers].filter(fn=>!before.has(fn));
  assert(pending);main.state(1);assert.equal(main.calls.at(-1),'play');
  if(mode==='stop')api.stop();
  if(mode==='paused')api.pause();
  if(mode==='denied'){
   timers.delete(pending);pending();assert.equal(main.calls.at(-1),'pause');
  }
  document.hidden=false;listeners.visibilitychange();
  assert(!timers.has(pending));
  if(mode==='paused')assert.equal(main.calls.at(-1),'pause');
  else if(mode==='stop')assert.equal(main.calls.at(-1),'destroy');
  else if(mode==='denied')assert.equal(main.calls.at(-1),'play');
  else assert.deepEqual(main.calls,['play']);
  api.stop();assert.equal(timers.size,0);
 }
});

test('Firefox no confunde la visibilidad del nuevo PiP con volver a Sonexo',async()=>{
 for(const early of [false,true]){
  const {api,callbacks,players,window,win,document,listeners}=pipFixture();
  window.navigator={userAgent:'Mozilla/5.0 Firefox/162.0'};
  document.hasFocus=()=>false;
  await api.play(track,callbacks);
  const [main]=players;main.ready();main.state(1);
  document.hidden=true;listeners.visibilitychange();
  if(!early)await flush();
  document.hidden=false;listeners.visibilitychange();await flush();
  assert(!win.closed);
  win.onYouTubeIframeAPIReady();
  const mini=players[1];mini.ready();mini.state(1);
  assert.deepEqual(mini.calls,['play']);
  document.hasFocus=()=>true;listeners.focus();
  assert(win.closed);assert.equal(main.calls.at(-1),'play');
  api.stop();
 }
});

function chromiumFixture(enabled=false,edge=false){
 const store=new Map([['youtubeAutoMini',enabled?'on':'off']]);
 const f=pipFixture({store}),{window,win,document,listeners,players,timers}=f;
 const popups=[];
 let enter;
 window.navigator={userAgent:'Mozilla/5.0 (Windows NT 10.0) Chrome/159.0.0.0'+(edge?' Edg/159.0.0.0':''),
  mediaSession:{setActionHandler(action,handler){if(action==='enterpictureinpicture')enter=handler}}};
 window.open=(...args)=>{popups.push(args);return win};
 win.document.addEventListener=()=>{};
 const hide=()=>{
  const before=new Set(timers);
  document.hidden=true;listeners.visibilitychange();
  const deadline=[...timers].find(t=>!before.has(t));
  return ()=>{if(timers.delete(deadline))deadline()};
 };
 const back=()=>{document.hidden=false;listeners.visibilitychange()};
 const playing=async()=>{
  await f.api.play(track,f.callbacks);
  players[0].ready();players[0].state(1);
  return players[0];
 };
 return {...f,popups,hide,back,playing,grant:()=>enter({reason:'contentoccluded'})};
}

test('Chrome y Edge esperan a PiP y no interpretan la pausa de origen como una pausa del oyente',async()=>{
 for(const edge of [false,true]){
  const {api,players,playing,hide,back,win,popups,requests,events,$}=chromiumFixture(true,edge);
  const main=await playing();
  if(edge)$('youtubeSize').onclick();
  main.pauseVideo=()=>{main.calls.push('pause');main.state(2)};
  events.length=0;
  const expire=hide();
  assert.equal(requests(),1);assert.deepEqual(main.calls,['play']);
  await flush();expire();assert.equal(popups.length,0);
  assert.equal(main.calls.at(-1),'pause');
  assert(!events.some(([type])=>type==='pause'));
  win.onYouTubeIframeAPIReady();
  const mini=players[1];mini.ready();
  assert.deepEqual(mini.calls,['play']);mini.state(1);
  mini.getCurrentTime=()=>87.5;back();
  assert(!win.closed);assert.deepEqual(main.calls,['play','pause']);
  for(let i=0;i<3;i++){hide()();back()}
  assert.equal(requests(),1);assert.deepEqual(mini.calls,['play']);
  assert.deepEqual(main.calls,['play','pause']);
  await $('youtubePip').onclick();
  assert.deepEqual(main.calls.slice(-2),[[87.5,true],'play']);
  api.stop();
 }
});

test('La acción multimedia posterior a visibilitychange tiene prioridad sobre la miniventana',async()=>{
 const {api,window,win,players,playing,hide,grant,popups}=chromiumFixture(true,true);
 let attempts=0;
 window.documentPictureInPicture.requestWindow=async()=>{
  if(!attempts++)throw Error('NotAllowedError');
  return win;
 };
 const main=await playing();
 const expire=hide();await flush();assert(!main.calls.includes('pause'));
 await grant();expire();assert.equal(attempts,2);
 win.onYouTubeIframeAPIReady();players[1].ready();
 assert.deepEqual(players[1].calls,['play']);assert.equal(popups.length,0);
 api.stop();
});

test('Una miniventana automática requiere la preferencia, permiso y una canción activa',async()=>{
 for(const mode of ['off','denied','allowed','hidden','return','pause','stop','native']){
  const {api,window,win,players,playing,hide,back,popups,document,timers}=chromiumFixture(mode!=='off');
  window.documentPictureInPicture.requestWindow=async()=>{throw Error('NotAllowedError')};
  if(mode==='denied')window.open=()=>{popups.push(null);return null};
  if(mode==='hidden')win.document.hidden=true;
  const main=await playing();
  const expire=hide();await flush();
  if(mode==='return')back();
  if(mode==='pause')api.pause();
  if(mode==='stop')api.stop();
  if(mode==='native')document.pictureInPictureElement=main.frame;
  expire();await flush();
  assert.equal(popups.length,['allowed','denied','hidden'].includes(mode)?1:0,mode);
  if(mode==='allowed'){
   assert.equal(win.opener,null);win.onYouTubeIframeAPIReady();
   const mini=players[1];mini.ready();mini.state(1);
   assert.deepEqual(mini.calls,['play']);
   assert.equal(new URL(mini.frame.src).searchParams.get('start'),'60');
   mini.getCurrentTime=()=>78;back();assert(win.closed);
   assert.deepEqual(main.calls.slice(-2),[[78,true],'play']);
  }else if(['denied','off','hidden'].includes(mode)){
   if(mode==='hidden')assert(win.closed);
   assert.equal(main.calls.at(-1),'pause');back();
   assert.equal(main.calls.at(-1),'play');
  }else if(mode==='pause'){back();assert.equal(main.calls.at(-1),'pause')}
  else if(mode==='stop')assert.equal(main.calls.at(-1),'destroy');
  else assert.deepEqual(main.calls,['play']);
  api.stop();assert.equal(timers.size,0);
 }
});

test('Si se bloquea el sonido en PiP manual la página visible recupera el audio',async()=>{
 const {api,playing,win,players,$}=chromiumFixture();
 const main=await playing();
 await $('youtubePip').onclick();win.onYouTubeIframeAPIReady();
 const mini=players[1];mini.ready();mini.events.onAutoplayBlocked({target:mini});
 assert(win.closed);assert.deepEqual(main.calls.slice(-2),['pause','play']);
 assert.equal($('youtubePip')['aria-pressed'],'false');
 api.stop();
});

test('PiP distingue el bloqueo de la URL antes del SDK del bloqueo definitivo y evita rebobinar',async()=>{
 for(const outcome of ['playing','blocked','paused','loading']){
  const {api,players,playing,hide,back,win,events}=chromiumFixture(false,true);
  const main=await playing();
  main.getCurrentTime=()=>60.87;
  main.setVolume=()=>assert.fail('No copiar el volumen de un visor sin iniciar');
  hide();await flush();win.onYouTubeIframeAPIReady();
  const mini=players[1];mini.getPlayerState=()=>-1;
  mini.events.onAutoplayBlocked({target:mini});
  if(outcome==='paused')api.pause();
  if(outcome!=='loading')mini.ready();
  if(outcome==='playing'){
   assert.deepEqual(mini.calls,['play']);
   mini.state(1);back();
   assert(!win.closed);assert(api.reloadPlaying);
   assert.deepEqual(main.calls,['play','pause']);
  }else{
   mini.getVolume=()=>0;
   if(outcome==='blocked')mini.events.onAutoplayBlocked({target:mini});
   back();assert(win.closed);
   assert.deepEqual(main.calls,outcome==='paused'?['play','pause']:['play','pause','play']);
   if(outcome==='paused')assert(!mini.calls.includes('play'));
   if(outcome==='blocked')assert(events.some(([type])=>type==='pause'));
  }
  api.stop();
 }
});

test('Reproducción continua usa el primer Play con sonido y conserva la ventana durante los cambios de pestaña',async()=>{
 for(const button of ['sound','resume','switch']){
  const {api,players,callbacks,playing,win,requests,hide,back,$,timers}=chromiumFixture();
  if(button==='switch'){
   await playing();
   api.setContinuous(true);
  }else{
   api.setContinuous(true);
   await api.play(track,callbacks);
   const main=players[0];main.ready();main.events.onAutoplayBlocked({target:main});
   assert.equal(requests(),0);
   if(button==='sound')$('youtubeSound').onclick();
   else api.resumeAudio();
  }
  assert.equal(requests(),1);await flush();win.onYouTubeIframeAPIReady();
  const mini=players[1];
  mini.ready();mini.state(1);
  assert.equal($('youtubeSound').hidden,true);
  const before=players[0].calls.slice();
  for(let i=0;i<4;i++){hide()();back()}
  assert(!win.closed);assert.equal(requests(),1);
  assert.deepEqual(players[0].calls,before);assert.deepEqual(mini.calls,['play']);
  api.pause();mini.state(2);hide()();back();
  assert.deepEqual(mini.calls,['play','pause']);
  api.setContinuous(false);assert(win.closed);
  assert.deepEqual(players[0].calls,before);
  api.stop();assert.equal(timers.size,0);
 }
});

test('Un Play con gesto puede iniciar directamente en PiP sin crear dos visores con audio',async()=>{
 for(const outcome of ['allowed','denied','cancel']){
  const {api,window,win,players,callbacks,requests,$,timers}=chromiumFixture();
  api.setContinuous(true);
  window.navigator.userActivation={isActive:true};
  if(outcome==='denied')window.documentPictureInPicture.requestWindow=async()=>{throw Error('NotAllowedError')};
  const pending=api.play(track,callbacks);
  if(outcome==='cancel')api.stop();
  await pending;await flush();
  if(outcome==='cancel'){
   assert(win.closed);assert.equal(players.length,0);
  }else if(outcome==='denied'){
   assert.equal(players.length,1);
   const main=players[0];main.ready();main.state(1);
   assert.equal(api.reloadPlaying,true);
  }else{
   assert.equal(requests(),1);assert.equal(players.length,0);
   win.onYouTubeIframeAPIReady();
   const mini=players[0];mini.ready();mini.state(1);
   assert.equal(api.reloadPlaying,true);
   mini.getCurrentTime=()=>36;
   await $('youtubePip').onclick();
   assert(win.closed);
   assert.equal(new URL(players[1].frame.src).searchParams.get('start'),'36');
  }
  api.stop();assert.equal(timers.size,0);
 }
});

test('Cerrar PiP con menos de un tercio de segundo de diferencia no vacía el búfer',async()=>{
 const {api,players,playing,win,$}=chromiumFixture();
 const main=await playing();main.getCurrentTime=()=>42.6;
 await $('youtubePip').onclick();win.onYouTubeIframeAPIReady();
 const mini=players[1];mini.ready();mini.getCurrentTime=()=>42.9;mini.state(1);
 await $('youtubePip').onclick();
 assert.deepEqual(main.calls,['play','pause','play']);
 api.stop();
});

test('Un PiP que solo confirma onReady no queda cargando indefinidamente ni interrumpe una escucha válida',async()=>{
 for(const outcome of ['stalled','away','started','paused','blocked','stop']){
  const {api,players,playing,win,hide,back}=chromiumFixture();
  let deadline;
  win.setTimeout=(fn,ms)=>{if(ms===14000)deadline=fn;return fn};
  const main=await playing();
  if(outcome==='away'||outcome==='blocked')hide();
  else api.setContinuous(true);
  await flush();win.onYouTubeIframeAPIReady();
  const mini=players[1];mini.getPlayerState=()=>3;mini.ready();
  assert.equal(typeof deadline,'function');
  if(outcome==='started')mini.state(1);
  if(outcome==='paused')api.pause();
  if(outcome==='blocked')mini.events.onAutoplayBlocked({target:mini});
  if(outcome==='stop')api.stop();
  deadline();
  if(outcome==='stalled'||outcome==='away'){
   assert(win.closed);
   if(outcome==='away'){
    assert.equal(main.calls.at(-1),'pause');
    back();
   }
   assert.deepEqual(main.calls,['play','pause','play']);
   assert.deepEqual(mini.calls,['destroy']);
  }else if(outcome==='stop')assert.equal(main.calls.at(-1),'destroy');
  else{
   assert(!win.closed);
   assert.equal(main.calls.at(-1),'pause');
   assert.equal(api.reloadPlaying,outcome==='started');
  }
  api.stop();
 }
});
