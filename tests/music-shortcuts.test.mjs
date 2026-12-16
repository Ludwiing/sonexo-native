import {localizedModule} from './localized-module.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const sources=['shared/ui.js','features/account/account.js','features/player/music-services.js','features/map/render.js']
 .map(path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')).join('\n');
const album={id:'1234',title:'Sueños',artist:'José & Luz'};
const track={id:'1234:a',a:album,t:'¿Tú / yo?',title:'¿Tú / yo?',artist:album.artist};
const record={id:'1234:',a:album,t:'',title:album.title,artist:album.artist};

function setup(options={}){
 const calls=[],nodes={},locale={language:'es'};
 const $=id=>nodes[id]??={setAttribute(k,v){this[k]=v},classList:{toggle(k,v){this[k]=v}},dataset:{}};
 const env={$,autoVideoOn:()=>true,graph:{records:[{depth:0}]},cur:track,mode:'style',ic:k=>'['+k+']',
  fav:()=>'',chartBadge:()=>'',picture:()=>'',sampleButton:()=>'<button>Play</button>',
  applePlayback:{connected:false},spotifyPlayback:{connected:false},services:{},notify:()=>{},audio:{},previewRetry:false,youtubePlayback:{search:v=>'youtube/'+v.title},awaitingVideo:false,fullProblem:false,
  navigator:{language:'es-DO'},samples:new Map(),clean:s=>s.toLowerCase(),
  cancelClick:()=>{},loadingSample:false,streaming:null,currentSample:track,queueId:track.id,
  position:0,queue:[track],isRunning:()=>false,toggleAudio:()=>calls.push('toggle'),
  stopSample:()=>calls.push('stop'),playAt:(i,dir,preview)=>calls.push([preview?'preview':'at',i]),
  playSample:v=>calls.push(['play',v.id]),...options};
 const app=localizedModule(locale,...Object.keys(env),sources+
  '\nreturn {box,bindMusicLinks,syncMusicServices,playbackChoice,select:name=>{serviceName=name}}')(...Object.values(env));
 const render=(v,j=-1)=>app.box(v,j,150,200,90,70);
 const click=(id,flags={})=>$(id).onclick({...flags,preventDefault:()=>calls.push('prevent')});
 return {...app,$,calls,locale,render,click,samples:env.samples};
}

test('La luz del planeta sigue solo a la canción central, aunque se explore sin audio o suene otra pista',()=>{
 for(const currentSample of [null,track,{...track,id:'otra'}]){
  const {render}=setup({currentSample});
  const center=render(track);
  assert.equal(center.match(/class="songLight"/g)?.length,1);
  assert.match(center,/class="songLight" aria-hidden="true"/);
  assert.doesNotMatch(render(track,0)+render(record),/songLight/);
 }
 assert.doesNotMatch(setup({graph:{disc:true}}).render(track),/songLight/);
});

test('Solo el origen aparece junto a Play y los tres accesos están en la barra inferior',()=>{
 const {render,locale,$,syncMusicServices}=setup({currentSample:null});
 const html=readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
 const bar=html.match(/<aside hidden id="player"[^]*?<\/aside>/)[0];
 assert.match(bar,/id="musicServices"[^]*id="playYouTube"[^]*id="playApple"[^]*id="playSpotify"/);
 assert.equal(bar.match(/rel="noopener noreferrer"/g).length,4);
 assert.match(render(track),/id="activeSource".*id="showLyrics".*id="centerLoop".*id="seeTracks"/);
 for(const v of [track,record])assert.doesNotMatch(render(v),/playYouTube|playApple|playSpotify/);
 assert.doesNotMatch(render(track,0),/activeSource/);
 syncMusicServices();
 assert.equal($('player').classList.servicesOnly,true);
 assert.equal($('activeSource').hidden,true);
 assert.equal($('playYouTube')['aria-current'],'true');
 assert.equal($('playApple')['aria-label'],'Escuchar en Apple Music · ¿Tú / yo? · José & Luz');
 locale.language='en';syncMusicServices();
 assert.equal($('playSpotify')['aria-label'],'Listen on Spotify · ¿Tú / yo? · José & Luz');
});
test('Los accesos siguen la pista que suena aunque cambie el centro del mapa',()=>{
 const spotify={connected:true};
 const {syncMusicServices,$}=setup({cur:record,streaming:spotify,spotifyPlayback:spotify});
 syncMusicServices();
 assert.equal($('player').classList.servicesOnly,false);
 assert.equal($('playYouTube').href,'youtube/'+track.title);
 assert.equal($('playApple')['aria-current'],'false');
 assert.equal($('playSpotify')['aria-current'],'true');
 assert.equal($('activeSource').dataset.service,'spotify');
 assert.equal($('activeSource').hidden,false);
 assert.match($('activeSource').innerHTML,/Spotify/);
});

test('Los enlaces distinguen la canción del álbum y buscan título y artista si falta el ID',()=>{
 const {$,bindMusicLinks,samples,click}=setup();
 bindMusicLinks(track);
 const term=encodeURIComponent(track.title+' '+track.artist);
 assert.equal($('playSpotify').href,'https://open.spotify.com/search/'+term);
 assert.equal($('playApple').href,'https://music.apple.com/do/search?term='+term);
 samples.set(track.id,{appleId:'5678'});
 click('playApple');
 assert.equal($('playApple').href,'https://music.apple.com/do/song/5678');
 bindMusicLinks(record);
 assert.equal($('playApple').href,'https://music.apple.com/do/album/1234');
 assert.equal($('playSpotify').href,'https://open.spotify.com/search/'+encodeURIComponent('Sueños José & Luz'));
});

test('Un toque sin cuenta inicia Apple en Sonexo y el clic modificado conserva el enlace',async()=>{
 const app=setup();
 app.select('youtube');app.bindMusicLinks(track);
 await app.click('playApple',{metaKey:true});assert.deepEqual(app.calls,[]);
 await app.click('playApple');assert.deepEqual(app.calls,['prevent',['preview',0]]);
 assert.equal(app.playbackChoice(),'youtube');
});
test('Spotify solo solicita autorización cuando es necesaria',async()=>{
 const login=[];
 const app=setup({services:{spotifyId:'app'},pack:v=>v.id,spotifyPlayback:{connected:false,connect:id=>login.push(id)}});
 app.bindMusicLinks(track);await app.click('playSpotify');
 assert.deepEqual(login,[track.id]);assert.deepEqual(app.calls,['prevent']);
});
test('Un álbum se conserva completo al autorizar Spotify y una pista identificada conserva su ID',async()=>{
 const login=[];
 const app=setup({services:{spotifyId:'app'},pack:v=>({a:v.a.id,t:v.t}),
  spotifyEmbed:{identify:v=>v.t?'a'.repeat(22):''},spotifyPlayback:{connected:false,connect:selection=>login.push(selection)}});
 app.bindMusicLinks(record);await app.click('playSpotify');
 app.bindMusicLinks(track);await app.click('playSpotify');
 assert.deepEqual(login,[{a:album.id,t:''},{a:album.id,t:track.t,spotifyTrack:'a'.repeat(22)}]);
 assert.equal(app.$('playSpotify').href,'https://open.spotify.com/track/'+'a'.repeat(22));
});
test('Spotify without login offers a track link and no developer settings',async()=>{
 let body='';
 const app=setup({sampleRequest:0,panelVersion:0,spotifyEmbed:{identify:()=>'',lookup:async()=>''},spotifyPlayback:{connected:false},
  showPanel:(_title,_icon,content)=>{body=content;return 1},anchor:()=>''});
 app.bindMusicLinks(track);await app.click('playSpotify');
 assert.deepEqual(app.calls,['prevent']);
 assert.match(body,/id="spotifyLinkForm"/);
 assert.match(body,/id="spotifyLinkState"/);
 assert.match(body,/Vincular cuenta de Spotify/);
 assert.match(body,/pausada/);
 assert.doesNotMatch(body,/spotifyClient|spotifySetup|spotifyAuthorize|Client ID|developer.spotify/);
 assert.doesNotMatch(body,/Apple Music/);
});

test('Una cuenta activa reproduce en Sonexo y conserva la cola tras usar YouTube',()=>{
 const app=setup({applePlayback:{connected:true},spotifyPlayback:{connected:true}});
 app.select('spotify');
 app.bindMusicLinks(record);
 app.click('playSpotify');
 assert.deepEqual(app.calls,['prevent',['play',record.id]]);
 app.select('apple');
 app.bindMusicLinks(track);
 app.click('playApple');
 assert.deepEqual(app.calls.slice(2),['prevent',['at',0]]);
 assert.equal(app.playbackChoice(),'apple');
});

function setupPlayerTools(){
 const code=readFileSync(new URL('../src/features/player/player-tools.js',import.meta.url),'utf8');
 const nodes={},events={},opened=[];
 let selected,focus;
 const $=id=>nodes[id]??={id,hidden:true,dataset:{},getBoundingClientRect:()=>({width:0}),classList:{toggle(k,v){this[k]=v}},
  setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]},focus(){focus=id},
  contains(el){return this===el||id==='musicServices'&&el===selected},querySelector(){return selected}};
 const env={$,keyOf:v=>v.t,document:{addEventListener:(k,fn)=>events[k]=fn},
  matchMedia:()=>({addEventListener:(k,fn)=>events[k]=fn}),graph:{},cur:track,
  currentSample:null,loadingSample:false,sampleRequest:0,idleSource:()=>'youtube',
  streaming:{},awaitingVideo:false,fullProblem:'',previewRetry:false,myOrbit:{exploreSong:v=>opened.push(v)},openRecord:v=>opened.push(v),
  names:{youtube:'YouTube',apple:'Apple Music',spotify:'Spotify',soundcloud:'SoundCloud'},
  isSaved:()=>false,showPlayer(){},setPlayerNote(){},ic:id=>id};
 const app=localizedModule({language:'es'},...Object.keys(env),code+
  '\nreturn {...playerTools,browse:(center,sample,atlas=null)=>{cur=center;currentSample=sample;graph.atlas=atlas;playerTools.sync()}}')(...Object.values(env));
 $('player').hidden=false;
 return {...app,$,events,opened,select:id=>{selected=$(id)},get focus(){return focus}};
}
test('Ver álbum abre la ficha de la canción que suena aunque cambie el mapa',()=>{
 const app=setupPlayerTools();
 const other={...track,id:'other:b',a:{id:'other',title:'Otro disco'}};
 app.browse(track,null);app.$('playerAlbum').onclick();
 app.browse(track,other);app.$('playerAlbum').onclick();
 assert.deepEqual(app.opened,[track,other]);
});

