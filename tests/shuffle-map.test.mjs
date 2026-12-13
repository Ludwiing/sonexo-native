import {spanishModule} from './localized-module.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {engineFiles} from '../build.mjs';

const source=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
function session({width=1300,origin=false,remote=false}={}){
 const buttons={},notices=[],updates=[];
 const $=id=>buttons[id]??={setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},blur(){}};
 let resolve;
 const pending=new Promise(done=>{resolve=done});
 const env={SEED:JSON.parse(source('data/catalog.json')),matchMedia:()=>({matches:false}),
  app:{clientWidth:width,clientHeight:800},innerHeight:884,navigator:{onLine:true},
  motion:{enabled:false},explorer3d:{enabled:true},loopMotion:{release(){}},updates,origin,remote,
  neighbors:()=>pending,$,notify:text=>notices.push(text),
  limit:(n,a,b)=>Math.max(a,Math.min(b,n)),dismiss(){},cancelClick(){},closeSearch(){}};
 const scripts=engineFiles.map(source).join('\n')+'\n'+
  ['origin','history','navigation','shuffle','affinity-tabs'].map(f=>source('features/map/'+f+'.js')).join('\n');
 const api=spanishModule(...Object.keys(env),scripts+`
  let cur=item(SEED[0],SEED[0].tracks[0]),active=related(cur);
  const audio={currentTime:11,duration:30},currentSample=cur;
  let level=1,tx=22,ty=-37,loopOn=true,previewPlan=null,renderId=1,opening=null;
  let graph,mode='style',at=0,trail=[{v:cur,disc:false,origin:origin?active[2].v:null}];
  if(origin)active=keepOrigin(cur,active,trail[0].origin);
  const views=[],savedGraphs=new Set();
  let visibleDepth=0;
  if(remote)shuffleAffinity=()=>[];
  function draw(a,d,stored){
   const w=app.clientWidth,h=app.clientHeight;
   graph=stored||chartRoot(geometry(w,h,active.length),cur,active,w,h);
   if(!stored)initLayers(graph);
   updates.push(graph);
  }
  draw();
  return {shuffle:refreshAffinity,restore:restoreAffinity,selection:mapSelection,
   pick:kind=>showAffinityGroup(cur,kind,affinityGroups(cur,kind,active)[0]),back:()=>navigate(-1),forward:()=>navigate(1),
   state:()=>({cur,active,at,tx,ty,level,currentSample,audio,graph}),
   change:()=>++renderId,fade(){previewPlan={};audio.currentTime=29}};
 `)(...Object.values(env));
 return {...api,notices,resolve,$,updates};
}
test('Shuffle Affinity cambia las canciones y conserva cámara, origen y reproducción',async()=>{
 for(const width of [393,1300]){
  const app=session({width,origin:true}),first=app.state();
  await app.shuffle();
  const after=app.state();
  for(const field of ['cur','level','tx','ty','currentSample','audio'])assert.equal(after[field],first[field]);
  assert.equal(after.audio.currentTime,11);
  assert.equal(after.at,1);
  const keys=rows=>rows.filter(p=>!p.origin).map(p=>p.v.key);
  assert.equal(after.active.find(p=>p.origin).v,first.active.find(p=>p.origin).v);
  assert(keys(after.active).length>1);
  assert(keys(after.active).every(k=>!keys(first.active).includes(k)));
  assert.equal(after.graph.records.length,after.active.length);
  app.back();assert.equal(app.state().active,first.active);
  app.forward();assert.equal(app.state().active,after.active);
 }
});
test('No se cambia la transición que ya suena',async()=>{
 const app=session();app.fade();await app.shuffle();
 assert.equal(app.updates.length,1);assert.match(app.notices[0],/fundido/);
});
test('Una búsqueda lenta de alternativas no pisa otra canción ni duplica el historial',async()=>{
 const app=session({remote:true});
 const pending=app.shuffle();
 assert.equal(app.$('shuffleAffinity')['aria-busy'],'true');
 await app.shuffle();
 app.change();app.resolve([]);await pending;
 assert.equal(app.updates.length,1);assert.equal(app.state().at,0);
 assert.equal(app.$('shuffleAffinity')['aria-busy'],undefined);
});

test('Restaurar afinidad deshace varias mezclas conservando el mapa original y el reloj',async()=>{
 const app=session({origin:true}),initial=app.state();
 for(let i=0;i<7;i++)await app.shuffle();
 const shuffled=app.state().active;
 assert.notEqual(shuffled,initial.active);
 assert.equal(app.selection().restore.active,initial.active);
 app.restore();
 assert.equal(app.selection(),null);
 const next=app.state();
 for(const k of ['cur','active','tx','ty','level','currentSample','audio'])assert.equal(next[k],initial[k]);
 assert.equal(next.audio.currentTime,11);
 app.back();assert.equal(app.state().active,shuffled);
 app.forward();assert.equal(app.state().active,initial.active);
});
test('Los filtros conservan la referencia y el usuario puede restaurar la selección agrupada',async()=>{
 for(const kind of ['artists','genres']){
  const app=session(),initial=app.state();
  app.pick(kind);
  const filtered=app.state(),pick=app.selection();
  assert.equal(filtered.cur,initial.cur);
  assert.equal(filtered.currentSample,initial.currentSample);
  assert.equal(pick.mode,kind);
  assert.ok(pick.group.name&&pick.group.key);
  if(kind==='artists')assert(filtered.active.every(m=>m.v.artist===pick.group.name));
  assert(filtered.active.length>0);
  await app.shuffle();
  app.restore();
  assert.equal(app.selection().group.key,pick.group.key);
  assert.equal(app.state().active,filtered.active);
  app.restore();assert.equal(app.selection(),null);
  assert.deepEqual(app.state().active,initial.active);
  app.back();assert.equal(app.selection().mode,kind);
 }
});
