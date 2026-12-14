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
