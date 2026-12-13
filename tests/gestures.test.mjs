import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

function setup(enabled=true){
 const buttons={},rotations=[],pinches=[],actions=[],timers=new Map();
 let now=1;
 function element(){
  const handlers={},classes=new Set(),capture=new Set();
  return {hidden:true,setAttribute(){},addEventListener(k,fn){handlers[k]=fn},handlers,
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
  explorer3d:{enabled,orbit:(...args)=>rotations.push(args)},magnifyBy:(...args)=>pinches.push(args),
  ResizeObserver:class {observe(){}},performance:{now:()=>now},limit:(v,a,b)=>Math.max(a,Math.min(b,v)),
  setTimeout:(fn,ms)=>{timers.set(fn,now+ms);return fn},clearTimeout:key=>timers.delete(key),
  go:()=>actions.push('go'),expandAlbum:()=>actions.push('album'),item:v=>v,lightPath:()=>{},describeBranch:()=>actions.push('trace')};
 const code=['interactions','events'].map(k=>readFileSync(new URL('../src/features/map/'+k+'.js',import.meta.url),'utf8')).join('\n');
 const position=Function(...Object.keys(ctx),'let tx=0,ty=0;const fit=()=>{},setTransform=fit,notify=fit;\n'+code+'\nreturn ()=>[tx,ty]')(...Object.values(ctx));
 function send(type,data={}){
  const ev={type,target:blank,preventDefault(){this.prevented=true},stopImmediatePropagation(){this.blocked=true},...data};
  window.handlers[type]?.(ev);
  if(!ev.blocked)stage.handlers[type]?.(ev);
  if(!ev.blocked)nodes.handlers[type]?.(ev);
  return ev;
 }
 const fire=(type,x,y,n=1,pointerType='touch',button=0,target=blank)=>send(type,{target,clientX:x,clientY:y,pointerId:n,pointerType,button});
 const wait=ms=>{now+=ms;for(const [fn,t] of timers)if(t<=now){timers.delete(fn);fn()}};
 return {send,fire,wait,rotations,pinches,$,position,actions,stage,cover,sample};
}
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
