import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';
import {applyOrbit} from '../src/core/orbit.js';

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
const env=spanishModule('SEED','matchMedia','limit',[
 ...engineFiles.map(read),read('features/library/galaxies.js'),
 read('features/explore3d/explore3d.js').split('const explorer3d=')[0],
 read('features/motion/idle-orbit.js').split('const idleOrbit=')[0],
 read('features/account/orbit-layout.js'),
 read('core/orbit.js').replace('export function','function'),
 'return {savedLibraryRows,orbitDefocus,orbitArms,spiralPoint,spiralOrigin,orbitHandles,orbitLoopRoute,orbitGroups,orbitRadii,orbitBonds,coverDefocus,orbitViewport,orbitProject,orbitDisk,flatOrbitMatrix,orbitDiscover,orbitSongSystems,match,affinityKey,orbitEntry,orbitQueue,orbitRanking,galaxies,keyOf,linkedScore,related,musicNetwork,allSongs:()=>albums.flatMap(a=>a.tracks.map(t=>item(a,t))),songs:SEED.map(a=>item(a,a.tracks[1]))}'
].join('\n'))(JSON.parse(read('data/catalog.json')),()=>({matches:false}),(x,a,b)=>Math.min(b,Math.max(a,x)));
const {orbitQueue,orbitRanking,songs,keyOf,galaxies}=env;
const event=(i,kind='like',liked=true)=>({
 id:randomUUID(),key:keyOf(songs[i]),track:galaxies.encodeTrack(songs[i]),kind,liked
});

