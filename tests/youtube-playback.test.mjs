import {localizedModule,spanishModule} from './localized-module.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';

const source=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
const {clean,item,albums}=Function('SEED',source('core/catalog.js')+'\nreturn {clean,item,albums}')(JSON.parse(source('data/catalog.json')));
const scripts=source('data/youtube.js')+'\n'+source('services/youtube-playback.js');
const track=item(albums.find(a=>a.artist==='Coldplay'&&a.title==='Parachutes'),'Yellow');
const other={artist:'José & Luz',title:'Otra',t:'Otra',a:{ids:{otra:'f5aec138-4f54-41cb-b10e-8e2b2ff55c72'}}};
const video='yKNxeF4KMsY',custom='Test_id-123';
const watch=id=>'https://www.youtube.com/watch?v='+id;
const response=id=>({ok:true,json:async()=>({id})});

test('La canción central tiene un botón de YouTube visible y traducido junto a Play',()=>{
 const locale={language:'es'};
 const env={graph:{records:[{depth:0}]},cur:track,mode:'style',esc:t=>t,cap:t=>t,ic:k=>'['+k+']',
  fav:()=>'',chartBadge:()=>'',picture:()=>'',sampleButton:()=>'<button>Play</button>'};
 const box=localizedModule(locale,...Object.keys(env),source('features/map/render.js')+'\nreturn box')(...Object.values(env));
 const center=()=>box(track,-1,150,200,90,70);
 assert.match(center(),/Play<\/button><button id="playYouTube"[^>]+aria-label="Reproducir canción completa en YouTube">\[youtube\]YouTube<\/button>/);
 locale.language='en';
 assert.match(center(),/aria-label="Play full song on YouTube"/);
 assert.doesNotMatch(box(track,0,150,200,90,70),/playYouTube/);
 assert.doesNotMatch(box(item(track.a),-1,150,200,90,70),/playYouTube/);
});

function setup({fetch=async()=>response(null),store=new Map()}={}){
 const nodes={},listeners={},players=[],events=[],scriptsAdded=[],requests=[];
 const $=id=>nodes[id]??={hidden:true,replaceChildren(...children){this.children=children}};
 const document={
  hidden:false,addEventListener:(type,fn)=>listeners[type]=fn,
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
 const window={YT:{Player}},overlay={hidden:true};
 const callbacks=Object.fromEntries(['ready','playing','pause','progress','ended','error'].map(name=>[name,(...args)=>events.push([name,...args])]));
 const timers=new Set(),schedule=fn=>{timers.add(fn);return fn},clear=fn=>timers.delete(fn);
 const env={
  $,clean,window,document,overlay,location:{origin:'https://sonexo.app'},
  limit:(n,min,max)=>Math.max(min,Math.min(n,max)),read:(k,fallback)=>store.get(k)??fallback,save:(k,v)=>store.set(k,v),
  setTimeout:schedule,clearTimeout:clear,setInterval:schedule,clearInterval:clear,
  fetch:(url,opts)=>{requests.push([new URL(url,'https://sonexo.app'),opts]);return fetch(url,opts)}
 };
 const {api,youtubeId}=spanishModule(...Object.keys(env),scripts+'\nreturn {api:youtubePlayback,youtubeId}')(...Object.values(env));
 return {api,youtubeId,$,window,document,listeners,overlay,players,events,callbacks,requests,timers,scriptsAdded};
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

test('El reproductor visible informa duración completa, progreso, pausa y fin, y libera el iframe al cerrar',async()=>{
 const {api,callbacks,players,requests,$,events,timers}=setup();
 await api.play(track,callbacks);
 assert.equal(requests.length,0);
 const [p]=players,url=new URL(p.frame.src);
 assert.equal(url.origin+url.pathname,'https://www.youtube-nocookie.com/embed/'+video);
 assert.equal(url.searchParams.get('origin'),'https://sonexo.app');
 for(const key of ['controls','playsinline','enablejsapi'])assert.equal(url.searchParams.get(key),'1');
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
 assert.deepEqual(Object.fromEntries(url.searchParams),{artist:other.artist,title:other.title,mbid:other.a.ids.otra});
 assert.equal(options.credentials,'omit');
 assert.equal(api.url,watch(custom));
 assert.equal(api.allowPreviewFallback,false);
 players[0].events.onError({data:150});
 assert.equal(events[0][0],'error');
 assert.match(events[0][1],/YouTube/);
 await api.play(other,callbacks);
 assert.equal(requests.length,1);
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
 alarm();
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
