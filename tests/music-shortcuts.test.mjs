import {localizedModule} from './localized-module.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const sources=['shared/ui.js','features/account/account.js','features/map/render.js']
 .map(path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')).join('\n');
const album={id:'1234',title:'Sueños',artist:'José & Luz'};
const track={id:'1234:a',a:album,t:'¿Tú / yo?',title:'¿Tú / yo?',artist:album.artist};
const record={id:'1234:',a:album,t:'',title:album.title,artist:album.artist};

function setup(options={}){
 const calls=[],nodes={},locale={language:'es'};
 const $=id=>nodes[id]??={};
 const env={$,graph:{records:[{depth:0}]},cur:track,mode:'style',ic:k=>'['+k+']',
  fav:()=>'',chartBadge:()=>'',picture:()=>'',sampleButton:()=>'<button>Play</button>',
  applePlayback:{connected:true},spotifyPlayback:{connected:true},youtubePlayback:{},
  navigator:{language:'es-DO'},samples:new Map(),clean:s=>s.toLowerCase(),
  cancelClick:()=>{},loadingSample:false,streaming:null,currentSample:track,queueId:track.id,
  position:0,queue:[track],isRunning:()=>false,toggleAudio:()=>calls.push('toggle'),
  stopSample:()=>calls.push('stop'),playAt:i=>calls.push(['at',i]),
  playSample:v=>calls.push(['play',v.id]),...options};
 const app=localizedModule(locale,...Object.keys(env),sources+
  '\nreturn {box,bindMusicLinks,playbackChoice,select:name=>{serviceName=name}}')(...Object.values(env));
 const render=(v,j=-1)=>app.box(v,j,150,200,90,70);
 const click=(id,flags={})=>$(id).onclick({...flags,preventDefault:()=>calls.push('prevent')});
 return {...app,$,calls,locale,render,click,samples:env.samples};
}

test('Los tres servicios quedan juntos y accesibles sin depender de un video',()=>{
 const {render,locale}=setup();
 const html=render(track);
 assert.match(html,/id="playYouTube".*id="playApple".*id="playSpotify".*id="showLyrics".*id="centerLoop".*id="seeTracks"/);
 assert.match(html,/aria-label="Escuchar en Apple Music · ¿Tú \/ yo\? · José &amp; Luz"/);
 assert.match(html,/rel="noopener noreferrer"/);
 locale.language='en';
 assert.match(render(record),/aria-label="Listen on Spotify · Sueños · José &amp; Luz"/);
 assert.doesNotMatch(render(track,0),/playApple|playSpotify/);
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

test('El salto externo pausa el audio o cancela la carga sin cambiar de servicio',()=>{
 const app=setup({isRunning:()=>true});
 app.select('youtube');
 app.bindMusicLinks(track);
 app.click('playApple',{metaKey:true});
 assert.deepEqual(app.calls,[]);
 app.click('playApple');
 assert.deepEqual(app.calls,['toggle']);
 assert.equal(app.playbackChoice(),'youtube');
 const pending=setup({loadingSample:true});
 pending.bindMusicLinks(record);
 pending.click('playSpotify');
 assert.deepEqual(pending.calls,['stop']);
});

test('Una cuenta activa reproduce en Sonexo y conserva la cola tras usar YouTube',()=>{
 const app=setup();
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
