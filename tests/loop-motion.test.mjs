import {spanishModule} from './localized-module.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const read=name=>readFileSync(new URL('../src/features/'+name+'.js',import.meta.url),'utf8');
const source=read('player/loop-motion');
const {loopPose,loopEdge,loopEnvelope,loopMorph}=Function(source+';return {loopPose,loopEdge,loopEnvelope,loopMorph}')();
const from={x:600,y:350,s:90},to={x:300,y:250,s:170};
const end=d=>d.match(/[-\d.]+/g).map(Number).slice(-2);
const start=d=>d.match(/[-\d.]+/g).map(Number).slice(0,2);

test('El volumen y la portada comparten un fundido de tres segundos al terminar la canción',()=>{
 for(const duration of [15,30,90,240,600]){
  const at=remaining=>1-remaining/duration;
  let last=1;
  for(let k=180;k>=0;k--){
   const f=at(k/60),audio=loopEnvelope(f,duration),visual=loopPose(f,from,to,duration);
   assert.equal(visual.outgoing,audio.gain);
   assert(audio.gain>=0&&audio.gain<=last);
   last=audio.gain;
  }
  assert.equal(loopEnvelope(at(4),duration).gain,1);
  assert(Math.abs(loopEnvelope(at(1.5),duration).gain-.5)<1e-9);
  assert.equal(loopEnvelope(1,duration).gain,0);
  assert.equal(loopEnvelope(0,duration,true).gain,0);
  assert.equal(loopEnvelope(1/duration,duration,true).gain,1);
 }
 assert.equal(loopEnvelope(.5,1,true).gain,1);
 assert.equal(loopEnvelope(1,NaN).gain,0);
});

test('La portada avanza con el reloj, se puede rebobinar y ocupa el centro justo al acabar',()=>{
 let last=-1;
 for(let i=0;i<=100;i++){
  const p=loopPose(i/100,from,to);
  assert(p.travel>last);last=p.travel;
  assert(p.scale>=1&&p.scale<=to.s/from.s);
  assert(p.outgoing>=0&&p.outgoing<=1);
 }
 const final=loopPose(1,from,to);
 assert.equal(final.x+from.x,to.x);assert.equal(final.y+from.y,to.y);
 assert.equal(final.outgoing,0);assert.equal(final.scale,to.s/from.s);
 assert.deepEqual(loopPose(-1,from,to),loopPose(0,from,to));
 assert.deepEqual(loopPose(2,from,to),final);
});

test('La unión líquida conserva el eje y termina en una sola portada desde cualquier ángulo',()=>{
 for(const [x,y] of [[300,0],[0,-300],[200,200],[-100,200],[0,0]]){
  const start={x:to.x+x,y:to.y+y,s:90};
  const shape=f=>loopMorph(start,to,loopPose(f,start,to,30));
  for(const f of [.9,1]){
   assert.equal(shape(f).alpha,0);
   assert.equal(shape(f).round,0);
   assert.equal(shape(f).outline.length,0);
  }
  const mid=shape(.95);
  assert(mid.alpha>.9&&mid.blend>0&&mid.blend<1);
  assert(mid.outline.length>100);
  for(const point of mid.outline)assert(point.every(Number.isFinite));
  assert(Math.abs(mid.dx*y-mid.dy*x)<1e-8);
  assert.deepEqual(shape(.95),mid);
 }
});

test('Al tocarse las gotas aparece un cuello simétrico que se ensancha al acercarse',()=>{
 const shape=d=>loopMorph({x:d,y:0,s:1},{x:0,y:0,s:1},{travel:0,outgoing:.5,scale:.84});
 const width=d=>{
  const {outline}=shape(d),top=outline.slice(0,outline.length/2);
  const center=top[36];
  assert(Math.abs(center[0]-d/2)<1e-6);
  assert(Math.abs(center[1]+outline[outline.length-37][1])<1e-6);
  return center[1];
 };
 assert(width(.91)>0&&width(.91)<width(.84));
 assert(width(.84)<width(.60));
 assert.equal(shape(2).outline.length,0);
});

