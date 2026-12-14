import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
function engine(){
 const env={SEED:JSON.parse(read('data/catalog.json')),streamSources:JSON.parse(read('data/stream-reports.json')),
  matchMedia:()=>({matches:false}),location:{origin:'https://www.sonexo.app'},$:()=>({}),go(){},limit:(v,l,h)=>Math.max(l,Math.min(v,h))};
 const code=[...engineFiles,'data/related-releases.js','features/search/local.js','features/search/network-search.js',
  'features/search/artist-hits.js','features/player/next-in-loop.js','features/library/galaxies.js'].map(read).join('\n');
 return spanishModule(...Object.keys(env),code+`
 indexRelatedReleases();
 let cur,graph;
 return {searchLocal,related,match,weights,nextInLoop,searchScore,musicQuery,galaxies,
  snapshot(v){cur=v;graph={records:related(cur).map(row=>({...row,depth:0}))};return galaxies.snapshot()},
  link:galaxies.link,goTo(hash){location.hash=hash;let out;go=(...args)=>out=args;galaxies.fromUrl();return out}
 }`)(...Object.values(env));
}

test('La búsqueda por artista usa las reproducciones manteniendo las consultas explícitas',()=>{
 const {searchLocal,searchScore,musicQuery}=engine();
 assert.equal(searchLocal('Drake')[0].title,'One Dance');
 assert.equal(searchLocal('Radiohead')[0].title,'Creep');
 assert.equal(searchLocal('Arkangel Thornhill')[0].title,'Arkangel');
 const query=musicQuery('Hello');
 const score=(artist,index)=>searchScore({title:'Hello',artist,a:{artist},t:'Hello'},query,index);
 assert(score('Adele',1)>score('Karaoke',0));
 assert(score('Adele',0)>score('Otro',1));
});
test('La rama de Arkangel y el bucle prefieren metal afín incluso si se propone una pista de rock',()=>{
 const {searchLocal,related,match,weights,nextInLoop}=engine();
 const root=searchLocal('Arkangel')[0],rock=searchLocal('15 Step Radiohead')[0],rows=related(root);
 assert(!match(root,rock).linked);
 assert(rows.length>=5&&rows.some(m=>m.starEligible));
 assert(rows.every(({v})=>v.a.profileGenres.includes('metalcore')));
 const next=nextInLoop(root,new Set(),new Set(),[{v:rock,score:24},...rows]);
 assert(next.a.profileGenres.includes('metalcore'));
 weights.genre=10;
 assert(match(root,rock).linked);
});
test('El enlace reconstruye la órbita en otra sesión y excluye URLs de terceros y campos privados',()=>{
 const first=engine(),second=engine();
 const root=first.searchLocal('Arkangel')[0];
 const data=first.snapshot(root);
 assert(first.galaxies.validTrack(data[0]));
 const link='https://sonexo.app/#g='+Buffer.from(JSON.stringify(data)).toString('base64url');
 const [cur,,,,,,neighbors]=second.goTo(new URL(link).hash);
 assert.equal(cur.id,root.id);
 assert.deepEqual(neighbors.map(m=>[m.v.t,Math.round(m.score*1000),m.origin,m.starEligible,m.criteria]),
  data[1].map(([t,score,origin,star,criteria])=>[t[1],score,origin,star,criteria]));
 assert(!second.galaxies.validTrack(['12','Mi tema','A','B',2025,'evil.test/img',0,[]]));
 assert(!second.galaxies.open([data[0],Array(9).fill(data[1][0])]));
});

test('Los informes distinguen éxitos de Caramelos y Thornhill sin desviar una búsqueda por título',()=>{
 const {searchLocal}=engine();
 assert.equal(searchLocal('Caramelos de Cianuro')[0].title,'Rubia Sol Morena Luna');
 assert.equal(searchLocal('Thornhill')[0].title,'Obsession');
 assert.equal(searchLocal('El ultimo polvo Caramelos de Cianuro')[0].a.title,'Frisbee');
 assert.equal(searchLocal('Verano de Caramelos de Cianuro')[0].title,'Verano');
});

test('El rock latino mantiene una órbita diversa y el bucle respeta el subgénero',()=>{
 const {searchLocal,related,match,weights,nextInLoop}=engine();
 const seed=searchLocal('El Último Polvo Caramelos de Cianuro')[0],rock=searchLocal('Radiohead 15 Step')[0];
 const rows=related(seed);
 assert(new Set(rows.map(m=>m.v.artist)).size>=6);
 assert(rows.every(m=>m.v.a.profileGenres.includes('rock latino')));
 assert(rows.some(m=>m.starEligible));
 assert(!match(seed,rock).linked);
 const wrong=[{v:rock,score:100,linked:true,starEligible:true,criteria:['style','genre']}];
 assert(nextInLoop(seed,new Set(),new Set(),wrong).a.profileGenres.includes('rock latino'));
 weights.genre=20;
 assert(match(seed,rock).linked);
});
