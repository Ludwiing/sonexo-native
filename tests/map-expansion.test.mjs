import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const start=spanishModule('SEED','matchMedia','limit','innerHeight',[
 ...engineFiles.map(read),read('data/related-releases.js'),
 `indexRelatedReleases();
 const root=item(byId.get('1487438250'),'Two-Way Mirror');
 return {root,related,geometry,chartRoot,extendChart,keyOf,retained,match};`
].join('\n'));

for(const [w,h] of [[2048,1152],[393,739]])test('Two-Way Mirror keeps expanding offline at '+w,()=>{
 const {root,related,geometry,chartRoot,extendChart,keyOf,retained,match}=start(
  JSON.parse(read('data/catalog.json')),()=>({matches:true}),(x,a,b)=>Math.max(a,Math.min(x,b)),h);
 const direct=related(root),net=chartRoot(geometry(w,h,direct.length),root,direct,w,h);
 for(let d=1;d<=50;d++){
  const added=extendChart(net);
  assert.ok(added.length,'No connections at layer '+d);
  const visible=net.bands.slice(-retained-1).flat().map(i=>keyOf(net.records[i].v));
  assert.equal(new Set([keyOf(root),...visible]).size,visible.length+1);
  for(const i of added){
   const row=net.records[i],parent=net.records[row.parent];
   assert.equal(parent.depth,d-1);
   assert.ok(match(parent.v,row.v).linked);
  }
 }
});

function discovery(search){
 const artists=[],moves=[],timers=[],net={root:{a:{artist:'Loathe'}},bands:[[0],[1]],
  records:['ERRA','Spiritbox'].map(artist=>({v:{a:{artist}}}))};
 let ready=false;
 const env={graph:net,level:1,visibleDepth:1,active:[1],appleLog:[],navigator:{onLine:true},
  unique:a=>[...new Set(a)],clean:x=>x.toLowerCase(),$:()=>({hidden:true}),
  setTimeout:f=>timers.push(f),clearTimeout(){},mb:async()=>({recordings:[]}),
  apple:async(_,params)=>{artists.push(params.term);return search(params.term)},
  fromStore:r=>{ready=r.trackName==='New';return r},extendChart:()=>ready?[2]:[],travel:d=>moves.push(d)};
 const run=spanishModule(...Object.keys(env),read('features/map/discovery.js')+';return discoverMore')(...Object.values(env));
 return {artists,moves,net,request(needed){net.awaiting=needed;run(net,1,needed);return timers.shift()()}};
}
const row=(artistName,trackName)=>[{artistName,trackName,collectionName:'Album',kind:'song'}];
test('Manual zoom waits for a pending lookup and advances only once',async()=>{
 let finish;
 const app=discovery(()=>new Promise(resolve=>finish=resolve));
 const loading=app.request(false);
 await Promise.resolve();
 const manual=app.request(true);
 finish(row('Loathe','New'));
 await Promise.all([manual,loading]);
 assert.deepEqual(app.artists,['Loathe']);
 assert.deepEqual(app.moves,[2]);
 assert.equal(app.net.awaiting,false);
});
test('A duplicate and an empty response trigger a search on another branch',async()=>{
 const app=discovery(artist=>artist==='Spiritbox'?[]:row(artist,artist==='ERRA'?'New':'Old'));
 await app.request(true);
 assert.deepEqual(app.artists,['Loathe','Spiritbox','ERRA']);
 assert.deepEqual(app.moves,[2]);
});
test('A canceled request cannot move the camera',async()=>{
 let finish;
 const app=discovery(()=>new Promise(resolve=>finish=resolve));
 const pending=app.request(true);
 await Promise.resolve();
 app.net.awaiting=false;
 finish(row('Loathe','New'));
 await pending;
 assert.deepEqual(app.moves,[]);
});
