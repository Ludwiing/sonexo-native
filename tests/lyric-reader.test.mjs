import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {localizedModule} from './localized-module.mjs';

const source=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
const scripts=['shared/ui.js','shared/panel.js','features/player/lyric-reader.js'].map(source).join('\n');
const track={t:'A',title:'A <b>',artist:'B & C',a:{}};
const other={t:'X',title:'X',artist:'Y',a:{}};
const row={lyrics:'[1]\n\n<script>2</script>\n3',instrumental:false,source:'https://lrclib.net/api/get/123'};

function setup(getLyrics,language='es',autoplay=false){
 const nodes={},play={},noop=()=>{},header={};
 const $=id=>nodes[id]??={hidden:true,dataset:{},focus:noop,addEventListener:noop,setAttribute:noop};
 Object.assign($('lyricDock'),{
  querySelector:()=>play,
  replaceChildren(){this.innerHTML=''}
 });
 Object.defineProperty($('lyricDock'),'innerHTML',{
  get(){return this.content},
  set(value){
   this.content=value;
   for(const name of ['lyricLines','lyricStatus','lyricSource','retryLyrics'])delete nodes[name];
  }
 });
 $('panel').replaceChildren=noop;
 const starts=[],restores=[];
 const env={$,getLyrics,autoVideoOn:()=>autoplay,playOnYouTube:v=>starts.push(v),picture:()=>'',sampleButton:()=>'<button class="sample"></button>',
  ic:name=>'['+name+']',app:{},streaming:null,youtubePlayback:{},document:{querySelector:()=>header},
  cancelClick:noop,closeSearch:noop,syncPlayer:noop,loadArt:noop,resumeLanguage:noop};
 const api=localizedModule({language},...Object.keys(env),scripts+
  '\nlet currentSample=null;return {open:openLyricReader,playing:v=>currentSample=v,video:(pause,showForLyrics)=>streaming=youtubePlayback={pause,showForLyrics},showPanel}')(...Object.values(env));
 return {...api,$,play,starts,restores,video:pause=>api.video(pause,on=>restores.push(on))};
}

test('Letra inicia en el toque, respeta YouTube automático y conserva una canción distinta',async()=>{
 for(const enabled of [true,false]){
  const {open,video,playing,starts,restores}=setup(async()=>row,'es',enabled);
  const song={...track,id:'same'};
  const loading=open(song);
  assert.deepEqual(starts,enabled?[song]:[]);
  await loading;
  playing(song);video(()=>assert.fail('No interrumpir el video'));
  await open({...other,id:'different'});assert.deepEqual(restores,[]);
  await open({...song});assert.deepEqual(restores,[enabled]);
  assert.equal(starts.length,Number(enabled));
 }
});

test('El lector conserva las estrofas como texto plano y escapa los metadatos',async()=>{
 const {$,open,play}=setup(async()=>row);
 const load=open(track);
 assert.match($('lyricDock').innerHTML,/Buscando la letra/);
 assert.match($('lyricDock').innerHTML,/A &lt;b&gt;/);
 assert.match($('lyricDock').innerHTML,/B &amp; C/);
 assert.equal(play.sampleItem,track);
 await load;
 assert.equal($('lyricLines').textContent,row.lyrics);
 assert.equal($('lyricLines').innerHTML,undefined);
 assert.equal($('lyricLines').hidden,false);
 assert.match($('lyricSource').innerHTML,/href="https:\/\/lrclib.net\/api\/get\/123"/);
 $('closeLyrics').onclick();
 assert.equal($('backdrop').hidden,true);
 assert.equal($('lyricDock').innerHTML,'');
});

test('El botón del reproductor abre su pista aunque el mapa muestre otra',async()=>{
 const {$,open,playing,play}=setup(async()=>null,'en');
 await open(track);
 playing(other);
 await $('playerLyrics').onclick();
 assert.equal(play.sampleItem,other);
 assert.match($('lyricDock').innerHTML,/Lyrics/);
 assert.match($('lyricStatus').textContent,/No lyrics found/);
 assert.equal($('lyricLines').hidden,true);
});

test('La pista instrumental tiene su propio mensaje y se rechaza una fuente ajena',async()=>{
 const {$,open}=setup(async()=>({...row,instrumental:true,source:'https://example.org/'}));
 await open(track);
 assert.match($('lyricStatus').textContent,/instrumental/);
 assert.equal($('lyricSource').innerHTML,undefined);
 assert.equal($('lyricLines').hidden,true);
});

test('Un error de cuota permite volver a consultar la misma pista',async()=>{
 let requests=0;
 const {$,open}=setup(async v=>{
  assert.equal(v,track);
  if(!requests++)throw {status:429};
  return row;
 },'en');
 await open(track);
 assert.match($('lyricStatus').innerHTML,/Too many requests.*Retry/);
 await $('retryLyrics').onclick();
 assert.equal($('lyricLines').textContent,row.lyrics);
});

test('Cambiar o cerrar la ficha descarta respuestas y errores tardíos',async()=>{
 let resolve,reject,expired;
 const {$,open}=setup((v,stale)=>{
  if(v===other)return null;
  expired=stale;
  return new Promise((ok,fail)=>{resolve=ok;reject=fail});
 });
 const first=open(track);
 await open(other);
 assert.ok(expired());
 resolve(row);
 await first;
 assert.match($('lyricStatus').textContent,/No encontramos/);
 assert.equal($('lyricSource').innerHTML,undefined);
 const second=open(track),status=$('lyricStatus');
 $('closeLyrics').onclick();
 assert.ok(expired());
 reject(new Error());
 await second;
 assert.equal(status.innerHTML,undefined);
 assert.equal($('backdrop').hidden,true);
});

test('El botón de la portada se limita a la canción central y conserva el nombre accesible',()=>{
 const locale={language:'es'};
 const env={graph:{records:[{depth:0}]},cur:track,mode:'style',ic:key=>'['+key+']',
  fav:()=>'',picture:()=>'',chartBadge:()=>'',sampleButton:()=>''};
 const box=localizedModule(locale,...Object.keys(env),source('shared/ui.js')+'\n'+source('features/map/render.js')+'\nreturn box')(...Object.values(env));
 const render=(v,j=-1)=>box(v,j,200,200,120,90);
 assert.match(render(track),/id="showLyrics"[^>]*aria-label="Letra"/);
 locale.language='en';
 assert.match(render(track),/id="showLyrics"[^>]*aria-label="Lyrics"/);
 assert.doesNotMatch(render({...track,t:null}),/id="showLyrics"/);
 assert.doesNotMatch(render(track,0),/id="showLyrics"/);
 assert.match(source('index.html'),/id="playerLyrics"[^>]+data-ic="lyrics"/);
});

test('La letra deja sonar YouTube, incluso durante la carga. Los demás paneles tampoco interrumpen el visor',async()=>{
 let count=0,finish;
 const {open,video,$,showPanel}=setup(()=>new Promise(done=>finish=done));
 video(()=>count++);
 const pending=open(track);
 assert.equal($('backdrop').hidden,true);assert.equal($('lyricDock').hidden,false);
 assert.equal(count,0);
 finish(row);await pending;
 $('closeLyrics').onclick();
 assert.equal(count,0);
 assert.equal($('lyricDock').hidden,true);
 showPanel('Ajustes','settings','');
 assert.equal(count,0);
});
