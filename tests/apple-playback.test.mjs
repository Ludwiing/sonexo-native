import {spanishModule} from './localized-module.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const scripts=['apple-export','apple-playback'].map(name=>readFileSync(new URL('../src/services/'+name+'.js',import.meta.url),'utf8')).join('\n');
const track={id:'x',t:'Canción',title:'Canción',artist:'José',a:{title:'Disco'}};
const song=(id,name='Canción',albumName='Disco')=>({id,type:'songs',attributes:{name,artistName:'Jose',albumName,durationInMillis:240000}});
function setup(refresh){
 const store=new Map(),calls=[],events=[],listeners=new Map();
 const localStorage={getItem:key=>store.get(key),setItem:(k,v)=>store.set(k,v),removeItem:key=>store.delete(key)};
 const samples=new Map([[track.id,{appleId:'11'}]]);
 const music={
  isAuthorized:false,currentPlaybackDuration:240,isPlaying:false,
  async authorize(){calls.push('auth');this.isAuthorized=true},
  async unauthorize(){calls.push('sign-out');this.isAuthorized=false},
  api:{async music(path,query){
   calls.push([path,query]);
   if(path==='v1/me/storefront')return {data:{data:[{id:'do'}]}};
   if(path==='v1/catalog/do/songs')return {data:{data:[song(query.ids,'Otra')]}};
   if(path==='v1/catalog/do/search')return {data:{results:{songs:{data:[song('1','Canción','Otra edición'),song('2')]}}}};
   throw Error(path);
  }},
  addEventListener(key,fn){listeners.set(key,fn)},
  removeEventListener(key,fn){if(listeners.get(key)===fn)listeners.delete(key)},
  async setQueue(q){calls.push(q)},
  async play(){this.isPlaying=true;listeners.get('playbackStateDidChange')?.({state:2})},
  async pause(){this.isPlaying=false;listeners.get('playbackStateDidChange')?.({state:3})},
  async stop(){this.isPlaying=false;calls.push('stop')},
  async seekToTime(t){calls.push(['seek',t])}
 };
 const window={MusicKit:{configure:async()=>calls.push('configured'),getInstance:()=>music,PlaybackStates:{playing:2,paused:3,ended:5,completed:10}}};
 const callbacks={playing:()=>events.push('play'),pause:()=>events.push('pause'),ended:()=>events.push('end'),error:msg=>events.push(msg),progress:x=>events.push(x)};
 const services={appleToken:'dev'};
 const build=()=>spanishModule('window','localStorage','services','samples','clean','refreshAppleService',scripts+'\nreturn {api:applePlayback,exporter:appleExport}')(window,localStorage,services,samples,x=>x.toLowerCase(),refresh);
 return {...build(),build,music,services,calls,callbacks,listeners,events,store};
}
{
 const {api,exporter,services,calls,callbacks,listeners,events,store}=setup();
 assert.equal(await api.resume(),false);
 assert.equal(calls.length,0);
 await exporter.prepare(services.appleToken);
 assert(await api.connect());
 assert.deepEqual(calls.slice(0,2),['configured','auth']);
 assert.deepEqual([...store.values()],['1']);
 assert(api.connected);
 assert.equal(await api.play(track,callbacks),true);
 assert.deepEqual(calls.at(-1),{song:'2'});
 assert.equal(calls[3][1].ids,'11');
 listeners.get('playbackTimeDidChange')({currentPlaybackTime:60});
 await api.seek(.5);
 assert.deepEqual(calls.at(-1),['seek',120]);
 await api.pause();await api.resumeAudio();
 const state=listeners.get('playbackStateDidChange');
 state({state:5});state({state:10});
 assert.deepEqual(events,['play',.25,'pause','play','end']);
 assert.equal(listeners.size,0);
 await api.disconnect();
 assert.equal(api.connected,false);
 assert.equal(calls.at(-1),'sign-out');
 assert(!store.size);
}
{
 const {api,build,calls,music}=setup();
 await api.connect();
 const restored=build().api;
 assert(await restored.resume());
 assert.equal(calls.filter(c=>c==='auth').length,1);
 music.isAuthorized=false;
 assert(!restored.connected);
 assert.equal(await build().api.resume(),false);
 assert.equal(calls.filter(c=>c==='auth').length,1);
}
{
 const {api,services,music,calls,callbacks,events,listeners}=setup();
 services.appleToken='';
 await assert.rejects(api.connect(),/MusicKit/);
 assert(!calls.length);
 services.appleToken='dev';
 music.authorize=async()=>{throw Error('cancel')};
 await assert.rejects(api.connect(),/autorización/);
 await assert.rejects(api.play(track,callbacks),/autorizar/);
 music.authorize=async()=>{music.isAuthorized=true};
 await api.connect();
 music.currentPlaybackDuration=30;
 await assert.rejects(api.play(track,callbacks),/suscripción/);
 assert(!events.length&&!listeners.size);
 music.currentPlaybackDuration=240;
 await api.play(track,callbacks);
 listeners.get('playbackError')();
 assert.equal(events[0],'play');
 assert.match(events[1],/suscripción/);
 assert(!listeners.size);
}
{
 const {api,music,calls,callbacks,events}=setup();
 await api.connect();
 let complete;
 music.api.music=()=>new Promise(resolve=>complete=resolve);
 const pending=api.play(track,callbacks);
 api.stop();
 complete({data:{data:[song('11')]}});
 await assert.rejects(pending,/canceló/);
 assert(!events.length);
 assert(!calls.some(c=>c.song));
 music.api.music=async()=>({data:{data:[]}});
 await assert.rejects(api.play(track,callbacks),/región/);
}
{
 const {api,music,callbacks,calls,events}=setup();
 await api.connect();
 let release,queued;
 const waiting=new Promise(resolve=>queued=resolve);
 music.setQueue=({song})=>{calls.push('queue '+song);if(song==='2')return new Promise(resolve=>{release=resolve;queued()})};
 const old=api.play(track,callbacks);
 await waiting;
 music.api.music=async()=>({data:{data:[song('33')]}});
 const latest=api.play({...track,id:'second',a:{...track.a,storeIds:{'canción':'33'}}},callbacks);
 await assert.rejects(old,/canceló/);
 assert(!events.length);
 release();
 assert(await latest);
 assert.deepEqual(calls.filter(v=>String(v).startsWith('queue')),['queue 2','queue 33']);
 assert.deepEqual(events,['play']);
 music.api.music=async()=>{throw {status:403}};
 await assert.rejects(api.play({...track,id:'third'},callbacks),/autorizar/);
 assert(!api.connected);
}
console.log('Apple Music simulado · sesión, reproducción, pausa, progreso, fin, cancelación y muestras verificadas.');

