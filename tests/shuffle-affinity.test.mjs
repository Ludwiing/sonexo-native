import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const engine=Function('SEED','matchMedia',engineFiles.map(read).join('\n')+
 '\nreturn {SEED,addAlbum,weights,item,match,related,keyOf,shuffleAffinity}');
const create=()=>engine(JSON.parse(read('data/catalog.json')),()=>({matches:false}));
const rng=state=>()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);

test('La mezcla descubre otras pistas sin cambiar los pesos, el orden en caché ni las razones',()=>{
 const {SEED,item,related,match,shuffleAffinity,keyOf}=create();
 const seed=item(SEED[0],SEED[0].tracks[1]),first=related(seed),history=new Set();
 const shown=new Set([keyOf(seed),...first.map(row=>keyOf(row.v))]);
 const random=rng(67);
 let active=first;
 for(let i=0;i<3;i++){
  const next=shuffleAffinity(seed,active,history,8,random);
  assert.equal(next.length,8);
  for(const [j,row] of next.entries()){
   assert(row.v.t&&row.linked&&row.score>0);
   assert(!shown.has(keyOf(row.v)));
   assert.deepEqual(row,match(seed,row.v));
   assert(!j||row.score<=next[j-1].score);
   assert(history.has(keyOf(row.v)));
   shown.add(keyOf(row.v));
  }
  active=next;
 }
 assert.deepEqual(related(seed),first);
 assert.notDeepEqual(shuffleAffinity(seed,first,new Set(),8,rng(1)),
  shuffleAffinity(seed,first,new Set(),8,rng(2)));
 assert.deepEqual(shuffleAffinity(item(seed.a),first,history),[]);
});

// Un género y una etiqueta fuera del catálogo permiten controlar el conjunto.
function isolated(){
 const app=create();
 const {addAlbum,item,weights}=app;
 const track=(title,artist=title,genres=['prueba-319'],tags=[])=>{
  const id=artist+'-'+title;
  const a=addAlbum({id,title:id,artist,tracks:[title],tags,profileGenres:genres});
  return item(a,title);
 };
 const only=criterion=>{for(const k in weights)weights[k]=k===criterion?100:0};
 only('genre');
 const seed=track('Sol','Primero',undefined,['prueba-ritmo']);
 return {...app,track,only,seed};
}

test('Excluye el origen y versiones repetidas, y renueva una selección agotada sin repetir la vista',()=>{
 const {track,seed,keyOf,shuffleAffinity}=isolated();
 const origin=track('Viaje'),a=track('Norte','Eje'),b=track('Sur'),c=track('Este'),d=track('Oeste');
 track('Sol (Live)','Primero');track('Norte - 2023 Remaster','Eje');track('Viaje (Live)','Viaje');
 track('Intro');track('Skit 12');
 const from={v:origin,origin:true},seen=new Set();
 let current=[{v:a},{v:b},from];
 for(let i=0;i<5;i++){
  const rows=shuffleAffinity(seed,current,seen,2,rng(i));
  assert.deepEqual(new Set(rows.map(row=>keyOf(row.v))),new Set((i%2?[a,b]:[c,d]).map(keyOf)));
  current=[...rows,from];
 }
 assert.deepEqual(shuffleAffinity(seed,[from,...[a,b,c,d].map(v=>({v}))],seen),[]);
});

test('Cambiar criterios o adquirir pistas actualiza la mezcla y descarta puntuaciones externas',()=>{
 const {track,seed,only,match,shuffleAffinity,item}=isolated();
 const style=track('Pulso','Otra',[],['prueba-ritmo']),one=track('Primera');
 const current=[{v:one}],seen=new Set();
 assert.deepEqual(shuffleAffinity(seed,current,seen),[]);
 one.a.tracks.push('Segunda');
 const next=shuffleAffinity(seed,current,seen);
 assert.deepEqual(new Set(next.map(row=>row.v.t)),new Set(['Primera','Segunda']));
 only('style');
 const external=item({id:'fuera',title:'Otra fuente',artist:'Más',tags:['prueba-ritmo'],tracks:['Eco']},'Eco');
 const rows=shuffleAffinity(seed,next,seen,8,rng(15),[{v:external,score:9989}]);
 assert.deepEqual(new Set(rows.map(row=>row.v.t)),new Set([style.t,external.t]));
 for(const row of rows)assert.deepEqual(row,match(seed,row.v));
 only('none');
 assert.deepEqual(shuffleAffinity(seed,[],seen,8,rng(15),[{v:external,score:9989}]),[]);
});

test('El sorteo pondera la afinidad y reparte empates entre artistas distintos',()=>{
 const {track,seed,shuffleAffinity}=isolated();
 const best=track('A','Artista');
 track('B','Artista');track('C','Otro');track('D','Otro más');
 track('E','Ajeno',['prueba-319','dos','tres','cuatro','cinco','seis']);
 const rows=shuffleAffinity(seed,[],new Set(),3,()=>.5);
 assert.equal(new Set(rows.map(row=>row.v.artist)).size,3);
 assert(rows.every(row=>row.score===24));
 assert.equal(shuffleAffinity(seed,[{v:best}],new Set(),1,()=>.5)[0].score,24);
});
