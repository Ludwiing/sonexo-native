import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const code=readFileSync(new URL('../src/features/player/floating-video.js',import.meta.url),'utf8');
function setup(expanded=false,bar=null,desktop=false){
 const events=new Map(),frames=new Set(),captured=new Set(),classes=new Set();
 const window={innerWidth:390,innerHeight:844,
  addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)};
 const handle={
  setPointerCapture:id=>captured.add(id),hasPointerCapture:id=>captured.has(id),releasePointerCapture:id=>captured.delete(id)
 };
 const dock={offsetWidth:202,offsetHeight:240,
  style:{removeProperty(name){delete this[name]}},
  getBoundingClientRect(){
   const [,left,top]=this.style.transform.match(/translate3d\((\d+)px,(\d+)px/);
   return {left:+left,top:+top};
  },
  classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),toggle:(k,v)=>v?classes.add(k):classes.delete(k)}
 };
 const nodes={player:bar,youtubeDock:dock,youtubeDrag:handle,youtubeMaximize:{hidden:true}};
 if(expanded)nodes.mediaDock={...dock,offsetWidth:390,offsetHeight:470,style:{...dock.style,transform:"translate3d(600px,200px,0)"}};
 if(desktop){
  const layout={matches:desktop===true,addEventListener:(name,fn)=>events.set(name,fn)};
  window.matchMedia=()=>layout;
  nodes.transportDock={};
  nodes.stage={style:{...dock.style}};
  nodes.youtubeSize={setAttribute(){}};
  nodes.youtubeMaximize.setAttribute=()=>{};
  nodes.youtubeFrame={querySelector:()=>({})};
  nodes.lyricDrag={...handle};
  nodes.corner={...handle,classList:{contains:k=>k==='left'}};
  nodes.lyricDock={...dock,offsetWidth:360,offsetHeight:410,style:{...dock.style},
   querySelectorAll:()=>[nodes.corner],classList:{toggle(k,v){this[k]=v}}};
 }
 const env={$:id=>nodes[id],window,tr:x=>x,ic:x=>x,limit:(x,a,b)=>Math.max(a,Math.min(x,b)),
  getComputedStyle:()=>({getPropertyValue:k=>({'--safe-top':'44px','--safe-bottom':'34px'})[k]}),
  requestAnimationFrame:fn=>{frames.add(fn);return fn},cancelAnimationFrame:fn=>frames.delete(fn)};
 const api=Function(...Object.keys(env),code+';return floatingVideo')(...Object.values(env));
 if(expanded)Object.assign(window,{innerWidth:1152,innerHeight:900});else api.set(true);
 const point=(clientX,clientY,pointerId=1)=>({button:0,isPrimary:true,clientX,clientY,pointerId});
 const where=()=>dock.getBoundingClientRect();
 const paint=()=>{for(const fn of [...frames]){frames.delete(fn);fn()}};
 return {api,nodes,group:nodes.mediaDock,captured,classes,events,frames,dock,handle,where,point,window,paint};
}

test('Arrastrar permite una posición libre, respeta las zonas seguras e ignora el segundo dedo',()=>{
 const {captured,classes,handle,where,point,paint}=setup();
 const {left,top}=where();
 handle.onpointerdown(point(left+20,top+12));
 assert(classes.has('dragging')&&captured.has(1));
 handle.onpointermove(point(70,470));paint();
 assert.deepEqual(where(),{left:50,top:458});
 handle.onpointermove(point(10,10,2));paint();
 assert.deepEqual(where(),{left:50,top:458});
 handle.onpointermove(point(-100,-100));paint();
 assert.deepEqual(where(),{left:4,top:44});
 handle.onpointerup(point(1000,1000));
 assert.deepEqual(where(),{left:184,top:570});
 assert(!classes.has('dragging')&&!captured.has(1));
});

