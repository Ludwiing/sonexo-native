import {spanishModule} from './localized-module.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, webcrypto} from 'node:crypto';

const source=readFileSync(new URL('../src/services/spotify-playback.js', import.meta.url),'utf8');
const create=spanishModule('services','window','location','history','sessionStorage','fetch','crypto',source+'\nreturn spotifyPlayback;');
const id='c'.repeat(32);
const song={title:'Saoko',artist:'Rosalía',a:{title:'Motomami'}};
function setup(spotifyId=id) {
 const requests=[],events=[],cache=new Map(),settings={};
 const location=new URL('https://sonexo.example/');
 location.assign=url=>{settings.login=new URL(url)};
 const history={replaceState:(_,__,path)=>{location.href=new URL(path,location).href}};
 const storage={getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)};
 const track={artists:[{name:'ROSALIA'}],name:'Saoko',uri:'spotify:track:ok',album:{name:'MOTOMAMI'}};
 const state=(position,paused)=>settings.player.send('player_state_changed',{track_window:{current_track:track},position,duration:150000,paused});
 class Player {
  constructor(options){this.options=options;this.handlers={};settings.player=this;}
  addListener(name,cb){this.handlers[name]=cb;}
  send(name,data){this.handlers[name](data);}
  async connect(){this.options.getOAuthToken(v=>{settings.auth=v});this.send('ready',{device_id:'web-device'});return true;}
  async activateElement(){events.push('activate');}
  async pause(){state(2000,true);}
  async resume(){state(2000,false);}
  async seek(ms){state(ms,false);}
  disconnect(){events.push('disconnect');}
 }
 async function fetch(url,init){
  const uri=new URL(url);
  requests.push({url:uri,init});
  if(uri.origin==='https://accounts.spotify.com'){
   const response={scope:'streaming user-modify-playback-state',access_token:'valid',expires_in:3600};
   if(init.body.get('grant_type')==='authorization_code')Object.assign(response,{refresh_token:'renew',expires_in:settings.early?2:3600});
   else Object.assign(response,{access_token:'new-token',refresh_token:'rotated'});
   return Response.json(response);
  }
  if(uri.pathname==='/v1/search'){
   const wrong=[{...track,name:'SAOKO LIVE'},{...track,artists:[{name:'Otra'}]},{...track,is_playable:false}];
   return Response.json({tracks:{items:settings.empty?wrong:[...wrong,track]}});
  }
  if(uri.pathname==='/v1/me/player/play'){
   if(settings.notReady){settings.notReady=false;return new Response(null,{status:404})}
   if(settings.free)settings.player.send('account_error',{});
   else state(0,false);
   return new Response(null,{status:204});
  }
  throw Error('Petición inesperada');
 }
 const load=()=>create({spotifyId},{Spotify:{Player}},location,history,storage,fetch,webcrypto);
 const callbacks={playing:()=>events.push('playing'),pause:()=>events.push('pause'),progress:x=>settings.progress=x,
  ended:()=>events.push('ended'),error:m=>events.push(m)};
 async function begin(){
  await load().connect();
  const q=settings.login.searchParams;
  location.search='?state='+q.get('state')+'&code=test';
  return q;
 }
 return {load,begin,settings,requests,events,state,location,cache,callbacks,track};
}
test('Spotify reproduce en el dispositivo local, renueva la sesión PKCE y reconoce el final',async t=>{
 const f=setup();f.settings.early=true;
 const q=await f.begin();
 assert.match(q.get('state'),/^sx-play-/);
 assert.equal(q.get('scope'),'streaming user-modify-playback-state');
 assert.equal(q.get('redirect_uri'),'https://sonexo.example/');
 const app=f.load();t.after(()=>app.disconnect());
 assert(await app.resume());
 assert(app.connected);
 assert.equal(f.location.search,'');
 const verifier=f.requests[0].init.body.get('code_verifier');
 assert.equal(createHash('sha256').update(verifier).digest('base64url'),q.get('code_challenge'));
 assert(await app.play(song,f.callbacks));
 assert.equal(app.url,'https://open.spotify.com/track/ok');
 assert.equal(f.requests[1].init.body.get('refresh_token'),'renew');
 assert.equal(f.settings.auth,'new-token');
 assert.equal(f.requests.at(-1).url.searchParams.get('device_id'),'web-device');
 assert.equal(f.requests.at(-1).init.method,'PUT');
 assert.deepEqual(JSON.parse(f.requests.at(-1).init.body).uris,['spotify:track:ok']);
 assert.deepEqual(f.events,['activate','playing']);
 await app.pause();await app.resumeAudio();await app.seek(.5);
 assert.equal(f.settings.progress,.5);
 f.state(149500,false);f.state(0,true);f.state(0,true);
 assert.deepEqual(f.events,['activate','playing','pause','playing','ended']);
 assert.equal(f.settings.progress,1);
 assert.match([...f.cache.values()][0],/rotated/);
 app.disconnect();
 assert(!app.connected);
 assert(!f.cache.size);
 assert.equal(await f.load().resume(),false);
});
test('Spotify ignora OAuth de playlists y rechaza un state distinto o reutilizado',async()=>{
 const f=setup(),app=f.load();
 const q=await f.begin();
 f.location.search='?state=sonexo_example&code=test';
 assert.equal(await app.resume(),false);
 assert.match(f.location.search,/sonexo_example/);
 f.location.search='?state=sx-play-falso&code=test';
 await assert.rejects(app.resume(),/esta sesión/);
 f.location.search='?state='+q.get('state')+'&error=access_denied';
 await assert.rejects(app.resume(),/canceló/);
 f.location.search='?state='+q.get('state')+'&code=test';
 await assert.rejects(app.resume(),/esta sesión/);
 assert.equal(f.requests.length,0);
});
test('Una pista ambigua, una cancelación y una cuenta sin Premium detienen el intento',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());
 await app.resume();
 f.settings.empty=true;
 await assert.rejects(app.play(song,f.callbacks),/coincidencia segura/);
 f.settings.empty=false;
 const attempt=app.play(song,f.callbacks);app.stop();
 assert.equal(await attempt,false);
 f.settings.free=true;
 await assert.rejects(app.play(song,f.callbacks),/Premium/);
 assert(!f.events.includes('playing'));
 assert.equal(f.requests.filter(r=>r.init.method==='PUT').length,1);
});

