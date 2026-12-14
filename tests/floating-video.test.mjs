import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const code=readFileSync(new URL('../src/features/player/floating-video.js',import.meta.url),'utf8');
function setup(expanded=false,bar=null){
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
 const env={$:id=>nodes[id],window,limit:(x,a,b)=>Math.max(a,Math.min(x,b)),
  getComputedStyle:()=>({getPropertyValue:k=>({'--safe-top':'44px','--safe-bottom':'34px'})[k]}),
  requestAnimationFrame:fn=>{frames.add(fn);return fn},cancelAnimationFrame:fn=>frames.delete(fn)};
 const api=Function(...Object.keys(env),code+';return floatingVideo')(...Object.values(env));
 if(expanded)Object.assign(window,{innerWidth:1152,innerHeight:900});else api.set(true);
 const point=(clientX,clientY,pointerId=1)=>({button:0,isPrimary:true,clientX,clientY,pointerId});
 const where=()=>dock.getBoundingClientRect();
 return {api,group:nodes.mediaDock,captured,classes,events,frames,dock,handle,where,point,window};
}

test('Arrastrar permite una posición libre, respeta las zonas seguras e ignora el segundo dedo',()=>{
 const {captured,classes,handle,where,point}=setup();
 const {left,top}=where();
 handle.onpointerdown(point(left+20,top+12));
 assert(classes.has('dragging')&&captured.has(1));
 handle.onpointermove(point(70,470));
 assert.deepEqual(where(),{left:50,top:458});
 handle.onpointermove(point(10,10,2));
 assert.deepEqual(where(),{left:50,top:458});
 handle.onpointermove(point(-100,-100));
 assert.deepEqual(where(),{left:4,top:44});
 handle.onpointerup(point(1000,1000));
 assert.deepEqual(where(),{left:184,top:570});
 assert(!classes.has('dragging')&&!captured.has(1));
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
