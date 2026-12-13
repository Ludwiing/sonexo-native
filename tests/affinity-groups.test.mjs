import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const engine=Function('SEED','matchMedia',engineFiles.map(read).join('\n')+
 '\nreturn {SEED,item,keyOf,match,addAlbum,weights,affinityGroups,filterGroups}');
const create=()=>engine(JSON.parse(read('data/catalog.json')),()=>({matches:false}));
const names=groups=>groups.map(g=>g.name);

test('Géneros y artistas distinguen canciones de álbumes y conservan otras pistas del mismo disco',()=>{
 const {SEED,item,keyOf,match,affinityGroups}=create();
 const album=SEED[0];
 for(const seed of [item(album,album.tracks[1]),item(album)]){
  const artists=affinityGroups(seed,'artists'),genres=affinityGroups(seed,'genres');
  assert(artists.length>1&&genres.length>1);
  const same=artists.find(g=>g.name===album.artist);
  if(seed.t)assert(same.matches.some(m=>m.v.a===album));
  else assert(same.matches.every(m=>m.v.a!==album));
  const keys=new Set([keyOf(seed)]);
  for(const group of artists)for(const row of group.matches){
   assert.equal(!!row.v.t,!!seed.t);
   assert.equal(row.v.artist,group.name);
   assert(row.linked&&!keys.has(keyOf(row.v)));
   keys.add(keyOf(row.v));
   assert.deepEqual(row,match(seed,row.v));
  }
  for(const group of genres){
   assert.equal(new Set(group.matches.map(m=>keyOf(m.v))).size,group.matches.length);
   assert(group.matches.every(m=>keys.has(keyOf(m.v))&&m.v!==seed));
  }
 }
});

function fixture(){
 const app=create();
 for(const key in app.weights)app.weights[key]=key==='genre'||key==='era'?100:0;
 let n=0;
 const album=(artist,title,year,extra={})=>app.addAlbum({
  id:'disc-'+ ++n,title,artist,year,tags:[],tracks:[title],profileGenres:['prueba-714'],...extra
 });
 const start=album('Mar','Raíz',2000);
 return {...app,album,start,seed:app.item(start,start.tracks[0])};
}

test('Los grupos y sus pistas priorizan dos criterios aunque una sola señal obtenga el máximo',()=>{
 const {album,seed,weights,affinityGroups}=fixture();
 weights.era=0;weights.tempo=100;
 seed.bpm=35;
 album('Alba','Solo género');
 album('Sol','Una señal');
 album('Sol','Dos señales',2003,{tempos:[38]});
 album('Noche','Otra',2001,{tempos:[36]});
 const groups=affinityGroups(seed,'artists');
 assert.deepEqual(names(groups),['Noche','Sol','Alba']);
 const [a,b]=groups[1].matches;
 assert.deepEqual(a.criteria,['genre','tempo']);
 assert.deepEqual(b.criteria,['genre']);
 assert(a.score<b.score);
 weights.tempo=0;
 assert.deepEqual(names(affinityGroups(seed,'artists')),['Alba','Noche','Sol']);
 weights.genre=0;
 assert.deepEqual(affinityGroups(seed,'genres'),[]);
});

test('Ni las versiones de una grabación ni las reediciones de un álbum duplican resultados',()=>{
 const {album,seed,start,item,affinityGroups}=fixture();
 album('Mar','Raíz (Deluxe)',2002,{tracks:['Raíz (En vivo)']});
 album('Luz','Trópico',2000,{tracks:['Sur','Sur - 2022 Remaster','Intro']});
 album('Luz','Trópico (Deluxe)',2001,{tracks:['Sur (Live)']});
 for(const base of [seed,item(start)]){
  const groups=affinityGroups(base,'artists');
  assert.deepEqual(names(groups),['Luz']);
  assert.deepEqual(groups[0].matches.map(m=>m.v.title),[base.t?'Sur':'Trópico']);
 }
});

test('Buscar sin acentos y ordenar por nombre preserva el orden de afinidad y los créditos de pista',()=>{
 const {album,seed,affinityGroups,filterGroups}=fixture();
 album('Grupo','Verano',2002,{artists:{verano:'Ángel Pérez'}});
 album('Ñandú','Flor',2000);
 album('Olga','Otro',2001,{profileGenres:['prueba-714','electrónica','ELECTRONICA']});
 album('Natalia','Último',2003);
 const artists=affinityGroups(seed,'artists'),original=names(artists);
 assert.deepEqual(names(filterGroups(artists,'  angel pe ')),['Ángel Pérez']);
 assert.deepEqual(filterGroups(artists,'zzz-no-existe'),[]);
 const sorted=filterGroups(artists,'','name');
 assert.deepEqual(names(sorted),['Ángel Pérez','Natalia','Ñandú','Olga']);
 assert.deepEqual(names(artists),original);
 assert.deepEqual(names(filterGroups(sorted,'','affinity')),original);
 const genres=filterGroups(affinityGroups(seed,'genres'),'electronica');
 assert.deepEqual(names(genres),['Electrónica']);
 assert.equal(genres[0].matches.length,1);
});

test('Las ramas externas se puntúan localmente aunque ya salieran del catálogo reciente',()=>{
 const {seed,item,match,album,affinityGroups}=fixture();
 const far=item(album('Estrella','Inédita',2002),'Inédita');
 for(let i=0;i<1601;i++)album('Otros','Vacío '+i,null,{tracks:[],profileGenres:[]});
 assert.deepEqual(affinityGroups(seed,'artists'),[]);
 const extra=[{v:far,score:999},{v:far},{v:seed},{v:item(far.a)}];
 const result=affinityGroups(seed,'artists',extra);
 assert.deepEqual(names(result),['Estrella']);
 assert.deepEqual(result[0].matches,[match(seed,far)]);
 assert.equal(extra[0].score,999);
});
