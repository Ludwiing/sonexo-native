import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const script=[...engineFiles,'features/map/origin.js','features/map/history.js','features/map/navigation.js']
 .map(read).join('\n');
function session(){
 const followed=[],responses=[];
 const env={SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:false}),
  app:{clientWidth:390,clientHeight:510},innerHeight:844,limit:(n,l,h)=>Math.max(l,Math.min(h,n)),
  motion:{enabled:false},$:()=>({blur(){}}),dismiss(){},cancelClick(){},closeSearch(){},notify(){},
  followServiceSelection:v=>followed.push(v.id),neighbors:async()=>responses.shift()};
 const api=spanishModule(...Object.keys(env),script+`
  let graph,cur=item(SEED[0]),active=[],mode='style',trail=[],views=[],savedGraphs=new Set(),at=-1;
  let tx=0,ty=0,level=0,visibleDepth=0,opening=null,renderId=0;
  function draw(_,depth,stored){
   const w=app.clientWidth,h=app.clientHeight;
   graph=stored||chartRoot(geometry(w,h,active.length),cur,active,w,h);
   initLayers(graph);
   graph.lyricsRevision=lyricRevision();
   visibleDepth=depth<0?0:depth;
  }
  function song(t){return item(albums.find(a=>a.tracks.includes(t)),t)}
  function focus(){
   const rows=active.slice(0,3),origin=rows[1].v;
   pushMapStep(cur,false,origin);
   active=keepOrigin(cur,rows,origin);
   trail[at].selection={mode,weights,active};
   draw();
  }
  return {go,match,song,focus,weights,listen,navigate,registerLyrics,
   camera(){tx=26;ty=-31;level=1.6;visibleDepth=2},
   state:()=>({graph,active,cur,mode,tx,ty,level,visibleDepth,step:trail[at]})};
 `)(...Object.values(env));
 return {...api,followed,responses};
}
const words='Amor corazón playa costa palabras sonidos recuerdos estrellas horizonte';
const shared=(app,a,b)=>{app.registerLyrics(a,words);app.registerLyrics(b,words)};

test('Volver reevalúa las letras nuevas sin desplazar la cámara ni reiniciar el audio',()=>{
 const app=session(),a=app.song('Brooklyn Bridge to Chorus'),b=app.song('No. 1 Party Anthem');
 app.go(a);app.camera();
 const before=app.state(),score=app.match(a,b).score;
 app.go(b);
 shared(app,a,b);
 assert(app.match(a,b).score>score);
 app.navigate(-1);
 const after=app.state();
 assert.notEqual(after.graph,before.graph);
 assert.equal(after.graph.records.find(p=>p.v.id===b.id).score,app.match(a,b).score);
 for(const k of ['cur','level','tx','ty','visibleDepth'])assert.equal(after[k],before[k]);
 assert.deepEqual(app.followed,[a.id,b.id]);
});

test('Una mezcla conserva la selección y el origen aunque la letra llegue justo antes de salir',()=>{
 const app=session(),seed=app.song('Brooklyn Bridge to Chorus');
 app.go(seed);app.focus();
 const before=app.state(),candidate=before.active[0].v;
 shared(app,seed,candidate);
 app.go(candidate);
 app.navigate(-1);
 const after=app.state();
 const ids=rows=>rows.map(m=>m.v.id).sort();
 assert.deepEqual(ids(after.active),ids(before.active));
 assert.equal(after.active,after.step.selection.active);
 assert.equal(after.active.find(m=>m.origin).v.id,before.step.origin.id);
 assert.equal(after.active.find(m=>m.v.id===candidate.id).score,app.match(seed,candidate).score);
});

test('Si las letras no intervienen, volver reutiliza la red y sus conexiones',()=>{
 const app=session(),a=app.song('Yellow'),b=app.song('In My Place');
 app.weights.lyrics=0;
 app.go(a);const {graph}=app.state();
 app.go(b);shared(app,a,b);
 app.navigate(-1);
 assert.equal(app.state().graph,graph);
});

test('ListenBrainz sin datos comparables respeta la afinidad local salvo al pedirlo manualmente',async()=>{
 const app=session();
 app.go(app.song('Yellow'));
 const before=app.state();
 const v={id:'lb:x',artist:'Artista',title:'X',t:'X',profile:[],a:{id:'lb',tags:[],tracks:['X']}};
 const remote=[{v,score:9000,reasons:['ListenBrainz']}];
 app.responses.push(remote,remote);
 await app.listen(undefined,false);
 assert.equal(app.state().graph,before.graph);
 await app.listen();
 assert.equal(app.state().mode,'community');
 assert.equal(app.state().active[0].v,v);
 app.go(app.song('In My Place'));
 shared(app,before.cur,v);
 app.navigate(-1);
 assert.equal(app.state().mode,'community');
 assert.equal(app.state().active[0].v,v);
});

test('ListenBrainz automático conserva los resultados medibles de la canción actual',async()=>{
 const app=session();
 app.go(app.song('Yellow'));
 const {active}=app.state();
 app.responses.push([{v:active[0].v,score:3000,reasons:['ListenBrainz']}]);
 await app.listen(undefined,false);
 assert.equal(app.state().mode,'community');
 assert.equal(app.state().graph.records[0].score,active[0].score);
});