test('MusicKit conserva el volumen de escucha y emite la duración real durante un fundido',async()=>{
 const {api,music,callbacks,listeners}=setup();
 music.volume=.58;
 let clock;
 callbacks.progress=(fraction,seconds)=>clock=[fraction,seconds];
 await api.connect();
 await api.play(track,callbacks);
 listeners.get('playbackTimeDidChange')({currentPlaybackTime:180});
 assert.deepEqual(clock,[.75,240]);
 api.setLoopGain(.5);assert.equal(music.volume,.29);
 api.setLoopGain(0);assert.equal(music.volume,0);
 api.setLoopGain(1);assert.equal(music.volume,.58);
 music.volume=.7;
 api.setLoopGain(.5);assert.equal(music.volume,.35);
 api.stop();assert.equal(music.volume,.7);
});

test('Solo muestras o autorización revocada nunca cuentan como reproducción completa',async()=>{
 const {api,music,callbacks,events,listeners}=setup();
 assert.equal(api.allowPreviewFallback,false);
 music.isPreviewOnly=true;
 await assert.rejects(api.connect(),/muestra/);
 assert.equal(api.connected,false);
 music.isPreviewOnly=false;
 await api.connect();
 await api.play(track,callbacks);
 music.nowPlayingItem={isPreview:true};
 listeners.get('playbackTimeDidChange')({currentPlaybackTime:1});
 assert.match(events.at(-1),/muestra/); assert.equal(listeners.size,0);
 music.nowPlayingItem=null;
 music.setQueue=async()=>{throw {response:{status:403}}};
 await assert.rejects(api.play(track,callbacks),/autorizar/);
 assert.equal(api.connected,false);
});

test('MusicKit renueva el token de servidor entre pistas y restaura sin volver a pedir acceso',async()=>{
 let token='public-1';
 const {services,api,build,calls,callbacks}=setup(async()=>{services.appleToken=token;return true});
 services.appleServer=true;services.appleToken='';
 assert.equal(await api.connect(),true);
 const restored=build().api;
 services.appleToken='';
 assert.equal(await restored.resume(),true);
 token='public-2';
 assert.equal(await restored.play(track,callbacks),true);
 assert.equal(services.appleToken,'public-2');
 assert.equal(calls.filter(v=>v==='auth').length,1);
 assert.equal(calls.filter(v=>v==='configured').length,3);
 restored.stop();
});

