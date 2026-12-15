import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {engineFiles} from '../build.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const source=[...engineFiles,'data/chart-global.js','services/itunes.js','services/catalog.js',
 'services/recommendations.js','features/map/origin.js','features/player/next-in-loop.js',
 'features/playlist/mix.js'].map(read).join('\n');
function setup(rows=[]){
 const env={SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:false}),
  localStorage:{getItem:()=>null},rememberSample(){},tr:es=>es,fetch:async()=>({ok:true,json:async()=>rows})};
 return Function(...Object.keys(env),source+`
  const ref=chartSnapshot.tracks.find(row=>row.title==='BbY WOW').song;
  const seed=item(fromStore(ref),ref.trackName);
  let collection=1000,track=2000;
  function store(artist,trackName,collectionId=++collection){
   const a=fromStore({...ref,artistName:artist,collectionArtistName:undefined,trackName,
    collectionName:'Edición '+collectionId,collectionId,trackId:++track});
   return item(a,trackName);
  }
  return {seed,store,related,match,linkedScore,keyOf,nextInLoop,makeMix,keepOrigin,
   affinityGroups,shuffleAffinity,expandPool,neighbors,weights,geometry,chartRoot,initLayers};
 `)(...Object.values(env));
}

test('BbY WOW deja sitio a otras canciones aunque cambien los créditos, la edición o el intérprete',()=>{
 const {seed,store,match,linkedScore,keyOf,related,keepOrigin,nextInLoop,makeMix,affinityGroups,shuffleAffinity,expandPool}=setup();
 const variants=[
  store(seed.artist,'BbY WOW',400),
  store('Judeline, rusowsky & KAROL G','BBY WOW (Remix)'),
  store('KAROL G & Judeline','Bby Wow - Sped Up'),
  store('Otra voz','BbY WOW (Karaoke Version Originally Performed By KAROL G)'),
  store('Otro grupo','BbY WOW')
 ];
 const alternative=store(seed.artist,'Otra canción',400);
 assert.notEqual(keyOf(seed),keyOf(variants.at(-1)));
 for(const v of variants){
  assert(!match(seed,v).linked,v.t);
  assert.equal(linkedScore(v,seed),0);
  assert.deepEqual(keepOrigin(seed,[],v),[]);
 }
 assert.equal(match(seed,variants[0],true).percent,100);
 const direct=related(seed);
 assert(direct.some(row=>row.v.id===alternative.id));
 const extra=variants.map(v=>({v,linked:true,score:24,criteria:['style','genre'],starEligible:true}));
 const different=v=>!/^bby wow/i.test(v.t);
 assert(different(nextInLoop(seed,new Set(),new Set(),extra)));
 assert(makeMix(seed,extra).tracks.every(different));
 const pool=expandPool({root:seed,shown:new Map([[keyOf(seed),Infinity]])},1);
 for(const rows of [direct,pool.songs,shuffleAffinity(seed,[],new Set(),8,()=>.4,extra),
  ...affinityGroups(seed,'artists',extra).map(g=>g.matches)]){
  assert(rows.every(row=>different(row.v)));
 }
});

test('Se completan los huecos con pistas distintas sin relajar los filtros ni alterar la caché',()=>{
 const {seed,store,related,weights,geometry,chartRoot,initLayers}=setup();
 const first=related(seed);
 assert.equal(first.length,8);
 assert.equal(new Set(first.map(row=>row.v.t)).size,8);
 assert.deepEqual(related(seed,3),first.slice(0,3));
 assert(first.every(row=>row.linked&&row.v.a!==seed.a));
 for(const [w,h,count] of [[1440,900,8],[390,680,6],[390,340,4]]){
  const net=chartRoot(geometry(w,h,first.length),seed,first,w,h);
  initLayers(net);
  assert.equal(new Set(net.records.map(m=>m.v.t)).size,count);
  assert.notEqual(net.records[net.leaders[0]].v.t,seed.t);
 }
 for(const k in weights)weights[k]=k==='genre'?100:0;
 const urban=related(seed);
 assert.equal(urban.length,8);
 assert(urban.every(row=>row.reasons.includes('urbano latino')&&row.criteria.join()==='genre'));
 for(const [i,artist] of ['Uno','Dos','Tres'].entries()){
  store(artist,'Alternativa',500+i);
  store(artist,'Segunda '+i,500+i);
 }
 const titles=related(seed).filter(row=>row.v.a.origin==='apple').map(row=>row.v.t);
 assert.deepEqual(titles.sort(),['Alternativa','Segunda 0','Segunda 1','Segunda 2']);
});

test('ListenBrainz descarta la grabación de origen y los títulos repetidos antes del corte',async()=>{
 const id=i=>'00000000-0000-0000-0000-'+String(i).padStart(12,'0');
 const rows=['Otro nombre','BbY WOW','Bby Wow - Live','Primera','Primera (Acoustic)','Segunda'].map((t,i)=>({
  recording_name:t,recording_mbid:id(i),artist_credit_name:'Artista '+i,
  release_name:'Disco '+i,release_mbid:id(100+i),score:100-i
 }));
 const {seed,neighbors}=setup(rows);
 seed.a.ids={'bby wow':id(0)};
 const found=await neighbors(seed,()=>false);
 assert.deepEqual(found.map(m=>m.v.t),['Primera','Segunda']);
});
