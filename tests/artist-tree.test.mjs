import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
function setup(overrides={}){
 const env={streamSources:JSON.parse(read('data/stream-reports.json')),SEED:JSON.parse(read('data/catalog.json')),
  matchMedia:()=>({matches:false}),innerHeight:820,limit:(x,a,b)=>Math.max(a,Math.min(b,x)),$:()=>({}),cap:s=>s,...overrides};
 const src=[...engineFiles,'features/map/affinity-tabs.js','features/map/artist-tree.js',
  'services/itunes.js','services/catalog.js','features/search/network-search.js','features/search/artist-hits.js'].map(read);
 src.push(read('features/map/render.js').split('function draw(')[0]);
 src.push(read('features/explore3d/explore3d.js').split('const explorer3d=')[0]);
 return spanishModule(...Object.keys(env),src.join('\n')+
  '\nreturn {buildNetwork,initLayers,extendNetwork,routes,branchDetails,keyOf,mapCamera,fromStore,box,bindNetworkActions}')(...Object.values(env));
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

test('Top 10 móvil abre de inmediato el catálogo y lo completa con canciones recientes aunque falle el informe',async()=>{
 for(const [w,h] of [[320,510],[390,706],[844,325]]){
  const buttons={},requests=[],notices=[],trail=[{}],$=id=>buttons[id]??={hidden:true};
  const songs=Array.from({length:14},(_,i)=>({artistName:'Luna',artistId:1001,collectionId:900+i,
   collectionName:'Disco '+i,kind:'song',trackName:'Tema '+i,trackId:400+i,
   releaseDate:'2025-03-'+String(i+1).padStart(2,'0')+'T12:00:00Z'}));
  const graph={};
  let updated;
  const ready=new Promise(resolve=>{updated=resolve});
  const {buildNetwork,fromStore,bindNetworkActions,box,branchDetails,initLayers,routes}=setup({
   $,trail,graph,at:0,level:0,tx:0,ty:0,quickMap:false,overlay:{hidden:true},
   cur:{},chartArtists:[],duringMix:()=>false,query:{blur(){}},loopMotion:{release(){}},
   cancelClick(){},dismiss(){},closeSearch(){},pushMapStep(){},
   mode:'artists',opening:null,renderId:0,
   picture:()=>'',esc:String,ic:()=>'',sampleButton:()=>'',rememberSample(){},notify:msg=>notices.push(msg),
   location:{hostname:'www.sonexo.app'},navigator:{userAgent:'iPhone',onLine:true},
   async fetch(url){
    requests.push(url);
    if(url==='./api/streams')throw Error('offline');
    return {ok:true,json:async()=>({results:songs})};
   },
   draw(animate){
    bindNetworkActions(view(trail[0].atlas));
    if(animate===false)updated();
   }
  });
  fromStore(songs[0]);
  function view(step){
   trail[0].atlas=step;
   Object.assign(graph,buildNetwork(step,w,h));
   return graph.atlas;
  }
  const artist=view({kind:'artists',key:'luna'});
  bindNetworkActions(artist);
  $('showArtistTree').onclick();
  assert(graph.artistTree);
  assert.equal(graph.records.length,1);
  await ready;
  initLayers(graph);
  assert.deepEqual(requests,['./api/streams','./api/search?artist=Luna']);
  assert.deepEqual(notices,[]);
  assert.match(box(graph.root,-1,0,0,70,260),/Canciones recientes/);
  assert.deepEqual(graph.records.map(p=>p.v.t),songs.slice(-10).reverse().map(x=>x.trackName));
  for(const [i,p] of graph.records.entries()){
   assert(p.x>=p.s/2&&p.x<=w-p.s/2&&p.y<=h-p.s/2);
   const detail=branchDetails(graph,i);
   assert.match(detail.context,/2025/);
   assert.doesNotMatch(box(p.v,i,p.x,p.y,p.s,p.l)+JSON.stringify(detail),/hitRank|Spotify|Kworb|NaN|undefined/);
  }
  assert.doesNotMatch(routes(graph,graph.first),/NaN|undefined/);
 }
});
