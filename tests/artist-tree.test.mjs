import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
function setup(){
 const env={streamSources:JSON.parse(read('data/stream-reports.json')),SEED:JSON.parse(read('data/catalog.json')),
  matchMedia:()=>({matches:false}),innerHeight:820,limit:(x,a,b)=>Math.max(a,Math.min(b,x)),$:()=>({}),cap:s=>s};
 const src=[...engineFiles,'features/map/affinity-tabs.js','features/map/artist-tree.js','features/map/render.js',
  'features/search/network-search.js','features/search/artist-hits.js'].map(read);
 src.push(read('features/explore3d/explore3d.js').split('const explorer3d=')[0]);
 return spanishModule(...Object.keys(env),src.join('\n')+
  '\nreturn {buildNetwork,initLayers,extendNetwork,routes,branchDetails,keyOf,mapCamera}')(...Object.values(env));
}
test('Árbol de artistas con diez puestos certificados, dos hijos como máximo y ramas musicales al alejar',()=>{
 const {buildNetwork,initLayers,extendNetwork,routes,branchDetails,keyOf,mapCamera}=setup();
 for(const [w,h] of [[320,510],[390,706],[844,325],[1366,725],[2048,950]]){
  const view=buildNetwork({kind:'artists',key:'coldplay',expand:true},w,h);
  assert(view.artistTree);
  initLayers(view);
  const {records}=view;
  assert.equal(records.length,10);
  assert.equal(view.leaders[0],-1);
  for(const [i,p] of records.entries()){
   assert.equal(p.rank,i+1);
   assert(p.streams>0&&(!i||p.streams<=records[i-1].streams));
   assert(p.parent<i&&records.filter(a=>a.parent===p.parent).length<=2);
   assert(p.y>(records[p.parent]||view.center).y);
   assert(p.x>=p.s/2&&p.x<=w-p.s/2&&p.y<=h-p.s/2);
   assert.match(branchDetails(view,i).affinity,/reproducciones/);
  }
  const next=extendNetwork(view);
  assert(next.length>0);
  for(const i of next){
   const p=records[i];
   assert(p.v.t&&records[p.parent].rank);
   assert(branchDetails(view,i).context.includes(records[p.parent].v.title));
  }
  assert.equal(new Set(records.map(p=>keyOf(p.v))).size,records.length);
  for(const band of view.bands)assert.doesNotMatch(routes(view,band),/NaN|undefined/);
  const camera=mapCamera(view,.73,1,1.2,2.4);
  records.forEach((p,i)=>assert(Number.isFinite(camera.point(p,i).x)));
 }
});
