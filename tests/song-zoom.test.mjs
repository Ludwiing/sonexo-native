import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../src/features/map/'+file+'.js',import.meta.url),'utf8');
test('Al salir se descarta el fotograma del gesto y al volver se aplica solo el último encuadre',()=>{
 let frame,draws=0;
 const env={item:()=>null,SEED:[],$:()=>({}),motion:{backgrounded:false},
  requestAnimationFrame(fn){frame=fn;return 1},
  cancelAnimationFrame(){frame=null},
  draw(){draws++}};
 const source=read('viewport').split('function setQuickMap')[0];
 const {scheduleMapTransform,mapVisibility}=Function(...Object.keys(env),source+`
  function setTransform(){resumeTransform=false;draw()}
  return {scheduleMapTransform,mapVisibility}`)(...Object.values(env));
 scheduleMapTransform(true);
 assert(frame);
 env.motion.backgrounded=true;
 mapVisibility(true);
 for(let i=0;i<15;i++)scheduleMapTransform(true);
 assert(!frame);
 assert.equal(draws,0);
 env.motion.backgrounded=false;
 mapVisibility(false);
 mapVisibility(false);
 assert.equal(draws,1);
});
function camera(space,lightweight=false,width=lightweight?430:1024){
 const app={clientWidth:width,clientHeight:856};
 const root={id:1,t:'First',a:{i:1}},other={id:2,t:'Second',a:{i:2}};
 const labels=new Map(),picked=new Set();
 const flights={};
 const record=name=>(frames,timing)=>{flights[name]={frames,timing}};
 const light={animate:record('light')};
 const art={getBoundingClientRect:()=>({left:180,top:360,width:60,height:60}),animate:record('art')};
 const element=()=>({blur(){},style:{setProperty(){}},classList:{toggle(){}},hidden:true,querySelector:()=>art});
 const env={app,root,other,picked,flights,light,item:()=>root,SEED:[{}],$:id=>{if(!labels.has(id))labels.set(id,element());return labels.get(id)},
  previousNode:()=>null,weights:{},cancelClick(){},closeSearch(){},dismiss(){},pack:v=>v,save(){},
  keepOrigin:(v,list)=>list,related:()=>[],motion:{enabled:false,lightweight,move(){}},explorer3d:{enabled:space,render(){},reset(){}},
  levelFor:s=>Math.log(s)/Math.log(.73),layerScale:(a,b)=>.73**(b-a),retained:6,limit:(x,l,h)=>Math.min(h,Math.max(l,x)),
  tr:es=>es,showBranches(){},opening:null,suggestionCache:null,recent:[],myOrbit:{active:false}};
 return Function(...Object.keys(env),[read('viewport'),read('navigation'),read('history'),`
 function draw(_,depth,stored){
  graph=stored||{root:cur,w:app.clientWidth,h:app.clientHeight,center:{y:320},mounted:new Map()};
  graph.centerEl={classList:picked,querySelector:q=>q==='.songLight'?light:null};
  visibleDepth=Math.max(0,Math.floor(level+.56));setTransform();
 }
 go(root);
 return {picked,flights,orbitZoom,travel,myOrbit,zoomStep,syncMapZoom,badge:$('zoomVal'),zoomIn:$('in'),
  finish:(track=root)=>finishOrbitZoom(track),set(n){level=n;tx=32;ty=15;setTransform()},jump(start){motion.enabled=!!start;go(other,true,start,false,root)},
  home(){go(root,true,null,false,null,true)},back:()=>navigate(-1),state:()=>({level,zoom,tx,ty,id:cur.id,caption:$('zoomVal').textContent})};
 `].join('\n'))(...Object.values(env));
}
test('Los botones de zoom usan niveles al alejarse y pasos de 15 puntos al acercarse',()=>{
 const c=camera(true);
 c.set(1.5);
 for(const [direction,caption] of [[1,'73%'],[1,'100%'],[1,'115%'],[-1,'100%'],[-1,'73%'],[-1,'53%']]){
  c.zoomStep(direction);
  assert.equal(c.badge.textContent,caption);
 }
});
test('Mi Órbita conserva los controles compartidos hasta que vuelve el mapa',()=>{
 for(const space of [false,true]){
  const c=camera(space);
  c.myOrbit.active=true;
  Object.assign(c.badge,{textContent:'60%',title:'Centrar'});
  c.set(-10);
  assert.equal(c.badge.textContent,'60%');
  assert.equal(c.badge.title,'Centrar');
  assert.equal(c.zoomIn.disabled,false);
  c.myOrbit.active=false;
  c.syncMapZoom();
  assert.equal(c.badge.textContent,space?'400%':'240%');
  assert.equal(c.badge.title,'Restablecer zoom');
  assert.equal(c.zoomIn.disabled,true);
 }
});
test('Al cambiar la canción mantiene el zoom exacto en 2D y 3D, centra el nuevo foco y conserva el historial',()=>{
 for(const space of [false,true])for(const scale of [space?-4:-2.27,0,.88,2.3,8.1]){
  const c=camera(space);c.set(scale);const before=c.state();
  c.jump();assert.deepEqual(c.state(),{...before,id:2,tx:0,ty:0});
  c.back();assert.deepEqual(c.state(),before);
  c.jump();c.home();assert.equal(c.state().zoom,1);
 }
});
test('La exploración manual y el historial conservan la escala elegida al interrumpir el recorrido',()=>{
 for(const space of [false,true])for(const scale of [-1,0,.87,2.6]){
  const c=camera(space);c.set(scale);
  const before=c.state(),cy=({zoom,ty})=>ty-108*zoom;
  c.orbitZoom(1700,1);
  assert(Math.abs(c.state().zoom/Math.min(1,before.zoom)-.65)<1e-8);
  assert(Math.abs(cy(c.state())-cy(before))<1e-8);
  c.orbitZoom(1700,0);
  assert.equal(c.state().level,before.level);
  c.orbitZoom(1700,.6);c.jump();assert.equal(c.state().level,scale);
  c.back();assert.equal(c.state().level,scale);
  assert(Math.abs(cy(c.state())-cy(before))<1e-8);
  c.orbitZoom(1700,.5);c.travel(1.6);c.orbitZoom(10,0);
  assert(Math.abs(c.state().level-1.6)<1e-6);
  c.jump();assert.equal(c.state().level,1.6);
 }
});
test('La pista se aleja hasta la mitad y vuelve al 100 % justo al terminar, incluso desde un zoom manual',()=>{
 for(const space of [false,true])for(const mobile of [false,true])for(const start of [-1,0,.87,2.6]){
  const c=camera(space,mobile);
  c.set(start);
  let before=c.state().zoom;
  c.orbitZoom(100,0);
  for(let i=1;i<=200;i++){
   const amount=.5-.5*Math.cos(Math.PI*i/100);
   c.orbitZoom(100,amount,i>=100);
   const {zoom,caption}=c.state();
   assert(i<=100?zoom<before:zoom>before);
   if(i===100)assert(Math.abs(zoom-(mobile ? .5 : .65)*Math.min(1,.73**start))<1e-8);
   if(i>=100&&i<200)assert.notEqual(caption,'100%');
   before=zoom;
  }
  assert.equal(c.state().zoom,1);
  assert.equal(c.state().caption,'100%');
  c.finish();c.jump();assert.equal(c.state().zoom,1);
 }
});
test('El evento de fin completa un fotograma omitido y descarta avisos de otras pistas',()=>{
 const c=camera(true,true);
 c.set(2);c.orbitZoom(1700,.3,true);
 const before=c.state();
 assert(before.zoom<1);
 c.finish({id:3});assert.deepEqual(c.state(),before);
 c.finish();assert.equal(c.state().zoom,1);
 c.jump();assert.equal(c.state().zoom,1);
});
test('Al adelantar o repetir una canción la apertura se interpola y la pausa conserva el encuadre',()=>{
 const c=camera(true);
 c.orbitZoom(100,0);
 c.orbitZoom(100,.95);
 assert(c.state().zoom>.99&&c.state().zoom<1);
 c.orbitZoom(750,.95);
 const mid=c.state();
 assert(Math.abs(mid.zoom-.65**(.95/2))<1e-8);
 c.orbitZoom(5000,null);
 assert.deepEqual(c.state(),mid);
 c.orbitZoom(850,.95);
 assert(Math.abs(c.state().zoom-.65**.95)<1e-9);
 c.orbitZoom(100,0);
 assert(c.state().level>.54);
 c.orbitZoom(1600,0);
 assert(Math.abs(c.state().zoom-1)<1e-9);
 c.orbitZoom(100,.85,true);
 c.orbitZoom(16,0,true);
 assert.equal(c.state().zoom,1);
});
function mobileOrbit(graph,motion={lightweight:true}){
 const render=read('render');
 return Function('motion','graph','limit',`
  let level=0,tx=0,ty=0;
  ${render.slice(render.indexOf('function cameraDepth('),render.indexOf('function showBranches('))}
  return {depth(n){level=n;return cameraDepth()},revealOrbitBand}
 `)(motion,graph,(x,a,b)=>Math.min(b,Math.max(a,x)));
}
test('La cámara móvil incorpora dos anillos de canciones al alejarse y los retira al volver',()=>{
 const graph={w:430,h:560,orbitLens:{depth:0}};
 const {depth}=mobileOrbit(graph);
 const phases=[0,.125,.25,.375,.5,.625,.75,.875,1];
 assert.deepEqual(phases.map(f=>{
  graph.orbitLens.returning=f>=.5;
  const amount=.5-.5*Math.cos(2*Math.PI*f);
  return depth(amount*Math.log(.5)/Math.log(.73));
 }),[0,0,1,2,2,2,1,0,0]);
 assert.equal(depth(5),2);
 assert.equal(mobileOrbit(graph,{lightweight:true,limited:true}).depth(2.2),1);
 assert.equal(mobileOrbit(graph,{saving:true}).depth(2.2),0);
 assert.equal(mobileOrbit({...graph,w:1100},{lightweight:false}).depth(2.2),1);
 graph.orbitLens={depth:1};
 assert.equal(depth(3.2),3);
 assert.equal(depth(.01),1);
 graph.orbitLens.returning=true;
 assert.equal(depth(.01),0);
 delete graph.orbitLens;
 assert.equal(depth(5),5);
});
test('El fundido de una capa sigue al zoom, respeta la profundidad y se cancela al tomar el control',()=>{
 const nodes=[{style:{}},{style:{}}],band={lines:{style:{}}};
 const graph={w:390,orbitLens:{depth:0},bands:[[],[0,1]],records:nodes.map(el=>({el}))};
 const {revealOrbitBand}=mobileOrbit(graph);
 for(const [level,alpha] of [[.44,0],[.72,.5],[1,1],[2,1],[.72,.5],[.44,0]]){
  revealOrbitBand(band,1,level);
  assert.equal(band.alpha,alpha);
  for(const node of nodes){
   assert.equal(node.style.opacity,band.lines.style.opacity);
   assert.equal(node.style.visibility,alpha?'':'hidden');
  }
 }
 delete graph.orbitLens;
 revealOrbitBand(band,1,.44);
 assert.equal(band.lines.style.opacity,'');
 assert(nodes.every(n=>n.style.opacity===''&&n.style.visibility===''));
});
test('La carátula y su luz viajan juntas desde el punto pulsado incluso con el zoom mínimo',()=>{
 for(const space of [false,true])for(const level of [-1,0,2.5,8.1]){
  const c=camera(space);
  c.set(level);const original=c.state();
  c.jump({left:22,top:65,width:20,height:20});
  assert(c.picked.has('pickedSong'));
  assert.deepEqual(c.state(),{...original,id:2,tx:0,ty:0});
  assert.deepEqual(c.flights.light,c.flights.art);
  const [dx,dy,k]=c.flights.art.frames[0].transform.match(/[-.\d]+/g).map(Number);
  const scale=Math.max(.32,original.zoom);
  assert(Math.abs(dx*scale+210-32)<1e-6&&Math.abs(dy*scale+390-75)<1e-6);
  assert.equal(k,1/3);
 }
});