test('Un ajuste pendiente no interrumpe el arrastre del video o de la letra ni toca el mapa',()=>{
 for(const mode of ['video','lyrics','paired']){
  const {api,nodes,group,captured,handle,point,frames,paint}=setup(true,null,true);
  Object.defineProperty(nodes.stage,'style',{get:()=>assert.fail('El visor no debe mover el mapa')});
  nodes.lyricDock.hidden=mode==='video';
  api.bindLyrics(nodes.lyricDrag);paint();
  if(mode!=='lyrics'){
   api.set(true);
   group.style.transform='translate3d(600px,200px,0)';
  }
  const grip=mode==='video'?handle:nodes.lyricDrag;
  const el=mode==='lyrics'?nodes.lyricDock:group;
  const {left,top}=el.getBoundingClientRect();
  api.resize();
  grip.onpointerdown(point(left+10,top+10));
  grip.onpointermove(point(420,120));paint();
  assert(captured.has(1)&&api.interacting);
  assert.deepEqual(el.getBoundingClientRect(),{left:410,top:110});
  el.getBoundingClientRect=()=>assert.fail('No se mide de nuevo durante el arrastre');
  for(let i=0;i<80;i++)grip.onpointermove(point(420+i,120+i));
  assert.equal(frames.size,1);
  assert.equal(el.style.transform,'translate3d(410px,110px,0)');
  paint();
  assert.equal(el.style.transform,'translate3d(489px,189px,0)');
  grip.onpointermove(point(380,170));
  grip.onpointerup(point(350,160));
  assert.equal(captured.size,0);
  assert(!api.interacting);
  assert.equal(frames.size,1);
  paint();
  assert.equal(el.style.transform,'translate3d(340px,150px,0)');
  assert.equal(frames.size,0);
 }
});

test('Soltar o cancelar el visor descarta cuadros pendientes sin volver a medir la ventana',()=>{
 const {api,group,handle,point,frames,paint}=setup(true,null,true);
 api.set(true);
 group.style.transform='translate3d(600px,200px,0)';
 handle.onpointerdown(point(610,210));
 handle.onpointermove(point(460,160));
 handle.onpointerup(point(420,145));
 assert.equal(frames.size,0);
 handle.onpointerdown(point(420,145));
 handle.onpointermove(point(300,200));
 handle.onpointercancel(point(300,200));
 assert.equal(frames.size,0);paint();
 assert.deepEqual(group.getBoundingClientRect(),{left:410,top:135});
});

test('La miniatura conserva la posición al restaurarla y al girar la pantalla',()=>{
 const {api,handle,where,point,events,window,frames,dock,captured}=setup();
 handle.onpointerdown(point(190,130));
 handle.onpointerup(point(190,130));
 assert.deepEqual(where(),{left:184,top:570});
 api.set(false);
 assert.equal(events.size,0);
 assert.equal(dock.style.transform,undefined);
 api.set(true);
 assert.deepEqual(where(),{left:184,top:570});
 window.innerWidth=844;window.innerHeight=390;
 events.get('resize')();events.get('resize')();
 assert.equal(frames.size,1);
 for(const fn of frames)fn();
 assert.deepEqual(where(),{left:638,top:116});
 handle.onkeydown({key:'ArrowLeft',shiftKey:true,preventDefault(){},stopPropagation(){}});
 assert.deepEqual(where(),{left:590,top:116});
 handle.onpointerdown(point(596,134));
 events.get('blur')();
 assert.equal(captured.size,0);
 handle.onpointerup(point(30,40));
 assert.deepEqual(where(),{left:590,top:116});
});

test('El video grande y la letra se mueven juntos y conservan su ubicación al minimizar',()=>{
 const {group,handle,point,api,dock,events,frames}=setup(true);
 handle.onpointerdown(point(610,212));handle.onpointermove(point(228,157));handle.onpointerup(point(228,157));
 assert.deepEqual(group.getBoundingClientRect(),{left:218,top:145});
 assert.equal(dock.style.transform,undefined);
 api.set(true);api.switchSide();
 assert.equal(dock.getBoundingClientRect().left,4);
 api.set(false);
 assert.deepEqual(group.getBoundingClientRect(),{left:218,top:145});
 group.offsetHeight=810;
 events.get('resize')();
 for(const fn of frames)fn();
 assert(group.getBoundingClientRect().top+group.offsetHeight<=866);
});

test('La barra está fuera del visor y la miniatura nace por encima de sus controles',()=>{
 const html=readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
 assert.match(html,/<aside hidden id="lyricDock"[^>]*><\/aside>\s*<\/div>\s*<aside hidden id="player"/);
 const bar={top:748,right:971,bottom:866,width:650};
 const {api,where,dock}=setup(true,{getBoundingClientRect:()=>bar});
 api.set(true);
 assert(where().top+dock.offsetHeight<=bar.top-12);
});

