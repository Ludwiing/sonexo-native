import {engineFiles} from '../build.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const catalog=JSON.parse(read('data/catalog.json'));
const storage=new Map();
const api=Function('SEED','matchMedia','localStorage','samples',[
 ...engineFiles.map(read),
 ...['features/compare/vocabulary.js','features/player/next-in-loop.js',
     'features/map/origin.js','features/playlist/mix.js'].map(read),
 'return {item,related,match,keyOf,weights,lyricalThemes,musicalGenres,wordAffinity,previousNode,keepOrigin,nextInLoop,makeMix,exportData,mixText,storeMix,savedMix}'
].join('\n'))(catalog,()=>({matches:true}),{
 getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)
},new Map());
const {item,related,match,keyOf,weights,lyricalThemes,musicalGenres,wordAffinity,
 previousNode,keepOrigin,nextInLoop,makeMix,exportData,mixText,storeMix,savedMix}=api;
const song=(album,index)=>item(catalog[album],catalog[album].tracks[index]);
const seed=song(5,0);
const keys=tracks=>tracks.map(keyOf);

test('Las coincidencias de la red y el comparador comparten puntuación simétrica',()=>{
 for(const a of catalog){
  for(const v of [item(a),item(a,a.tracks[0])]){
   assert.equal(match(v,v,true).percent,100);
   for(const m of related(v)){
    const direct=match(v,m.v,true),inverse=match(m.v,v,true);
    assert(direct.linked&&inverse.linked);
    assert(Math.abs(direct.score-inverse.score)<1e-9);
    assert.equal(direct.score,m.score);
    assert.equal(direct.percent,Math.round(m.score*100/24));
    assert.equal(direct.percent,inverse.percent);
    assert(direct.percent>=0&&direct.percent<=100);
    assert.equal(Boolean(m.v.t),Boolean(v.t));
   }
  }
 }
});

test('Temas y géneros del catálogo, instrumentales y datos desconocidos',()=>{
 assert(lyricalThemes(seed.a,seed.t).includes('deseo'));
 assert(musicalGenres(catalog[9]).includes('bachata'));
 for(const album of catalog){
  assert(musicalGenres(album).length);
  assert(lyricalThemes(album).length<=4);
 }
 const instrumental=song(0,5);
 assert.deepEqual(lyricalThemes(instrumental.a,instrumental.t),[]);
 assert.equal(match(seed,instrumental,true).values.lyrics,null);
 const unknown={id:'x',title:'X',artist:'Z',tags:[],tracks:['Y']};
 const blank=match(seed,item(unknown,'Y'),true);
 assert.equal(blank.mass,0);
 assert.equal(blank.percent,null);
 assert.equal(blank.linked,false);
 const onlyGenre=match(seed,item({...unknown,storeGenre:'INDIE ROCK'},'Y'),true);
 assert.equal(onlyGenre.mass,weights.genre);
 assert(onlyGenre.percent>0);
});

test('Letras normalizadas y coseno de frecuencias, con exclusión de entradas vacías',()=>{
 assert.equal(wordAffinity('  ','cielo'),null);
 assert.equal(wordAffinity('nube','...'),null);
 assert.equal(wordAffinity('casa','mar'),0);
 assert(Math.abs(wordAffinity('Árbol, SOL','sol arbol')-1)<1e-10);
 assert(Math.abs(wordAffinity('a a b','b')-1/Math.sqrt(5))<1e-10);
 assert.equal(match(seed,seed,true,0).values.lyrics,0);
 assert.equal(match(seed,seed,true,.3).values.lyrics,.3);
});

test('Aislar cada peso recalcula las recomendaciones y omite criterios ausentes',()=>{
 const original={...weights};
 try{
  for(const active of ['lyrics','genre']){
   for(const key of Object.keys(weights))weights[key]=key===active?100:0;
   const rows=related(seed);
   assert(rows.length);
   for(const {v} of rows){
    const result=match(seed,v,true);
    assert.equal(result.mass,100);
    assert(result.values[active]>0);
    assert.equal(result.percent,Math.round(result.values[active]*100));
   }
  }
 }finally{Object.assign(weights,original)}
});

