import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const mapSource=name=>readFileSync(new URL('../src/features/map/'+name+'.js',import.meta.url),'utf8');
function setup(enabled=true,withViewport=false){
 const buttons={},rotations=[],pinches=[],actions=[],timers=new Map();
 const frames=new Map(),renders=[];
 let now=1,resizeMap;
 function element(){
  const handlers={},classes=new Set(),capture=new Set();
  return {hidden:true,setAttribute(){},addEventListener(k,fn){handlers[k]=fn},handlers,
   style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}},
   classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),
    toggle:(k,on)=>on?classes.add(k):classes.delete(k)},
   contains:el=>el.inside,querySelectorAll:()=>[],hasPointerCapture:id=>capture.has(id),
   setPointerCapture:id=>capture.add(id),clientWidth:800,clientHeight:600,
   getBoundingClientRect:()=>({top:60,left:20,width:800,height:600})};
 }
 const $=id=>buttons[id]??=element(),stage=element(),nodes=element(),window=element();
 const blank={inside:true,closest:()=>null},sample={inside:true,closest:s=>s.includes('[data-sample]')?sample:null};
 const cover={inside:true,isConnected:true,dataset:{i:'0'},closest:s=>s==='.node'||s==='.coverlink'?cover:null,
  querySelector:()=>cover,getBoundingClientRect:()=>({})};
 const ctx={$,stage,nodes,window,document:element(),app:element(),graph:{records:[{v:{id:1,a:'A'}}]},
  explorer3d:{enabled,orbit:(...args)=>rotations.push(args),reset:()=>rotations.push('reset')},magnifyBy:(...args)=>pinches.push(args),
  ResizeObserver:class {constructor(fn){resizeMap=fn}observe(){}},performance:{now:()=>now},limit:(v,a,b)=>Math.max(a,Math.min(b,v)),
  setTimeout:(fn,ms)=>{timers.set(fn,now+ms);return fn},clearTimeout:key=>timers.delete(key),
  go:()=>actions.push('go'),expandAlbum:()=>actions.push('album'),item:v=>v,lightPath:()=>{},describeBranch:()=>actions.push('trace')};
 const code=['interactions','events'].map(mapSource).join('\n');
 let prefix='let tx=0,ty=0;const fit=()=>{},scheduleMapTransform=fit,setQuickMap=fit,notify=fit;';
 if(withViewport){
  buttons.stage=stage;buttons.nodes=nodes;
  const net={...ctx.graph,centerEl:element(),w:393,h:720};
  delete ctx.stage;delete ctx.nodes;delete ctx.graph;delete ctx.magnifyBy;
  Object.assign(ctx,{net,renders,SEED:[{}],matchMedia:()=>({matches:false}),motion:{enabled:false},
   draw:(animate,depth)=>renders.push({animate,depth}),
   requestAnimationFrame:fn=>{frames.set(fn,fn);return fn},cancelAnimationFrame:id=>frames.delete(id)});
  ctx.explorer3d.render=()=>{};
  prefix=mapSource('network')+'\n'+mapSource('viewport')+'\n'+
   'graph=net;visibleDepth=1;function showBranches(){renders.push({quickMap,level,zoom})}function notify(){}';
 }
 const position=Function(...Object.keys(ctx),prefix+'\n'+code+'\nreturn ()=>[tx,ty]')(...Object.values(ctx));
 const resize=(w,h)=>{ctx.app.clientWidth=w;ctx.app.clientHeight=h;resizeMap()};
 function send(type,data={}){
  const ev={type,target:blank,preventDefault(){this.prevented=true},stopImmediatePropagation(){this.blocked=true},...data};
  window.handlers[type]?.(ev);
  if(!ev.blocked)stage.handlers[type]?.(ev);
  if(!ev.blocked)nodes.handlers[type]?.(ev);
  return ev;
 }
 const fire=(type,x,y,n=1,pointerType='touch',button=0,target=blank)=>send(type,{target,clientX:x,clientY:y,pointerId:n,pointerType,button});
 const wait=ms=>{now+=ms;for(const [fn,t] of timers)if(t<=now){timers.delete(fn);fn()}};
 function paint(){for(const fn of [...frames.values()]){frames.delete(fn);fn()}}
 return {send,fire,wait,rotations,pinches,$,position,actions,stage,cover,sample,frames,renders,paint,resize};
}
test('El pellizco agrupa 80 movimientos en una proyección y recupera el detalle sin perder el último cambio',()=>{
 const {fire,stage,frames,renders,paint}=setup(false,true);
 let measurements=0;
 stage.getBoundingClientRect=()=>{measurements++;return {left:0,top:0,width:393,height:720}};
 fire('pointerdown',60,300);fire('pointerdown',300,300,2);
 for(let i=1;i<=80;i++)fire('pointermove',300-i,300,2);
 assert(stage.classList.contains('quickMap'));
 assert.equal(measurements,1);
 assert.equal(frames.size,1);assert.equal(renders.length,0);
 paint();assert.equal(renders.length,1);assert(renders[0].quickMap);
 assert(Math.abs(renders[0].zoom-160/240)<1e-8);
 fire('pointermove',180,300,2);
 fire('pointerup',180,300,2);
 assert.equal(frames.size,1);
 fire('pointerup',60,300);paint();
 assert.equal(frames.size,0);assert.equal(renders.length,2);
 assert(!stage.classList.contains('quickMap'));assert(!renders[1].quickMap);
 assert(Math.abs(renders[1].zoom-.5)<1e-8);
});
test('La cancelación, el fin del gesto de Safari y la salida de la ventana liberan la cámara',()=>{
 for(const end of ['pointercancel','blur','gestureend']){
  const {fire,send,stage,frames,renders,paint}=setup(false,true);
  if(end==='gestureend'){
   send('gesturestart',{scale:1});send('gesturechange',{scale:.7});
  }else{fire('pointerdown',100,120);fire('pointermove',120,130)}
  assert(stage.classList.contains('quickMap'));assert.equal(frames.size,1);
  send(end,{pointerId:1});paint();
  assert(!stage.classList.contains('quickMap'));assert.equal(frames.size,0);
  assert.equal(renders.length,1);assert(!renders[0].quickMap);
 }
});
test('Un catálogo agotado deja de buscar capas en el mismo cuadro y solicita datos una vez',()=>{
 const el={classList:{toggle(){}},style:{}};
 const net={w:393,h:720,depth:0,center:{y:360},centerEl:el,mounted:new Map()};
 let attempts=0,requests=0;
 const ctx={graph:net,visibleDepth:0,level:1,tx:0,ty:0,zoom:.73,quickMap:true,retained:6,
  plane:el,explorer3d:{enabled:true},loopMotion:{release(){}},layerScale:()=>1,limit:(v,a,b)=>Math.max(a,Math.min(v,b)),
  extendChart:()=>{assert.equal(++attempts,1);return []},
  discoverMore:(g,n,needed)=>{assert.equal(g,net);assert.equal(n,0);assert(needed);requests++}};
 const run=Function(...Object.keys(ctx),mapSource('render')+'\nshowBranches();return level');
 assert.equal(run(...Object.values(ctx)),0);
 assert.equal(run(...Object.values(ctx)),0);
 assert.equal(requests,1);assert(net.awaiting);
});
test('El desplazamiento de un puntero conserva la posición anterior y acumula los deltas',()=>{
 for(const kind of ['mouse','touch']){
  const {fire,position}=setup();
  fire('pointerdown',100,200,1,kind);
  fire('pointermove',102,202,1,kind);
  assert.deepEqual(position(),[0,0]);
  fire('pointermove',159,300,1,kind);
  fire('pointermove',80,235,1,kind);
  assert.deepEqual(position(),[-20,35]);
  fire('pointerup',80,235,1,kind);
  fire('pointermove',300,235,1,kind);
  assert.deepEqual(position(),[-20,35]);
 }
});
test('Girar con un dedo, usar dos para zoom y botón derecho para rotar',()=>{
 const {fire,position,rotations,pinches,$}=setup();
 $('rotateMap').onclick();
 fire('pointerdown',10,10);fire('pointermove',50,25);
 assert.deepEqual(rotations,[[40,15]]);assert.deepEqual(position(),[0,0]);
 fire('pointerdown',100,25,2);fire('pointermove',150,25,2);
 assert.equal(pinches[0][0],2);assert.equal(rotations.length,1);
 fire('pointerup',150,25,2);fire('pointerup',50,25);
 $('rotateMap').onclick();
 fire('pointerdown',50,25,3,'mouse',2);fire('pointermove',30,100,3,'mouse',2);
 assert.deepEqual(rotations[1],[-20,75]);
});
test('Rueda por pasos, scroll del trackpad e inercia y pellizco con Ctrl',()=>{
 const {send,position,pinches,wait}=setup();
 const wheel=data=>send('wheel',{clientX:520,clientY:300,deltaMode:0,...data});
 assert(wheel({deltaY:100}).prevented);
 assert(pinches[0][0]<1);assert.deepEqual(pinches[0].slice(1),[100,-60]);
 wheel({deltaMode:1,deltaY:-3});assert(pinches[1][0]>1);
 wheel({deltaY:12});wheel({deltaX:4.5,deltaY:-7});wheel({deltaY:100});
 assert.deepEqual(position(),[-4.5,-105]);
 wheel({deltaY:-4,ctrlKey:true});assert(pinches[2][0]>1);
 assert.deepEqual(position(),[-4.5,-105]);
 wait(180);wheel({deltaY:120});assert.equal(pinches.length,4);
});
test('Safari usa la escala incremental, el centro de los dedos y una sola fuente de zoom',()=>{
 const {send,fire,pinches,rotations}=setup();
 const gesture=(type,scale,rotation=0)=>send(type,{clientX:320,clientY:400,scale,rotation});
 assert(gesture('gesturestart',1).prevented);
 gesture('gesturechange',1.5);gesture('gesturechange',1.8,22);
 send('wheel',{deltaY:-5,deltaMode:0,ctrlKey:true});
 gesture('gestureend',1.8);
 assert.deepEqual(pinches,[[1.5,-100,40],[1.2,-100,40]]);
 assert.equal(rotations.length,1);
 fire('pointerdown',200,300);fire('pointerdown',300,300,2);
 gesture('gesturestart',1);gesture('gesturechange',2,30);
 fire('pointermove',400,300,2);
 assert.deepEqual(pinches[2],[2,-120,-60]);assert.equal(pinches.length,3);
 fire('pointerup',400,300,2);fire('pointerup',200,300);
 gesture('gesturechange',2.1);gesture('gestureend',2.1);
 assert.equal(pinches.length,3);assert.equal(rotations.length,1);
});
test('Dos dedos pueden girar en 3D y el gesto se cancela al salir de la ventana',()=>{
 for(const enabled of [false,true]){
  const {send,fire,rotations,position,stage}=setup(enabled);
  fire('pointerdown',100,100);fire('pointerdown',200,100,2);
  fire('pointermove',100,200,2);
  assert.equal(rotations.length,enabled?1:0);assert.deepEqual(position(),[-50,50]);
  send('blur');fire('pointermove',100,260,2);
  assert.deepEqual(position(),[-50,50]);assert(!stage.classList.contains('drag'));
 }
});
test('Girar cancela la selección previa y bloquea clic, doble clic y pulsación larga',()=>{
 const {send,fire,wait,actions,cover,sample,$,stage}=setup();
 const tap=type=>send(type,{target:cover,detail:1,pointerType:'touch'});
 fire('pointerdown',60,80,1,'touch',0,cover);fire('pointerup',60,80);tap('click');
 $('rotateMap').onclick();assert(stage.classList.contains('rotating'));
 fire('pointerdown',60,80,1,'touch',0,cover);wait(700);
 fire('pointermove',120,80);fire('pointerup',120,80);
 assert(tap('click').blocked);assert(tap('dblclick').blocked);
 assert(send('click',{target:sample}).blocked);
 wait(700);assert(tap('click').blocked);assert(!send('click',{target:sample}).blocked);
 assert.deepEqual(actions,[]);
 $('rotateMap').onclick();
 fire('pointerdown',60,80,1,'touch',0,cover);fire('pointerup',60,80);tap('click');wait(500);
 assert.deepEqual(actions,['go']);
});
test('Un doble toque abre el álbum una vez y un arrastre o cancelación no abre nada',()=>{
 const {send,fire,wait,actions,cover}=setup();
 const press=()=>fire('pointerdown',70,80,1,'touch',0,cover);
 const end=()=>{fire('pointerup',70,80);send('click',{target:cover,detail:1,pointerType:'touch'})};
 press();end();wait(120);press();end();wait(600);assert.deepEqual(actions,['album']);
 press();fire('pointermove',110,170);end();wait(600);
 press();fire('pointercancel',70,80);end();wait(600);
 assert.deepEqual(actions,['album']);
});

