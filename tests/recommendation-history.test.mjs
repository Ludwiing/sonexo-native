import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const source=[...engineFiles,'services/itunes.js','services/catalog.js','features/search/local.js',
 'features/compare/compare.js','features/playlist/mix.js'].map(read).join('\n');

function setup(history=[]){
 const controls={},$=key=>controls[key]??={setAttribute(){}};
 const choices={querySelectorAll:()=>[]},input={value:'',dataset:{side:'1'},closest:()=>({querySelector:()=>choices})};
 const env={SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:false}),
  localStorage:{getItem:key=>key==='sonexo.v1.recent'?JSON.stringify(history):null},
  rememberSample(){},$,panelVersion:1,showPanel:()=>1,loadArt(){},syncPlayer(){},setTimeout(){},
  panel:{querySelector:()=>input,querySelectorAll:s=>s==='.findPair'?[input]:[]},
  esc:s=>s,cap:s=>s,sampleButton:()=>'',picture:()=>'',ic:()=>'',row:v=>'<b>'+v.title+'</b>'};
 const app=spanishModule(...Object.keys(env),source+`
  let cur,graph={};
  return {item,match,linkedScore,related,shuffleAffinity,musicNetwork,makeMix,recent,pack,weights,
   compare(v){cur=v;comparePanel()},
   song(collectionId,artistName,trackName,primaryGenreName){
    const a=fromStore({kind:'song',collectionId,artistName,trackName,primaryGenreName,
     collectionName:'Edición '+collectionId,releaseDate:'1998-01-01'});
    return item(a,trackName);
   }};
 `)(...Object.values(env));
 return {...app,suggestions:()=>choices.innerHTML,search(q){input.value=q;input.oninput()}};
}

test('Celia Cruz no conecta con pop latino por etiquetas heredadas de búsquedas o del historial',()=>{
 const session=setup();
 const pop=[session.song(501,'Chayanne','Querida','Pop Latino'),session.song(502,'Moenia','Tren al Sur','Latin')];
 const salsa=session.song(503,'Otro intérprete','Salsa de prueba','Salsa and Tropical');
 const saved=[...pop,salsa].map(session.pack);
 // Simular los registros ya guardados por la versión que infería tropical para todo el pop latino.
 const legacy=structuredClone(saved);
 for(const {extra} of legacy.slice(0,2))extra.tags.push('pop latino','guitarras','tropical');
 for(const app of [session,setup(legacy)]){
  const seed=app.song(504,'Celia Cruz','La Vida Es un Carnaval','Salsa and Tropical');
  const unrelated=app===session?pop:app.recent.slice(0,2);
  for(const track of unrelated){
   assert.equal(app.match(seed,track).linked,false);
   assert.equal(app.linkedScore(track,seed),0);
  }
  const rows=app.related(seed,100).map(m=>m.v);
  assert(rows.some(v=>v.id===salsa.id),'una pista afín sigue disponible aunque esté en el historial');
  const artists=app.musicNetwork('artists').neighbors('celia cruz').map(m=>m.node.key);
  assert(artists.includes('otro interprete'));
  for(const song of unrelated){
   assert(!artists.includes(song.artist.toLowerCase()));
   for(const tracks of [rows,app.makeMix(seed).tracks,app.shuffleAffinity(seed,[],new Set(),8,()=>.5).map(m=>m.v)]){
    assert(!tracks.some(v=>v.id===song.id));
   }
  }
 }
});

test('Comparar deja la lista corta si solo hay un vínculo y permite buscar cualquier tema del historial',()=>{
 const session=setup();
 const saved=[session.song(510,'Chayanne','Querida','Pop Latino'),session.song(511,'Moenia','Tren al Sur','Latin')];
 const app=setup(saved.map(session.pack));
 const seed=app.song(512,'Celia Cruz','Quimbara','Salsa clásica');
 app.song(513,'Otro intérprete','Ritmo de prueba','Salsa clásica');
 for(const key in app.weights)app.weights[key]=key==='genre'?100:0;
 app.compare(seed);
 assert.deepEqual(app.suggestions().match(/<b>.*?<\/b>/g),['<b>Ritmo de prueba</b>']);
 for(const {title} of saved){
  app.search(title);
  assert(app.suggestions().includes('<b>'+title+'</b>'));
 }
 app.search('');
 assert.doesNotMatch(app.suggestions(),/Querida|Tren al Sur/);
});

test('La categoría por pista corrige una recopilación sin reutilizar el género de la primera canción',()=>{
 const app=setup();
 const seed=app.song(520,'Celia Cruz','Quimbara','Salsa and Tropical');
 app.song(521,'Una voz','Tema inicial','Rock y Alternativo');
 const track=app.song(521,'Una voz','Tema mixto','Pop Latino');
 const found=()=>app.related(seed,100).some(m=>m.v.id===track.id);
 assert(!app.match(seed,track).linked&&!found());
 app.song(521,'Una voz','Tema mixto','Salsa and Tropical');
 assert(app.match(seed,track).linked&&found());
 app.song(521,'Una voz','Tema mixto','Rock y Alternativo');
 assert(!app.match(seed,track).linked&&!found());
});

test('Las etiquetas de región o los instrumentos inferidos no bastan con el filtro alto de género',()=>{
 const app=setup();
 const pairs=[
  [app.song(530,'Una voz','Uno','Latin'),app.song(531,'Otra voz','Dos','Latino')],
  [app.song(532,'Tercera voz','Tres','Salsa'),app.song(533,'Cuarta voz','Cuatro','Merengue')]
 ];
 for(const [a,b] of pairs)assert.equal(app.linkedScore(a,b),0);
 app.weights.genre=30;
 for(const [a,b] of pairs)assert(app.linkedScore(a,b)>0);
});