test('Spotify aplica el fundido relativo al volumen de la sesión y lo restablece al parar',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());
 await app.resume();
 let duration,volume=.4;
 const values=[];
 await app.play(song,{progress:(_,seconds)=>duration=seconds});
 const player=f.settings.player;
 player.getVolume=async()=>volume;
 player.setVolume=async value=>{values.push(value);volume=value};
 assert.equal(duration,150);
 await app.setLoopGain(.5);
 assert.equal(volume,.2);
 await app.setLoopGain(.25);
 assert.equal(volume,.1);
 await app.setLoopGain(1);
 assert.equal(volume,.4);
 volume=.8;
 const gain=app.setLoopGain(.5);
 app.setLoopGain(.25);
 await gain;
 assert.equal(volume,.2);
 app.stop();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(volume,.8);
 assert.deepEqual(values,[.2,.1,.4,.2,.8]);
});
test('Un Client ID propio funciona sin credenciales de servidor y se limita a la sesión de esa pestaña',async t=>{
 const f=setup(''),initial=f.load();
 assert.equal(initial.canConfigure,true);
 assert.equal(initial.allowPreviewFallback,false);
 assert.equal(initial.redirect(),'https://sonexo.example/');
 assert.equal(initial.useClient('unvalor'),false);
 assert.equal(initial.useClient(id),true);
 const song={a:'r',t:'Canción'};
 await initial.connect(song);
 const q=f.settings.login.searchParams;
 assert.equal(q.get('client_id'),id);
 assert(!f.settings.login.href.includes('Canción'));
 f.location.search='?state='+q.get('state')+'&code=test';
 const app=f.load();t.after(()=>app.disconnect());
 assert(await app.resume());
 assert.deepEqual(app.takeSelection(),song);
 assert.equal(app.takeSelection(),null);
 assert.equal(app.useClient('f'.repeat(32)),false);
 app.disconnect();
 assert.equal(f.cache.size,0);
 await assert.rejects(f.load().connect(),/Client ID/);
 const deployed=setup().load();
 assert.equal(deployed.canConfigure,false);
 assert(!deployed.useClient('f'.repeat(32)));
});
test('Spotify reconoce el invitado en los créditos y reintenta el dispositivo en preparación una vez',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());await app.resume();
 f.track.artists.push({name:'Artista'});
 f.settings.notReady=true;
 assert(await app.play({...song,title:'Saoko (feat. Artista)'},f.callbacks));
 const starts=f.requests.filter(x=>x.init.method==='PUT');
 assert.equal(starts.length,2);
 assert(starts.every(req=>req.url.searchParams.get('device_id')==='web-device'));
 assert.deepEqual(f.events,['activate','playing']);
 await assert.rejects(app.play({...song,title:'Saoko (feat. Otra)'},f.callbacks),/coincidencia segura/);
 assert.equal(f.requests.filter(x=>x.init.method==='PUT').length,2);
});

test('Spotify mantiene el último volumen solicitado al mover el deslizador durante un fundido',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());
 await app.resume();
 await app.play(song,f.callbacks);
 let volume=.6;
 const player=f.settings.player;
 player.getVolume=async()=>volume;
 player.setVolume=async value=>{volume=value};
 await app.setLoopGain(.5);
 assert.equal(await app.getVolume(),.6);
 const first=app.setVolume(.8),last=app.setVolume(.4);
 assert.deepEqual(await Promise.all([first,last]),[true,true]);
 assert.equal(volume,.2);
 assert.equal(await app.getVolume(),.4);
 await app.setLoopGain(1);assert.equal(volume,.4);
 player.setVolume=async()=>{throw new Error('Solo volumen físico')};
 assert.equal(await app.setVolume(.7),false);
 assert.equal(await app.getVolume(),.4);
});

test('En pausa Spotify detiene el reloj, acepta saltos y reanuda con un solo temporizador',async t=>{
 const f=setup(),running=new Set();
 t.mock.method(globalThis,'setInterval',fn=>{running.add(fn);return fn});
 t.mock.method(globalThis,'clearInterval',fn=>running.delete(fn));
 await f.begin();
 const app=f.load();t.after(()=>app.disconnect());
 await app.resume();
 await app.play(song,f.callbacks);
 assert.equal(running.size,1);
 await app.pause();
 assert.equal(running.size,0);
 f.state(75000,true);
 assert.equal(f.settings.progress,.5);
 assert.equal(running.size,0);
 await app.resumeAudio();f.state(78000,false);
 assert.equal(running.size,1);
 app.stop();
 assert.equal(running.size,0);
});
