import {spanishModule} from './localized-module.mjs';
import {engineFiles} from '../build.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const makeEngine=spanishModule('SEED','matchMedia','limit','innerHeight',
 engineFiles.map(source).join('\n')+source('data/related-releases.js')+'\nindexRelatedReleases();'+
 '\nreturn {item,albumTracks,songBranches,albumLayout,chartRoot,extendChart,related,geometry,match,keyOf,retained,layerScale,projectPoint,routes,weights,initLayers,weightBand,criterionLabels}');
const catalog=JSON.parse(source('data/catalog.json'));
const {item,albumTracks,songBranches,albumLayout,chartRoot,extendChart,related,geometry,match,keyOf,retained,layerScale,projectPoint,routes,weights,initLayers,weightBand,criterionLabels}=
 makeEngine(catalog,()=>({matches:true}),(x,a,b)=>Math.min(b,Math.max(x,a)),936);
const sizes=[[1363,858],[1280,640],[904,822],[393,739],[375,555],[820,340]];
let tracks=0,tips=0;
function checkStrength(net,depth){
 const ids=net.bands[depth];
 const rows=ids.map(i=>net.records[i]);
 const eligible=rows.filter(p=>!p.number&&p.linked!==false&&p.score>0).sort((a,b)=>a.score-b.score);
 const winner=net.records[net.leaders[depth]];
 const qualified=eligible.filter(p=>p.starEligible);
 assert.equal(winner?.score,qualified.at(-1)?.score);
 if(winner){
  assert(winner.score>=12);
  assert(winner.criteria.filter(k=>k!=='era').length>=2);
 }
 assert(rows.every(p=>!p.number||p.strength===undefined));
 for(const [i,p] of eligible.entries()){
  assert(p.strength>=0&&p.strength<=1);
  if(i&&p.score>eligible[i-1].score)assert(p.strength>eligible[i-1].strength);
  if(i&&p.score===eligible[i-1].score)assert.equal(p.strength,eligible[i-1].strength);
 }
 const weights=[...routes(net,ids).matchAll(/--weight:([0-9.]+)/g)].map(m=>Number(m[1]));
 assert.equal(weights.length,ids.length);
 if(winner)assert.equal(weights[rows.indexOf(winner)],Math.max(...qualified.map(p=>weights[rows.indexOf(p)])));
}
const multi={s:48,criteria:['genre','tempo'],starEligible:true};
const mock={records:[{s:48,number:1},{s:48,score:1,criteria:['genre'],starEligible:false},{...multi,score:16},{...multi,score:16},{...multi,score:20,linked:false},
 {s:48,score:24,criteria:['style'],starEligible:false,reasons:['synth','bass','mismo artista']}]};