test('La cámara 3D sigue al puntero más allá de un ancho de pantalla y vuelve con Centrar',()=>{
 const {fire,position,rotations,frames,renders,paint,$}=setup(true,true);
 for(const kind of ['mouse','touch']){
  fire('pointerdown',0,0,1,kind);
  for(let i=1;i<=50;i++)fire('pointermove',15*i,19*i,1,kind);
  assert.equal(frames.size,1);
  paint();
  assert.deepEqual(position(),[750,950]);
  fire('pointerup',750,950,1,kind);
  assert.deepEqual(position(),[750,950]);
  $('fit').onclick();
  assert.deepEqual(position(),[0,0]);
  assert.equal(renders.at(-1).zoom,1);assert.equal(rotations.at(-1),'reset');
 }
});

test('Las ruedas rápidas conservan el punto de zoom al alejar y al acercar hasta el 400 %',()=>{
 const {send,position,frames,renders,paint,$}=setup(true,true);
 send('wheel',{deltaMode:0,deltaX:-30,deltaY:25});
 paint();
 const origin=position(),anchor=[151,-100];
 const wheel=deltaY=>send('wheel',{deltaMode:0,deltaY,ctrlKey:true,clientX:571,clientY:260});
 const verify=()=>{
  assert.equal(frames.size,1);
  paint();
  const zoom=renders.at(-1).zoom;
  position().forEach((value,i)=>assert(Math.abs(value-anchor[i]-(origin[i]-anchor[i])*zoom)<1e-8));
  return zoom;
 };
 for(let i=0;i<20;i++)wheel(5);
 assert(verify()<.4);
 for(let i=0;i<25;i++)wheel(-10);
 assert(Math.abs(verify()-4)<1e-8);
 assert($('in').disabled);
 wheel(12);assert(verify()<4);assert(!$('in').disabled);
});