test('El selector móvil refleja la fuente, se cierra y evita duplicar las acciones del mismo tema',()=>{
 const app=setupPlayerTools(),{$,events}=app;
 const picker=$('sourcePicker'),player=$('player');
 app.sync();
 assert(player.classList.matchesCenter);
 assert.equal(picker.dataset.service,'youtube');
 for(const [id,service] of [['playApple','apple'],['playSpotify','spotify'],['playSoundCloud','soundcloud'],['playYouTube','youtube']]){
  app.select(id);app.sync();
  assert.equal(picker.dataset.service,service);
  picker.onclick();assert.equal(app.focus,id);
  assert.equal(picker['aria-expanded'],'true');
  events.click({target:$(id)});
  assert.equal(picker['aria-expanded'],'false');
 }
 picker.onclick();events.keydown({key:'Escape',preventDefault(){},stopPropagation(){}});
 assert.equal(app.focus,'sourcePicker');
 assert.equal(picker['aria-expanded'],'false');
 picker.onclick();events.pointerdown({target:player});
 assert.equal(picker['aria-expanded'],'false');
 picker.onclick();events.change();assert.equal(picker['aria-expanded'],'false');
 app.browse({...track,id:'otra'},track);
 assert.equal(player.classList.matchesCenter,false);
});

