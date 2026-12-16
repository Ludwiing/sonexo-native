import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const source=readFileSync(new URL('../src/features/motion/motion.js',import.meta.url),'utf8');
function fixture({mobile=false,depth=0,saveData=false,memory=8,clock={}}={}){
 const element=()=>{
  const classes=new Set(),handlers={};
  return {
   style:{setProperty(k,v){this[k]=v}},dataset:{},
   classList:{toggle(k,on){if(on)classes.add(k);else classes.delete(k)},contains:k=>classes.has(k)},
   addEventListener(k,fn){handlers[k]=fn},emit(k='change'){handlers[k]()},
   setAttribute(){},prepend(child){this.first=child},append(){},firstElementChild:{style:{}}
  };
 };
 const app=element(),stage=element(),plane=element(),audio=element(),lights=new Set();
 const reduced=element(),coarse=element(),data=element(),connection=element();
 coarse.matches=mobile;connection.saveData=saveData;
 const window={...element(),navigator:{connection,deviceMemory:memory},CSS:{supports:()=>true},
  matchMedia:q=>q.includes('prefers-reduced-data')?data:coarse};
 const document=element();
 let created=0,canvases=0;
 document.createElement=tag=>{
  if(tag==='span')created++;
  if(tag==='canvas')canvases++;
  return element();
 };
 const group=element();
 group.prepend=child=>{child.parentNode=group;child.remove=()=>lights.delete(child);lights.add(child)};
 const lines={querySelector:selector=>({getAttribute:()=>'M0 0L1 '+selector.match(/\d+/)[0]})};
 const records=Array.from({length:8},()=>({depth,parent:-1}));
 const graph={w:mobile?390:1366,leader:4,records,bands:{[depth]:records.map((_,i)=>i)},
  mounted:new Map([[depth,{group,lines}]])};
 const changes=[],record=name=>hidden=>changes.push([name,hidden]);
 const env={app,stage,plane,audio,graph,reduced,document,window,visibleDepth:depth,...clock,
  idleOrbit:{visibility:record('orbit')},scheduleLyricAffinity:{visibility:record('lyrics')},mapVisibility:record('map'),
  palettes:[],loopMotion:{visibility:record('loop'),project(){},release(){}},read:()=>false,limit:(v,a,b)=>Math.max(a,Math.min(v,b))};
 const motion=Function(...Object.keys(env),source+';return motion')(...Object.values(env));
 motion.refresh();
 return {motion,app,lights,document,window,changes,reduced,connection,data,background:app.first,plane,stage,graph,
  created:()=>created,canvases:()=>canvases,element};
}

test('Ocultar, congelar y restaurar la página suspenden el mapa una sola vez hasta estar visible',()=>{
 const {window,document,motion,app,changes}=fixture();
 window.emit('pagehide');
 assert(motion.backgrounded&&app.classList.contains('backgrounded'));
 document.hidden=true;document.emit('visibilitychange');
 document.emit('freeze');
 window.emit('pageshow');
 document.hidden=false;document.emit('visibilitychange');
 assert(motion.suspended);
 assert.equal(changes.length,4);
 document.emit('resume');
 window.emit('pageshow');
 assert(!motion.suspended&&!app.classList.contains('backgrounded'));
 assert.deepEqual(changes,[true,false].flatMap(value=>['map','orbit','loop','lyrics'].map(k=>[k,value])));
 motion.cover(true);
 document.emit('freeze');document.emit('resume');
 assert(motion.suspended&&!motion.backgrounded);
});

test('El mapa conserva el pulso dorado con menos capas, luces y polvo en móvil',()=>{
 const full=fixture(),small=fixture({mobile:true});
 assert.equal(full.lights.size,6);
 assert(full.app.classList.contains('drifting'));
 for(const f of [small,fixture({memory:2}),fixture({depth:3})]){
  assert.equal(f.lights.size,f===small?4:3);
  assert.match([...f.lights][0].className,/goldenLight/);
  assert(f.app.classList.contains('meteorEnabled'));
 }
 assert(!small.app.classList.contains('drifting'));
 assert(small.background.innerHTML.length<full.background.innerHTML.length*.6);
});