test('Los dos extremos, los hijos y los enlaces laterales siguen la portada en 2D y 3D',()=>{
 for(const f of [0,.25,.7,.92,1,.32]){
  const pose=loopPose(f,from,to);
  const x=600+pose.x,y=350+pose.y;
  const close=(a,b)=>a.every((value,i)=>Math.abs(value-b[i])<.01);
  for(const path of ['M300 250C350 255 550 345 600 350','M300 250 Q432 320 600 350']){
   const d=loopEdge(path,false,true)(pose);
   assert(close(end(d),[x,y]));assert.deepEqual(start(d),[300,250]);
  }
  const branch=loopEdge('M600 350 Q700 400 800 450',true,false)(pose);
  assert(close(start(branch),[x,y]));assert.deepEqual(end(branch),[800,450]);
  const child=loopEdge('M519 323C550 450 610 440 650 450',true,false,.73)(pose);
  assert(close(start(child),[300+(x-300)*.73,250+(y-250)*.73]));
 }
});
test('La estrella sigue el destino real del bucle, distingue la afinidad relativa y se restaura al salir',()=>{
 const fn=['../core/affinity','map/network','map/render'].map(read).join('\n');
 function el(){
  const bag=new Set(),btn={label:'Tema',dataset:{},getAttribute(){return this.label},setAttribute(k,v){this.label=v},
   insertAdjacentHTML(where,html){this.star=html}};
  return {classList:{add:k=>bag.add(k),remove:k=>bag.delete(k),contains:k=>bag.has(k),toggle:(k,on)=>on?bag.add(k):bag.delete(k)},btn,
   querySelector:sel=>sel==='.winner'?{remove(){delete btn.star}}:btn};
 }
 const badge={classList:el().classList,setAttribute(){}},wires=[el(),el()];
 const $=id=>id==='bestMatch'?badge:{querySelector:sel=>sel==='.wire.best'?wires.find(w=>w.classList.contains('best')):wires[Number(sel.match(/\d+/)[0])]};
 const graph={root:{t:'Actual'},leaders:[0],records:['Origen','Nueva'].map((title,i)=>({
  v:{t:title,title,artist:'Test'},origin:i===0,el:el(),parent:-1,linked:true,score:12,starEligible:true,criteria:['genre','tempo']
 }))};
 const show=spanishModule('graph','$','ic','read','matchMedia',fn+'\nreturn showLeader')
  (graph,$,()=>'',(_,fallback)=>fallback,()=>({matches:false}));
 function check(i,chosen,relative=false){
  graph.loopIndex=i;show(0);
  assert.equal(badge.hidden,chosen===-1);
  assert.equal(badge.classList.contains('relativeMatch'),relative);
  assert.equal(graph.leader,chosen);
  for(const [j,p] of graph.records.entries()){
   assert.equal(wires[j].classList.contains('best'),chosen===j);
   assert.equal(p.el.classList.contains('best'),chosen===j);
   assert.equal(!!p.el.btn.star,chosen===j);
   if(chosen===j)assert.equal(p.el.btn.star.includes('relativeMatch'),relative);
   else assert.equal(p.el.btn.label,'Tema');
  }
  if(i===1&&chosen===1)assert.match(badge.title,/Siguiente en Affinity Loop · Nueva/);
 }
 check(undefined,0);
 check(1,1);
 check(0,-1);
 check(-1,-1);
 check(undefined,0);
 const next=graph.records[1];
 Object.assign(next,{criteria:['genre'],starEligible:false,score:8});
 check(1,1,true);
 next.linked=false;check(1,-1);
 next.linked=true;next.score=0;check(1,-1);
 next.score=8;graph.leaders[0]=1;check(undefined,1,true);
 assert.match(badge.title,/Mayor afinidad disponible · Nueva/);
 graph.leaders[0]=0;check(undefined,0);
 graph.manualNext=true;check(0,0);
 assert.match(badge.title,/Siguiente en cola · Origen/);
});

