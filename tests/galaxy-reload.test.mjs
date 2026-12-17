import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {spanishModule} from './localized-module.mjs';

const code=['shared/ui','features/library/galaxies','features/player/reload']
 .map(path=>readFileSync(new URL('../src/'+path+'.js',import.meta.url),'utf8')).join('\n');
const a={i:0,id:'a',artist:'Grupo',title:'Disco',tracks:['Luz','Sol','Mar']};
const item=(album,t)=>({a:album,t,title:t,artist:album.artist,id:album.id+':'+t});
const [light,sun,sea]=a.tracks.map(t=>item(a,t));
function setup(storage=new Map(),type='reload',user=''){
 const events={},visits=[],plays=[],saves=[],nodes={};
 const $=id=>nodes[id]??={};
 const youtubePlayback={reloadPlaying:true},soundcloudPlayback={service:'soundcloud'};
 const env={
  $,trail:[{}],at:0,topSong:null,myOrbit:{active:false},window:{addEventListener:(name,fn)=>events[name]=fn},profileSession:{name:user,flush:async()=>true},
  performance:{getEntriesByType:()=>[{type}]},location:{pathname:'/',hash:'',search:''},
  sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)},
  youtubePlayback,soundcloudPlayback,spotifyEmbed:{},providers:{youtube:youtubePlayback},
  isRunning:()=>false,loadingSample:false,pendingService:null,renderId:0,sampleRequest:0,playbackFraction:.42,
  playAt:(...args)=>plays.push(args),resetLoop(){},keyOf:v=>v.id,loopVisited:new Set(),
  item,byId:new Map([[a.id,a]]),match:(_,v)=>({v}),defaultWeights:{genre:1},related:()=>[],
  graph:{records:[sea,sun].map((v,i)=>({v,depth:0,score:12-i,criteria:['genre'],starEligible:i===0}))},
  navigator:{},ic:()=>'',picture:()=>'',isSaved:()=>false,notify(){},dismiss(){},
  toggleSave:v=>saves.push(v),save:(key,data)=>{saves.push([key,data]);return true},
  showPanel:(title,icon,body)=>visits.push({title,icon,body}),
  galaxyCards:{capture:()=>({lead:1}),bindImages(){},records:()=>[],preview:()=>'<preview>',suggestion:()=>'Orion'},
  visits
 };
 const api=spanishModule(...Object.keys(env),`
 let cur=item(byId.get('a'),'Luz'),currentSample=null,streaming=null,queue=[],queueId,loopOn=false,loopSeed,queuedNext;
 function go(v,p,start,d,via,reset,edges){cur=v;visits.push({v,edges})}
 `+code+`
 return {galaxies,...playbackReload,get queue(){return queue},
  mode:(v,provider,loop=false)=>{currentSample=v;streaming=provider;loopOn=loop},
  get next(){return queuedNext},set next(song){queuedNext=song},
  get loop(){return loopOn}};`)(...Object.values(env));
 return {...env,visits,plays,saves,events,api};
}
test('El marcador separa la canción del reproductor de la galaxia visible y permite nombrarla sin compartir',async()=>{
 const {api,$,visits,saves}=setup();
 api.galaxies.saveChoice(sun);
 assert.equal(saves.length,0);
 assert.match(visits[0].body,/Guardar canción.*Sol · Grupo.*Galaxia.*Luz · Grupo.*Guardar galaxia/);
 assert.doesNotMatch(visits[0].body,/copyGalaxy|nativeShare/);
 $('saveOnlySong').onclick();assert.deepEqual(saves,[sun]);
 api.galaxies.saveChoice(sun);
 $('galaxyName').value='  Norte  ';
 await $('saveGalaxyForm').onsubmit({preventDefault(){}});
 assert.equal(saves.length,2);
 const [key,[map]]=saves[1];
 assert.equal(key,'galaxies');assert.equal(map.title,'Norte');
 assert.deepEqual(map.data[0],['a','Luz']);
 assert.deepEqual(map.data[1].map(x=>x[0][1]),['Mar','Sol']);
 assert.equal(map.layout.lead,1);
});
test('Recargar recupera una sola vez el centro, el orden de las órbitas y la pista que sonaba',async()=>{
 const storage=new Map(),first=setup(storage);
 first.location.search='?utm_source=music';
 first.api.mode(sun,first.youtubePlayback);first.events.pagehide();
 const next=setup(storage);
 next.location.search='?utm_source=music';
 const state=next.api.restore();
 assert.equal(next.visits.length,1);assert.deepEqual(next.visits[0].v,light);
 assert.deepEqual(next.visits[0].edges.map(e=>e.v.title),['Mar','Sol']);
 assert.equal(next.visits[0].edges[0].starEligible,true);
 await next.api.resume(state);
 assert.deepEqual(next.api.queue,[sun]);
 assert.deepEqual(next.plays,[[0,1,false,true,null,null,.42]]);
 assert.equal(next.api.restore(),undefined);
 assert.equal(storage.size,0);
});
test('Mi Órbita sobrevive a la recarga con o sin audio y se consume una sola vez',()=>{
 const view={kind:'songs',panX:85,panY:-34,zoom:.73,system:{key:'luz',angle:-.7}};
 for(const mode of ['playing','paused','empty']){
  const storage=new Map(),first=setup(storage);
  Object.assign(first.myOrbit,{active:true,snapshot:()=>view});
  if(mode!=='empty')first.api.mode(sun,first.youtubePlayback);
  first.youtubePlayback.reloadPlaying=mode==='playing';
  first.events.pagehide();
  const next=setup(storage);
  assert.equal(!!next.api.restore(),mode==='playing');
  assert.deepEqual(next.api.restoreOrbit(),view);
  assert.equal(next.api.restoreOrbit(),undefined);
  assert.equal(storage.size,0);
 }
});
test('Salir de Mi Órbita, cambiar de cuenta o seguir un enlace descarta el encuadre anterior',()=>{
 for(const reason of ['closed','profile','navigate','back_forward','url','auth','damaged']){
  const storage=new Map(),first=setup(storage,'reload','uno');
  Object.assign(first.myOrbit,{active:true,snapshot:()=>({kind:'artists'})});
  first.events.pagehide();
  if(reason==='closed'){first.myOrbit.active=false;first.events.pagehide()}
  if(reason==='damaged')storage.set('sonexo.orbit.reload.v1','{');
  const type=['navigate','back_forward'].includes(reason)?reason:'reload';
  const next=setup(storage,type,reason==='profile'?'dos':'uno');
  if(reason==='url')next.location.hash='#ejemplo=obsesion';
  if(reason==='auth')next.location.search='?state=sx-play-123';
  assert.equal(next.api.restoreOrbit(),undefined,reason);
  assert.equal(storage.size,0);
 }
});
test('Pausar, detener, cambiar de perfil o abrir un enlace nuevo conserva el inicio habitual',()=>{
 for(const skip of ['pause','stop','navigate','back_forward','profile','link','oauth']){
  const storage=new Map(),first=setup(storage);
  first.api.mode(light,first.youtubePlayback);first.events.pagehide();
  if(skip==='pause'){first.youtubePlayback.reloadPlaying=false;first.events.pagehide()}
  if(skip==='stop'){first.api.mode(null,null);first.events.pagehide()}
  const next=setup(storage,['navigate','back_forward'].includes(skip)?skip:'reload',skip==='profile'?'otro':'');
  if(skip==='oauth')next.location.search='?state=sx-play-test';
  if(skip==='link')next.location.pathname='/g012345678912';
  assert.equal(next.api.restore(),undefined,skip);assert.equal(next.visits.length,0,skip);
 }
});
test('El bucle activo se conserva y datos de sesión dañados no impiden el arranque',async()=>{
 const storage=new Map(),first=setup(storage);
 first.loopVisited.add(sea.id);
 first.api.next=sun;
 first.api.mode(light,first.youtubePlayback,true);first.events.pagehide();
 const next=setup(storage);
 await next.api.resume(next.api.restore());
 assert(next.api.loop);
 assert.deepEqual(next.api.next,sun);
 assert.deepEqual([...next.loopVisited],[sea.id,light.id]);
 storage.set('sonexo.reload.v1','{');
 assert.equal(setup(storage).api.restore(),undefined);
});

test('Refreshing a personal suggestion draws again but preserves explicit selections and loops',()=>{
 for(const mode of ['home','selected','loop']){
  const storage=new Map(),first=setup(storage,'reload','listener');
  first.trail[0]={suggested:mode!=='selected',personalHome:true};
  first.api.mode(light,first.youtubePlayback,mode==='loop');
  first.events.pagehide();
  assert.equal(!!setup(storage,'reload','listener').api.restore(),mode!=='home');
 }
});