test('Una edición ausente en otra tienda permite buscar por artista y título',async()=>{
 const {api,music,callbacks,calls}=setup();
 await api.connect();
 const request=music.api.music;
 music.api.music=async(path,params)=>{
  if(path.endsWith('/songs'))throw {response:{status:404}};
  return request(path,params);
 };
 assert.equal(await api.play(track,callbacks),true);
 assert.deepEqual(calls.at(-1),{song:'2'});
 api.stop();
});

const accountSource=['settings/appearance','account/account'].map(path=>
 readFileSync(new URL('../src/features/'+path+'.js',import.meta.url),'utf8')
).join('\n');
function accountUI({advanced=false,spotifyId="",configured=false,server=false,id='11',spotifyPlayback={},preference=''}={}){
 const shown=[],calls=[],nodes=new Map();
 const brand={src:'./assets/sonexo-header.svg?v=red',dataset:{spotify:'./assets/sonexo-header-green.svg?v=green'}};
 const icon={href:brand.src};
 const make=()=>({setAttribute(){},removeAttribute(){},toggleAttribute(){},classList:{toggle(){}}});
 const $=name=>nodes.get(name);
 nodes.set('musicAccount',make());nodes.set('prevAudio',make());
 const song={...track,a:{...track.a,storeIds:{'canción':id}}};
 const services={spotifyId,appleServer:server,appleToken:configured?'developer':''};
 const applePlayback={async connect(){calls.push('connect');this.connected=true;return true}};
 const panel={
  querySelector:()=> $('apple'),
  querySelectorAll:()=> $('apple')?[$('apple')]:[]
 };
 const env={
  $,applePlayback,panel,spotifyPlayback,read:()=>preference,location:{search:advanced?'?advanced':'',href:'https://www.sonexo.app/'},pack:song=>({t:song.t}),notify:msg=>calls.push(msg),youtubePlayback:{link:()=>'',search:()=>''},services,currentSample:song,cur:song,
  singleVideo:false,playOnYouTube:v=>calls.push(['youtube',v.id]),
  navigator:{language:'es-DO'},samples:new Map(),queue:[song],position:0,fullProblem:'',
  appleExport:{prepare:async()=>true},refreshAppleService:async()=>{services.appleToken='developer';return true},
  document:{documentElement:{dataset:{}},querySelector:selector=>({'.logo img':brand,'link[rel="icon"][type="image/svg+xml"]':icon})[selector],querySelectorAll:()=>[]},
  isRunning:()=>true,playAt:i=>calls.push(['play',i]),dismiss:()=>calls.push('dismiss'),
  resolvePreview:async()=>{},sampleRequest:0,save(){},syncPlayer(){},ic:x=>x,anchor:()=>'',safeUrl:x=>x,
  esc:x=>x,clean:x=>x.toLowerCase(),
  mount:body=>{
   shown.push(body);
   for(const match of body.matchAll(/id="(\w+)"/g))nodes.set(match[1],make());
   if(body.includes('data-service="apple"'))nodes.set('apple',{...make(),dataset:{service:'apple'}});
  }
 };
 const {open,select,restoreSession,problem,choice}=spanishModule(...Object.keys(env),accountSource+
  '\nlet panelVersion=0; function showPanel(t,i,body){mount(body);return ++panelVersion} return {open:accountPanel, select:selectService,restoreSession:restoreService,problem:appleSessionProblem,choice:playbackChoice};')(...Object.values(env));
 return {open,$,shown,calls,select,brand,icon,restoreSession,problem,choice};
}

test('Reproducción separa los servicios y los enlaces de la biblioteca y del selector de videos',()=>{
 const {open,$,shown,select}=accountUI();
 select('youtube');open();
 assert.doesNotMatch(shown[0],/id="(?:openProfile|videoChoices|youtubeForm)"/);
 assert.match(shown[0],/<details class="playbackExtra">.*id="youtubeSignIn"/);
 assert.equal(shown[0].split('id="spotifyChoice"').length,2);
 $('changeTrackVideo').onclick();
 assert.match(shown[1],/id="youtubeForm".*id="videoChoices"/);
 assert.doesNotMatch(shown[1],/id="(?:spotifyChoice|scAccount|openProfile|changeTrackVideo)"/);
});