test('Un clip corto en un móvil lento sigue el reloj de audio sin confundir cuadros con saltos',()=>{
 const c=camera(true,true);
 for(let i=0;i<=70;i++){
  const amount=.5-.5*Math.cos(2*Math.PI*i/70);
  c.orbitZoom(100,amount,i>=35,7);
  assert(Math.abs(c.state().zoom-.5**amount)<1e-8);
 }
 assert.equal(c.state().zoom,1);
});

test('Mover el mapa a media canción reanuda el recorrido desde el zoom visible',()=>{
 for(const space of [false,true])for(const mobile of [false,true]){
  const c=camera(space,mobile);
  c.travel(.8);const manual=c.state().zoom;
  c.orbitZoom(100,.45,false,180);
  assert.equal(c.state().zoom,manual);
  c.orbitZoom(1700,.7,false,180);
  assert(c.state().zoom<manual);
  c.orbitZoom(100,1,true,180);
  assert(Math.abs(c.state().zoom-manual*(mobile ? .5 : .65))<1e-8);
  c.travel(2);const far=c.state().zoom;
  c.orbitZoom(100,.6,true,180);
  assert.equal(c.state().zoom,far);
  c.orbitZoom(1700,.3,true,180);
  assert(c.state().zoom>far&&c.state().zoom<1);
  c.orbitZoom(100,0,true,180);
  assert.equal(c.state().zoom,1);
 }
});

test('Arrastrar y rebobinar mueve la cámara sin interpolación ni espera aunque hubiera un salto pendiente',()=>{
 for(const space of [true,false])for(const mobile of [true,false])for(const base of [-1,0,1]){
  const c=camera(space,mobile);
  c.set(base);
  c.orbitZoom(40,.32,false,180);
  c.orbitZoom(40,.95,false,180);
  for(const f of [.75,.5,.1,0,.51,.49,.5,.87,.99,1,0,.4]){
   const amount=.5-.5*Math.cos(2*Math.PI*f);
   c.orbitZoom(0,amount,f>=.5,180,true);
   const peak=Math.min(1,.73**base)*(mobile ? .5 : .65);
   const expected=peak**amount*(f<.5?(.73**base)**(1-amount):1);
   assert(Math.abs(c.state().zoom-expected)<1e-9);
   const view=c.state();
   c.orbitZoom(100,null);
   assert.deepEqual(c.state(),view);
  }
  const after=c.state().zoom;
  c.orbitZoom(100,.5-.5*Math.cos(2*Math.PI*.401),false,180);
  assert(c.state().zoom<after);
 }
});
