import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const source=readFileSync(new URL('../src/features/motion/motion.js',import.meta.url),'utf8');
function fixture({mobile=false,depth=0,saveData=false,memory=8}={}){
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
 const window={navigator:{connection,deviceMemory:memory},CSS:{supports:()=>true},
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
 const lines={querySelector:()=>({getAttribute:()=>'M0 0L1 1'})};
 const records=Array.from({length:8},()=>({depth,parent:-1}));
 const graph={w:mobile?390:1366,leader:4,records,bands:{[depth]:records.map((_,i)=>i)},
  mounted:new Map([[depth,{group,lines}]])};
 const env={app,stage,plane,audio,graph,reduced,document,window,visibleDepth:depth,
  palettes:[],loopMotion:{project(){},release(){}},read:()=>false,limit:(v,a,b)=>Math.max(a,Math.min(v,b))};
 const motion=Function(...Object.keys(env),source+';return motion')(...Object.values(env));
 motion.refresh();
 return {motion,app,lights,document,reduced,connection,data,background:app.first,plane,graph,
  created:()=>created,canvases:()=>canvases,element};
}

test('El mapa conserva el pulso dorado con menos capas, luces y polvo en móvil',()=>{
 const full=fixture(),small=fixture({mobile:true});
 assert.equal(full.lights.size,3);
 assert(full.app.classList.contains('drifting'));
 for(const f of [small,fixture({memory:2}),fixture({depth:3})]){
  assert.equal(f.lights.size,2);
  assert.match([...f.lights][0].className,/goldenLight/);
  assert(f.app.classList.contains('meteorEnabled'));
 }
 assert(!small.app.classList.contains('drifting'));
 assert(small.background.innerHTML.length<full.background.innerHTML.length*.6);
});

test('Los haces se alternan sin recrearse ni reiniciar su reloj en cada actualización',()=>{
 const f=fixture({mobile:true});
 const [a,b]=f.lights;
 assert.notEqual(a.dataset.routeIndex,b.dataset.routeIndex);
 assert.equal(a.style.animationDuration,b.style.animationDuration);
 const duration=parseFloat(a.style.animationDuration);
 const gap=Math.abs(parseFloat(a.style.animationDelay)-parseFloat(b.style.animationDelay));
 assert(Math.abs(gap-duration/2)<20);
 const initial=[a.style.animationDelay,b.style.animationDelay];
 for(let i=0;i<40;i++){f.graph.leader=i%8;f.motion.refresh()}
 assert.equal(f.created(),2);
 assert.deepEqual([...f.lights].map(el=>el.style.animationDelay),initial);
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
 assert.equal(f.created(),3);
 f.connection.emit();
 assert.equal(f.created(),3);
 for(const setting of [f.reduced,f.data]){
  setting.matches=true;setting.emit();
  assert.equal(f.lights.size,0);
  assert(!f.app.classList.contains('drifting'));
  assert(!f.app.classList.contains('meteorEnabled'));
  setting.matches=false;setting.emit();
  assert.equal(f.lights.size,3);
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