test('Sin MusicKit el panel prioriza la pista de Apple Music y separa la sesión del reproductor externo',()=>{
 const {open,shown}=accountUI();open();
 assert.match(shown[0],/openApple" class="primary" href="https:\/\/music.apple.com\/do\/song\/11"/);
 assert.match(shown[0],/solo funciona dentro de ese recuadro/);
 assert.doesNotMatch(shown[0],/data-service="apple"/);
 const fallback=accountUI({id:''});fallback.open();
 assert.match(fallback.shown[0],/apple.com\/do\/search\?term=Canci%C3%B3n%20Jos%C3%A9/);
});

test('El acceso a YouTube sigue disponible mientras se configura Apple y permite cambiar de video',()=>{
 const {open,$,shown,calls}=accountUI({server:true});
 open();
 assert.match(shown[0],/id="playYouTubeOnce"/);
 $('playYouTubeOnce').onclick();
 assert.deepEqual(calls,['dismiss',['youtube',track.id]]);
 open('video');
 assert.match(shown.at(-1),/id="youtubeForm"/);
 assert.doesNotMatch(shown.at(-1),/id="disconnectMusic"/);
});

test('Al conectar Apple Music desde un fragmento activo se reinicia la canción desde la cuenta',async()=>{
 for(const options of [{configured:true},{server:true}]){
  const {open,shown,calls,$}=accountUI(options);
  open();await new Promise(resolve=>setImmediate(resolve));
  assert.match(shown.at(-1),/data-service="apple"/);
  await $('apple').onclick();
  assert.deepEqual(calls,['connect','dismiss',['play',0]]);
 }
});

test('Alternar servicios mantiene la misma onda blanca en la cabecera y en la pestaña',()=>{
 const {select,brand,icon}=accountUI();
 const standard=brand.src;
 for(const service of ['spotify','apple','spotify','']){
  select(service);
  assert.equal(brand.src,service==='spotify'?brand.dataset.spotify:standard);
  assert.equal(icon.href,brand.src);
 }
});
test('MusicKit elige la grabación reproducible en la tienda del suscriptor y conserva los invitados',async()=>{
 const {api,music,calls,callbacks}=setup();
 await api.connect();
 const sample=song('11'), edition=song('55');
 sample.attributes.playParams=null;
 edition.attributes.artistName='José & Invitada';
 edition.attributes.playParams={id:'55',kind:'song'};
 music.api.music=async path=>path.endsWith('/songs')?{data:{data:[sample]}}:
   {data:{results:{songs:{data:[sample,edition]}}}};
 assert(await api.play({...track,title:'Canción (feat. Invitada)'},callbacks));
 assert.deepEqual(calls.at(-1),{song:'55'});
 api.stop();
 await assert.rejects(api.play({...track,id:'unknown',title:'Canción (feat. Otro)'},callbacks),/región/);
});
test('MusicKit detiene una cola de muestras antes de iniciar el audio',async()=>{
 const {api,music,callbacks,events}=setup();
 await api.connect();
 music.setQueue=async()=>{music.nowPlayingItem={attributes:{isPreview:true}}};
 music.play=async()=>assert.fail('No se debe iniciar una muestra');
 await assert.rejects(api.play(track,callbacks),/muestra/);
 assert.deepEqual(events,[]);
});


test('Una sesión de Spotify vencida conserva el proveedor y pide una decisión antes de las muestras',async()=>{
 const f=accountUI({preference:'spotify',spotifyPlayback:{resume:async()=>false}});
 await f.restoreSession();
 assert.equal(f.choice(),'spotify');
 assert.match(f.problem(),/Spotify/);
 f.open();
 assert.match(f.shown[0],/id="choosePreview"/);
 f.select('');
 assert.equal(f.choice(),'');
 assert.equal(f.problem(),'');
});

test('Playback offers Spotify sign-in without any developer controls',async()=>{
 for(const advanced of [false,true]){
  const calls=[];
  const f=accountUI({advanced,spotifyId:'a'.repeat(32),spotifyPlayback:{connect:async selection=>calls.push(selection)}});
  f.open();
  assert.match(f.shown[0],/Iniciar sesión con Spotify/);
  assert.doesNotMatch(f.shown[0],/spotifyClient|spotifySetup|Client ID|Client Secret|developer.spotify/);
  await f.$('spotifyChoice').onclick();
  assert.deepEqual(calls,[{t:'Canción'}]);
 }
 const offline=accountUI({advanced:true});
 offline.open();
 assert.match(offline.shown[0],/Reproductor integrado/);
 assert.doesNotMatch(offline.shown[0],/spotifyClient|spotifySetup|Client ID|Iniciar sesión con Spotify/);
});

test('El volumen de MusicKit se ajusta sin interrumpir el fundido',async()=>{
 const {api,music,callbacks}=setup();
 assert.equal(api.setVolume(.5),false);
 music.volume=.64;
 await api.connect();
 await api.play(track,callbacks);
 api.setLoopGain(.5);
 assert.equal(api.getVolume(),.64);
 assert.equal(api.setVolume(.4),true);
 assert.equal(music.volume,.2);
 api.setLoopGain(1);assert.equal(music.volume,.4);
 api.setVolume(0);assert.equal(music.volume,0);
 api.stop();
});
