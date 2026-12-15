import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../src/features/map/lyric-affinity.js',import.meta.url),'utf8');
function fixture(lyrics=20){
 const timers=new Set(),calls=[],draws=[];
 const rows=Array.from({length:8},(_,i)=>({v:{id:i,t:'Song '+i}}));
 let revision=0;
 const env={
  document:{hidden:false},navigator:{},nodes:{contains:()=>false},overlay:{hidden:true},results:{hidden:true},
  cur:{id:9,t:'Root'},active:rows,graph:{},mode:'style',weights:{lyrics},affinityLanguage:'any',
  setTimeout:f=>{timers.add(f);return f},clearTimeout:f=>timers.delete(f),renderId:0,
  quickMap:false,mapFrame:0,floatingVideo:{interacting:false},stage:{classList:{contains:()=>false}},$:()=>({hidden:true}),duringMix:()=>false,
  visibleDepth:3,mapSelection:()=>null,trail:[],at:0,keepOrigin:(_,x)=>x,related:()=>[...rows].reverse(),
  lyricRevision:()=>revision,allowsSong:()=>true,
  getLyrics:async(v,dead)=>{assert(!dead());calls.push(v.id);revision++;return {instrumental:false}},
  draw:(...args)=>{draws.push(args);schedule()}
 };
 const schedule=Function('env','with(env){'+code+';return scheduleLyricAffinity}')(env);
 const tick=async()=>{const [f]=timers;assert(f);timers.delete(f);await f()};
 return {schedule,tick,calls,draws,env,timers};
}
test('Una sola tanda por selección, tres vecinos habituales u ocho si se prioriza la letra',async()=>{
 for(const weight of [20,100]){
  const {schedule,tick,calls,draws,env,timers}=fixture(weight);
  schedule();schedule();await tick();
  assert.deepEqual(calls,weight===20?[9,0,1,2]:[9,0,1,2,3,4,5,6,7]);
  env.quickMap=true;await tick();assert.equal(draws.length,0);
  env.quickMap=false;await tick();assert.deepEqual(draws,[[false,3]]);
  assert.equal(env.active[0].v.id,7);assert.equal(timers.size,0);
 }
});
test('Cambiar de canción, ahorro de datos o desactivar letra evitan trabajo de red',async()=>{
 const f=fixture();f.schedule();f.env.renderId++;await f.tick();assert.deepEqual(f.calls,[]);
 const g=fixture();g.env.navigator.connection={saveData:true};g.schedule();assert(!g.timers.size);
 const h=fixture(0);h.schedule();assert(!h.timers.size);
});
test('La letra recibida durante un arrastre actualiza el mapa una sola vez al soltar la ventana',async()=>{
 const {schedule,env,tick,draws,timers}=fixture();
 env.floatingVideo.interacting=true;
 schedule.changed(env.cur);
 await tick();await tick();
 assert.equal(draws.length,0);
 env.floatingVideo.interacting=false;
 await tick();
 assert.deepEqual(draws,[[false,3]]);
 assert.equal(timers.size,0);
});
test('La afinidad no sondea la vista oculta y al volver solo actualiza la selección vigente',async()=>{
 const f=fixture();
 f.schedule();
 f.env.document.hidden=true;f.schedule.visibility(true);
 assert.equal(f.timers.size,0);
 f.env.document.hidden=false;f.schedule.visibility(false);
 await f.tick();
 assert.equal(f.calls.length,4);
 f.env.quickMap=true;await f.tick();
 f.env.document.hidden=true;f.schedule.visibility(true);
 f.schedule.changed(f.env.cur);
 assert.equal(f.timers.size,0);
 f.env.document.hidden=false;f.env.quickMap=false;f.schedule.visibility(false);
 assert.equal(f.timers.size,1);
 await f.tick();
 assert.deepEqual(f.draws,[[false,3]]);
 assert.equal(f.timers.size,0);
});
test('Los resultados manuales solo actualizan la selección vigente, una vez cerrado el lector',async()=>{
 const f=fixture();f.schedule.changed({id:-1});assert(!f.timers.size);
 f.env.overlay.hidden=false;f.schedule.changed(f.env.cur);await f.tick();assert(!f.draws.length);
 f.env.overlay.hidden=true;await f.tick();assert.deepEqual(f.draws,[[false,3]]);
 assert.equal(f.timers.size,0);
});
