import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=['shared/ui.js','shared/artwork.js','features/player/audio-session.js']
 .map(path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')).join('\n');
function setup(){
 const handlers=new Map(),clicks=[];
 const mediaSession={
  metadata:null,playbackState:'none',
  setActionHandler(action,handler){
   if(handler)handlers.set(action,handler);
   else handlers.delete(action);
  }
 };
 const audioSession={type:'auto'};
 const buttons={
  prevAudio:{disabled:true,click:()=>clicks.push('prev')},
  nextAudio:{disabled:false,click:()=>clicks.push('next')}
 };
 const env={
  navigator:{audioSession,mediaSession},
  byId:new Map(),unique:values=>[...new Set(values)],document:{createElement:()=>({})},
  MediaMetadata:class {constructor(data){Object.assign(this,data)}},
  audio:{src:'preview.m4a',paused:false},
  currentSample:{t:'Uno',title:'Uno',artist:'Grupo',a:{id:'1',title:'Álbum'}},
  loadingSample:false,streaming:null,youtubePlayback:{},streamPlaying:false,
  isRunning:()=>env.streaming?env.streamPlaying:!env.audio.paused,
  toggleAudio(){env.audio.paused=!env.audio.paused},
  stopSample(){env.currentSample=null},
  $:id=>buttons[id]
 };
 const {sync,loadArt}=Function('env','with(env){'+source+';return {...audioSessionControls,loadArt}}')(env);
 function image(album){
  env.byId.set(album.id,album);
  const node={dataset:{art:album.id},append(img){this.img=img}};
  loadArt({querySelectorAll:()=>[node]});
  return node.img;
 }
 return {env,sync,image,handlers,clicks,buttons,audioSession,mediaSession};
}

test('la portada sigue a la pista, permanece en pausa y se retira al cerrar el reproductor',()=>{
 const {env,sync,mediaSession}=setup();
 const cover='https://is1-ssl.mzstatic.com/image/thumb/album/400x400bb.jpg';
 env.currentSample.a.cover=cover;
 sync();
 assert.equal(env.audio.title,'Uno');
 const first=mediaSession.metadata;
 assert.deepEqual(first.artwork,[{src:cover}]);
 const picture=first.artwork;
 env.audio.paused=true;sync();
 assert.equal(mediaSession.metadata.artwork,picture);
 const second='https://i.scdn.co/image/album';
 env.currentSample={t:'Dos',title:'Dos',artist:'Artista',a:{id:'2',title:'Otro',cover:second}};
 sync();
 assert.equal(env.audio.title,'Dos');
 assert.deepEqual(mediaSession.metadata.artwork,[{src:second}]);
 env.currentSample=null;sync();
 assert.equal(mediaSession.metadata,null);
});

test('la portada recuperada en el mapa actualiza solo el disco que suena',()=>{
 const {env,sync,mediaSession,image}=setup();
 const album=env.currentSample.a;
 album.cover='https://example.org/broken.jpg';
 album.mbid='12250a8b-6ead-41b3-bab1-0e47869d8f2e';
 const img=image(album);
 sync();
 const first=mediaSession.metadata;
 assert.equal(first.artwork[0].src,album.cover);
 img.onerror();img.onload();
 assert.equal(mediaSession.metadata,first);
 assert.equal(first.artwork[0].src,'https://coverartarchive.org/release/'+album.mbid+'/front-250');
 const late=image({id:'other',cover:'https://example.org/unrelated.jpg'});
 late.onload();
 assert.equal(first.artwork[0].src,img.src);
 const next=image({id:'2',cover:'https://example.org/next.jpg'});
 next.onload();
 env.currentSample={title:'Dos',t:'Dos',a:{id:'2'}};
 sync();
 assert.equal(mediaSession.metadata.artwork[0].src,next.src);
 const stale=image({...album,id:'1',cover:album.cover});
 stale.src='https://example.org/old.jpg';stale.onload();
 assert.equal(mediaSession.metadata.artwork[0].src,next.src);
});

test('si el servicio de audio deja la ficha libre, Sonexo publica la portada sin tomar los controles',()=>{
 const {env,sync,mediaSession,handlers,image}=setup();
 const cover=env.currentSample.a.cover='https://example.org/album.jpg';
 const play=()=>{};
 mediaSession.setActionHandler('play',play);
 env.streaming={};sync();
 assert.equal(mediaSession.metadata,null);
 env.streamPlaying=true;sync();
 assert.deepEqual(mediaSession.metadata.artwork,[{src:cover}]);
 assert.equal(handlers.size,1);
 assert.equal(handlers.get('play'),play);
 const sdk=mediaSession.metadata={title:'SDK'};
 const late=image(env.currentSample.a);
 late.src='https://example.org/new.jpg';late.onload();
 assert.deepEqual(sdk,{title:'SDK'});
 env.streaming=env.youtubePlayback;sync();
 assert.equal(mediaSession.metadata,sdk);
 assert.equal(handlers.get('play'),play);
});

test('una portada insegura o rechazada no impide controlar el audio',()=>{
 const {env,sync,mediaSession,handlers}=setup();
 env.currentSample.a.cover='javascript:alert(1)';
 sync();
 assert.equal(mediaSession.metadata.artwork,undefined);
 Object.defineProperty(mediaSession.metadata,'artwork',{set(){throw Error('No admitido')}});
 env.currentSample.a.cover='https://example.org/art.jpg';
 assert.doesNotThrow(sync);
 assert.equal(mediaSession.metadata.title,'Uno');
 handlers.get('pause')();
 assert.equal(env.audio.paused,true);
});

test('el fragmento conserva controles al pausar y los libera al detenerse',()=>{
 const {env,sync,handlers,clicks,buttons,audioSession,mediaSession}=setup();
 sync();
 assert.equal(audioSession.type,'playback');
 assert.equal(mediaSession.playbackState,'playing');
 assert.equal(mediaSession.metadata.title,'Uno');
 assert.equal(mediaSession.metadata.album,'Álbum');
 assert.equal(handlers.has('previoustrack'),false);
 handlers.get('nexttrack')();
 buttons.prevAudio.disabled=false;buttons.nextAudio.disabled=true;
 handlers.get('pause')();handlers.get('pause')();sync();
 assert.equal(mediaSession.playbackState,'paused');
 assert.equal(audioSession.type,'auto');
 assert.equal(handlers.has('nexttrack'),false);
 handlers.get('previoustrack')();
 assert.deepEqual(clicks,['next','prev']);
 handlers.get('play')();handlers.get('play')();sync();
 assert.equal(env.audio.paused,false);
 assert.equal(audioSession.type,'playback');
 handlers.get('stop')();sync();
 assert.equal(audioSession.type,'auto');
 assert.equal(mediaSession.metadata,null);
 assert.equal(mediaSession.playbackState,'none');
 assert.equal(handlers.size,0);
});

test('al cambiar de pista se invalidan los controles anteriores y YouTube queda fuera',()=>{
 const {env,sync,handlers,audioSession,mediaSession}=setup();
 sync();
 const pause=handlers.get('pause');
 env.loadingSample=true;sync();
 assert.equal(handlers.size,0);
 assert.equal(audioSession.type,'playback');
 env.currentSample={t:'Dos',title:'Dos',artist:'Grupo'};
 env.loadingSample=false;sync();
 pause();
 assert.equal(env.audio.paused,false);
 assert.equal(mediaSession.metadata.title,'Dos');
 env.streaming=env.youtubePlayback;env.streamPlaying=true;sync();
 assert.equal(audioSession.type,'auto');
 assert.equal(mediaSession.metadata,null);
 assert.equal(handlers.size,0);
});

test('preparar un fragmento solo solicita la sesión para audio nativo disponible',()=>{
 const {env,sync,audioSession}=setup();
 env.audio.paused=true;
 env.loadingSample=true;sync(true);
 assert.equal(audioSession.type,'auto');
 env.loadingSample=false;
 env.streaming=env.youtubePlayback;sync(true);
 assert.equal(audioSession.type,'auto');
 env.streaming={};sync(true);
 assert.equal(audioSession.type,'auto');
 env.streaming=null;sync(true);
 assert.equal(audioSession.type,'playback');
 env.loadingSample=true;sync();
 assert.equal(audioSession.type,'playback');
 env.currentSample=null;sync();
 assert.equal(audioSession.type,'auto');
});

test('el inicio y la pausa del fragmento respetan una sesión ya ocupada',()=>{
 for(const type of ['playback','play-and-record']){
  const {env,sync,audioSession}=setup();
  audioSession.type=type;
  env.audio.paused=true;sync(true);
  env.audio.paused=false;sync();
  env.audio.paused=true;sync();
  assert.equal(audioSession.type,type);
 }
});

test('los SDK de música mantienen sus controles y se respeta una sesión de audio ajena',()=>{
 const {env,sync,handlers,audioSession,mediaSession}=setup();
 const metadata=mediaSession.metadata={title:'SDK'};
 env.streaming={};env.streamPlaying=true;sync();
 assert.equal(audioSession.type,'playback');
 assert.equal(mediaSession.metadata,metadata);
 assert.equal(handlers.size,0);
 audioSession.type='play-and-record';
 env.streamPlaying=false;sync();
 env.streaming=null;sync();
 assert.equal(audioSession.type,'play-and-record');
 assert.equal(mediaSession.metadata,metadata);
 assert.equal(handlers.size,0);
});

test('si un SDK toma la sesión, un cambio de fuente conserva su nuevo controlador',()=>{
 const {env,sync,handlers,mediaSession}=setup();
 sync();
 const play=()=>{};
 mediaSession.metadata={title:'SDK'};
 mediaSession.setActionHandler('play',play);
 env.streaming={};sync();
 assert.equal(handlers.get('play'),play);
 assert.equal(mediaSession.metadata.title,'SDK');
});

test('sin soporte, con permisos restringidos o acciones parciales la reproducción sigue disponible',()=>{
 const {env,sync,handlers,mediaSession}=setup();
 env.navigator={};
 assert.doesNotThrow(sync);
 env.navigator={get audioSession(){throw Error('denegado')},mediaSession};
 const set=mediaSession.setActionHandler;
 mediaSession.setActionHandler=(action,handler)=>{
  if(action==='stop')throw Error('no disponible');
  set(action,handler);
 };
 sync();
 assert.equal(handlers.has('stop'),false);
 assert.equal(handlers.has('play'),true);
 assert.equal(mediaSession.playbackState,'playing');
 env.currentSample=null;sync();
 assert.equal(handlers.size,0);
});