test('El pulso de la canción en móvil respeta el movimiento reducido, el ahorro y los equipos limitados',()=>{
 const f=fixture({mobile:true});
 assert(f.app.classList.contains('songPulse'));
 assert(!f.app.classList.contains('drifting'));
 assert.equal(f.canvases(),0);
 f.reduced.matches=true;f.reduced.emit();
 assert(!f.app.classList.contains('flowing'));
 assert(!f.app.classList.contains('songPulse'));
 f.reduced.matches=false;f.reduced.emit();
 assert(f.app.classList.contains('songPulse'));
 f.connection.saveData=true;f.connection.emit();
 assert(!f.app.classList.contains('songPulse'));
 f.connection.saveData=false;f.connection.emit();
 assert(f.app.classList.contains('songPulse'));
 f.data.matches=true;f.data.emit();
 assert(!f.app.classList.contains('songPulse'));
 assert(!fixture({memory:2}).app.classList.contains('songPulse'));
});

test('Los haces se alternan sin recrearse ni reiniciar su reloj en cada actualización',()=>{
 const f=fixture({mobile:true});
 const [a,b]=f.lights;
 assert.notEqual(a.dataset.routeIndex,b.dataset.routeIndex);
 assert.notEqual(a.style.animationDuration,b.style.animationDuration);
 const phase=el=>-parseFloat(el.style.animationDelay)/parseFloat(el.style.animationDuration);
 assert(phase(a)<phase(b));
 const initial=[a.style.animationDelay,b.style.animationDelay];
 for(let i=0;i<40;i++){f.graph.leader=i%8;f.motion.refresh()}
 assert.equal(f.created(),4);
 assert.deepEqual([a,b].map(el=>el.style.animationDelay),initial);
 assert.equal(+a.dataset.routeIndex,7);
 const css=readFileSync(new URL('../src/features/motion/motion.css',import.meta.url),'utf8');
 const flow=css.slice(css.indexOf('@keyframes flowAlong'),css.indexOf('@media (max-width:680px)',css.indexOf('@keyframes flowAlong')));
 assert.match(flow,/offset-distance: 100%/);
 assert.doesNotMatch(flow,/opacity:\s*0;|step-end/);
});

test('La visibilidad aplaza el trabajo y las preferencias desactivan las animaciones decorativas',()=>{
 const f=fixture({saveData:true});
 assert.equal(f.created(),0);
 f.document.hidden=true;f.document.emit('visibilitychange');
 f.connection.saveData=false;f.connection.emit();
 for(let i=0;i<20;i++)f.motion.refresh();
 assert(f.app.classList.contains('sleeping'));
 assert.equal(f.created(),0);
 f.document.hidden=false;f.document.emit('visibilitychange');
 assert.equal(f.created(),6);
 f.connection.emit();
 assert.equal(f.created(),6);
 for(const setting of [f.reduced,f.data]){
  setting.matches=true;setting.emit();
  assert.equal(f.lights.size,0);
  assert(!f.app.classList.contains('drifting'));
  assert(!f.app.classList.contains('meteorEnabled'));
  setting.matches=false;setting.emit();
  assert.equal(f.lights.size,6);
 }
});

