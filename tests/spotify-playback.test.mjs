import {spanishModule} from './localized-module.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, webcrypto} from 'node:crypto';

const source=readFileSync(new URL('../src/services/spotify-playback.js', import.meta.url),'utf8');
const create=spanishModule('services','window','location','history','sessionStorage','fetch','crypto','profileSession','spotifyEmbed',source+'\nreturn spotifyPlayback;');
const id='c'.repeat(32);
const song={title:'Saoko',artist:'Rosalía',a:{title:'Motomami'}};
function setup(spotifyId=id) {
 const requests=[],events=[],cache=new Map(),settings={},profile={name:''};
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
  async connect(){if(settings.denied){this.send("account_error",{});return false}this.options.getOAuthToken(v=>{settings.auth=v});this.send('ready',{device_id:'web-device'});return true;}
  async activateElement(){events.push('activate');}
  async pause(){state(2000,true);}
  async resume(){state(2000,false);}
  async seek(ms){state(ms,false);}
  disconnect(){events.push('disconnect');}
 }
 async function fetch(url,init){
  const uri=new URL(url);
  requests.push({url:uri,init});
  const override=settings.response?.(uri,init);
  if(override)return override;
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
 const load=()=>create({spotifyId},{Spotify:{Player}},location,history,storage,fetch,webcrypto,profile,{identify:()=>settings.known});
 const callbacks={playing:()=>events.push('playing'),pause:()=>events.push('pause'),progress:x=>settings.progress=x,
  ended:()=>events.push('ended'),error:m=>events.push(m)};
 async function begin(){
  await load().connect();
  const q=settings.login.searchParams;
  location.search='?state='+q.get('state')+'&code=test';
  return q;
 }
 return {load,begin,settings,requests,events,state,location,cache,callbacks,track,profile};
}
const trackId='5hM5arv9KDbCHS0k9uqwjr';
test('El reproductor solo acepta enlaces HTTPS y URI de pistas de Spotify sin parámetros de seguimiento',()=>{
 const embed=readFileSync(new URL('../src/services/spotify-embed.js',import.meta.url),'utf8');
 const app=spanishModule('spotifyTracks','clean',embed+'\nreturn spotifyEmbed;')(
  [['Dos','Pista',trackId],['Dos','Pista','a'.repeat(22)],['Otro','Pista',trackId]],s=>s.toLowerCase());
 for(const link of ['spotify:track:'+trackId,'https://open.spotify.com/track/'+trackId+'?si=test',
  'https://open.spotify.com/intl-es/track/'+trackId+'/','https://open.spotify.com/embed/track/'+trackId])
  assert.equal(app.linkId(link),trackId);
 for(const link of ['http://open.spotify.com/track/','https://open.spotify.com.example/track/',
  'https://user@open.spotify.com/track/','https://open.spotify.com/album/','spotify:playlist:','spotify:track:1'])
  assert.equal(app.linkId(link+trackId),'');
 assert.equal(app.identify({artist:'Dos',t:'Pista',title:'Pista'}),'');
 assert.equal(app.identify({artist:'Otro',t:'Pista',title:'Pista'}),trackId);
 assert.equal(app.allowPreviewFallback,false);
});
test('Un enlace de galaxia vuelve a la raíz registrada y conserva la canción solo para su perfil',async t=>{
 const f=setup();
 f.location.href='https://sonexo.example/g123456789012?other=1#fragment';
 f.profile.name='user1';
 await f.load().connect({link:trackId});
 const q=f.settings.login.searchParams;
 assert.equal(q.get('redirect_uri'),'https://sonexo.example/');
 assert(!f.settings.login.href.includes(trackId));
 f.location.href=q.get('redirect_uri')+'?code=test&state='+q.get('state');
 f.profile.name='user2';
 await assert.rejects(f.load().resume(),/esta sesión/);
 assert.equal(f.requests.length,0);
 f.profile.name='user1';
 await f.begin();
 const app=f.load();t.after(()=>app.disconnect());
 assert(await app.resume());
 f.profile.name='user2';
 assert.equal(await f.load().resume(),false);
 assert(!f.cache.has('sonexo.playback.session'));
});
test('Se reproduce el ID exacto en el navegador sin búsqueda y el segundo toque desbloquea el audio',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());await app.resume();
 f.track.uri='spotify:track:'+trackId;
 f.settings.known=trackId;
 f.settings.response=uri=>{
  if(uri.pathname!=='/v1/me/player/play')return;
  f.settings.player.send('autoplay_failed');
  return new Response(null,{status:204});
 };
 assert.equal(await app.play(song,{...f.callbacks,blocked:()=>f.events.push('blocked')}),false);
 assert.deepEqual(f.events,['activate','blocked']);
 f.settings.response=null;f.settings.known=null;
 await app.resumeAudio();
 assert.deepEqual(f.events,['activate','blocked','activate','playing']);
 assert.equal(f.requests.filter(r=>r.url.pathname==='/v1/search').length,0);
 const starts=f.requests.filter(r=>r.init.method==='PUT');
 assert.equal(starts.length,2);
 for(const request of starts){
  assert.equal(request.url.searchParams.get('device_id'),'web-device');
  assert.deepEqual(JSON.parse(request.init.body),{uris:[f.track.uri]});
 }
});
test('Un enlace de Spotify consulta una sola ficha y rechaza otra edición o una pista no disponible',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());await app.resume();
 const row={...f.track,id:trackId,album:{images:[{url:'https://unrelated.example/image'}]}};
 f.settings.response=url=>url.pathname==='/v1/tracks/'+trackId?Response.json(row):null;
 const track=await app.trackById(trackId);
 assert.equal(track.spotifyTrack,trackId);
 assert.equal(track.artist,'ROSALIA');assert.equal(track.cover,undefined);
 assert.equal(track.url,'https://open.spotify.com/track/'+trackId);
 row.is_playable=false;
 await assert.rejects(app.trackById(trackId),/disponible/);
 row.is_playable=true;row.id='z'.repeat(22);
 await assert.rejects(app.trackById(trackId),/disponible/);
 row.linked_from={id:trackId};
 assert.equal((await app.trackById(trackId)).spotifyTrack,row.id);
 await assert.rejects(app.trackById('../me'),/válido/);
 assert.equal(f.requests.filter(r=>r.url.origin==='https://api.spotify.com').length,4);
});
test('Spotify distingue el acceso personal, Premium y la espera de cuota, sin iniciar otra fuente',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());await app.resume();
 f.settings.response=()=>new Response('the user may not be registered',{status:403});
 await assert.rejects(app.play(song),/esta cuenta a Sonexo/);
 f.settings.response=()=>new Response('PREMIUM_REQUIRED',{status:403});
 await assert.rejects(app.play(song),/Premium/);
 f.settings.response=()=>new Response(null,{status:429,headers:{'Retry-After':'32'}});
 await assert.rejects(app.play(song),/32 s/);
 const total=f.requests.length;
 await assert.rejects(app.play(song),/límite/);
 assert.equal(f.requests.length,total);
 assert.equal(f.requests.filter(r=>r.init.method==='PUT').length,0);
 assert.equal(app.allowPreviewFallback,false);
});
test('Una sesión de SDK inválida se puede volver a conectar y no deja tokens locales',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());await app.resume();
 await app.play(song,f.callbacks);
 f.settings.player.send('authentication_error');
 assert.equal(app.connected,false);
 assert(!f.cache.has('sonexo.playback.session'));
 assert.match(f.events.at(-1),/venció/);
});
test('Al cerrar durante el inicio se retira el dispositivo pendiente y se ignoran sus respuestas tardías',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());await app.resume();
 const sent=Promise.withResolvers(),release=Promise.withResolvers();
 f.settings.response=url=>{
  if(url.pathname!=='/v1/me/player/play')return;
  sent.resolve();
  return release.promise;
 };
 const starting=app.play(song,f.callbacks);
 await sent.promise;
 app.stop();
 release.resolve(new Response(null,{status:204}));
 assert.equal(await starting,false);
 f.state(0,false);
 assert.deepEqual(f.events,['activate','disconnect']);
 assert.equal(app.url,'');
});
test('Si el SDK pierde el dispositivo, la barra deja de indicar que la canción avanza',async t=>{
 const f=setup();await f.begin();
 const app=f.load();t.after(()=>app.disconnect());await app.resume();
 await app.play(song,f.callbacks);
 f.settings.player.send('player_state_changed',null);
 assert.match(f.events.at(-1),/cambió de dispositivo/);
 assert.equal(app.url,'');
 assert(app.connected);
});
test('Dos grabaciones del mismo álbum con distinto ISRC no se eligen al azar',async t=>{
 const f=setup();await f.begin();const app=f.load();t.after(()=>app.disconnect());await app.resume();
 f.settings.response=()=>Response.json({tracks:{items:[f.track,{...f.track,uri:'spotify:track:other'}]}});
 await assert.rejects(app.play(song),/coincidencia segura/);
 assert(!f.requests.some(r=>r.init.method==='PUT'));
});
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
test('Only the deployment can select the Spotify client, even for older tabs',async t=>{
 const legacy='sonexo.playback.client';
 const f=setup('');
 f.cache.set(legacy,JSON.stringify(id));
 f.location.search='?advanced&client_id='+id;
 const initial=f.load();
 assert.equal(initial.useClient,undefined);
 assert.equal(initial.allowPreviewFallback,false);
 assert.equal(f.cache.has(legacy),false);
 await assert.rejects(initial.connect(),/no está disponible/);
 assert.equal(f.settings.login,undefined);
 const live=setup();
 live.cache.set(legacy,JSON.stringify('d'.repeat(32)));
 const selection={a:'r',t:'Canción'};
 await live.load().connect(selection);
 const q=live.settings.login.searchParams;
 assert.equal(q.get('client_id'),id);
 assert.equal(q.get('redirect_uri'),'https://sonexo.example/');
 assert(!q.has('client_secret'));
 assert(!decodeURIComponent(live.settings.login.href).includes('Canción'));
 live.location.search='?state='+q.get('state')+'&code=test';
 const app=live.load();t.after(()=>app.disconnect());
 assert(await app.resume());
 assert.deepEqual(app.takeSelection(),selection);
 assert.equal(app.takeSelection(),null);
 app.disconnect();
 assert.equal(live.cache.size,0);
});
test('Rejected authorization retains the selection without creating a playback session',async()=>{
 for(const mode of ['token','device','cancel']){
  const f=setup();
  const selection={link:trackId};
  await f.load().connect(selection);
  const state=f.settings.login.searchParams.get('state');
  f.location.search='?state='+state+(mode==='cancel'?'&error=access_denied':'&code=test');
  if(mode==='token')f.settings.response=()=>new Response(null,{status:403});
  if(mode==='device')f.settings.denied=true;
  const app=f.load();
  await assert.rejects(app.resume(),/Premium|autorizado|canceló/);
  assert.equal(app.connected,false);
  assert.deepEqual(app.takeSelection(),selection);
  assert.equal(f.location.search,'');
  assert.equal(f.cache.size,0);
  assert(!f.events.includes('playing'));
 }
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

test('The Spotify embed starts once and resumes at the paused position',async t=>{
 const source=readFileSync(new URL('../src/services/spotify-embed.js',import.meta.url),'utf8');
 const listeners={},calls=[],win={},positions=[];
 const frame={replaceChildren(){}};
 const controller={
  addListener(event,handler){listeners[event]=handler},
  play(){calls.push('play')},
  pause(){calls.push('pause')},
  resume(){calls.push('resume')},
  destroy(){calls.push('destroy')}
 };
 const document={createElement:()=>({}),head:{append(){
  win.onSpotifyIframeApiReady({createController(el,options,done){
   assert.equal(options.uri,'spotify:track:'+trackId);
   done(controller);
  }});
 }}};
 const embed=spanishModule('spotifyTracks','window','document','$',source+'\nreturn spotifyEmbed;')([],win,document,()=>frame);
 t.after(()=>embed.stop());
 await embed.play({t:'Song',spotifyTrack:trackId},{
  ready(){},playing(){},pause(){},progress:f=>positions.push(f)
 });
 listeners.ready();
 const update=(position,isPaused)=>listeners.playback_update({data:{position,isPaused,duration:200000}});
 update(12000,false);
 embed.pause();update(12000,true);
 embed.resumeAudio();update(13000,false);
 assert.deepEqual(calls,['play','pause','resume']);
 assert.deepEqual(positions,[.06,.06,.065]);
 embed.stop();
 embed.resumeAudio();
 assert.deepEqual(calls,['play','pause','resume','destroy']);
});

test('Spotify embed advances once on a near-end reset, but not on pause or seeking',async t=>{
 const code=readFileSync(new URL('../src/services/spotify-embed.js',import.meta.url),'utf8');
 const win={},frame={replaceChildren(){}},listeners={};
 const document={createElement:()=>({}),head:{append(){
  win.onSpotifyIframeApiReady({createController(el,options,done){
   done({addListener(k,fn){listeners[k]=fn},play(){},seek(){},destroy(){}});
  }});
 }}};
 const embed=spanishModule('spotifyTracks','window','document','$',code+'\nreturn spotifyEmbed;')([],win,document,()=>frame);
 t.after(()=>embed.stop());
 let ends=0;
 const play=async()=>{
  await embed.play({t:'Song',spotifyTrack:trackId},{ready(){},playing(){},pause(){},progress(){},ended(){ends++}});
  listeners.ready();
 };
 const update=(position,isPaused=false,duration=117000)=>listeners.playback_update({data:{position,isPaused,duration}});
 await play();
 update(0,true);update(40000);update(40000,true);update(0,true);
 update(115990);embed.seek(0);update(0,true);
 assert.equal(ends,0);
 update(112000);update(0);update(0,true);update(0,true);
 assert.equal(ends,1);
 await play();
 update(29000,false,30000);update(0,true,0);
 assert.equal(ends,2);
 await play();
 update(115000);update(117000,true);
 assert.equal(ends,3);
});

test('Spotify resolves both reported songs and ignores conflicting report IDs',async()=>{
 const code=readFileSync(new URL('../src/services/spotify-embed.js',import.meta.url),'utf8');
 const tracks=JSON.parse(readFileSync(new URL('../src/data/spotify-tracks.json',import.meta.url),'utf8'));
 const get=spanishModule('spotifyTracks','clean','streamSources','refreshArtistTotals','genreStreamReport',code+'\nreturn spotifyEmbed;');
 const song={artist:'Drake',title:'Free Smoke',t:'Free Smoke'};
 const fresh={...song,title:'Another song',t:'Another song'};
 const embed=get(tracks,s=>s.toLowerCase(),{Drake:{}},async()=>embed.indexReport([{...fresh,spotifyTrack:trackId}]),async()=>{});
 assert.equal(embed.identify(song),'05KOgYg8PGeJyyWBPi5ja8');
 assert.equal(embed.identify({artist:'Sleep Token & Loathe',title:'Is It Really You?',t:'Is It Really You?'}),'7kjcdiknoCUe0OeE3BIw9J');
 assert.equal(await embed.lookup(fresh),trackId);
 assert.equal(embed.identify({...fresh,artist:'Other artist'}),'');
 embed.indexReport([{...fresh,spotifyTrack:'b'.repeat(22)}]);
 assert.equal(embed.identify(fresh),'');
});

test('A profile link survives a new tab and a local disconnect without persisting bearer tokens',async t=>{
 const f=setup(''),actions=[];
 f.profile.name='listener';
 f.profile.spotifyPlayback={linked:false};
 f.profile.spotify=async(action,params)=>{
  actions.push(action);
  if(action==='spotifyBegin')return {state:'sx-play-xyz',url:'https://accounts.spotify.com/authorize?state=sx-play-xyz'};
  if(action==='spotifyLink')assert.deepEqual(params,{state:'sx-play-xyz',code:'test'});
  f.profile.spotifyPlayback={linked:action!=='spotifyUnlink',label:'Music'};
  return {access:'memory-only',until:Date.now()+3600000};
 };
 await f.begin();
 const app=f.load();
 assert.equal(await app.resume(),true);
 assert.equal(f.settings.auth,'memory-only');
 assert.equal(app.account,'Music');
 assert.equal(f.cache.size,0);
 app.disconnect();
 assert.equal(app.connected,true);
 const next=f.load();t.after(()=>next.disconnect());
 assert.equal(await next.resume(),true);
 assert.deepEqual(actions,['spotifyBegin','spotifyLink']);
 await next.play(song,f.callbacks);
 assert.equal(f.requests.at(-1).init.headers.Authorization,'Bearer memory-only');
 assert.equal(f.cache.size,0);
 await next.unlink();
 assert.equal(next.connected,false);
 assert.deepEqual(actions,['spotifyBegin','spotifyLink','spotifyToken','spotifyUnlink']);
 assert.equal(await f.load().resume(),false);
});