test('El corazón da entrada inmediata y las búsquedas solo influyen en el orden',()=>{
 const profile={};
 const search=event(0,'search');
 for(const e of [search,search,event(0,'play'),event(1),event(2)])assert.ok(applyOrbit(profile,e));
 assert.deepEqual(orbitRanking(profile.orbit).map(r=>r.v),[songs[2],songs[1]]);
 for(const e of [event(0,'search'),event(1,'play'),event(2,'search')])applyOrbit(profile,e);
 const rows=orbitRanking(profile.orbit);
 assert.deepEqual(rows.map(r=>r.v),[songs[1],songs[2]]);
 const pending=profile.orbit.find(r=>r.key===keyOf(songs[0]));
 assert.equal(pending.searches,2);
 assert.equal(pending.plays,1);
 applyOrbit(profile,event(1,'like',false));
 assert.deepEqual(orbitRanking(profile.orbit).map(r=>r.v),[songs[2]]);
 applyOrbit(profile,{id:randomUUID(),kind:'clear'});
 assert.deepEqual(profile.orbit,[{key:keyOf(songs[2]),track:galaxies.encodeTrack(songs[2]),plays:0,searches:0,liked:true}]);
});
test('La escucha 21 incorpora la canción automáticamente sin marcar el corazón ni guardarla',()=>{
 const profile={};
 for(let i=0;i<20;i++)applyOrbit(profile,event(0,'play'));
 for(let i=0;i<25;i++)applyOrbit(profile,event(0,'search'));
 assert.deepEqual(orbitRanking(profile.orbit),[]);
 const next=event(0,'play');
 for(const e of [next,next])assert.ok(applyOrbit(profile,e));
 const rows=orbitRanking(profile.orbit);
 assert.equal(rows.length,1);
 const [row]=rows;
 assert.equal(row.v,songs[0]);
 assert.equal(row.plays,21);
 assert.equal(row.searches,25);
 assert.equal(row.liked,false);
 assert.equal(row.bookmark,undefined);
 assert.deepEqual(env.orbitGroups('songs',rows).map(g=>g.v),[songs[0]]);
 assert.deepEqual(orbitRanking(profile.orbit,[songs[0]]).map(r=>r.v),[songs[0]]);
 applyOrbit(profile,event(0));
 applyOrbit(profile,event(0,'like',false));
 assert.deepEqual(orbitRanking(profile.orbit).map(r=>r.v),[songs[0]]);
 applyOrbit(profile,{id:randomUUID(),kind:'clear'});
 assert.deepEqual(orbitRanking(profile.orbit),[]);
});
test('Ambos modos pueden empezar en cualquier posición y evitan repetir el inicio anterior',()=>{
 const rows=songs.slice(0,6).map((v,i)=>({v,score:30-i}));
 const original=rows.slice();
 for(const path of [false,true]){
  assert.deepEqual(orbitQueue([],path),[]);
  assert.deepEqual(orbitQueue(rows.slice(0,1),path,keyOf(songs[0])),[songs[0]]);
  for(const [i,{v}] of rows.entries()){
   const draw=()=>(i+.5)/rows.length;
   assert.equal(orbitQueue(rows,path,null,draw)[0],v);
   const next=orbitQueue(rows,path,keyOf(v),draw);
   assert.notEqual(next[0],v);
   assert.equal(next.length,rows.length);
   assert.deepEqual(new Set(next),new Set(rows.map(r=>r.v)));
  }
 }
 assert.deepEqual(rows,original);
});
test('Por afinidad pondera el resto de la cola sin fijar un orden para las favoritas',()=>{
 const rows=[3,6,3].map((score,i)=>({score,v:songs[i]}));
 const draw=values=>orbitQueue(rows,false,null,()=>values.shift());
 assert.deepEqual(draw([0,.5,.5]),[songs[0],songs[1],songs[2]]);
 assert.deepEqual(draw([0,.95,.1]),[songs[0],songs[2],songs[1]]);
});
test('Una ruta solo recorre canciones personales, sin repetir y entre las tres mejores conexiones',()=>{
 const profile={};
 songs.forEach((_,i)=>applyOrbit(profile,event(i)));
 const ranking=orbitRanking(profile.orbit);
 const path=orbitQueue(ranking,true,null,()=>.74),rest=new Set(songs);
 assert.notDeepEqual(path,orbitQueue(ranking,true,null,()=>0));
 for(const [i,song] of path.entries()){
  if(i){
   const score=v=>env.linkedScore(path[i-1],v);
   const best=[...rest].map(score).filter(n=>n>0).sort((a,b)=>b-a).slice(0,3);
   if(best.length)assert.ok(best.includes(score(song)));
  }
  assert.ok(rest.delete(song));
 }
 assert.equal(rest.size,0);
 assert.deepEqual(orbitQueue([],true),[]);
});
test('El catálogo puede extender una pista personal a una canción, artista y género navegables',()=>{
 const next=env.related(songs[0]).find(r=>r.linked).v;
 assert.notEqual(keyOf(next),keyOf(songs[0]));
 for(const type of ['artists','genres'])assert.ok(env.musicNetwork(type,next).focus?.key);
});
test('El límite de actividad ocasional conserva las escuchas acumuladas antes de llegar a 21',()=>{
 const profile={};
 applyOrbit(profile,event(0));
 for(let i=0;i<20;i++)applyOrbit(profile,event(1,'play'));
 for(let i=0;i<300;i++)applyOrbit(profile,{...event(2,'search'),key:'other'+i});
 assert.equal(profile.orbit.length,162);
 assert.deepEqual(orbitRanking(profile.orbit).map(r=>r.v),[songs[0]]);
 applyOrbit(profile,event(1,'play'));
 assert.deepEqual(orbitRanking(profile.orbit).map(r=>r.v),[songs[1],songs[0]]);
});