test('La luz dorada permanece en la mejor rama y cada haz libre elige otra ruta sin duplicados',()=>{
 for(const mobile of [false,true]){
  const f=fixture({mobile});
  const pool=[...f.lights];
  for(let n=0;n<10;n++)for(const light of pool){
   const previous=+light.dataset.routeIndex;
   light.emit('animationiteration');
   const next=+light.dataset.routeIndex;
   if(previous===f.graph.leader)assert.equal(previous,next);
   else assert.notEqual(previous,next);
   assert.equal(f.motion.lightFor(next),light);
   assert.equal(light.style.offsetPath,'path("M0 0L1 '+next+'")');
   assert.equal(new Set(pool.map(el=>+el.dataset.routeIndex)).size,pool.length);
  }
  const routes=pool.map(el=>el.dataset.routeIndex);
  f.document.hidden=true;
  for(const light of pool)light.emit('animationiteration');
  assert.deepEqual(pool.map(el=>el.dataset.routeIndex),routes);
  f.document.hidden=false;
  f.graph.tempo=120;
  f.motion.refresh();
  assert.deepEqual(pool.map(el=>el.dataset.routeIndex),routes);
  assert.equal(pool[0].style.animationDuration,'4000ms');
  assert.equal(f.created(),pool.length);
  f.reduced.matches=true;f.reduced.emit();
  assert.equal(f.motion.lightFor(f.graph.leader),undefined);
 }
});

test('El paralaje escribe solo al cambiar de píxel y en móvil los halos aprovechan la paleta',()=>{
 const f=fixture({mobile:true});
 let writes=0;
 Object.defineProperty(f.background.style,'transform',{set(){writes++}});
 for(let x=0;x<100;x++)f.motion.move(x,0);
 assert.equal(writes,4);
 f.plane.classList.toggle('wide',true);
 const cover=f.element(),art=f.element();
 cover.isConnected=true;
 cover.classList.add=()=>{};
 cover.querySelector=()=>art;
 art.style.getPropertyValue=k=>k==='--c1'?'#446688':'';
 art.querySelector=()=>({complete:true,naturalWidth:128});
 f.graph.centerEl=cover;f.graph.root={a:{}};
 f.motion.refresh();
 assert.equal(cover.style['--coverTint'],'#446688');
 assert.equal(f.canvases(),0);
});

test('Los haces móviles conservan fase y rutas distintas con un solo temporizador y se duermen al cubrir el mapa',()=>{
 let timer,frame,now=100;
 const clock={
  setTimeout(fn,ms){assert(!timer&&!frame);assert(ms>=50);timer=fn;return 1},
  clearTimeout(){timer=null},
  requestAnimationFrame(fn){assert(!frame);frame=fn;return 1},
  cancelAnimationFrame(){frame=null}
 };
 const f=fixture({mobile:true,clock}),lights=[...f.lights];
 const positions=()=>lights.map(light=>light.style.offsetDistance);
 function fire(){
  const cb=timer;timer=null;cb();
  const draw=frame;frame=null;draw(now+=67);
 }
 for(let n=0;n<10;n++)f.motion.refresh();
 fire();const initial=positions();fire();
 assert(positions().every((value,i)=>value!==initial[i]));
 f.motion.setOrbit(true);
 assert(!timer&&!frame);
 const free=lights[1],old=free.dataset.routeIndex;
 for(let n=0;n<30;n++)f.motion.advanceLights(now+=100);
 assert.notEqual(free.dataset.routeIndex,old);
 assert.equal(+lights[0].dataset.routeIndex,f.graph.leader);
 assert.equal(new Set(lights.map(el=>el.dataset.routeIndex)).size,lights.length);
 assert(!timer&&!frame);
 f.motion.setOrbit(false);
 // Mi Órbita también puede abrirse y cerrarse antes del giro automático.
 f.stage.inert=true;
 f.motion.setOrbit(false);
 assert(!timer&&!frame);
 f.stage.inert=false;
 f.motion.setOrbit(false);
 const frozen=positions(),cb=timer;timer=null;cb();
 assert(frame);
 f.motion.cover(true);assert(!timer&&!frame);
 f.motion.advanceLights(now+=12000);assert.deepEqual(positions(),frozen);
 f.motion.cover(false);fire();assert.deepEqual(positions(),frozen);
 f.document.hidden=true;f.document.emit('visibilitychange');assert(!timer&&!frame);
 f.document.hidden=false;f.document.emit('visibilitychange');fire();
 f.reduced.matches=true;f.reduced.emit();
 assert(!timer&&!frame);assert.equal(f.lights.size,0);
});
