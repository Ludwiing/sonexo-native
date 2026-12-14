import {localizedModule} from './localized-module.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {engineFiles} from '../build.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const code=[...engineFiles,'features/playlist/mix.js','features/playlist/playlist.js'].map(read).join('\n');

function setup(storage=new Map()){
 const buttons={},view={},SEED=JSON.parse(read('data/catalog.json'));
 const $=id=>buttons[id]??={dataset:{}};
 const env={SEED,$,matchMedia:()=>({matches:true}),samples:new Map(),queueId:null,
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  currentService:()=>null,esc:s=>s,ic:()=>'',picture:()=>'',sampleButton:()=>'',syncPlayer(){},
  panel:{querySelectorAll:()=>view.rows},
  showPanel(title,icon,body){
   view.body=body;
   view.rows=Array.from(body.matchAll(/data-song="(\d+)"/g),()=>{
    const parts={};
    return {querySelector:k=>parts[k]??={}};
   });
  },
  playQueue:tracks=>view.playing=tracks,showTransfer:(service,data)=>view.transfer={service,data}};
 const locale={language:'es'};
 const api=localizedModule(locale,...Object.keys(env),code+'\nreturn {item,makeMix,savedMix,showMix,match,weights,save,pack,exportData}')(...Object.values(env));
 const values=()=>Array.from(view.body.matchAll(/class="mixAffinity[^"]*"><b>([^<]+)<\/b>/g),m=>m[1]);
 const expected=list=>list.tracks.map(v=>{
  const p=api.match(list.seed,v,true).percent;
  return p===null?'—':p+'%';
 });
 return {...api,locale,SEED,storage,$,view,values,expected};
}

test('La playlist usa los porcentajes del comparador para la canción o el álbum original',()=>{
 for(const album of [false,true]){
  const a=setup(),disc=a.SEED[5],seed=a.item(disc,album?'':disc.tracks[0]);
  const list=a.makeMix(seed,[],8);
  assert.equal(list.seed,seed);
  a.showMix(list);
  assert.equal(a.values().length,8);
  assert.deepEqual(a.values(),a.expected(list));
  assert(a.view.body.includes('de afinidad'));
  assert.equal(a.view.body.includes('con el álbum'),album);
  a.view.rows[2].querySelector('[data-cut]').onclick();
  assert.equal(list.tracks.length,7);
  assert.deepEqual(a.values(),a.expected(list));
  list.tracks.reverse();
  a.showMix(list);
  assert.deepEqual(a.values(),a.expected(list));
  a.$('mixTitle').value='Domingo';a.$('mixTitle').oninput();
  const b=setup(a.storage),saved=b.savedMix();
  assert.equal(saved.seed.id,seed.id);assert.equal(saved.title,'Domingo');
  for(const k of Object.keys(b.weights))b.weights[k]=k==='genre'?100:0;
  b.showMix(saved);
  assert.deepEqual(b.values(),b.expected(saved));
  assert.equal(b.view.rows[0].querySelector('.sample').sampleItem,saved.tracks[0]);
  b.$('playMix').onclick();assert.equal(b.view.playing,saved.tracks);
  for(const [button,service] of [['toYouTube','youtube'],['toApple','apple'],['toSpotify','spotify']]){
   b.$(button).onclick();
   assert.deepEqual(b.view.transfer,{service,data:b.exportData(saved)});
   assert.deepEqual(Object.keys(b.view.transfer.data).sort(),['title','tracks']);
  }
 }
});

test('Una lista anterior o una comparación sin información no inventa porcentajes',()=>{
 const a=setup(),album=a.SEED[0],track=a.item(album,album.tracks[0]);
 a.save('lastMix',{title:'Anterior',tracks:[a.pack(track)]});
 const list=a.savedMix();
 a.showMix(list);
 assert.deepEqual(a.values(),['—']);
 assert.match(a.view.body,/Sin datos/);
 list.seed=a.item(a.SEED[1]);
 for(const k of Object.keys(a.weights))a.weights[k]=0;
 a.showMix(list);
 assert.deepEqual(a.values(),['—']);
 // La ausencia de datos y una similitud calculada de cero son casos distintos.
 a.weights.genre=90;
 list.seed={...list.seed,features:{who:'a',genre:['folk'],tags:[],themes:[]}};
 list.tracks=[{...track,features:{who:'b',genre:['pop'],tags:[],themes:[]}}];
 a.showMix(list);
 assert.deepEqual(a.values(),['0%']);
});

test('La playlist conserva títulos y porcentajes al cambiar el idioma',()=>{
 for(const album of [false,true]){
  const a=setup(),disc=a.SEED[5],seed=a.item(disc,album?'':disc.tracks[0]);
  const list=a.makeMix(seed,[],8);
  list.title='Música para el camino';
  a.showMix(list);
  const initial=a.view.body;
  const expected=a.expected(list);
  a.locale.language='en';
  const restored=a.savedMix();
  a.showMix(restored);
  assert.equal(restored.title,list.title);
  assert.deepEqual(a.values(),expected);
  assert(a.view.body.includes(album?'Affinity with the album “':'Affinity with “'));
  assert.equal(a.view.body.match(/<small>affinity<\/small>/g).length,list.tracks.length);
  assert.doesNotMatch(a.view.body,/de afinidad|Quitar de la lista/);
  for(const track of list.tracks)assert(a.view.body.includes(track.title));
  a.locale.language='es';a.showMix(restored);
  assert.equal(a.view.body,initial);
 }
});

test('La playlist personal muestra las escuchas y conserva el acceso a la biblioteca',()=>{
 const a=setup(),track=a.item(a.SEED[0],a.SEED[0].tracks[2]);
 a.showMix({title:'Escuchadas',collectionId:'personal',tracks:[track]});
 assert.equal(a.$('playMix').dataset.personal,'true');
 assert.match(a.view.body,/Reproducir playlist/);
 assert.match(a.view.body,/Volver a mi biblioteca/);
 assert.doesNotMatch(a.view.body,/Sin datos|mixAffinity/);
 a.$('toYouTube').onclick();
 assert.equal(a.view.transfer.service,'youtube');
 assert.equal(a.view.transfer.data.title,'Escuchadas');
 assert.equal(a.view.transfer.data.tracks[0].title,track.title);
});
