import {spanishModule} from './localized-module.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const mapSource=name=>readFileSync(new URL('../src/features/map/'+name+'.js',import.meta.url),'utf8');
function setup(enabled=true,withViewport=false,configure){
 const buttons={},rotations=[],pinches=[],actions=[],timers=new Map();
 const frames=new Map(),renders=[];
 let now=1,resizeMap;
 function element(){
  const handlers={},classes=new Set(),capture=new Set();
  return {hidden:true,setAttribute(k,v){this[k]=v},addEventListener(k,fn){handlers[k]=fn},handlers,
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
  read:()=>'pan',save:()=>{},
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
 const fixture=configure?.(ctx,element);
 const position=spanishModule(...Object.keys(ctx),prefix+'\n'+code+'\n'+(fixture?.script||'')+'\nreturn ()=>[tx,ty]')(...Object.values(ctx));
 const resize=(w,h)=>{ctx.app.clientWidth=w;ctx.app.clientHeight=h;resizeMap()};
 function send(type,data={}){
  const ev={type,target:blank,preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true},stopImmediatePropagation(){this.blocked=true},...data};
  window.handlers[type]?.(ev);
  if(!ev.blocked)ctx.document.handlers[type]?.(ev);
  if(ev.stopped||!stage.contains(ev.target))return ev;
  if(!ev.blocked)stage.handlers[type]?.(ev);
  if(!ev.blocked)nodes.handlers[type]?.(ev);
  return ev;
 }
 const fire=(type,x,y,n=1,pointerType='touch',button=0,target=blank)=>send(type,{target,clientX:x,clientY:y,pointerId:n,pointerType,button});
 const wait=ms=>{now+=ms;for(const [fn,t] of timers)if(t<=now){timers.delete(fn);fn()}};
 function paint(){for(const fn of [...frames.values()]){frames.delete(fn);fn()}}
 return {send,fire,wait,rotations,pinches,$,position,actions,stage,cover,sample,frames,renders,paint,resize,...fixture};
}
test('3D y Girar se activan de inicio. El mapa plano desplaza sin olvidar la preferencia de arrastre',()=>{
 const prefs=new Map();
 function start(){
  const page=setup(true,false,(ctx,element)=>{
   delete ctx.explorer3d;
   Object.assign(ctx,{plane:element(),graph:{w:800,h:600,mounted:new Map()},
    read:(k,d)=>prefs.get(k)??d,save:(k,v)=>prefs.set(k,v),
    loopMotion:{release(){}},refreshMotion(){},setTransform(){}});
   return {script:readFileSync(new URL('../src/features/explore3d/explore3d.js',import.meta.url),'utf8'),plane:ctx.plane};
  });
  const view=page.$('explore3d'),rotate=page.$('rotateMap');
  return {toggle:view.onclick,rotate:rotate.onclick,check(space,spin){
   assert.equal(page.plane.classList.contains('spaceView'),space);
   assert.equal(view['aria-pressed'],String(space));
   assert.equal(page.stage.classList.contains('rotating'),spin);
   assert.equal(rotate['aria-pressed'],String(spin));
  },drag(){
   page.fire('pointerdown',100,100);
   page.fire('pointermove',140,115);
   page.fire('pointerup',140,115);
   return page.position();
  }};
 }
 const first=start();
 first.check(true,true);
 assert.deepEqual(first.drag(),[0,0]);
 assert.equal(prefs.size,0);
 first.toggle();first.check(false,false);
 assert.deepEqual(first.drag(),[40,15]);
 const second=start();
 second.check(false,false);
 second.toggle();second.check(true,true);
 second.rotate();second.check(true,false);
 assert.deepEqual(second.drag(),[40,15]);
 second.toggle();second.toggle();second.check(true,false);
 const third=start();
 third.check(true,false);
 third.rotate();start().check(true,true);
});
test('El tercer anillo activa el giro ligero en 3D y recupera el detalle al terminar la inercia',()=>{
 for(const enabled of [false,true]){
  const {send,stage,wait,paint}=setup(enabled,true,ctx=>{
   ctx.net.mounted=new Map([[0,{}],[1,{}],[2,{}]]);
  });
  const scroll=()=>send('wheel',{deltaMode:0,deltaX:5,deltaY:3,altKey:true});
  scroll();paint();wait(100);scroll();paint();wait(100);
  assert.equal(stage.classList.contains('quickMap'),enabled);
  wait(40);
  assert(!stage.classList.contains('quickMap'));
 }
});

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
 for(const end of ['pointercancel','blur','gestureend','visibilitychange']){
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
 const run=spanishModule(...Object.keys(ctx),mapSource('render')+'\nshowBranches();return level');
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
test('Ctrl y Command desplazan durante todo el arrastre y el siguiente arrastre vuelve a girar',()=>{
 const {send,fire,position,rotations,$,cover}=setup();
 $('rotateMap').onclick();
 function drag(modifiers){
  send('pointerdown',{pointerId:1,pointerType:'mouse',button:0,target:cover,clientX:40,clientY:50,...modifiers});
  fire('pointermove',70,40,1,'mouse');
  fire('pointerup',70,40,1,'mouse');
  assert(send('click',{target:cover,detail:1}).blocked);
 }
 drag({ctrlKey:true});
 drag({metaKey:true});
 drag({ctrlKey:true,button:2});
 assert.deepEqual(position(),[90,-30]);
 assert.deepEqual(rotations,[]);
 drag({});
 assert.deepEqual(rotations,[[30,-10]]);
 assert.deepEqual(position(),[90,-30]);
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
test('Un toque congela el zoom automático y un desplazamiento vuelve a explorar las capas',()=>{
 for(const space of [true,false]){
  const {fire,send,net}=setup(space,false,ctx=>({net:ctx.graph}));
  net.orbitLens={base:0,depth:0};
  fire('pointerdown',100,100);fire('pointermove',102,100);
  assert(net.orbitLens);
  fire('pointermove',200,210);
  assert(!net.orbitLens);
  fire('pointerup',200,210);
  net.orbitLens={base:0,depth:0};
  send('wheel',{deltaY:8,deltaMode:0,shiftKey:true});
  assert(!net.orbitLens);
 }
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
 const depth=spanishModule('matchMedia','explorer3d','graph','tx','ty','level','visibleDepth',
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

test('Al acoplar el video se redibuja la altura libre conservando cámara y profundidad',()=>{
 for(const space of [false,true]){
  const observed=new Set();
  const {resize,stage,$,position,renders,net,app}=setup(space,true,ctx=>{
   ctx.ResizeObserver.prototype.observe=el=>observed.add(el);
   Object.assign(ctx.net,{w:1512,h:924,center:{y:924*.442},planetTime:46,orbitLens:{base:.25,offset:7}});
   ctx.app.getBoundingClientRect=()=>({top:58,bottom:982});
   ctx.draw=(animate,depth)=>{
    ctx.net.h=ctx.app.clientHeight-(parseFloat(ctx.$('stage').style.bottom)||0);
    ctx.renders.push({animate,depth});
   };
   return {net:ctx.net,app:ctx.app,script:'tx=11;ty=-7;zoom=.83;level=.6;net.camera=()=>[zoom,level];'};
  });
  const dock=$('transportDock');
  assert.deepEqual(observed,new Set([app,dock,$('player')]));
  $('youtubeDock').hidden=false;
  $('youtubeFrame').querySelector=()=>({});
  dock.getBoundingClientRect=()=>({top:982-14-dock.offsetHeight});
  resize(1512,924);
  for(const height of [218,254,218,0]){
   dock.offsetHeight=height;
   resize(1512,924);
   const free=height?924-height-14:924;
   assert.equal(stage.style.bottom,height?(height+14)+'px':'');
   assert.equal(net.h,free);
   assert(Math.abs(position()[1]+7*free/924)<1e-6);
   resize(1512,924);
  }
  assert(!stage.classList.contains('compactFocus'));
  assert.equal(position()[0],11);
  assert.deepEqual(net.camera(),[.83,.6]);
  assert.equal(net.planetTime,46);
  assert.equal(renders.length,4);
  assert(renders.every(r=>!r.animate&&r.depth===1));
 }
});

test('Una altura residual del visor flotante no quita espacio al mapa',()=>{
 const {resize,stage,$,renders}=setup(true,true,ctx=>{
  ctx.app.getBoundingClientRect=()=>({bottom:600});
  Object.assign(ctx.net,{w:1024,h:600,center:{y:270}});
 });
 const video=$('youtubeDock'),dock=$('transportDock');
 video.hidden=false;
 $('youtubeFrame').querySelector=()=>({});
 dock.offsetHeight=250;
 dock.getBoundingClientRect=()=>({top:350});
 resize(1024,600);
 assert.equal(stage.style.bottom,'250px');
 assert(stage.classList.contains('compactFocus'));
 dock.getBoundingClientRect=()=>assert.fail('La ventana flotante no participa en el centrado');
 for(const mode of ['detached','floating']){
  video.classList.add(mode);
  for(const height of [27,218,400]){
   dock.offsetHeight=height;
   resize(1024,600);
   assert.equal(stage.style.bottom,'');
   for(const name of ['compactFocus','tinyFocus'])assert(!stage.classList.contains(name));
  }
  video.classList.remove(mode);
 }
 video.hidden=true;
 resize(1024,600);
 video.hidden=false;
 $('youtubeFrame').querySelector=()=>null;
 resize(1024,600);
 assert.equal(renders.length,2);
});

test('La altura libre determina si el título necesita una sola fila junto al video',()=>{
 const {resize,stage,$}=setup(true,true,ctx=>{
  ctx.app.getBoundingClientRect=()=>({top:58,bottom:550});
  ctx.net.center={y:492*.421};
 });
 const dock=$('transportDock');
 $('youtubeDock').hidden=false;
 $('youtubeFrame').querySelector=()=>({});
 dock.getBoundingClientRect=()=>({top:550-14-dock.offsetHeight});
 for(const [height,compact,tiny] of [[218,true,false],[280,true,true],[0,false,false]]){
  dock.offsetHeight=height;
  resize(1280,492);
  assert.equal(stage.classList.contains('compactFocus'),compact);
  assert.equal(stage.classList.contains('tinyFocus'),tiny);
 }
});

test('Solo se descuenta la parte de un reproductor integrado que cubre el mapa',()=>{
 const {resize,stage,$}=setup(true,true,ctx=>{
  ctx.app.getBoundingClientRect=()=>({top:58,bottom:778});
  ctx.net.center={y:324};
 });
 const bar=$('player');
 for(const id of ['spotifyFrame','soundcloudFrame']){
  $(id).offsetHeight=152;
  bar.getBoundingClientRect=()=>({top:498});
  resize(1024,720);
  assert.equal(stage.style.bottom,'280px');
  bar.getBoundingClientRect=()=>({top:778});
  resize(393,720);
  assert.equal(stage.style.bottom,'');
  $(id).offsetHeight=0;
 }
 bar.classList.add('withSong');
 bar.hidden=false;
 bar.getBoundingClientRect=()=>({top:674});
 bar.offsetHeight=90;
 resize(1024,720);
 assert.equal(stage.style.bottom,'104px');
 bar.offsetHeight=0;
 bar.getBoundingClientRect=()=>({top:0});
 resize(1024,720);
 assert.equal(stage.style.bottom,'');
});

// La misma portada emite pointerup, pointerleave y después un clic de
// compatibilidad. En iOS este último puede llegar sin pointerType.
function listeningMap(enabled=true,moving=false,loopOn=false){
 const map=setup(enabled,false,(ctx,element)=>{
  const {$,nodes,graph,document,app}=ctx;
  const song=(id,title)=>({id,title,t:title,artist:'Grupo '+id,a:{title:'Disco '+id}});
  const current=song('A','Origen'),first=song('B','Amanecer'),second=song('C','Ocaso');
  const visits=[],playback=[current],queued=[];
  const covers=[first,second].map((v,i)=>{
   const node=Object.assign(element(),{isConnected:true,inside:true,dataset:{i:String(i)}});
   const art=Object.assign(element(),{inside:true});
   const play=Object.assign(element(),{inside:true,dataset:{sample:v.id}});
   const btn=Object.assign(element(),{inside:true,matches:()=>false});
   node.closest=s=>s==='.node'?node:null;
   btn.closest=art.closest=s=>s==='.coverlink'?btn:node.closest(s);
   play.closest=s=>s.includes('[data-sample]')?play:node.closest(s);
   node.querySelector=s=>s==='.art'?art:s==='[data-sample]'?play:btn;
   return {node,art,btn,play,v};
  });
  graph.records=covers.map(({v},i)=>({v,parent:-1,depth:0,reasons:['Pop'],criteria:['genre','tempo'],percent:82+i}));
  graph.root=current;graph.mounted=new Map();
  nodes.append=()=>{};
  nodes.querySelectorAll=s=>s==='.node.on'?covers.map(c=>c.node).filter(el=>el.classList.contains('on')):[];
  app.querySelector=()=>null;
  document.createElement=()=>({...element(),dataset:{},children:covers.map(c=>c.node)});
  $('wires').insertAdjacentHTML=()=>{};
  const action=Object.assign(element(),{closest:()=>null});
  Object.assign($('trace'),{offsetWidth:150,offsetHeight:110,querySelector:()=>action,contains:el=>el===action});
  $('player').hidden=false;
  $('player').getBoundingClientRect=()=>({left:0,top:571,width:390,height:72,right:390,bottom:643});
  Object.assign(ctx,{idleOrbit:{moving,activity(){}},cur:current,currentSample:current,isRunning:()=>true,
   canQueueNext:v=>loopOn&&v!==current,loopOn,queuedNext:null,toggleQueuedNext:v=>queued.push(v),ic:()=>'',
   playSample:v=>playback.push(v),stopSample:()=>assert.fail('No debe interrumpir el audio'),
   go:v=>visits.push(v),picture:()=>'',sampleButton:()=>'',routes:()=>'',loadArt(){},
   quickMap:false,esc:s=>s,cap:s=>s,criterionLabels:{tempo:'Ritmo',genre:'Género'},
   match:(a,b)=>({percent:graph.records.find(p=>p.v===b).percent})});
  // Se montan los manejadores de las portadas y la delegación de reproducción reales.
  const player=mapSource('../player/player');
  const script=mapSource('render')+'\naddBranch(0,[0,1],false);\n'+player.slice(player.indexOf("document.addEventListener('click'"));
  return {script,graph,app,visits,playback,current,covers,trace:$('trace'),action,queued};
 });
 const {send,fire,wait}=map;
 function tap(cover,{kind='touch',id=1,clickType=kind,delay=40}={}){
  const target=cover.art||cover;
  cover.node?.onpointerenter({pointerType:kind,buttons:0});
  fire('pointerdown',80,205,id,kind,0,target);
  wait(delay);
  fire('pointerup',80,205,id,kind,0,target);
  if(kind==='touch')cover.node?.onpointerleave({pointerType:kind});
  return send('click',{target,detail:1,pointerType:clickType});
 }
 return {...map,tap};
}

test('El primer toque conserva la ficha y la reproducción, incluso tras el clic sintético de Safari',()=>{
 for(const enabled of [false,true]){
  const {tap,covers:[a],wait,trace,visits,actions,playback,current}=listeningMap(enabled);
  tap(a,{clickType:''});wait(2500);
  assert.equal(trace.hidden,false);
  for(const text of ['Amanecer','Grupo B','Disco B','82% de afinidad','2 criterios'])assert(trace.innerHTML.includes(text),text);
  assert.deepEqual(visits,[]);assert.deepEqual(actions,[]);
  assert.deepEqual(playback,[current]);
  tap(a,{id:7});wait(800);
  assert.deepEqual(visits,[a.v]);assert.deepEqual(playback,[current]);
 }
});

test('Un toque en otra rama cambia la ficha y el doble toque rápido centra solo esa canción',()=>{
 const {tap,send,wait,covers:[a,b],trace,visits,actions,playback,current}=listeningMap();
 tap(a);wait(80);tap(b);
 assert.equal(trace.hidden,false);assert.match(trace.innerHTML,/Ocaso/);
 assert.doesNotMatch(trace.innerHTML,/Amanecer/);assert.deepEqual(visits,[]);
 wait(85);tap(b);
 send('dblclick',{target:b.art,detail:2,pointerType:'touch'});
 wait(600);
 assert.deepEqual(visits,[b.v]);assert.deepEqual(actions,[]);assert.deepEqual(playback,[current]);
});

test('La ficha táctil evita la portada, las acciones centrales, el video y el reproductor en móvil',()=>{
 const {tap,$,covers:[a],app,trace}=listeningMap();
 const rect=(top,left,width,height)=>({top,left,width,height,bottom:top+height,right:left+width});
 const area=rect(58,0,390,720),button=rect(489,174,42,44);
 const controls=rect(379,28,334,44),video=rect(586,18,354,120),player=rect(708,0,390,70);
 app.getBoundingClientRect=()=>area;
 app.querySelector=()=>({getBoundingClientRect:()=>controls});
 a.btn.getBoundingClientRect=()=>button;
 Object.assign($('youtubeDock'),{hidden:false,getBoundingClientRect:()=>video});
 $('player').getBoundingClientRect=()=>player;
 Object.assign(trace,{offsetWidth:268,offsetHeight:132});
 tap(a);
 assert.match($('live').textContent,/82% de afinidad.*otra vez/i);
 const t=rect(parseFloat(trace.style.top)+area.top,parseFloat(trace.style.left),trace.offsetWidth,trace.offsetHeight);
 assert(t.top>=area.top&&t.left>=area.left&&t.bottom<=area.bottom&&t.right<=area.right);
 for(const r of [button,controls,video,player])assert(t.bottom<=r.top||t.top>=r.bottom||t.right<=r.left||t.left>=r.right);
});

test('Arrastrar, girar, pellizcar, cancelar o tocar fuera descarta la selección táctil',()=>{
 for(const gesture of ['pan','rotate','pinch','cancel','blank','outside']){
  const {tap,fire,send,wait,$,covers:[a],trace,visits,actions,playback,current}=listeningMap();
  if(gesture==='rotate')$('rotateMap').onclick();
  tap(a);assert.equal(trace.hidden,false,gesture);
  if(gesture==='blank'||gesture==='outside'){
   tap({inside:gesture==='blank',closest:()=>null});
  }else{
   fire('pointerdown',80,205,1,'touch',0,a.art);
   if(gesture==='pinch')fire('pointerdown',250,205,2);
   if(gesture!=='cancel')fire('pointermove',135,212);
   if(gesture==='pinch')fire('pointerup',250,205,2);
   fire(gesture==='cancel'?'pointercancel':'pointerup',135,212);
   send('click',{target:a.art,detail:1});
  }
  assert.equal(trace.hidden,true,gesture);
  wait(650);tap(a);wait(550);
  assert.equal(trace.hidden,false,gesture);assert.deepEqual(visits,[],gesture);
  assert.deepEqual(actions,[]);assert.deepEqual(playback,[current]);
 }
});

test('El botón de una canción afín se reproduce al primer toque sin centrarla',()=>{
 const {tap,wait,covers:[a],visits,playback,current}=listeningMap(false);
 tap(a);wait(90);tap(a.play);wait(600);
 assert.deepEqual(playback,[current,a.v]);assert.deepEqual(visits,[]);
});

test('La ficha permite encolar sin centrar ni reproducir, con ratón, teclado o pantalla táctil',()=>{
 for(const space of [true,false]){
  const {tap,fire,covers:[a,b],trace,action,queued,current,playback,visits,wait}=listeningMap(space,true,true);
  a.btn.isConnected=b.btn.isConnected=true;
  tap(a);
  assert.match(trace.innerHTML,/Siguiente en cola/);
  assert.equal(trace['aria-hidden'],'false');
  fire('pointerdown',120,200,2,'touch',0,action);
  assert.equal(trace.hidden,false);
  action.onclick();
  assert.deepEqual(queued,[a.v]);assert(trace.hidden);
  b.node.onpointerenter({pointerType:'mouse',buttons:0});
  b.node.onpointerleave({pointerType:'mouse'});
  wait(150);trace.onpointerenter();wait(500);
  assert.equal(trace.hidden,false);
  action.onclick();
  let prevented=false;
  a.btn.onkeydown({key:'Enter',shiftKey:true,preventDefault(){prevented=true}});
  assert(prevented);
  assert.deepEqual(queued,[a.v,b.v,a.v]);
  assert.deepEqual(visits,[]);assert.deepEqual(playback,[current]);
 }
});

test('La pulsación larga sigue mostrando datos y una portada retirada no confirma otra canción',()=>{
 const {tap,fire,send,wait,covers:[a,b],graph,trace,visits}=listeningMap();
 tap(a,{delay:620});wait(600);
 assert.equal(trace.hidden,false);assert.deepEqual(visits,[]);
 tap(a);assert.deepEqual(visits,[a.v]);
 tap(b);
 fire('pointerdown',80,205,1,'touch',0,b.art);
 b.node.isConnected=false;
 graph.records[1]=graph.records[0];
 fire('pointerup',80,205);
 send('click',{target:b.art,detail:1});
 wait(600);
 assert.deepEqual(visits,[a.v]);
});

test('Las pistas numeradas del álbum se abren con un toque y sus sugerencias requieren dos',()=>{
 const {tap,wait,covers:[a,b],graph,trace,visits}=listeningMap(false);
 graph.disc=true;graph.records[0].number=1;graph.records[1].parent=0;
 // La pista numerada usa un disco con índice en lugar de una portada.
 a.node.querySelector=s=>s==='.art'?null:a.btn;
 tap(a.btn);assert.deepEqual(visits,[a.v]);
 tap(b);wait(600);assert.equal(trace.hidden,false);
 assert.deepEqual(visits,[a.v]);assert.match(trace.innerHTML,/Amanecer/);
 tap(b);assert.deepEqual(visits,[a.v,b.v]);
});

test('Mantener pulsado el número de pista permite encolarla sin abrir la canción',()=>{
 const {tap,covers:[a],graph,trace,visits,action,queued}=listeningMap(true,false,true);
 graph.disc=true;graph.records[0].number=1;
 a.btn.isConnected=true;
 a.node.querySelector=s=>s==='.art'?null:a.btn;
 tap(a.btn,{delay:550});
 assert(!trace.hidden);assert.match(trace.innerHTML,/Siguiente en cola/);
 action.onclick();
 assert.deepEqual(queued,[a.v]);assert.deepEqual(visits,[]);
});

test('El ratón conserva la ficha al pasar y centra con un clic. El teclado responde sin espera',()=>{
 const {tap,send,wait,covers:[a,b],trace,visits}=listeningMap();
 a.node.onpointerenter({pointerType:'mouse',buttons:0});
 assert.equal(trace.hidden,false);assert.match(trace.innerHTML,/82% de afinidad/);
 a.node.onpointerleave({pointerType:'mouse'});assert.equal(trace.hidden,true);
 tap(a,{kind:'mouse'});wait(600);
 assert.deepEqual(visits,[a.v]);
 send('click',{target:b.btn,detail:0});
 assert.deepEqual(visits,[a.v,b.v]);
});

test('Un clic centra la canción de una capa lejana incluso en Girar y antes de la siguiente rueda',()=>{
 for(const space of [false,true]){
  const {fire,send,graph,stage,rotations,visits,covers:[a,b],$}=listeningMap(space);
  if(space)$('rotateMap').onclick();
  graph.records[0].depth=5;
  fire('pointerdown',80,205,1,'mouse',0,a.art);
  fire('pointermove',83,207,1,'mouse',0,a.art);
  assert(!stage.classList.contains('drag'));
  fire('pointerup',83,207,1,'mouse',0,a.art);
  send('click',{target:a.art,detail:1,pointerType:'mouse'});
  assert.deepEqual(visits,[a.v]);assert.deepEqual(rotations,[]);
  send('wheel',{deltaMode:0,deltaY:120,deltaX:0});
  fire('pointerdown',80,205,1,'mouse',0,b.art);
  fire('pointermove',94,220,1,'mouse',0,b.art);
  assert(stage.classList.contains('drag'));
  fire('pointerup',94,220,1,'mouse',0,b.art);
  assert(send('click',{target:b.art,detail:1,pointerType:'mouse'}).blocked);
  assert.deepEqual(visits,[a.v]);assert.equal(rotations.length,space?1:0);
 }
});

test('Las recomendaciones del árbol del artista se centran con ratón o dos toques sin interrumpir el audio',()=>{
 const {tap,graph,visits,covers:[a,b],$,trace,current,playback}=listeningMap();
 graph.atlas={kind:'artists'};graph.artistTree=true;
 graph.records[1].depth=3;
 $('rotateMap').onclick();
 tap(a,{kind:'mouse'});assert.deepEqual(visits,[a.v]);
 tap(b);assert(!trace.hidden);assert.deepEqual(visits,[a.v]);
 tap(b);assert.deepEqual(visits,[a.v,b.v]);
 assert.deepEqual(playback,[current]);
});

test('La escala y el brillo de los enlaces siguen el pellizco en 2D y 3D sin recalcular al desplazar',()=>{
 for(const space of [false,true]){
  const {fire,paint,$}=setup(space,true);
  const style=$('wires').style;
  let calls=0;
  style.setProperty=(key,value)=>{calls++;style[key]=+value};
  fire('pointerdown',60,300);fire('pointerdown',300,300,2);
  let prev=1,brightness=1,relative=1;
  for(const x of [270,240,210,180,150,120]){
   fire('pointermove',x,300,2);paint();
   assert(style['--wireScale']<prev&&style['--wireScale']>.9);
   assert(style['--wireLight']<brightness&&style['--wireLight']>.79);
   assert(style['--indirectLight']<relative&&style['--indirectLight']>.93);
   relative=style['--indirectLight'];
   prev=style['--wireScale'];brightness=style['--wireLight'];
  }
  assert(brightness>.80&&brightness<.90,'Al 25 % se conserva la trama sin saturar el centro');
  assert(brightness*relative>.75&&brightness*relative<brightness,'La luz secundaria sigue visible bajo la primaria');
  fire('pointermove',82,300,2);paint();
  assert(style['--wireScale']>.90&&style['--wireScale']<prev);
  assert(style['--wireLight']<brightness&&style['--wireLight']*style['--indirectLight']>.75);
  const total=calls;
  fire('pointerup',82,300,2);fire('pointerup',60,300);paint();
  fire('pointerdown',100,150);fire('pointermove',160,180);paint();fire('pointerup',160,180);paint();
  assert.equal(calls,total);
 }
});

test('La ficha sigue la portada en movimiento sin perder la afinidad ni abrirse al arrastrar',()=>{
 for(const space of [true,false]){
  const {graph,trace,covers:[a]}=listeningMap(space,true);
  a.btn.isConnected=true;
  let left=150;
  a.btn.getBoundingClientRect=()=>({left,top:300,width:70,height:70});
  a.node.onpointerenter({pointerType:'mouse',buttons:1});
  assert(trace.hidden);
  a.node.onpointerenter({pointerType:'mouse',buttons:0});
  assert(!trace.hidden);
  const x=trace.style.left,html=trace.innerHTML;
  assert.match(html,/Amanecer.*82% de afinidad/);
  left+=90;graph.followTrace();
  assert.notEqual(trace.style.left,x);
  assert.equal(trace.innerHTML,html);
  a.btn.isConnected=false;graph.followTrace();
  assert(trace.hidden);
  assert.equal(graph.followTrace,null);
 }
});

test('Volver sin botones desde un iframe termina el arrastre sin desplazar el mapa',()=>{
 const {fire,send,stage,position,paint}=setup(false,true);
 fire('pointerdown',60,80,1,'mouse');
 fire('pointermove',90,110,1,'mouse');
 const last=position();assert(stage.classList.contains('drag'));
 send('pointermove',{pointerType:'mouse',buttons:0,pointerId:1,clientX:200,clientY:300});
 paint();assert.deepEqual(position(),last);
 assert(!stage.classList.contains('drag'));assert(!stage.classList.contains('quickMap'));
});