test('Las playlists de canción y álbum son únicas, acotadas y recuperables',()=>{
 const direct=related(seed);
 const first=direct.slice().sort((a,b)=>b.score-a.score)[0].v;
 for(const v of [seed,item(catalog[9])]){
  const list=makeMix(v,v.t?direct:[],6);
  assert.equal(list.tracks.length,6);
  assert.equal(new Set(keys(list.tracks)).size,6);
  assert(list.tracks.every(t=>t.t&&t.a!==v.a));
  if(v.t)assert.equal(list.tracks[0].id,first.id);
  storeMix(list);
  assert.deepEqual(keys(savedMix().tracks),keys(list.tracks));
  const exported=exportData(list);
  assert.equal(exported.title,list.title);
  assert.deepEqual(mixText(exported).split('\n'),list.tracks.map(t=>t.artist+' - '+t.title));
 }
 assert.equal(mixText({tracks:[{artist:'Uno\nDos',title:'A\rB'}]}),'Uno Dos - A B');
});

test('La arista de origen se conserva sin duplicar ni modificar las recomendaciones',()=>{
 const direct=related(seed),first=direct[0].v,second=direct[1].v;
 const net={root:seed,records:[{v:first,el:{},parent:-1},{v:second,el:{},parent:0}]};
 assert.equal(previousNode(net,first),seed);
 assert.equal(previousNode(net,second),first);
 assert.equal(previousNode(net,song(0,0)),null);
 net.records[1].el=null;
 assert.equal(previousNode(net,second),null);
 const pinned=keepOrigin(seed,direct,first);
 assert(pinned[0].origin);
 assert.equal(pinned[0].v,first);
 assert.equal(pinned.filter(m=>keyOf(m.v)===keyOf(first)).length,1);
 assert(!direct.some(m=>m.origin));
 const missing=song(9,6),external=keepOrigin(seed,direct,missing,true);
 assert(external.length<=8);
 assert.equal(external[0].v,first);
 const origin=external.find(m=>m.origin);
 assert.equal(origin.v,missing);
 assert.equal(origin.linked,false);
 assert.equal(origin.score,0);
});

test('Affinity Loop prioriza pistas nuevas, omite fallos y termina si no hay pistas válidas',()=>{
 const direct=related(seed,32),[top,next]=direct.slice().sort((a,b)=>b.score-a.score);
 const invalid=[{v:seed,score:200},{v:item(catalog[3]),score:100},{v:song(9,6),score:90,linked:false}];
 const picks=[...invalid,next,top];
 const empty=new Set(),done=new Set([keyOf(top.v)]);
 assert.equal(nextInLoop(seed,empty,empty,picks),top.v);
 assert.equal(nextInLoop(seed,done,empty,picks),next.v);
 assert.equal(nextInLoop(seed,empty,done,picks),next.v);
 assert.notEqual(nextInLoop(seed,done,empty,[top]),top.v);
 const all=new Set(direct.map(m=>keyOf(m.v)));
 assert.equal(nextInLoop(seed,all,empty,picks),undefined);
 assert.equal(nextInLoop(seed,empty,all,picks),undefined);
});

test('Directos del mismo tema quedan fuera de la red, las sugerencias del álbum, la playlist y el loop',()=>{
 const original=song(0,6);
 const liveAlbum={id:'concert',title:'Concert',artist:original.artist,tracks:[original.title+' (Live at Coachella)'],tags:original.a.tags};
 const live=item(liveAlbum,liveAlbum.tracks[0]);
 const other=related(original)[0].v;
 const picks=[{v:live,score:24},{v:other,score:15}];
 assert.equal(keyOf(original),keyOf(live));
 assert.equal(match(original,live).linked,false);
 assert.equal(nextInLoop(original,new Set(),new Set(),picks).id,other.id);
 assert.equal(makeMix(original,picks,1).tracks[0].id,other.id);
 assert.equal(makeMix(item(original.a),picks,1).tracks[0].id,other.id);
 assert.equal(keepOrigin(original,[],live).length,0);
 assert.notEqual(keyOf(item({...liveAlbum,artist:'Another band'},original.title)),keyOf(original));
});
