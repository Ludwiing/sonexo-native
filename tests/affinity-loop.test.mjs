import {spanishModule} from './localized-module.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {engineFiles} from '../build.mjs';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const source=[...engineFiles,'features/player/next-in-loop.js','features/player/affinity-loop.js'].map(read).join('\n');

// Un reproductor de prueba distingue entre solicitar una pista y confirmar
// el audio. Así podemos simular errores sin esperar a un servicio musical.
function session(storage=new Map()){
 const catalog=JSON.parse(read('data/catalog.json'));
 return spanishModule('SEED','matchMedia','localStorage',source+`
  let cur=item(SEED[0],SEED[0].tracks[0]),graph,currentSample=null,queue=[],queueId='',position=-1;
  const alerts=[],previewPlan=null,preparedVideo='',streaming=null,$=()=>({});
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
   rememberRecording(currentSample);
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
   seed:cur, related, keyOf, rememberRecording, recentRecordings, confirm, missing, alerts, show, advanceAudio, loopCandidate,
   start:()=>toggleLoop(cur), previous:()=>playAt(position-1), toggleQueuedNext, canQueueNext,
   visited:v=>loopVisited.has(keyOf(v)), seedNow:()=>loopSeed,
   now:()=>currentSample, queueSize:()=>queue.length
  };
 `)(catalog,()=>({matches:true}),{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)});
}

test('La elección manual sobrevive al redibujo y cambia el origen solo al confirmar la escucha',()=>{
 const loop=session(),[first,second,third]=loop.related(loop.seed);
 assert(!loop.canQueueNext(second.v));
 loop.start();loop.confirm();
 assert(!loop.canQueueNext(loop.seed));
 assert(!loop.canQueueNext({id:'album',t:''}));
 loop.toggleQueuedNext(second.v);
 loop.toggleQueuedNext(third.v);
 loop.show([first]);
 assert.equal(loop.loopCandidate(),third.v);
 assert.equal(loop.now(),loop.seed);assert.equal(loop.queueSize(),1);
 assert(!loop.visited(second.v)&&!loop.visited(third.v));
 loop.advanceAudio();
 assert.equal(loop.now(),third.v);assert.equal(loop.queueSize(),2);
 assert.equal(loop.seedNow(),loop.seed);
 loop.confirm();
 assert.equal(loop.seedNow(),third.v);
 assert(loop.visited(third.v)&&!loop.visited(second.v));
 const next=loop.loopCandidate();
 assert(next&&next!==third.v&&next!==loop.seed);
 loop.advanceAudio();assert.equal(loop.now(),next);
});

test('Quitar la selección o apagar el loop descarta la reserva sin marcar la pista',()=>{
 const loop=session();
 loop.start();loop.confirm();
 const initial=loop.loopCandidate(),other=loop.related(loop.seed).find(m=>m.v.id!==initial.id).v;
 loop.toggleQueuedNext(other);loop.toggleQueuedNext(other);
 assert.equal(loop.loopCandidate(),initial);
 assert(!loop.visited(other));
 loop.toggleQueuedNext(other);loop.start();
 assert.equal(loop.loopCandidate(),undefined);
 loop.start();
 assert.equal(loop.loopCandidate(),initial);
});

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
 if(loop.loopCandidate())assert(!heard.has(loop.keyOf(loop.loopCandidate())));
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
 assert.notEqual(loop.loopCandidate(),three.v);
 loop.advanceAudio(true);loop.confirm();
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

test('Un recorrido nuevo excluye las escuchas previas aunque cambie la edición',()=>{
 const storage=new Map(),first=session(storage);
 first.start();first.confirm();first.advanceAudio();first.confirm();
 const heard=first.now(),next=session(storage);
 const rows=next.related(next.seed);
 const live={...heard,id:'live',t:heard.t+' (Live)',key:undefined};
 next.show([{v:live,score:100,criteria:['style','tempo']},...rows]);
 next.start();next.confirm();
 assert(next.loopCandidate());
 assert.notEqual(next.keyOf(next.loopCandidate()),first.keyOf(heard));
});

test('Al terminar después de Anterior se elige una pista nueva automáticamente',()=>{
 const loop=session();
 loop.start();loop.confirm();loop.advanceAudio();loop.confirm();
 const heard=loop.now();
 loop.previous();loop.confirm();loop.advanceAudio();
 assert(loop.now());
 assert.notEqual(loop.keyOf(loop.now()),loop.keyOf(heard));
});

test('Se importan las escuchas anteriores y se conservan 500 claves distintas por orden de uso',()=>{
 const storage=new Map([['sonexo.v1.heard',JSON.stringify([{key:'grupo|inicio'}])]]);
 const loop=session(storage);
 assert(loop.recentRecordings().has('grupo|inicio'));
 loop.rememberRecording({artist:'Grupo',t:'Uno'});
 storage.delete('sonexo.v1.heard');
 assert(loop.recentRecordings().has('grupo|inicio'));
 for(let i=0;i<499;i++)loop.rememberRecording({artist:'Grupo',t:'Tema '+i});
 loop.rememberRecording({artist:'Grupo',t:'Uno'});
 loop.rememberRecording({artist:'Grupo',t:'Final'});
 const keys=session(storage).recentRecordings();
 assert.equal(keys.size,500);
 assert(keys.has('grupo|uno'));
 assert(!keys.has('grupo|tema 0'));
 assert.equal([...keys].at(-1),'grupo|final');
});