test('El reloj interpola entre avisos del SDK, respeta pausa y movimiento reducido y conserva la llegada durante la carga',()=>{
 function element(){
  const classes=new Set();
  return {
   classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),
    toggle:(k,val)=>val?classes.add(k):classes.delete(k)},
   style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}}
  };
 }
 const plane=element(),centerEl=element(),el=element(),wire=element();
 const route={
  d:'M300 250C350 255 550 345 600 350',hasAttribute:()=>false,parentNode:{dataset:{line:0}},
  getAttribute(){return this.d},setAttribute(_,d){this.d=d}
 };
 const original=route.d;
 wire.querySelector=()=>route;
 const lines={querySelector:()=>wire,querySelectorAll:()=>[route]};
 const group={querySelector:()=>null},levels=[];
 const seed={id:'origen',t:'Una'},next={id:'destino',title:'Otra',artist:'Otro'};
 const graph={
  centerEl,center:to,bands:[[0]],loopIndex:0,records:[{...from,v:next,parent:-1,el}],
  mounted:new Map([[0,{lines,group}]])
 };
 let now=10,frame,running=true;
 const env={
  graph,plane,stage:{inert:false},loopOn:true,loopSeed:seed,queuedNext:null,cur:seed,currentSample:seed,idleOrbit:{moving:true},
  $:()=>({setAttribute(){}}),loopCandidate:()=>next,keyOf:v=>v.id,
  motion:{enabled:true},explorer3d:{enabled:false},document:{hidden:false},
  zoom:1,limit:x=>x,layerScale:()=>1,visibleDepth:-1,
  performance:{now:()=>now},requestAnimationFrame:cb=>{frame=cb;return 1},cancelAnimationFrame:()=>{frame=null},
  streaming:{setLoopGain:f=>levels.push(f)},isRunning:()=>running
 };
 const controller=spanishModule(...Object.keys(env),source+';return {...loopMotion,stop(){loopOn=false;loopMotion.sync()}}')(...Object.values(env));
 const first={style:{}},second={style:{}};
 env.motion.lightFor=i=>i===0?first:null;
 // En móvil los avisos del SDK mueven la rama sin otro bucle de dibujo.
 // Abrir la letra congela la imagen, sin alterar el reloj de la canción.
 controller.sync();controller.seek(.05,180);
 assert(!frame, "La cámara ya proyecta la portada durante la órbita");
 env.idleOrbit.moving=false;env.motion.lightweight=true;
 controller.sync();controller.seek(.1,180);
 assert(!frame);
 const firstPose=route.d;
 env.motion.suspended=true;
 controller.seek(.25,180);
 assert(!frame);assert.equal(route.d,firstPose);
 // Al cubrir el mapa con Mi Órbita, el audio sigue avanzando incluso
 // en equipos donde normalmente se interpola la ruta en cada fotograma.
 env.motion.suspended=false;env.motion.lightweight=false;env.stage.inert=true;
 controller.seek(.35,180);
 assert(!frame);assert.equal(route.d,firstPose);
 assert(Math.abs(controller.elapsed(now)-63)<.0001);
 env.stage.inert=false;env.motion.lightweight=true;controller.project();
 assert(!frame);assert.notEqual(route.d,firstPose);
 controller.sync();controller.seek(.95,30);
 assert(frame);
 const frozenPose=route.d;
 env.motion.backgrounded=true;controller.visibility(true);
 assert(!frame);
 controller.seek(.96,30);
 assert(!frame);assert.equal(route.d,frozenPose);
 assert(levels.at(-1)<.5);
 controller.seek(.95,30);
 env.motion.backgrounded=false;controller.visibility(false);
 assert(frame);
 env.motion.lightweight=false;
 assert.equal(first.style.offsetPath,'path("'+route.d+'")');
 const before=first.style.offsetPath;
 env.motion.lightFor=i=>i===0?second:null;
 assert.equal(Number(plane.style['--loop-out']),.5);
 assert.equal(el.style['--loop-base'],'0.0000');
 assert.equal(centerEl.style['--loop-base'],'0.0000');
 now+=250;frame(now);
 assert.equal(second.style.offsetPath,'path("'+route.d+'")');
 assert.equal(first.style.offsetPath,before);
 assert(levels.at(-1)<.5&&levels.at(-1)>.3);
 assert(Math.abs(levels.at(-1)-Number(plane.style['--loop-out']))<.0001);
 running=false;controller.sync();
 const frozen=route.d;
 now+=1200;controller.project();
 assert.equal(route.d,frozen);
 env.motion.enabled=false;controller.project();
 assert.equal(route.d,original);assert.equal(plane.style['--loop-out'],undefined);
 assert(levels.at(-1)<.5);
 env.motion.enabled=true;controller.seek(.5,30);
 assert.equal(levels.at(-1),1);assert.notEqual(route.d,original);
 assert.equal(el.style['--loop-base'],undefined);
 assert.equal(centerEl.style['--loop-base'],undefined);
 controller.finish();
 assert.equal(plane.style['--loop-out'],'0.0000');
 assert.deepEqual(end(route.d),[to.x,to.y]);
 controller.resetTrack();controller.project();
 assert.deepEqual(end(route.d),[to.x,to.y]);
 controller.stop();
 assert.equal(route.d,original);assert(!el.classList.contains('loopIncoming'));
 assert(!plane.classList.contains('loopFading'));assert.equal(levels.at(-1),1);
});