test('Explorar permite volver al encuadre anterior o a Canciones si la pista ya pertenece a la órbita',()=>{
 const code=readFileSync(new URL('../src/features/account/orbit.js',import.meta.url),'utf8');
 const view={kind:'artists',zoom:1.6,panX:124,panY:-10};
 const back={hidden:true,focus(){}},home={},opened=[];
 let inside=true;
 const env={
  $:id=>{assert.equal(id,'orbitReturn');return back},home,
  active:()=>inside,snapshot:()=>{assert(inside);return view},playlist:null,
  go:(v,push,start,disc,via,reset)=>{assert(push&&reset);inside=false},
  open:(...args)=>opened.push(args),profileSession:{orbit:[]},saved:[track],
  orbitRanking:(_,saved)=>saved.map(v=>({v})),keyOf:v=>v.t
 };
 const explore=Function(...Object.keys(env),
  code.slice(code.indexOf(" const back=$('orbitReturn')"),code.indexOf(' function open('))+
  '\nreturn exploreSong');
 const fromOrbit=explore(...Object.values(env));
 fromOrbit(track);
 assert.equal(back.hidden,false);
 back.onclick();
 assert.deepEqual(opened.pop(),['artists',{...view,playlist:null}]);
 const fromPlayer=explore(...Object.values(env));
 fromPlayer({...track,id:'otra-edición'});
 assert.equal(back.hidden,false);
 back.onclick();
 assert.deepEqual(opened.pop(),['songs',undefined]);
 fromPlayer({...track,t:'Otra canción'});
 assert.equal(back.hidden,true);
});

test('Explorar es un único icono junto al corazón en la fila de la canción',()=>{
 const html=readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
 assert.equal(html.match(/id="playerExplore"/g)?.length,1);
 assert.match(html,/<div class="playing">\s*<button [^>]*id="playerExplore"[^>]*data-ic="map"[^>]*><\/button>\s*<button [^>]*id="playerHeart"/);
});

test('Explorar canciones abre la galaxia de la pista activa solo si no está centrada',()=>{
 const {$,browse,opened}=setupPlayerTools();
 const explore=$('playerExplore'),other={...track,id:'1234:b',t:'Otra',title:'Otra'};
 browse(track,null);
 assert.equal(explore.hidden,true);
 browse({...track},track);
 assert.equal(explore.hidden,true);
 browse(other,track);
 assert.equal(explore.hidden,false);
 explore.onclick();
 assert.deepEqual(opened,[track]);
 browse(track,track);
 assert.equal(explore.hidden,true);
 browse({...track,id:'misma-grabación'},track);
 assert.equal(explore.hidden,true);
 $('orbit').hidden=false;
 browse(track,track);
 assert.equal(explore.hidden,false);
 assert.equal(explore['aria-label'],'Explorar · '+track.title);
 $('orbit').hidden=true;
 browse(track,track,{kind:'artists'});
 assert.equal(explore.hidden,false);
 browse(record,other);
 assert.equal(explore.hidden,false);
 explore.onclick();
 assert.deepEqual(opened,[track,other]);
 browse(record,null);
 assert.equal(explore.hidden,true);
});
