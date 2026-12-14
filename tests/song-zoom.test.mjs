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
function camera(space,lightweight=false){
 const app={clientWidth:430,clientHeight:856};
 const root={id:1,t:'First',a:{i:1}},other={id:2,t:'Second',a:{i:2}};
 const labels=new Map(),picked=new Set();
 let frame;
 const art={getBoundingClientRect:()=>({left:180,top:360,width:60,height:60}),animate:frames=>{frame=frames[0]}};
 const element=()=>({blur(){},style:{setProperty(){}},classList:{toggle(){}},hidden:true,querySelector:()=>art});
 const env={app,root,other,picked,flight:()=>frame,item:()=>root,SEED:[{}],$:id=>{if(!labels.has(id))labels.set(id,element());return labels.get(id)},
  previousNode:()=>null,weights:{},cancelClick(){},closeSearch(){},dismiss(){},pack:v=>v,save(){},
  keepOrigin:(v,list)=>list,related:()=>[],motion:{enabled:false,lightweight,move(){}},explorer3d:{enabled:space,render(){},reset(){}},
  levelFor:s=>Math.log(s)/Math.log(.73),layerScale:(a,b)=>.73**(b-a),retained:6,limit:(x,l,h)=>Math.min(h,Math.max(l,x)),
  tr:es=>es,showBranches(){},opening:null,suggestionCache:null,recent:[]};
 return Function(...Object.keys(env),[read('viewport'),read('navigation'),read('history'),`
 function draw(_,depth,stored){
  graph=stored||{root:cur,w:app.clientWidth,h:app.clientHeight,center:{y:320},mounted:new Map()};graph.centerEl={classList:picked};
  visibleDepth=Math.max(0,Math.floor(level+.56));setTransform();
 }
 go(root);
 return {picked,flight,orbitZoom,travel,finish:(track=root)=>finishOrbitZoom(track),set(n){level=n;tx=32;ty=15;setTransform()},jump(start){motion.enabled=!!start;go(other,true,start,false,root)},
  home(){go(root,true,null,false,null,true)},back:()=>navigate(-1),state:()=>({level,zoom,tx,ty,id:cur.id,caption:$('zoomVal').textContent})};
 `].join('\n'))(...Object.values(env));
}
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
  assert(Math.abs(c.state().zoom/Math.min(1,before.zoom)-.73**.58)<1e-8);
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
  for(let i=1;i<=200;i++){
   const amount=.5-.5*Math.cos(Math.PI*i/100);
   c.orbitZoom(100,amount,i>=100);
   const {zoom,caption}=c.state();
   assert(i<=100?zoom<before:zoom>before);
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
 assert(mid.zoom>.9&&mid.zoom<.93);
 c.orbitZoom(5000,null);
 assert.deepEqual(c.state(),mid);
 c.orbitZoom(850,.95);
 assert(Math.abs(c.state().level-.58*.95)<1e-9);
 c.orbitZoom(100,0);
 assert(c.state().level>.54);
 c.orbitZoom(1600,0);
 assert(Math.abs(c.state().zoom-1)<1e-9);
 c.orbitZoom(100,.85,true);
 c.orbitZoom(16,0,true);
 assert.equal(c.state().zoom,1);
});
test('El zoom automático móvil mantiene las capas actuales y el pellizco sigue abriendo ramas',()=>{
 const render=read('render');
 const depth=Function('motion','graph','level','tx','ty',
  render.slice(render.indexOf('function cameraDepth('),render.indexOf('function showBranches('))+';return cameraDepth()');
 const graph={w:390,h:844,orbitLens:{depth:1}};
 assert.equal(depth({lightweight:true},graph,1.8,0,0),1);
 assert.equal(depth({saving:true},graph,1.8,0,0),1);
 assert.equal(depth({lightweight:false},graph,1.8,0,0),2);
 graph.orbitLens.returning=true;
 assert.equal(depth({lightweight:true},graph,.01,0,0),0);
 delete graph.orbitLens;
 assert.equal(depth({lightweight:true},graph,1.8,0,0),2);
});
test('La carátula vuela desde el punto pulsado hasta el primer plano incluso con el zoom mínimo',()=>{
 for(const space of [false,true])for(const level of [-1,0,2.5,8.1]){
  const c=camera(space);
  c.set(level);const original=c.state();
  c.jump({left:22,top:65,width:20,height:20});
  assert(c.picked.has('pickedSong'));
  assert.deepEqual(c.state(),{...original,id:2,tx:0,ty:0});
  const [dx,dy,k]=c.flight().transform.match(/[-.\d]+/g).map(Number);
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
  assert(Math.abs(c.state().level-.58*amount)<1e-8);
 }
 assert.equal(c.state().zoom,1);
});
