import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const source=readFileSync(new URL('../src/features/motion/idle-orbit.js',import.meta.url),'utf8');

function setup(space=false){
 const events={},timers=new Map(),frames=new Map();
 let now=0,next=0,angle=0;
 const listen={addEventListener:(name,callback)=>events[name]=callback};
 const classes=new Set();
 const env={
  $:()=>({hidden:true}),window:listen,document:{...listen,hidden:false},app:listen,
  performance:{now:()=>now},MutationObserver:class{observe(){}},
  setTimeout:(fn,delay)=>{timers.set(++next,{fn,due:now+delay});return next},
  clearTimeout:id=>timers.delete(id),
  requestAnimationFrame:fn=>{frames.set(++next,fn);return next},
  cancelAnimationFrame:id=>frames.delete(id),
  graph:{root:{id:'song'},records:[{}],mounted:new Set(),w:1000,h:700},
  currentSample:{id:'song',t:'A'},streaming:{},streamPlaying:true,motion:{enabled:true},
  explorer3d:{enabled:space,drift:a=>angle+=a},quickMap:false,
  stage:{classList:{contains:()=>false}},results:{hidden:true},overlay:{hidden:true},
  plane:{classList:{contains:k=>classes.has(k),add:k=>classes.add(k),remove:k=>classes.delete(k)},
   style:{setProperty:(k,value)=>angle=parseFloat(value),removeProperty:()=>angle=0}}
 };
 const orbit=Function(...Object.keys(env),source+
  '\nreturn {...idleOrbit,play:(provider,running)=>{streaming=provider;streamPlaying=running;idleOrbit.sync()}}')(...Object.values(env));
 function step(ms){
  now+=ms;
  for(const [id,t] of [...timers])if(now>=t.due){timers.delete(id);t.fn()}
  for(const [id,fn] of [...frames]){frames.delete(id);fn(now)}
  return angle;
 }
 return {env,events,orbit,step};
}

for(const space of [false,true])test('La órbita '+(space?'3D':'2D')+' espera diez segundos libres y se detiene durante un gesto',()=>{
 const {orbit,step,events}=setup(space);
 orbit.sync();
 assert.equal(step(9900),0);
 events.pointermove();
 assert.equal(step(9900),0);
 assert.equal(step(100),0);
 const a=step(60);
 assert(a>0&&a<.001);
 events.pointerdown({pointerId:1});
 assert.equal(step(15000),a);
 events.pointerup({pointerId:1});
 assert.equal(step(9980),a);
 step(20);
 assert(step(60)>a);
});

test('Los fragmentos, la pausa, una canción distinta, el lector y el movimiento reducido detienen el vaivén',()=>{
 const {orbit,step,env}=setup();
 const still=()=>{orbit.sync();step(10100);assert.equal(step(100),0)};
 orbit.play(null,true);still();
 orbit.play({},false);still();
 env.currentSample.id='other';orbit.play({},true);still();
 env.currentSample.id='song';env.overlay.hidden=false;still();
 env.overlay.hidden=true;env.motion.enabled=false;still();
 env.motion.enabled=true;orbit.sync();step(10000);assert(step(100)>0);
});
