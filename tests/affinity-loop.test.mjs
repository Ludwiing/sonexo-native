import {spanishModule} from './localized-module.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {engineFiles} from '../build.mjs';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const source=[...engineFiles,'features/player/next-in-loop.js','features/player/affinity-loop.js'].map(read).join('\n');

// Un reproductor de prueba distingue entre solicitar una pista y confirmar
// el audio. Así podemos simular errores sin esperar a un servicio musical.
function session(){
 const catalog=JSON.parse(read('data/catalog.json'));
 return spanishModule('SEED','matchMedia','localStorage',source+`
  let cur=item(SEED[0],SEED[0].tracks[0]),graph,currentSample=null,queue=[],queueId='',position=-1;
  const alerts=[];
  function notify(text){alerts.push(text)}
  function syncPlayer(){}
  function credit(){}
  function isRunning(){return true}
  function show(rows){
   graph={records:rows.map(m=>({...m,depth:0,parent:-1}))};
  }
  function go(v){cur=v;show(related(v))}
  function playAt(i){position=i;currentSample=queue[i]}
  function stopSample(){resetLoop();queue=[];position=-1;currentSample=null}
  function confirm(){
   confirmLoopPlayback(currentSample);
   if(cur!==currentSample)go(currentSample);
  }
  function missing(){
   consecutiveMisses++;loopUnavailable.add(keyOf(currentSample));
   queue.splice(position,1);position--;
   advanceAudio();
  }
  go(cur);
  return {
   seed:cur, related, keyOf, confirm, missing, alerts, show, advanceAudio, loopCandidate,
   start:()=>toggleLoop(cur), previous:()=>playAt(position-1),
   now:()=>currentSample, queueSize:()=>queue.length
  };
 `)(catalog,()=>({matches:true}),{getItem:()=>null});
}

test('Una sesión real supera las 80 entradas de navegación sin repetir títulos y se detiene',()=>{
 const loop=session(),heard=new Set();
 loop.start();
 while(loop.now()){
  loop.confirm();
  const key=loop.keyOf(loop.now());
  assert(!heard.has(key),key);
  heard.add(key);
  const announced=loop.loopCandidate();
  assert.equal(loop.loopCandidate(),announced);
  if(heard.size>80)assert.equal(loop.queueSize(),80);
  loop.advanceAudio();
  assert.equal(loop.now(),announced??null);
 }
 assert(heard.size>80);
 assert.match(loop.alerts.at(-1),/No quedan canciones nuevas/);
 assert.equal(loop.loopCandidate(),undefined);
 loop.start();loop.confirm();
 assert(loop.loopCandidate(),'Activar una sesión nueva vuelve a habilitar las recomendaciones');
});

test('El origen y sus versiones quedan fuera incluso al ampliar, y cambiar el mapa actualiza el destino',()=>{
 const loop=session();
 const [first,second,third]=loop.related(loop.seed,32).sort((a,b)=>b.score-a.score);
 const live={...first.v,id:'otro-id',title:first.v.title+' (Live)',t:first.v.t+' (Live)',key:undefined};
 assert.equal(loop.keyOf(first.v),loop.keyOf(live));
 loop.show([{...first,origin:true},{...first,v:live}]);
 loop.start();loop.confirm();
 assert.equal(loop.loopCandidate(),second.v);
 loop.show([{...first,v:live},third]);
 assert.equal(loop.loopCandidate(),third.v);
 loop.advanceAudio();
 assert.equal(loop.now(),third.v);
});

test('Un fallo durante la carga conserva la última semilla y excluye el fragmento fallido',()=>{
 const loop=session();
 const [one,two,three]=loop.related(loop.seed).sort((a,b)=>b.score-a.score);
 loop.show([one,two,three]);
 loop.start();loop.confirm();
 loop.advanceAudio();
 assert.equal(loop.now(),one.v);
 loop.missing();
 assert.equal(loop.now(),two.v);
 loop.missing();
 assert.equal(loop.now(),three.v);
 loop.confirm();
 loop.previous();loop.confirm();
 assert.equal(loop.now(),loop.seed);
 assert.equal(loop.loopCandidate(),three.v);
 loop.advanceAudio();loop.confirm();
 assert.equal(loop.now(),three.v);
 assert.equal(loop.queueSize(),2);
});

test('La primera pista puede fallar antes de que haya ninguna confirmada',()=>{
 const loop=session();
 loop.start();
 const announced=loop.loopCandidate();
 loop.missing();
 assert.equal(loop.now(),announced);
 assert.equal(loop.queueSize(),1);
 loop.confirm();
 assert.notEqual(loop.loopCandidate(),loop.seed);
});