async function session(storage,profile,requests){
 const handlers={};
 const sessionStorage={setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k),getItem:k=>storage.get(k)||null};
 const target={addEventListener:(name,fn)=>handlers[name]=fn,getElementById:()=>null};
 const fetch=async(_,options)=>{
  const data=JSON.parse(options.body);
  if(data.action==='read')return Response.json(profile);
  requests.push(data);
  assert.equal(data.batchKey,profile.batchKey);
  for(const e of data.events)applyOrbit(profile,e);
  return Response.json({orbit:profile.orbit});
 };
 const make=spanishModule('window','document','localStorage','sessionStorage','location','fetch',
  'applyOrbit','setTimeout','return (async()=>{'+read('features/account/session.js')+'; return profileSession})()');
 return make(target,target,{getItem:()=>1},sessionStorage,{hash:''},fetch,applyOrbit,()=>0);
}
test('Las interacciones rápidas sobreviven a una recarga sin duplicar escuchas ni cruzar sesiones',async()=>{
 const storage=new Map(),requests=[],profile={name:'qa',batchKey:'session-1',orbitIds:[]};
 const first=await session(storage,profile,requests);
 for(let i=0;i<6;i++)first.record(event(i));
 first.record(event(0,'play'));
 assert.equal(first.orbit.length,6);
 assert.equal(requests.length,0);
 const pending=new Map(storage);
 const reloaded=await session(storage,profile,requests);
 assert.deepEqual(reloaded.orbit,first.orbit);
 assert.ok(await reloaded.flush());
 assert.equal(requests.length,1);
 assert.equal(requests[0].events.length,7);
 assert.equal(storage.size,0);
 const after=await session(new Map(pending),profile,requests);
 assert.equal(after.orbit[0].plays,1);
 assert.ok(await after.flush());
 const other=await session(pending,{...profile,batchKey:'session-2',orbit:[],orbitIds:[]},requests);
 assert.deepEqual(other.orbit,[]);
 assert.equal(requests.length,1);
});

test('El artista del álbum y los créditos de una colaboración identifican el mismo corazón al volver a entrar',()=>{
 const profile={},track=['90112233','Estrella','Luna, Mar & Río','Disco',2026,'',90112234,['pop']];
 const original={id:randomUUID(),key:'luna|estrella',track,kind:'like',liked:true};
 assert.ok(applyOrbit(profile,original));
 const {v}=orbitRanking(profile.orbit)[0];
 const key=keyOf(v),restored=galaxies.encodeTrack(v);
 assert.notEqual(key,original.key);
 assert.equal(env.orbitEntry(profile.orbit,key,restored).liked,true);
 assert.ok(applyOrbit(profile,{id:randomUUID(),key,track:restored,kind:'play'}));
 assert.equal(profile.orbit.length,1);
 assert.equal(profile.orbit[0].plays,1);
 assert.equal(profile.orbit[0].liked,true);
 assert.ok(applyOrbit(profile,{id:randomUUID(),key,track:restored,kind:'like',liked:false}));
 assert.equal(profile.orbit[0].liked,false);
 assert.equal(profile.orbit[0].plays,1);
});

test('La colección combina canciones guardadas y Me gusta sin duplicar su peso',()=>{
 const profile={};
 applyOrbit(profile,event(0));
 const ranked=orbitRanking(profile.orbit,[songs[0],songs[4],songs[4]]);
 assert.deepEqual(ranked.map(r=>[r.v,r.score,r.liked]),[[songs[0],6,true],[songs[4],3,false]]);
 assert.equal(profile.orbit.length,1);
 const album=env.orbitGroups('albums',ranked)[0].v;
 assert.equal(orbitRanking([],[album]).length,0);
 assert.equal(env.orbitGroups('albums',ranked,[album]).length,2);
 assert.equal(env.orbitGroups('albums',[],[album]).length,1);
});

