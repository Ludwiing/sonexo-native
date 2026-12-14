import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const source=readFileSync(new URL('../src/features/motion/idle-orbit.js',import.meta.url),'utf8');

function setup(space=false){
 const events={},timers=new Map(),frames=new Map(),camera={ms:0,pitch:0,shear:0};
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
  explorer3d:{enabled:space,drift:(a,b,c,paint)=>{
   angle+=a;camera.pitch+=b;camera.shear+=c;assert.equal(paint,false);
  }},quickMap:false,orbitZoom:ms=>camera.ms+=ms,
  stage:{classList:{contains:()=>false}},results:{hidden:true},overlay:{hidden:true},
  plane:{classList:{contains:k=>classes.has(k),add:k=>classes.add(k),remove:k=>classes.delete(k)},
   style:{setProperty:(k,value)=>{
    camera[k]=value.slice(7,-1).split(',').map(Number);
    if(k==='--orbit-matrix')angle=camera[k][1];
   },removeProperty:k=>{delete camera[k];angle=0}}}
 };
 const orbit=Function(...Object.keys(env),source+
  '\nreturn {...idleOrbit,play:(provider,running)=>{streaming=provider;streamPlaying=running;idleOrbit.sync()}}')(...Object.values(env));
 function step(ms){
  now+=ms;
  for(const [id,t] of [...timers])if(now>=t.due){timers.delete(id);t.fn()}
  for(const [id,fn] of [...frames]){frames.delete(id);fn(now)}
  return angle;
 }
 return {env,events,orbit,step,camera};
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

test('Los cambios de inclinación y velocidad tienen ciclos distintos y no acumulan deriva en 3D',()=>{
 const {orbit,step,camera}=setup(true);
 orbit.sync();step(10000);
 for(let n=0;n<1200;n++)step(100);
 assert(Math.abs(camera.pitch+.16)<.001);
 assert(Math.abs(camera.shear-.12)<.001);
 assert(Math.abs(step(0))<.01);
 for(let n=0;n<3607;n++)step(100);
 for(const value of [step(0),camera.pitch,camera.shear])assert(Math.abs(value)<1e-8);
 assert.equal(Math.round(camera.ms),480000);
});

test('El vaivén 2D mueve las ramas a distintas velocidades y compensa la perspectiva de portadas y letras',()=>{
 const {orbit,step,camera,events}=setup();
 orbit.sync();step(10000);
 for(let n=0;n<200;n++)step(100);
 const [a,b,c,d]=camera['--orbit-matrix'],[x,y,z,w]=camera['--orbit-inverse'];
 assert(Math.abs(b)>Math.abs(c)*1.5);
 assert(d<a-.03);
 for(const err of [a*x+c*y-1,b*x+d*y,a*z+c*w,b*z+d*w-1])assert(Math.abs(err)<1e-6);
 const t=camera.ms;
 events.pointerdown({pointerId:1});step(30000);
 assert.equal(camera.ms,t);
 orbit.reset();
 assert.equal(camera['--orbit-matrix'],undefined);
 assert.equal(camera['--orbit-inverse'],undefined);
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