test('Letra y video guardan dimensiones independientes, limitadas a la pantalla',()=>{
 const {api,nodes,frames,group,point,captured}=setup(true,null,true);
 const flush=()=>{for(const fn of frames)fn();frames.clear()};
 const {corner,lyricDock:reader}=nodes;
 api.bindLyrics(nodes.lyricDrag);flush();
 assert.equal(reader.classList.freeLyrics,true);
 corner.onpointerdown(point(770,490));
 assert(api.interacting);
 corner.onpointermove(point(670,550));
 corner.onpointermove(point(650,560));
 assert.equal(frames.size,1);
 api.resize();flush();
 assert.equal(reader.style.width,'480px');
 assert.equal(reader.style.height,'480px');
 corner.onpointerup(point(650,560));flush();
 assert(!api.interacting);
 assert.equal(captured.size,0);
 api.set(true);
 assert.equal(reader.style.width,undefined);
 group.style.transform='translate3d(520px,150px,0)';
 corner.onkeydown({key:'ArrowLeft',preventDefault(){},stopPropagation(){}});
 assert.equal(group.style.width,'402px');
 corner.onpointerdown(point(508,620));
 corner.onpointerup(point(508,620));flush();
 corner.onpointerdown(point(508,620));
 corner.onpointermove(point(-2000,2400));
 corner.onpointerup(point(-2000,2400));flush();
 assert(parseFloat(group.style.width)<=1144);
 assert.equal(group.style.height,'892px');
 api.set(false);flush();
 assert.equal(group.style.width,undefined);
 assert.equal(reader.style.width,'480px');
 corner.ondblclick();flush();
 assert.equal(reader.style.width,undefined);
 assert.equal(reader.style.height,undefined);
});

test('Minimizar en móvil acopla el visor a la izquierda sin desplazar el mapa y conserva la letra al girar',()=>{
 const {api,classes,dock,window,nodes,frames,events}=setup(true,null,'phone');
 const flush=()=>{for(const fn of frames)fn();frames.clear()};
 const rotate=(width,height)=>{
  Object.assign(window,{innerWidth:width,innerHeight:height});
  const media=window.matchMedia(),matches=width>680&&height>500;
  if(media.matches!==matches){
   media.matches=matches;
   events.get('change')();
  }
  events.get('resize')();flush();
 };
 nodes.mediaDock.offsetWidth=0;
 Object.defineProperty(nodes.stage,'style',{get:()=>assert.fail('La miniatura no debe desplazar el mapa')});
 nodes.lyricDock.hidden=false;
 rotate(390,844);
 api.set(true);
 for(const [w,h] of [[390,844],[844,390],[320,568]]){
  rotate(w,h);
  assert(api.inPlayer&&api.active&&classes.has('inPlayer'));
  assert(!classes.has('detached'));
  assert.equal(dock.style.transform,undefined);
  assert.equal(nodes.mediaDock.style.transform,undefined);
  assert.equal(nodes.lyricDock.classList.freeLyrics,false);
  assert.equal(nodes.youtubeMaximize.hidden,false);
 }
 rotate(1200,900);
 assert(!api.active&&!api.inPlayer&&!classes.has('detached'));
 assert.equal(nodes.youtubeSize.title,'Separar video');
 rotate(390,844);
 assert(api.inPlayer&&!classes.has('detached'));
 assert.equal(nodes.youtubeMaximize.title,'Ampliar video');
 api.set(false);
 assert(!api.active&&!api.inPlayer&&!classes.has('inPlayer'));
 assert(nodes.youtubeMaximize.hidden);
});

test('Un panel temporal deja arrastrar el video y lo devuelve a la barra del teléfono al cerrar',()=>{
 const {api,classes,dock,window,nodes,handle,point,frames,where}=setup(true,null,'phone');
 Object.assign(window,{innerWidth:390,innerHeight:844});
 nodes.mediaDock.offsetWidth=0;
 api.set(true);
 api.set(true,true);
 assert(api.active&&!api.inPlayer&&classes.has('floating'));
 assert.match(dock.style.transform,/translate3d/);
 handle.onpointerdown(point(20,54));
 handle.onpointerup(point(100,84));
 for(const fn of frames)fn();
 assert(!api.inPlayer);
 assert.deepEqual(where(),{left:84,top:74});
 api.set(true);
 assert(api.inPlayer&&classes.has('inPlayer'));
 assert.equal(dock.style.transform,undefined);
 api.set(true,true);
 assert.deepEqual(where(),{left:4,top:44});
});

test('Al abrir un panel la miniatura deja libres el logo y las dos flechas, también después de girar',()=>{
 const {api,nodes,window,where,paint,handle,point}=setup(true,null,'phone');
 let bottom=58;
 nodes.home={closest:()=>({getBoundingClientRect:()=>({height:54,bottom})})};
 nodes.mediaDock.offsetWidth=0;
 api.set(true,true);
 assert.equal(where().top,66);
 handle.onpointerdown(point(24,75));
 handle.onpointerup(point(34,0));
 assert.equal(where().top,66);
 bottom=93;
 Object.assign(window,{innerWidth:390,innerHeight:844});
 api.resize();paint();
 assert.equal(where().top,101);
});