test('Cada canción tiene un radio distinto y el gusto personal acerca las favoritas al sol',()=>{
 const radii=scores=>env.orbitRadii(scores.map(score=>({score})));
 assert.deepEqual(radii([]),[]);
 assert.ok(radii([6])[0]>0);
 for(const scores of [[6,6],[12,9,6,3],Array(8).fill(6),Array(130).fill(3)]){
  const r=radii(scores);
  assert.equal(r.length,scores.length);
  assert.ok(r.every((n,i)=>Number.isFinite(n)&&n>(r[i-1]||0)));
 }
 assert.ok(radii([12,11,3])[1]<radii([12,4,3])[1]);
 const profile={};
 for(const e of [event(0),event(1),event(0,'play')])applyOrbit(profile,e);
 const rows=orbitRanking(profile.orbit,[songs[2]]);
 assert.deepEqual(rows.map(r=>r.v),[songs[0],songs[1],songs[2]]);
 const [played,liked,saved]=env.orbitRadii(rows);
 assert.ok(played<liked&&liked<saved);
});
test('Los lazos unen corazones y marcadores con afinidad musical y excluyen la mera actividad',()=>{
 const source=songs[0];
 const similar=songs.find(v=>env.linkedScore(source,v)>=3.2);
 const other=songs.find(v=>v!==source&&env.linkedScore(source,v)<3.2);
 assert.ok(similar&&other);
 const rows=[{v:source,liked:true},{v:similar,bookmark:similar},{v:other,liked:true},{v:similar,plays:7}];
 const bonds=env.orbitBonds(rows);
 assert.ok(bonds.some(({i,j})=>i===0&&j===1));
 assert.ok(!bonds.some(({i,j})=>i===0&&j===2||j===3));
 assert.deepEqual(env.orbitBonds([rows[0],rows[2]]),[]);
 assert.deepEqual(env.orbitBonds(rows,3),[]);
});
test('La vista general limita los cruces y el foco recupera todos los lazos de una canción',()=>{
 const rows=songs.slice(0,80).map(v=>({v,liked:true}));
 const pairs=env.orbitBonds(rows),seen=new Set();
 const degree=new Uint8Array(rows.length);
 for(const {i,j,score} of pairs){
  assert.ok(i<j&&score>=3.2&&!seen.has(i+' '+j));
  assert.equal(score,env.linkedScore(rows[i].v,rows[j].v));
  seen.add(i+' '+j);
  assert.ok(++degree[i]<=2&&++degree[j]<=2);
 }
 const focus=9;
 const all=env.orbitBonds(rows,focus);
 assert.ok(all.length>2);
 assert.deepEqual(all.map(({i,j})=>i===focus?j:i),rows.flatMap(({v},i)=>env.linkedScore(rows[focus].v,v)>=3.2?[i]:[]));
});
test('El enfoque conserva el plano central y recupera detalle al pasar frente al sol',()=>{
 assert.equal(env.coverDefocus(0,180,90,80),0);
 assert.equal(env.coverDefocus(-.9,180,90,80),1);
 assert.equal(env.coverDefocus(.9,180,90,80),1);
 assert.ok(env.coverDefocus(.9,20,10,80)<.2);
});

test('Mi Órbita mantiene el tipo seleccionado en el centro y al descubrir afinidades',()=>{
 const profile={};
 for(const i of [0,1,2,9,12])applyOrbit(profile,event(i));
 const ranked=orbitRanking(profile.orbit,[songs[0],songs[4]]);
 for(const kind of ['songs','albums','genres','artists']){
  const groups=env.orbitGroups(kind,ranked);
  const extra=kind==='songs'?[...env.orbitSongSystems(groups).values()].flatMap(({near,outer})=>near.concat(outer)):env.orbitDiscover(kind,groups);
  assert.ok(groups.length>0,kind);
  assert.ok(extra.length>0,kind);
  const rows=[...groups,...extra];
  assert.equal(new Set(rows.map(r=>r.key)).size,rows.length,kind);
  for(const row of rows){
   assert.equal(row.kind,kind);
   assert.ok(row.name);
   if(kind==='artists'||kind==='genres')assert.equal(row.entity.name,row.name);
   else assert.equal(!!row.v.t,kind==='songs');
  }
  assert.ok(extra.every(row=>groups[row.parent]===row.from));
 }
});
test('Cada canción, incluso después de la octava, conserva sus propios planetas y una estrella',()=>{
 const profile={};
 applyOrbit(profile,event(0));
 for(let i=1;i<=8;i++)for(let n=0;n<21;n++)applyOrbit(profile,event(i,'play'));
 const ranked=orbitRanking(profile.orbit,[songs[9]]);
 const groups=env.orbitGroups('songs',ranked);
 assert.equal(groups[8].liked,true);
 assert.equal(groups[9].bookmark,songs[9]);
 const systems=env.orbitSongSystems(groups);
 const seen=new Set(groups.map(g=>env.affinityKey(g.v)));
 assert.equal(systems.size,10);
 for(const [parent,{near,outer}] of systems){
  const group=groups[parent],rows=near.concat(outer);
  assert.ok(near.length>=(group.plays>=21?7:5)&&near.length<=8);
  assert.ok(outer.length>=12);
  assert.deepEqual(rows.filter(r=>r.best),[near[0]]);
  assert.equal(near[0].score,Math.max(...rows.map(r=>r.score)));
  const expected=env.match(group.v,near[0].v);
  assert.equal(near[0].starEligible,expected.starEligible);
  assert.deepEqual(near[0].criteria,expected.criteria);
  for(const row of rows){
   assert.equal(row.parent,parent);
   assert.equal(row.from,group);
   assert.equal(row.key,keyOf(row.v));
   assert.equal(row.score,env.linkedScore(group.v,row.v));
   assert.ok(row.score>0);
   const title=env.affinityKey(row.v);
   assert.ok(!seen.has(title));
   seen.add(title);
  }
 }
 assert.equal(ranked.length,10);
});

