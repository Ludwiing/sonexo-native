import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/features/player/audio-session.js',import.meta.url),'utf8');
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
  MediaMetadata:class {constructor(data){Object.assign(this,data)}},
  audio:{src:'preview.m4a',paused:false},
  currentSample:{t:'Uno',title:'Uno',artist:'Grupo',a:{title:'Álbum'}},
  loadingSample:false,streaming:null,youtubePlayback:{},streamPlaying:false,
  isRunning:()=>env.streaming?env.streamPlaying:!env.audio.paused,
  toggleAudio(){env.audio.paused=!env.audio.paused},
  stopSample(){env.currentSample=null},
  $:id=>buttons[id]
 };
 const {sync}=Function('env','with(env){'+source+';return audioSessionControls}')(env);
 return {env,sync,handlers,clicks,buttons,audioSession,mediaSession};
}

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