assert.equal(weightBand(mock,[0,1,2,3,4,5]),2);
assert.equal(weightBand(mock,[1,5]),-1);
assert.equal(weightBand(mock,[0,1,2,3,4]),2);
assert.equal(weightBand(mock,[0]),-1);
assert.equal(weightBand(mock,[]),-1);
assert(mock.records[1].s<mock.records[2].s);
// Una puntuación externa de 0 a 1 o de cientos de escuchas no sustituye
// al umbral local de 50 %. La comparación parte del padre real de la rama.
{
 const track=(a,i)=>item(catalog[a],catalog[a].tracks[i]);
 const root=track(10,0),parent=track(5,0),hit=track(6,1),weak=track(29,1);
 assert(!match(root,hit).starEligible);
 assert(match(parent,hit).starEligible);
 assert(!match(parent,weak).starEligible);
 const net={root,records:[{v:parent,number:1},{v:hit,s:55,parent:0,score:.82},
  {v:weak,s:55,parent:0,score:760,criteria:['genre','tempo']}]};
 assert.equal(weightBand(net,[0,1,2]),1);
 assert.deepEqual(net.records[1].criteria,match(parent,hit).criteria);
 assert.equal(net.records[1].score,.82);
 assert.equal(net.records[2].score,760);
 assert.equal(net.records[2].starEligible,false);
}
function check(net,indices){
 const {records}=net;
 for(const i of indices){
  const p=records[i];
  assert(Number.isFinite(p.x+p.y+p.s)&&p.s>0);
  assert(p.parent<i);
  if(p.parent>=0){
   const parent=records[p.parent];
   assert(match(parent.v,p.v).linked);
   if(p.depth>0)assert.equal(parent.depth,p.depth-1);
  }
 }
 const visible=net.bands?.slice(-retained-1).flat()??indices;
 // Las pistas numeradas reproducen la edición completa. Una misma obra
 // puede aparecer allí dos veces, pero nunca como sugerencia adicional.
 const seen=new Set([keyOf(net.root)]);
 for(const i of visible){
  const p=records[i];
  if(!p.number)continue;
  assert(net.disc&&p.depth===0&&p.parent===-1);
  assert.equal(p.v.a,net.root.a);
  assert.equal(p.v.t,net.root.a.tracks[p.number-1]);
  seen.add(keyOf(p.v));
 }
 for(const i of visible){
  const p=records[i],k=keyOf(p.v);
  if(!p.number){
   assert(!seen.has(k),p.v.title);seen.add(k);
  }
  const {x,y,s}=projectPoint(net,p,net.depth);
  assert(Number.isFinite(x+y+s)&&s>0);
 }
}
// El porcentaje corresponde al enlace, no a su intensidad relativa entre vecinos.
{
 const {branchDetails,branchPosition}=spanishModule('criterionLabels','match','cap','limit',
  source('features/map/render.js')+'\nreturn {branchDetails,branchPosition}')(criterionLabels,match,s=>s,(x,a,b)=>Math.max(a,Math.min(b,x)));
 const root=item(catalog[0],catalog[0].tracks[6]),direct=related(root);
 const net=chartRoot(geometry(1363,858,direct.length),root,direct,1363,858);
 initLayers(net);
 const more=extendChart(net);
 for(const i of [...net.bands[0],...more]){
  const p=net.records[i],source=net.records[p.parent]?.v||root,tip=branchDetails(net,i);
  assert.equal(tip.affinity,match(source,p.v,true).percent+'% de afinidad');
  assert.equal(tip.album,'Álbum · '+p.v.a.title);
  if(p.parent>=0)assert(tip.context.includes(source.title));
  if(p.criteria.length)assert(tip.context.includes(p.criteria.length+' criterio'));
 }
 const p=net.records[0];
 p.score=450;
 assert.equal(branchDetails(net,0).affinity,match(root,p.v,true).percent+'% de afinidad');
 Object.assign(p,{seedBpm:120,score:.734});
 assert.equal(branchDetails(net,0).affinity,'73% de afinidad acústica');
 const list=albumTracks(catalog[0]);
 const disc=albumLayout(1363,858,list,songBranches(list,catalog[0]),item(catalog[0]));
 assert.equal(branchDetails(disc,0).affinity,'Pista 1');
 // Se puede leer la ficha en los extremos del mapa sin tapar la portada.
 for(const [width,height] of sizes){
  const area={width,height,left:10,top:78};
  for(const x of [0,width/2-30,width-60])for(const y of [0,height/2-40,height-80]){
   const rect={left:area.left+x,top:area.top+y,width:60,height:80};
   const [a,b]=branchPosition(rect,area,270,112);
   assert(a>=0&&a+270<=width&&b>=0&&b+112<=height);
   assert(a+270<=x||a>=x+60||b+112<=y||b>=y+80);
  }
 }
}
const aventura=catalog.find(a=>a.tracks.includes('Obsesión (English Remix)'));
const original=item(aventura,'Obsesión'),remix=item(aventura,'Obsesión (English Remix)');
assert.notEqual(original.id,remix.id);
assert.equal(keyOf(original),keyOf(remix));
assert(!match(original,remix).linked);
assert(!match(remix,original).linked);
for(const album of catalog){
 const list=albumTracks(album),links=songBranches(list,album);
 tracks+=list.length;tips+=links.size;
 assert.deepEqual(list.map(t=>t.v.t),album.tracks);
 assert.deepEqual(list.map(t=>t.number),album.tracks.map((_,i)=>i+1));
 assert.equal(links.size,list.length);
 for(const [w,h] of sizes){
  const net=albumLayout(w,h,list,links,item(album));
  initLayers(net);checkStrength(net,0);
  if(!album.i){
   const hit=net.records[net.leaders[0]];
   assert.equal(hit.v.title,'Glimmer');
   assert.equal(net.records[hit.parent].v.title,'Gossip');
   assert.equal(hit.score,Math.max(...list.flatMap(t=>related(t.v).filter(m=>m.starEligible).map(m=>m.score))));
  }
  check(net,net.records.map((_,i)=>i));
  assert.equal(net.records.length,list.length+links.size);
  if(album.i===0||album.i===12){
   const added=extendChart(net);
   assert(added.length,'Sin nuevas ramas '+album.title+' '+w);
   check(net,added);
  }
 }
}
function run(net,n){
 initLayers(net);checkStrength(net,0);
 const first=net.records.map(({x,y,v})=>[x,y,v.id]);
 const ids=new Set();
 for(let d=1;d<=n;d++){
  const added=extendChart(net);
  assert(added.length,'Sin nuevas conexiones en '+net.root.title+' · '+d);
  assert.equal(net.depth,d);
  check(net,added);checkStrength(net,d);
  assert(!/NaN|Infinity/.test(routes(net,added)));
  for(const i of added){
   const p=net.records[i];
   if(net.disc||net.root.t)assert(p.v.t);
   ids.add([keyOf(net.records[p.parent].v),keyOf(p.v)].sort().join('/'));
  }
 }
 assert.deepEqual(net.records.slice(0,first.length).map(p=>[p.x,p.y,p.v.id]),first);
 console.log(net.root.title,net.w,'niveles',n,'enlaces distintos',ids.size,'de',net.records.length-first.length);
 assert(ids.size>(net.records.length-first.length)*.92);
}
for(const v of [item(catalog[0]),item(catalog[0],catalog[0].tracks[6]),item(catalog[9],catalog[9].tracks[6])]){
 for(const [w,h] of [sizes[0],sizes[3]]){
  const direct=related(v);
  run(chartRoot(geometry(w,h,direct.length),v,direct,w,h),w===393?62:40);
 }
}
for(const [w,h] of [sizes[0],sizes[3]]){
 const a=catalog[12],list=albumTracks(a);
 run(albumLayout(w,h,list,songBranches(list,a),item(a)),32);
}
assert.equal(layerScale(100000,100000),1);
assert(layerScale(99994,100000)>0);
for(const [style,tempo,era] of [[0,100,0],[100,0,0],[0,0,100]]){
 Object.assign(weights,{style,tempo,era,lyrics:0,genre:0});
 const v=item(catalog[0]),d=related(v),net=chartRoot(geometry(904,822,d.length),v,d,904,822);
 run(net,15);
}
console.log('Álbumes',catalog.length,'Pistas',tracks,'Sugerencias iniciales',tips);

// Una capa empatada al 52 % no debe pesar tanto como una al 85 %.
// La forma del arco tampoco depende de la puntuación.
{
 const wire=(fraction,acoustic=false,depth=0)=>{
  const p={parent:-1,x:92,y:52,depth,strength:1,score:acoustic?fraction:24*fraction};
  if(acoustic)p.seedBpm=110;
  const d=routes({w:100,h:100,center:{x:50,y:50},records:[p],atlas:{kind:'artists'}},[0]);
  return d.match(/--weight:([\d.]+);--alpha:([\d.]+)/).slice(1).map(Number);
 };
 for(const depth of [0,1]){
  const medium=wire(.52,false,depth),high=wire(.85,false,depth);
  assert(medium[0]<high[0]&&medium[1]<high[1]&&high[1]<=1);
  assert.deepEqual(high,wire(.85,true,depth));
 }
 const arc=Function(source('features/map/layout.js')+';return flatArc')();
 const [x1,y1,x2,y2]=arc({w:800,h:500},{x:150,y:250},{x:650,y:250},true);
 assert(Math.abs((x1+x2)/2-400)<.01);
 assert(Math.abs((y1+y2)*.375+62.5-250)>130);
}
