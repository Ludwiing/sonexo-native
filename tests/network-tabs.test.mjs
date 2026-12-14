import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const code=[...engineFiles,'services/itunes.js','data/chart-artists.js','data/chart-global.js',
 'features/charts/global.js','features/map/viewport.js','features/map/history.js',
 'features/map/origin.js','features/map/navigation.js','features/map/affinity-tabs.js'].map(read).join('\n');

function setup(width=1280){
 const buttons={},app={clientWidth:width,clientHeight:810};
 const $=id=>buttons[id]??={blur(){}};
 const env={SEED:JSON.parse(read('data/catalog.json')),$,app,query:$('query'),
  matchMedia:()=>({matches:true}),loopMotion:{release(){}},duringMix:()=>false,
  opening:null,localStorage:{getItem(){},setItem(){}},rememberSample(){},cancelClick(){},dismiss(){},closeSearch(){},
  notify(){},networkTrackCount:String,location:{hostname:'localhost'},fetch:async()=>({ok:false})};
 return spanishModule(...Object.keys(env),code+`
  let currentSample=null,playing=false;
  const isRunning=()=>playing;
  function draw(){
   const step=trail[at].atlas;
   graph=step?buildNetwork(step,app.clientWidth,app.clientHeight):{root:cur,records:[]};
   graph.mounted=new Map();
  }
  return {
   song:i=>item(SEED[i],SEED[i].tracks[0]),
   select:go,back:()=>navigate(-1),
   home:v=>showChartSong(chartSnapshot,chartSnapshot.tracks[0],v),
   play(v,running=true){currentSample=v;playing=running},
   album:v=>go(item(v.a)),
   tab(kind){$(kind).onclick();return graph.atlas},
   open(kind,key){enterNetwork(kind,key);return graph.atlas},
   store(row){const album=fromStore(row);return item(album,row.trackName)}
  };
 `)(...Object.values(env));
}

test('La pista en reproducción tiene prioridad sobre el mapa y sigue los cambios de la cola',()=>{
 for(const width of [390,1280]){
  const a=setup(width),picked=a.song(30),playing=a.song(10);
  a.select(picked);
  a.play(playing);
  assert.equal(a.tab('genres').node.name,'Bachata romántica');
  assert.equal(a.tab('artists').node.name,'Aventura');
  a.play(a.song(5));
  assert.equal(a.tab('artists').node.name,'Arctic Monkeys');
  a.album(picked);
  assert.equal(a.tab('genres').node.name,'Indie rock');
  assert.equal(a.tab('artists').node.name,'Arctic Monkeys');
 }
});

test('Sin audio se conserva la elección manual al alternar pestañas y volver atrás',()=>{
 const a=setup(),song=a.song(30);
 a.select(song);
 a.play(a.song(10),false);
 assert.equal(a.tab('artists').node.name,'Drake');
 assert.equal(a.tab('genres').node.name,'Hip hop');
 a.back();
 assert.equal(a.tab('genres').step.reference,song);
 assert.equal(a.tab('genres').node.key,'');
 assert.equal(a.tab('artists').node.name,'Drake');
 assert.equal(a.tab('artists').step.rank,0);
});

test('El inicio automático y los álbumes sin reproducción conservan el índice y Billboard',()=>{
 const a=setup(),song=a.song(10);
 a.home(song);
 assert.equal(a.tab('genres').node.key,'');
 const first=a.tab('artists');
 assert.equal(first.step.rank,0);
 assert.equal(first.node.name,first.step.week.artists[0]);
 a.play(song);
 assert.equal(a.tab('artists').node.name,'Aventura');
 a.play(null,false);
 a.album(song);
 assert.equal(a.tab('artists').step.rank,0);
 assert.equal(a.tab('genres').node.key,'');
 a.home(song);
 a.select(song);
 assert.equal(a.tab('artists').node.name,'Aventura');
});

test('Respeta el crédito y el género de cada canción de una recopilación',()=>{
 const a=setup(),row={collectionId:1234,collectionName:'Colección',kind:'song',collectionArtistName:'Various Artists'};
 const first=a.store({...row,artistName:'A',trackName:'Uno',primaryGenreName:'Pop'});
 const second=a.store({...row,artistName:'B',trackName:'Dos',primaryGenreName:'Afrobeats'});
 a.select(a.song(10));
 a.play(second);
 assert.equal(a.tab('genres').node.name,'Afrobeats');
 assert.equal(a.tab('artists').node.name,'B');
 a.play(first);
 const pop=a.tab('genres').node;
 assert.equal(pop.name,'Pop');
 assert.ok(pop.tracks.includes(first));
 assert.ok(!pop.tracks.some(v=>v.id===second.id));
 assert.equal(a.open('genres','jazz').node.name,'Jazz');
 assert.equal(a.tab('genres').node.name,'Pop');
});