test('Las escuchas y la afinidad fuerte amplían el anillo y al alejar el zoom hay más descubrimientos',()=>{
 const groups=env.orbitGroups('songs',orbitRanking([],[songs[0],songs[4]]));
 const systems=env.orbitSongSystems(groups);
 for(const [i,{near,outer}] of systems){
  assert.equal(near.length,5+Number(near[0].score>=24*.8));
  assert.ok(outer.length>=30);
  assert.ok(near.every(row=>!row.from.liked&&row.from===groups[i]));
 }
 assert.ok([...systems.values()].some(({near})=>near.length>5));
 for(const plays of [5,21]){
  const more=env.orbitSongSystems(groups.map(row=>({...row,plays})));
  for(const [i,{near}] of more){
   assert.equal(near[0].key,systems.get(i).near[0].key);
   assert.equal(near.length,systems.get(i).near.length+(plays===5?1:2));
  }
 }
});

test('Acotar la vista conserva el índice real y nunca sugiere otra edición de una canción guardada',()=>{
 const [anchor]=env.orbitGroups('songs',orbitRanking([],[songs[0]]));
 const [{v}]=env.orbitSongSystems([anchor]).get(0).near;
 const live={...v,key:undefined,artist:'Otro crédito',t:v.t+' (Live)',title:v.t+' (Live)'};
 assert.notEqual(keyOf(live),keyOf(v));
 assert.equal(env.affinityKey(live),env.affinityKey(v));
 const systems=env.orbitSongSystems([{v:live,key:keyOf(live)},anchor],[1]);
 assert.deepEqual([...systems.keys()],[1]);
 const {near,outer}=systems.get(1);
 assert.ok(near.length>=5);
 assert.ok(near.concat(outer).every(row=>row.parent===1&&row.from===anchor&&row.key!==keyOf(v)));
 assert.equal(env.orbitSongSystems([]).size,0);
});

test('Un catálogo escaso se reparte por rondas sin repetir títulos ni inventar una estrella',()=>{
 const all=env.allSongs();
 const available=all.filter(v=>v.a===songs[0].a&&v!==songs[0]&&v!==songs[1]&&
  env.linkedScore(songs[0],v)>=3.2&&env.linkedScore(songs[1],v)>=3.2).slice(0,3);
 assert.equal(available.length,3);
 const rows=[songs[0],songs[1],...all.filter(v=>v!==songs[0]&&v!==songs[1]&&!available.includes(v))];
 const groups=rows.map(v=>({v,key:keyOf(v),name:v.title}));
 const systems=env.orbitSongSystems(groups,[0,1]);
 assert.deepEqual([...systems.values()].map(({near,outer})=>[near.length,outer.length]),[[2,0],[1,0]]);
 const full=groups.concat(available.map(v=>({v,key:keyOf(v)})));
 assert.deepEqual(env.orbitSongSystems(full,[0]).get(0),{near:[],outer:[]});
});