test('El trackpad permite girar en ambos ejes y la rueda pulsada desplaza en cualquier modo',()=>{
 const {send,fire,position,rotations,pinches,$}=setup();
 const wheel=(dx,dy,extra={})=>send('wheel',{deltaMode:0,deltaX:dx,deltaY:dy,...extra});
 wheel(-6,11,{altKey:true});
 const drag=()=>{
  send('pointerdown',{pointerId:1,pointerType:'mouse',button:0,shiftKey:true,clientX:11,clientY:30});
  fire('pointermove',41,20,1,'mouse');
  fire('pointerup',41,20,1,'mouse');
 };
 drag();
 $('rotateMap').onclick();
 wheel(16,-23);wheel(0,5,{ctrlKey:true});
 assert.deepEqual(rotations,[[6,-11],[30,-10],[-16,23]]);
 assert.equal(pinches.length,1);
 drag();
 fire('pointerdown',50,20,1,'mouse',1);
 fire('pointermove',90,30,1,'mouse',1);
 fire('pointerup',90,30,1,'mouse',1);
 assert.deepEqual(position(),[70,0]);
 assert.equal(rotations.length,3);
});

test('Al desplazarse por una órbita exterior el zoom conserva la rama, en 2D sigue el límite anterior',()=>{
 const depth=Function('matchMedia','explorer3d','graph','tx','ty','level','visibleDepth',
  mapSource('network')+'\n'+mapSource('render')+'\nreturn cameraDepth()');
 for(const [w,h] of [[390,722],[1366,800]]){
  const d=(x,y,level,visible=0,enabled=true)=>depth(()=>({}),{enabled},{w,h},x*w,y*h,level,visible);
  assert.equal(d(0,0,0),0);assert.equal(d(0,0,0,6),0);
  assert(d(.5,0,0)>0);assert(d(0,-.5,0)>0);
  assert(d(2,0,0,5)>=5);
  assert(d(4,0,-Math.log(2)/Math.log(1/.73),5)>=5);
  assert.equal(d(2,0,0,5,false),2);
  assert.equal(d(2,0,0,0,false),0);
 }
});

test('La altura del reproductor no descarta la cámara en 3D',()=>{
 const {send,position,resize,renders,paint}=setup(true,true);
 resize(393,720);
 send('wheel',{deltaMode:0,deltaX:30,deltaY:-72});paint();
 resize(393,650);
 assert.deepEqual(position(),[-30,65]);
 assert.deepEqual(renders.at(-1),{animate:false,depth:1});
});
