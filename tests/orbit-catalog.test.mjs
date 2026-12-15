import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
const src=[...engineFiles,'services/itunes.js','features/account/orbit-catalog.js'].map(read).join('\n');
function setup(catalogRows,navigator={}){
 const seed=JSON.parse(read('data/catalog.json'));
 const env={SEED:seed,catalogRows,navigator,matchMedia:()=>({matches:false}),rememberSample(){}};
 return spanishModule(...Object.keys(env),src+'\nreturn {albums,fromStore,expandOrbitCatalog}')(...Object.values(env));
}
const group=(artist,storeArtist)=>({v:{a:{artist,storeArtist}},plays:19,liked:true});
const empty={near:[],outer:[]};
const live=()=>false;
const song={kind:'song',artistName:'Test Artist',artistId:14,trackName:'Signal',trackId:20,
 collectionId:15,collectionName:'Moon',primaryGenreName:'Metal'};

test('Amplía solo los sistemas escasos, comparte artistas y descarta homónimos y otras entidades',async()=>{
 const calls=[];
 const {expandOrbitCatalog,albums}=setup(async params=>{
  calls.push(params);
  return [song,song,{...song,artistId:42,trackName:'Otro'}, {...song,kind:'music-video',trackName:'Video'},
   {...song,artistName:'Otro',trackName:'No'}];
 });
 const groups=[group('Otra banda'),group('Test Artist',14),group('TEST ARTIST',14)];
 const systems=new Map([[0,{near:Array(5).fill({}),outer:Array(40)}],[1,empty],[2,empty]]);
 assert.equal(await expandOrbitCatalog(groups,systems,live),true);
 assert.deepEqual(calls,[{artist:'Test Artist'}]);
 assert.deepEqual(albums.at(-1).tracks,['Signal']);
 assert.equal(await expandOrbitCatalog(groups,systems,live),false);
 assert.equal(calls.length,1);
});

test('Limita la expansión a cuatro artistas, dos en paralelo y no repite errores al redibujar',async()=>{
 let busy=0,peak=0;
 const calls=[];
 const {expandOrbitCatalog}=setup(async({artist})=>{
  calls.push(artist);
  peak=Math.max(peak,++busy);
  await new Promise(resolve=>setImmediate(resolve));
  busy--;
  if(artist==='Test Artist')return [song];
  throw Error('offline');
 });
 const groups=['Grupo A','Grupo B','Test Artist','Grupo D','Grupo E'].map(name=>group(name));
 const systems=new Map(groups.map((_,i)=>[i,empty]));
 assert.equal(await expandOrbitCatalog(groups,systems,live),true);
 assert.equal(peak,2);
 assert.deepEqual(calls,['Grupo A','Grupo B','Test Artist','Grupo D']);
 assert.equal(await expandOrbitCatalog(groups,systems,live),false);
 assert.equal(calls.length,4);
});

test('Cerrar la vista cancela las consultas pendientes y evita cambios tardíos en el catálogo',async()=>{
 let closed=false,queries=0;
 const {expandOrbitCatalog,albums}=setup(async()=>{
  queries++;
  await new Promise(resolve=>setImmediate(resolve));
  closed=true;
  return [song];
 });
 const before=albums.length;
 const groups=['Test Artist','Grupo B','Grupo C'].map(name=>group(name));
 const systems=new Map(groups.map((_,i)=>[i,empty]));
 assert.equal(await expandOrbitCatalog(groups,systems,()=>closed),false);
 assert.equal(queries,2);
 assert.equal(albums.length,before);
});

test('Respeta el ahorro de datos y el modo sin conexión y evita redibujar por resultados conocidos',async()=>{
 let queries=0;
 const navigator={onLine:false};
 const {expandOrbitCatalog,fromStore}=setup(async()=>{queries++;return [song]},navigator);
 fromStore(song);
 const run=()=>expandOrbitCatalog([group('Test Artist')],new Map([[0,empty]]),live);
 assert.equal(await run(),false);
 navigator.onLine=true;navigator.connection={saveData:true};
 assert.equal(await run(),false);
 assert.equal(queries,0);
 navigator.connection.saveData=false;
 assert.equal(await run(),false);
 assert.equal(queries,1);
});