test('Dar Me gusta a una luna la incorpora una sola vez sin sumar búsquedas ni escuchas',()=>{
 const profile={};
 applyOrbit(profile,event(0));
 const planets=()=>env.orbitGroups('songs',orbitRanking(profile.orbit));
 const [moon]=env.orbitSongSystems(planets()).get(0).near;
 assert.ok(applyOrbit(profile,{id:randomUUID(),kind:'like',liked:true,key:keyOf(moon.v),track:galaxies.encodeTrack(moon.v)}));
 const groups=planets();
 assert.equal(groups.length,2);
 const [song]=groups.filter(g=>g.key===moon.key);
 assert.deepEqual([song.liked,song.searches,song.plays],[true,0,0]);
 for(const {near,outer} of env.orbitSongSystems(groups).values())assert.ok(near.concat(outer).every(row=>row.key!==moon.key));
});
test('El zoom conserva el centro libre y dibuja hasta los bordes de la ventana al desplazar el mapa',()=>{
 const sky={left:0,top:117,width:1440,height:566};
 const view=env.orbitViewport(sky,0,0,1440,820);
 assert.deepEqual(view,{w:1440,h:566,left:-720,right:720,top:-400,bottom:420});
 // Las portadas pueden quedar entre el límite del área libre y el de la pantalla.
 const above=-345,below=380;
 assert.ok(view.top<above&&above<-view.h/2);
 assert.ok(view.h/2<below&&below<view.bottom);
 const phone=env.orbitViewport({left:240,top:56,width:600,height:166},-20,42,844,390);
 assert.deepEqual(phone,{w:600,h:166,left:-520,right:324,top:-181,bottom:209});
});
test('Mi Órbita comparte con el mapa la zona de gestos que alcanza los bordes de pantalla',()=>{
 const css=read('styles/header.css');
 assert.match(css,/main, #stage, #orbitSky\s*\{\s*overflow:\s*visible/);
 assert.match(css,/#stage::before, #orbitSky::before\s*\{[^}]*100dvh[^}]*100vw/);
 assert.doesNotMatch(read('features/account/orbit.css'),/#orbitSky\s*\{[^}]*overflow:\s*(clip|hidden)/);
});
test('La barra opaca de Mi Órbita queda por encima de las portadas incluso al enfocarlas',()=>{
 const css=read('features/account/orbit.css');
 const rule=selector=>css.split('\n'+selector+' {')[1].split('}')[0];
 const sky=rule('#orbitSky'),bar=rule('.orbitBar');
 const layer=body=>Number(body.match(/z-index:\s*(-?\d+)/)?.[1]);
 assert.match(sky,/isolation:\s*isolate/);
 assert.ok(layer(bar)>layer(sky));
 assert.match(bar,/background:\s*#[\da-f]{6}\s*;/i);
 assert.match(css,/main\.orbitMode \+ #transportDock[^{]*\{[^}]*--player-glass:\s*#[\da-f]{6}\s*;/i);
});
test('Explorar y reproducir quedan sobre la portada activa del planeta y en lados opuestos',()=>{
 const css=read('features/account/orbit.css');
 const controls=css.match(/#orbitSystem :is\(#systemExplore,#systemPlay\)\s*\{[^}]*z-index:\s*(\d+)\s*!important/);
 const cover=css.match(/\.systemCover\[data-playing\][^{]*\{[^}]*z-index:\s*(\d+)/);
 assert.ok(Number(controls[1])>Number(cover[1]));
 assert.match(css,/#orbitSystem #systemExplore\s*\{\s*left: calc\(-1 \* var\(--offset\)\)/);
 assert.match(css,/#orbitSystem #systemPlay\s*\{\s*left: var\(--offset\)/);
});
test('Los lazos opuestos rodean el sol por el mismo lado al oscilar y no saltan al girar',()=>{
 const camera=env.flatOrbitMatrix(800,600,0);
 const a=env.spiralPoint(0,0,1,150,90,camera);
 const middle=[];
 for(const turn of [-.002,.002]){
  const b=env.spiralPoint(Math.PI,turn,1,150,90,camera);
  const [p,q]=env.orbitHandles(a,b,true);
  middle.push((a.y+3*p.y+3*q.y+b.y)/8);
 }
 assert.ok(Math.abs(middle[0])>85);
 assert.ok(Math.abs(middle[0]-middle[1])<1);
});

test('Las curvas de Mi Órbita siguen la cámara y se despliegan sin saltos hasta la última luna',()=>{
 for(const pitch of [0,Math.PI/2-.24,Math.PI]){
  const camera=env.orbitDisk(800,600,1.2,pitch);
  const a=env.spiralPoint(0,12,1,150,90,camera);
  const b=env.spiralPoint(.7,12,1.8,150,90,camera,1);
  const center=env.spiralOrigin(a,150,90,camera);
  for(const [from,to] of [[center,a],[a,b]]){
   const open=env.orbitHandles(from,to);
   const almost=env.orbitHandles(from,to,false,.9999);
   for(const axis of ['x','y'])for(let i=0;i<2;i++){
    assert.ok(Math.abs(open[i][axis]-almost[i][axis])<.05);
   }
  }
 }
});

test('La cámara proyecta el movimiento delante y detrás del sol al girar o inclinar',()=>{
 const project=(yaw,pitch)=>env.orbitProject(Math.PI/2,1,140,100,env.orbitDisk(800,600,yaw,pitch));
 const front=project(0,.8),back=project(Math.PI,.8);
 assert.ok(front.depth>0&&back.depth<0&&front.gain>back.gain);
 assert.ok(project(0,-.8).depth<0);
 assert.ok(project(-Math.PI/2,0).x>130);
});
test('El giro plano conserva las portadas enfrentadas y no cambia su tamaño',()=>{
 const camera=env.flatOrbitMatrix(800,600,1.1);
 const point=angle=>env.orbitProject(angle,1,140,100,camera);
 const a=point(.65),b=point(.65+Math.PI);
 assert.ok(Math.hypot(a.x+b.x,a.y+b.y)<1e-9);
 assert.ok(point(0).y>0);
 assert.equal(a.gain,1);
 assert.equal(a.depth,0);
});
test('Mi Órbita tiene su propio botón a la izquierda del grupo de 3D y deja Guardados en Más',()=>{
 const html=read('index.html');
 assert.match(html,/<title>SONEXO — /);
 assert.equal(html.match(/id="saved"/g).length,1);
 assert.match(html,/id="saved"[^>]*aria-label="Mi Órbita"[^>]*aria-controls="orbit"/);
 assert.doesNotMatch(read('features/account/orbit.js'),/orbitSaved/);
 assert.doesNotMatch(html,/id="orbitHome"/);
 assert.match(html,/<div class="barEnd">\s*<button class="icon" id="saved"[^>]*data-ic="myOrbit"><\/button>\s*<div class="side-tools">/);
 assert.match(html,/<div class="side-tools">\s*<button\s+[^>]*id="explore3d"[^>]*><i data-ic="cube">/);
 assert.match(read('shared/icons.js'),/myOrbit:\s*'<circle[^']*<path[^']*<circle/);
});

test('Affinity Loop prioriza lazos y lunas, regresa por el planeta sin repetirlo y reserva el exterior',()=>{
 const [a,b,c,moon,far,missing,other]=songs;
 const groups=[a,b,c].map(v=>({v}));
 const bonds=[{i:0,j:1,score:14}];
 const systems=new Map([[0,{
  near:[{v:missing,score:23},{v:moon,score:18}],
  outer:[{v:far,score:21}]
 }]]);
 const route=env.orbitLoopRoute(groups,bonds,systems);
 assert.equal(route.start(other),a);
 assert.equal(route.start(moon),moon);
 assert.equal(route.start(b),b);
 const seen=new Set(),failed=new Set([keyOf(missing)]);
 let current=a;
 for(const target of [moon,b,c,far,undefined]){
  seen.add(keyOf(current));
  current=route.next(current,seen,failed);
  assert.equal(current,target);
 }
 assert.equal(env.orbitLoopRoute([],[],new Map()).start(a),undefined);
});

test('Affinity Loop recorre solo canciones de la órbita y de los sistemas dibujados',()=>{
 const groups=songs.slice(0,5).map(v=>({v,key:keyOf(v),liked:true,plays:0}));
 const bonds=env.orbitBonds(groups),systems=env.orbitSongSystems(groups);
 const route=env.orbitLoopRoute(groups,bonds,systems);
 const pending=new Set(groups.map(g=>g.key)),seen=new Set();
 for(const {near,outer} of systems.values()){
  for(const row of near.concat(outer))pending.add(row.key);
 }
 assert.ok(pending.size>groups.length);
 let current=route.start();
 while(current){
  const key=keyOf(current);
  assert.ok(pending.delete(key),'pista nueva del mapa');
  seen.add(key);
  current=route.next(current,seen,new Set());
 }
 assert.equal(pending.size,0);
});

test('Discover conserva cada elipse y anida sistemas afines solo en los Me gusta de una colección mixta',()=>{
 const groups=songs.slice(0,10).map((v,i)=>({v,key:keyOf(v),name:v.title,liked:i===3||i===8,plays:23}));
 const original=env.orbitSongSystems(groups);
 const systems=env.orbitSongSystems(groups,undefined,{discover:true});
 const arms=env.orbitArms(systems,groups.length);
 const seen=new Set(groups.map(g=>env.affinityKey(g.v)));
 let count=0,depth=0;
 for(const [i,{near,outer}] of systems){
  assert.deepEqual(near,original.get(i).near);
  assert.equal(!!outer.length,groups[i].liked);
  assert.equal(near[0].best,true);
  for(const row of near.concat(outer)){
   const title=env.affinityKey(row.v);
   assert.ok(!seen.has(title));
   seen.add(title);
   assert.equal(row.parent,i);
   assert.equal(row.score,env.linkedScore(row.from.v,row.v));
   assert.ok(row.score>=3.2);
  }
  for(const spot of arms.get(i)){
   if(spot.local)continue;
   count++;
   depth=Math.max(depth,spot.layer);
   if(!spot.row.satellite)assert.ok(spot.moons>=1);
   if(spot.via){
    assert.equal(spot.row.from,spot.via.row);
    assert.equal(spot.via.layer,spot.layer-(spot.row.satellite?0:1));
    assert.ok(!spot.via.local&&!spot.via.row.satellite);
   }else{
    assert.equal(spot.layer,1);
    assert.equal(spot.row.from,groups[i]);
   }
  }
 }
 assert.ok(count>0&&count<=120);
 assert.ok(depth>=3&&depth<=5);
 const updated=env.orbitSongSystems(groups,undefined,{discover:true,previous:systems});
 for(const [i,{near}] of systems)near.forEach((row,j)=>assert.equal(updated.get(i).near[j],row));
 const route=env.orbitLoopRoute(groups,env.orbitBonds(groups),systems);
 const played=new Set();
 for(let current=route.start();current;current=route.next(current,played,new Set())){
  assert.ok(!played.has(keyOf(current)));
  played.add(keyOf(current));
 }
 assert.equal(played.size,seen.size);
});

test('La profundidad de campo cubre ambos extremos y recupera las miniaturas al acercar la cámara',()=>{
 const center=depth=>({point:{depth},row:{},layer:1,width:22});
 assert.equal(env.orbitDefocus(center(0),.36),0);
 for(const z of [-.8,.8])assert.equal(env.orbitDefocus(center(z),.36),1);
 const moon={row:{satellite:true},layer:1,via:center(0),point:{z:0},width:6};
 assert.equal(env.orbitDefocus(moon,.36),1);
 assert.equal(env.orbitDefocus(moon,.78),0);
 assert.equal(env.orbitDefocus({...moon,width:15},.36),0);
 assert.ok(env.orbitDefocus({...center(0),layer:5},.36)>.6);
});

test('Saved includes likes and bookmarks once, excluding play-only tracks',()=>{
 const album={id:'album'};
 const entries=[event(0),event(1),{...event(2,'play',false),plays:40}];
 const rows=env.savedLibraryRows(entries,[album,songs[1],songs[3]]);
 assert.deepEqual(rows.map(r=>r.v.id),[album,songs[1],songs[3],songs[0]].map(v=>v.id));
 assert.ok(rows[1].liked&&rows[1].bookmark);
 assert.equal(rows[3].bookmark,undefined);
 assert.equal(env.savedLibraryRows(entries,[]).length,2);
 assert.equal(env.savedLibraryRows([],[]).length,0);
});
