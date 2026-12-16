import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spanishModule} from './localized-module.mjs';
import {engineFiles} from '../build.mjs';

const source=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
const code=[...engineFiles,'features/library/galaxies.js','features/map/tv-map.js'].map(source).join('\n');
const create=spanishModule('SEED','matchMedia','limit','innerHeight','document','requestAnimationFrame','cancelAnimationFrame',code+`
 let cur,graph,level=.5,tx=48,ty=-12,renderId=0,mode,trail,at,active;
 const motion={enabled:true},myOrbit={active:false},idleOrbit={activity(){}};
 let frames=0;
 const explorer3d={angles:[.5,.3,.1],receiveCamera(angles){this.angles=angles}};
 function draw(){graph={w:1920,h:1080,root:cur,records:active}}
 function setTransform(){frames++}
 function select(root,options={}){
  cur=root;
  graph={root,records:[],w:480,h:600,planetTime:34,...options};
 }
 return {tvMap,myOrbit,select,item,byId,SEED,stats:()=>({cur,active,tx,ty,mode,frames,graph,renderId,angles:explorer3d.angles})};
`);
function setup(frame,cancel){
 return create(JSON.parse(source('data/catalog.json')),()=>({matches:true}),(n,a,b)=>Math.min(b,Math.max(a,n)),900,
  {documentElement:{dataset:{theme:'neon',covers:'round'}}},frame,cancel);
}
test('La TV conserva los vecinos y reescala la cámara sin reconstruir la red al girar',()=>{
 const src=setup(),tv=setup();
 const song=i=>src.item(src.SEED[i],src.SEED[i].tracks[0]);
 src.select(song(0),{records:[{depth:0,v:song(1),score:16,starEligible:true},{depth:1,v:song(2)}]});
 const state=src.tvMap.snapshot();
 assert.equal(state.map,src.tvMap.snapshot().map);
 assert.ok(tv.tvMap.apply(structuredClone(state)));
 assert.ok(tv.tvMap.apply(structuredClone(state)));
 assert.equal(tv.stats().cur.id,song(0).id);
 assert.equal(tv.stats().active.length,1);
 assert.equal(tv.stats().active[0].v.id,song(1).id);
 assert.equal(tv.stats().graph.planetTime,34);
 assert.equal(tv.stats().tx,192);
 assert.equal(tv.stats().ty,-21.6);
 assert.equal(tv.stats().frames,1);
 state.camera[4]=1;
 assert.ok(tv.tvMap.apply(state));
 assert.deepEqual(tv.stats().angles,[1,.3,.1]);
 assert.equal(tv.stats().frames,2);
 assert.equal(tv.stats().renderId,1);
});
test('Los álbumes y sus listas se muestran sin modificar el catálogo',()=>{
 const src=setup(),tv=setup(),album=src.item(src.SEED[0]);
 src.select(album);
 assert.ok(tv.tvMap.apply(src.tvMap.snapshot()));
 assert.equal(tv.stats().cur.title,album.title);
 src.select(album,{disc:true});
 assert.ok(tv.tvMap.apply(src.tvMap.snapshot()));
 assert.equal(tv.stats().mode,'tracks');
 assert.deepEqual(tv.stats().active.map(row=>row.v.title),album.a.tracks);
 assert.deepEqual(tv.SEED[0].tracks,album.a.tracks);
});
test('No se emiten URL de reproducción ni datos privados y el receptor libera las portadas',()=>{
 const src=setup(),tv=setup(),size=tv.byId.size;
 const record={id:'private',title:'Disco',artist:'Grupo',tracks:['Luz'],tags:['pop'],cover:'https://example.org/private.png',url:'private',token:'private'};
 src.select(src.item(record,'Luz'));
 const state=src.tvMap.snapshot();
 assert.doesNotMatch(JSON.stringify(state),/private/);
 assert.ok(tv.tvMap.apply(state));
 assert.equal(tv.byId.size,size+1);
 tv.tvMap.reset();
 assert.equal(tv.byId.size,size);
 src.myOrbit.active=true;
 assert.equal(src.tvMap.snapshot(),null);
 state.map.root[5]='evil.example/img.png';
 assert.equal(tv.tvMap.apply(state),false);
 assert.equal(tv.byId.size,size);
});
test('Descartar cámaras, apariencias y vistas inválidas antes del dibujo',()=>{
 const src=setup(),tv=setup();
 src.select(src.item(src.SEED[0]));
 const state=src.tvMap.snapshot();
 for(const data of [null,{}, {...state,camera:[0,NaN,0,0]}, {...state,camera:[1e9,0,0,0]},
  {...state,theme:'unknown'}, {...state,map:{kind:'unknown'}}, {...state,map:{kind:'tracks',root:['missing',''],titles:['A']}}]){
  assert.equal(tv.tvMap.apply(data),false);
 }
 assert.equal(tv.stats().renderId,0);
});
test('Interpolar los ángulos por el arco corto y cancelar al desvincular',()=>{
 let frame;
 const src=setup(),tv=setup(fn=>{frame=fn;return 1},()=>{frame=null});
 src.select(src.item(src.SEED[0]));
 const state=src.tvMap.snapshot();
 state.camera[4]=6.25;
 tv.tvMap.apply(state);
 state.camera[4]=.02;
 tv.tvMap.apply(state);
 frame(performance.now()+50);
 assert.ok(tv.stats().angles[0]>6.25);
 assert.equal(tv.stats().renderId,1);
 tv.tvMap.reset();
 assert.equal(frame,null);
});
