import {spanishModule} from './localized-module.mjs';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const code=readFileSync(new URL('../src/features/explore3d/explore3d.js',import.meta.url),'utf8');
const limit=(v,min,max)=>Math.max(min,Math.min(max,v));
const layerScale=(d,l)=>.73**(l-d);
const mapCamera=Function('limit','layerScale',code.split('const explorer3d=')[0]+';return mapCamera')(limit,layerScale);
for(const [w,h] of [[1363,858],[393,739],[375,555],[820,340]]){
 const graph={w,h,center:{y:h*.442}};
 for(const depth of [0,1,7,110000]){
  const point={depth,x:w*.7,y:h*.55};
  const camera=mapCamera(graph,1,depth,0,0);
  const moved=mapCamera(graph,1,depth,.54,.22);
  const a=camera.point(point,0),b=camera.point(point,2);
  assert(a.z>b.z&&a.size>b.size);
  assert.deepEqual(moved.center,camera.center);
  assert(moved.point(point,0).x>a.x&&moved.point(point,2).x<b.x);
  for(const zoom of [.13,.73,1,2.4]){
   for(let i=0;i<24;i++){
    const q=mapCamera(graph,zoom,depth,i/3,i/9-1.3).point(point,i);
    assert(Number.isFinite(q.x+q.y+q.z+q.size)&&q.size>0);
   }
  }
 }
}
// Reproduce el zoom fraccional con las capas HTML y SVG del mapa ya montadas.
// Se usa el mismo setTransform que aplica los cambios de zoom en la aplicación.
const attrs=()=>({
 attrs:{},getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v},
 hasAttribute(k){return k in this.attrs},removeAttribute(k){delete this.attrs[k]},
 classList:{names:new Set(),toggle(k,on){if(on)this.names.add(k);else this.names.delete(k)},
  remove(k){this.names.delete(k)},contains(k){return this.names.has(k)}},
 style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}}
});
const graph={w:800,h:600,root:{title:'Origen'},center:{x:400,y:265,s:100},centerEl:attrs(),controls:[],
 records:[],depth:2,mounted:new Map(),bands:[[0],[1],[2,3]]};
const edges=[];
function edge(i,j,side=false){
 const path=attrs(),a=graph.records[j]||graph.center,b=graph.records[i];
 const s=layerScale(a.depth??0,b.depth);
 const x=graph.w/2+(a.x-graph.w/2)*s,y=graph.h/2+(a.y-graph.h/2)*s;
 const d='M'+x+' '+y+'L'+b.x+' '+b.y;
 path.setAttribute('d',d);
 if(side){
  path.dataset={between:i+' '+j};
  path.setAttribute('data-between',path.dataset.between);
 }else path.parentNode={dataset:{line:String(i)}};
 edges.push({path,i,j,d});
 return path;
}
for(const [depth,ids] of graph.bands.entries()){
 const paths=[];
 for(const i of ids){
  const parent=depth-1;
  graph.records.push({el:attrs(),depth,x:600+i*37,y:200+i*68,parent,v:{title:'A'+i},s:70,l:120});
  paths.push(edge(i,parent));
 }
 if(depth===2)paths.push(edge(3,2,true));
 const lines={...attrs(),firstChild:paths[0],querySelectorAll:()=>paths,
  ownerDocument:{createElementNS:()=>attrs()},
  prepend(guide){
   this.firstChild=guide;
   guide.remove=()=>{this.firstChild=paths[0]};
  }};
 graph.mounted.set(depth,{group:attrs(),lines});
}
const noop=()=>{},toggle=attrs(),light={...attrs(),dataset:{routeIndex:'2'}};
const elements={explore3d:toggle,plane:attrs(),nodes:{...attrs(),querySelectorAll:()=>[light]}};
let frame,scheduled=0;
const ctx={loopMotion:{release:noop,project:noop},seedGraph:graph,limit,SEED:[{}],item:v=>v,app:{...attrs(),clientWidth:800,clientHeight:600},
 read:()=>'2d',save:noop,syncMapGestures:noop,
 $:id=>elements[id]??=attrs(),motion:{enabled:true,move:noop},
 matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>{scheduled++;frame=fn;return scheduled},
 cancelAnimationFrame:noop,cancelClick:noop,refreshMotion:noop,notify:noop};
const mapCode=['network','layout','viewport','render'].map(name=>
 readFileSync(new URL('../src/features/map/'+name+'.js',import.meta.url),'utf8')).join('\n');
const {view,travel,setQuickMap,replace,pan,projectAt}=spanishModule(...Object.keys(ctx),mapCode+'\n'+code+
 '\ngraph=seedGraph;visibleDepth=graph.depth;return {view:explorer3d,travel,setQuickMap,replace:g=>{graph=g},pan:(x,y)=>{tx=x;ty=y;setTransform()},'+
 'projectAt:n=>{level=n;zoom=layerScale(0,n);explorer3d.render()}}')(...Object.values(ctx));
function checkProjection(){
 for(const {group,lines} of graph.mounted.values()){
  assert(!lines.hasAttribute('transform'),'El SVG aún aplica la escala 2D');
  assert(!group.style.transform,'Las portadas aún aplican la escala 2D');
  assert.equal(lines.firstChild.attrs.class,'orbitGuide');
  if(graph.artistTree)assert.equal(lines.firstChild.attrs.d,'');
  else assert.match(lines.firstChild.attrs.d,/^M.*C.*S.*Z$/);
 }
 const positions=graph.records.map(({x,y,el})=>{
  const [,dx,dy]=el.style.transform.match(/translate\(([-.\d]+)px,\s*([-.\d]+)px\)/);
  return [x+Number(dx),y+Number(dy)];
 });
 const center=[graph.center.x,parseFloat(graph.centerEl.style.top)];
 for(const {path,i,j} of edges){
  assert.match(path.attrs.d,/^M[^A-Z]+C[^A-Z]+$/);
  const coords=path.attrs.d.match(/[-.\d]+/g).map(Number);
  const ends=[...coords.slice(0,2),...coords.slice(-2)];
  const expected=[...(positions[j]||center),...positions[i]];
  assert(ends.every((v,n)=>Math.abs(v-expected[n])<.11),'Rama desalineada '+j+' → '+i);
 }
 assert.equal(light.style.offsetPath,'path("'+edges[2].path.attrs.d+'")');
}
function checkFlat(level){
 assert(!view.enabled);
 for(const [depth,{group,lines}] of graph.mounted){
  const s=layerScale(depth,level);
  assert.notEqual(lines.firstChild.attrs.class,'orbitGuide');
  assert.equal(group.style.transform,'scale('+s+')');
  assert.equal(lines.attrs.transform,'translate('+graph.w/2*(1-s)+' '+graph.h/2*(1-s)+') scale('+s+')');
 }
 for(const {path,d} of edges){
  assert.equal(path.attrs.d,d);assert.equal(path.style['--wireAir'],undefined);
 }
 for(const {el} of graph.records)assert.equal(el.style.transform,undefined);
}
travel(2.33);checkFlat(2.33);
toggle.onclick();assert(view.enabled);checkProjection();
const initial=edges[0].path.attrs.d;
view.orbit(74,29);frame();checkProjection();
assert.notEqual(edges[0].path.attrs.d,initial);
view.reset();view.render();checkProjection();
assert.equal(edges[0].path.attrs.d,initial);
travel(1.67,100,-60);checkProjection();
view.orbit(-156,63);frame();checkProjection();
toggle.onclick();checkFlat(1.67);
toggle.onclick();checkProjection();
toggle.onclick();checkFlat(1.67);
console.log('Perspectiva, giro, zoom fraccional, enlaces y regreso al mapa plano correctos.');

test('El paneo 2D reutiliza las curvas hasta que la órbita avanza o se reconstruye una capa',()=>{
 const {path}=edges[0],write=path.setAttribute;
 let writes=0;
 path.setAttribute=function(k,v){if(k==='d')writes++;write.call(this,k,v)};
 try{
  travel(2);
  graph.planetTime=3;
  view.render();
  const first=path.attrs.d;
  assert.equal(writes,1);
  for(let i=0;i<50;i++)pan(i,0);
  travel(2.1);
  assert.equal(writes,1);
  graph.planetTime+=.1;
  view.render();
  assert.equal(writes,2);
  assert.notEqual(path.attrs.d,first);
  const {lines}=graph.mounted.get(2);
  lines.firstChild.remove();
  // showBranches reemplaza también las curvas por las del plano original.
  for(const edge of edges)if(graph.records[edge.i].depth===2)edge.path.setAttribute('d',edge.d);
  view.render();
  assert.equal(writes,3);
  assert.equal(lines.firstChild.attrs.class,'orbitGuide');
 }finally{
  path.setAttribute=write;
  view.clearFlat();delete graph.planetTime;pan(0,0);
 }
});

const orbitLayer=Function(code.split('const explorer3d=')[0]+';return orbitLayer')();
const layout=readFileSync(new URL('../src/features/map/layout.js',import.meta.url),'utf8');
const geometry=Function('limit','innerHeight',layout+';return geometry')(limit,792);
test('Las órbitas 3D son elipsoidales en móvil y escritorio y mantienen el centro fijo',()=>{
 for(const [w,h] of [[320,475],[375,555],[393,739],[430,820],[820,390],[1366,845]]){
  const {cx,cy,size,spots}=geometry(w,h,8);
  const records=spots.map(p=>({...p,depth:0}));
  const net={w,h,center:{x:cx,y:cy,s:size},records,bands:[records.map((_,i)=>i)]};
  const layer=orbitLayer(net,0);
  assert.equal(orbitLayer(net,0),layer);
  assert(layer.rx>0&&layer.ry>0);
  const front=mapCamera(net,1,0,0,0);
  const depths=[];
  for(const [i,v] of layer.orbit){
   const {x,y,z}=v;
   assert(Math.abs(x*x+y*y+z*z-1)<1e-10);
   const r=records[i],q=front.point(r,i),half=r.s*q.size*.5;
   assert(front.rings(0)[0].some(v=>q.x===v.x&&q.y===v.y));
   assert(q.x>=half&&q.x<=w-half&&q.y>=half&&q.y<=h-half);
   assert(Math.abs(q.x-cx)>size/2+half||Math.abs(q.y-cy)>size/2+half);
   depths.push(z);
   for(const [a,b] of [[.75,-.04],[1.55,.4],[3.14,1.4]]){
    const camera=mapCamera(net,1,0,a,b);
    assert.deepEqual(camera.center,front.center);
    const o=camera.point(r,i);
    assert(Math.abs(o.x-q.x)+Math.abs(o.y-q.y)>1);
   }
  }
  assert(Math.min(...depths)<0&&Math.max(...depths)>0);
 }
});
test('Los lazos recorren el arco corto de la órbita, incluso al cruzar la costura o girar el disco',()=>{
 const sample=(curve,t)=>{
  const s=1-t,weights=[s*s*s,3*s*s*t,3*s*t*t,t*t*t];
  const axis=k=>curve.reduce((sum,p,i)=>sum+weights[i]*p[k],0);
  return {x:axis('x'),y:axis('y')};
 };
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 for(const [w,h] of [[393,739],[1366,786]]){
  const records=Array.from({length:12},(_,i)=>{
   const angle=(i-5.5)*Math.PI/6;
   return {depth:0,x:w/2+100*Math.cos(angle),y:h/2+100*Math.sin(angle),s:48};
  });
  const net={w,h,center:{x:w/2,y:h/2},records,bands:[records.map((_,i)=>i)]};
  for(const [start,end,one,two] of [[10,1,11,0],[1,10,0,11],[0,3,1,2]]){
   const wire={};
   let cache;
   for(const [yaw,pitch,shear] of [[0,0],[.8,.3],[.45,Math.PI/2-.24],[2,Math.PI],[.21,.15,.12],[-.1,-.12,-.18]]){
    const cam=mapCamera(net,.73,1,yaw,pitch,shear);
    const node=i=>cam.point(records[i],i);
    const a=node(start),b=node(end),curve=[a,...cam.controls(a,b,wire),b];
    cache??=wire.arc;
    assert.equal(wire.arc,cache);
    assert(distance(sample(curve,1/3),node(one))<1e-8);
    assert(distance(sample(curve,2/3),node(two))<1e-8);
   }
  }
  const cam=mapCamera(net,1,0,0,0);
  const a=cam.point(records[0],0),b=cam.point(records[6],6);
  const arc=[a,...cam.controls(a,b,{}),b];
  // Dos portadas opuestas conservan un pasillo libre alrededor del origen.
  for(let i=0;i<=20;i++)assert(distance(sample(arc,i/20),cam.center)>.18*Math.min(w,h));
 }
});
test('La oscilación diferencial conserva el orden de cada anillo y las portadas siguen sobre su guía',()=>{
 const w=1280,h=800,net={w,h,center:{x:w/2,y:h/2},records:[],bands:[]};
 for(let depth=0;depth<3;depth++){
  net.bands.push(Array.from({length:16},(_,i)=>{
   const a=i*Math.PI/8;
   return net.records.push({x:w/2+320*Math.cos(a),y:h/2+150*Math.sin(a),s:44,depth})-1;
  }));
 }
 const zoom=layerScale(0,2),yaw=.3,pitch=-.24;
 const base=mapCamera(net,zoom,2,yaw,pitch);
 const angle=q=>Math.atan2((q.y-h/2-q.offset)/q.ry,(q.x-w/2)/q.rx);
 const diff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
 for(const shear of [-.22,-.12,.12,.22]){
  const cam=mapCamera(net,zoom,2,yaw,pitch,shear);
  assert.deepEqual(cam.center,base.center);
  const rates=[];
  for(const [depth,ids] of net.bands.entries()){
   const [ring]=cam.rings(depth);
   const shifts=ids.map(i=>{
    const p=net.records[i],q=cam.point(p,i);
    assert(ring.some(v=>v.x===q.x&&v.y===q.y));
    return diff(angle(q),angle(base.point(p,i)));
   });
   assert(Math.max(...shifts)-Math.min(...shifts)>.08);
   rates.push(shifts.reduce((a,b)=>a+b,0)/ids.length);
   for(let i=0;i<ring.length;i++)assert(diff(angle(ring[(i+1)%ring.length]),angle(ring[i]))>0);
  }
  assert(Math.max(...rates)-Math.min(...rates)>.05);
 }
});

test('El giro automático conserva la inclinación y las velocidades al tomar el control manual',()=>{
 travel(2);toggle.onclick();
 const revision=view.revision;
 const curves=()=>edges.map(e=>e.path.attrs.d);
 const initial=curves();
 const compare=(level,yaw,pitch,shear)=>{
  checkProjection();
  const cam=mapCamera(graph,layerScale(0,level),level,yaw,pitch,shear);
  for(const {path,i} of edges){
   const [x,y]=path.attrs.d.match(/[-.\d]+/g).slice(-2).map(Number);
   const q=cam.point(graph.records[i],i);
   assert(Math.hypot(x-q.x,y-q.y)<.08);
  }
 };
 try{
  view.drift(0,0,.12);
  compare(2,0,0,.12);
  assert.notDeepEqual(curves(),initial);
  const before=curves();
  view.drift(.2,-.15,-.03,false);
  assert.deepEqual(curves(),before);
  travel(2.16);
  compare(2.16,.2,-.15,.09);
  assert.equal(view.revision,revision);
  view.orbit(12,-9);frame();
  compare(2.16,.2+12*Math.PI/600,-.15+9*Math.PI/600,.09);
  assert.equal(view.revision,revision+1);
  view.reset();travel(2);
  assert.deepEqual(curves(),initial);
  view.drift(.13,.12,-.1);
  toggle.onclick();toggle.onclick();
  assert.deepEqual(curves(),initial);
 }finally{
  if(view.enabled)toggle.onclick();
  travel(2);
 }
});
test('En un álbum cada sugerencia comparte la dirección de su pista al girar',()=>{
 const net={disc:true,w:400,h:720,center:{x:200,y:315},
   records:[{depth:0,x:120,y:180,s:30,number:1},{depth:0,x:280,y:460,s:30,number:2},
     {depth:0,x:86,y:140,s:42,suggestion:true,parent:0}],bands:[[0,1,2]]};
 const {shift}=orbitLayer(net,0);
 for(const yaw of [0,.27,1.21]){
  const camera=mapCamera(net,1,0,yaw,.4);
  const p=camera.point(net.records[0],0),q=camera.point(net.records[2],2);
  const [outer,inner]=camera.rings(0);
  assert(inner.some(v=>v.x===p.x&&v.y===p.y));
  assert(outer.some(v=>v.x===q.x&&v.y===q.y));
  assert.equal(p.z,q.z);
  assert(Math.abs((p.x-200)/(q.x-200)-.625)<1e-8);
  assert(Math.abs((p.y-315-shift)/(q.y-315-shift)-.625)<1e-8);
 }
});
test('El árbol de artista conserva las filas frontales, no dibuja anillos y mantiene relieve de canto',()=>{
 for(const [w,h] of [[375,590],[1366,820]]){
  const center={x:w/2,y:.16*h};
  const records=Array.from({length:10},(_,i)=>{
   const rank=i+1,row=Math.floor(Math.log2(rank)),n=2**row;
   return {x:w*(rank-n+.5)/n,y:h*(.33+.17*row),depth:0,rank,parent:Math.floor(rank/2)-1};
  });
  records.push({x:.93*w,y:.69*h,depth:1,parent:6});
  const net={artistTree:true,w,h,center,records};
  for(const level of [0,1.35,3]){
   const zoom=layerScale(0,level),front=mapCamera(net,zoom,level,0,0);
   assert.deepEqual(front.rings(0),[]);
   assert.deepEqual(front.rings(1),[]);
   for(const [i,p] of records.entries()){
    const q=front.point(p,i),k=layerScale(p.depth,level);
    assert(Math.abs(q.x-(w/2+k*(p.x-w/2)))<1e-8);
    assert(Math.abs(q.y-(h/2+k*(p.y-h/2)))<1e-8);
   }
  }
  for(const [yaw,pitch] of [[0,Math.PI/2],[Math.PI/2,0],[-Math.PI/2,-Math.PI/2]]){
   const view=mapCamera(net,1,0,yaw,pitch);
   const points=records.slice(0,10).map((p,i)=>view.point(p,i));
   const span=k=>Math.max(...points.map(q=>q[k]))-Math.min(...points.map(q=>q[k]));
   assert(span('x')>.25*w&&span('y')>.25*h);
   assert(points.every(q=>Number.isFinite(q.x+q.y+q.z+q.size)&&q.size>0));
   assert.equal(view.center.y,center.y);
  }
 }
});
test('El giro y el zoom mantienen unidas las ramas del árbol y suprimen las guías circulares',()=>{
 graph.artistTree=true;graph.records[0].rank=1;
 try{
  travel(2);toggle.onclick();checkProjection();
  view.orbit(190,-245);frame();checkProjection();
  travel(2.24);checkProjection();
 }finally{
  if(view.enabled)toggle.onclick();
  delete graph.artistTree;delete graph.records[0].rank;
 }
 checkFlat(2.24);
});
test('Pellizcar en 3D conserva los enlaces sin redibujar cada trayectoria ni medir títulos',()=>{
 travel(2.03);toggle.onclick();checkProjection();
 const oldTransforms=graph.records.map(r=>r.el.style.transform);
 const oldCurves=edges.map(e=>e.path.attrs.d);
 const orbits=()=>Array.from(graph.mounted.values(),m=>m.lines.firstChild.attrs.d);
 const oldOrbits=orbits();
 const projected=mapCamera(graph,layerScale(0,2.31),2.31,0,0);
 let measured=0;
 graph.measure={measureText:()=>{measured++;return {width:43}}};
 setQuickMap(true);
 for(const t of [2.1,2.15,2.24,2.31]){
  travel(t);frame();
  assert.deepEqual(edges.map(e=>e.path.attrs.d),oldCurves);
  assert.deepEqual(orbits(),oldOrbits);
  assert.deepEqual(graph.records.map(r=>r.el.style.transform),oldTransforms);
 }
 assert.equal(measured,0);
 for(const [depth,{lines,group}] of graph.mounted){
  const [dx,dy,k]=lines.attrs.transform.match(/[-.\d]+/g).map(Number);
  assert(!group.style.transform);
  const [htmlDy,htmlK]=elements.nodes.style.transform.match(/[-.\d]+/g).map(Number);
  assert.equal(k,htmlK);
  assert(Math.abs(dy-htmlDy-graph.h/2*(1-k))<1e-7);
  for(const i of graph.bands[depth]){
   const q=projected.point(graph.records[i],i);
   const [x,y]=edges[i].path.attrs.d.match(/[-.\d]+/g).slice(-2).map(Number);
   assert(Math.abs(x*k+dx-q.x)<.11&&Math.abs(y*k+dy-q.y)<.11);
  }
 }
 setQuickMap(false);checkProjection();
 toggle.onclick();checkFlat(2.31);
});

test('Soltar un giro táctil recupera el detalle sin volver a escribir las trayectorias ya proyectadas',()=>{
 travel(2);toggle.onclick();checkProjection();
 const methods=edges.map(e=>e.path.setAttribute);
 let writes=0;
 for(const [i,{path}] of edges.entries())path.setAttribute=function(k,v){
  if(k==='d')writes++;
  methods[i].call(this,k,v);
 };
 try{
  setQuickMap(true);
  view.orbit(93,137);frame();
  assert.equal(writes,edges.length);
  setQuickMap(false);
  assert.equal(writes,edges.length);
  checkProjection();
 }finally{
  edges.forEach(({path},i)=>path.setAttribute=methods[i]);
  toggle.onclick();checkFlat(2);
 }
});

test('Los brazos se distinguen en cada cara y su orientación se invierte al dar la vuelta',()=>{
 for(const [w,h] of [[393,739],[1366,786]]){
  const g=geometry(w,h,8),n=g.spots.length;
  const net={w,h,center:{x:g.cx,y:g.cy,s:g.size},bands:[],records:[]};
  for(let depth=0;depth<4;depth++){
   net.bands.push(g.spots.map(p=>{
    const i=net.records.length;
    net.records.push({...p,s:depth?Math.round(p.s*.5):p.s,depth,parent:depth?i-n:-1});
    return i;
   }));
  }
  for(const side of [1,-1])for(let j=0;j<64;j++){
   const yaw=Math.PI*j/32,pitch=(side===1?0:Math.PI)-.24+.35*Math.sin(1.7*j);
   const cam=mapCamera(net,layerScale(0,3),3,yaw,pitch);
   const points=net.records.map((p,i)=>{
    const q=cam.point(p,i);
    return {x:q.x-w/2,y:q.y-h/2,r:q.size*p.s/2};
   });
   for(const [i,a] of points.entries()){
    // Tanto en la cara delantera como en la trasera se conserva la espiral.
    for(let k=0;k<i;k++){
     const b=points[k];
     assert(Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))>a.r+b.r);
    }
    if(i>=n){
     const parent=points[net.records[i].parent];
     assert((parent.x*a.y-parent.y*a.x)*side>0);
     assert(Math.hypot(a.x/w,a.y/h)>Math.hypot(parent.x/w,parent.y/h));
    }
   }
  }
 }
});

test('Ambos polos conservan grosor, proyección de los arcos y continuidad en cada vuelta',()=>{
 for(const [w,h] of [[375,555],[393,739],[1366,786]]){
  const g=geometry(w,h,8);
  const net={w,h,center:{y:g.cy},records:g.spots.map(s=>({...s,depth:0})),bands:[g.spots.map((_,i)=>i)]};
  for(const side of [1,-1])for(let j=0;j<64;j++){
   const yaw=Math.PI*j/32,pitch=side*Math.PI*.5-.24;
   const cam=mapCamera(net,1,0,yaw,pitch);
   const turn=mapCamera(net,1,0,yaw+side*Math.PI*2,pitch-side*Math.PI*2);
   const points=net.records.map((r,i)=>cam.point(r,i));
   const y=points.map(p=>p.y);
   assert(Math.max(...y)-Math.min(...y)>.15*h);
   const [ring]=cam.rings(0);
   for(const [i,q] of points.entries()){
    assert(ring.some(v=>q.x===v.x&&q.y===v.y));
    const other=turn.point(net.records[i],i);
    assert(Math.hypot(q.x-other.x,q.y-other.y)<1e-8);
   }
  }
 }
});

test('La nitidez de las portadas cae por delante y por detrás del plano de enfoque',()=>{
 const field=Function('limit',code.split('const explorer3d=')[0]+';return depthOfField')(limit);
 assert.equal(field(0),0);
 for(const sign of [-1,1]){
  assert.equal(field(sign*.2),0);
  assert(field(sign*.35)>0&&field(sign*.35)<field(sign*.65));
  assert(field(sign*.65)<field(sign*.9));
  assert.equal(field(sign*1.2),1);
 }
 travel(2);toggle.onclick();
 const extremes=graph.records.slice(2);
 const intensity=p=>Number(p.el.style['--defocus']||0);
 assert(extremes.every(p=>intensity(p)<.25));
 view.orbit(0,-250);frame();
 assert(extremes.every(p=>intensity(p)>.75&&p.el.classList.contains('outOfFocus')));
 const blur=extremes.map(intensity);
 pan(45,22);assert.deepEqual(extremes.map(intensity),blur);
 pan(0,0);toggle.onclick();
 assert(graph.records.every(p=>!intensity(p)&&!p.el.classList.contains('outOfFocus')));
});

test('Las ramas secundarias pierden intensidad al comprimirse y la estrella dorada queda a plena intensidad',()=>{
 travel(2);
 const values=()=>Array.from(graph.mounted.values(),({lines})=>+lines.style['--bandLight']);
 for(const space of [false,true]){
  if(space)toggle.onclick();
  const [inner,mid,outer]=values();
  assert(inner<mid&&mid<outer&&outer===1);
  travel(2.3);
  assert(values()[0]<inner&&values()[2]<outer);
  travel(2);
  if(space)toggle.onclick();
 }
 const css=readFileSync(new URL('../src/features/map/network.css',import.meta.url),'utf8');
 assert.match(css,/\.wire\.indirect,\s*\.branch\s*\{\s*--falloff: calc\(var\(--indirectLight.*--bandLight/);
 assert.match(css,/stroke-opacity: calc\(var\(--alpha\).*--wireLight.*--falloff, 1/);
 assert.match(css,/\.wire\.best \.route \{[^}]*stroke-opacity: 1/);
});

test('Al 21 % y al alejarse más, hasta las conexiones débiles conservan trazo y contraste en 2D y 3D',()=>{
 const appearance=Function('limit',layout+';return wireAppearance')(limit);
 const direct=appearance({score:0},false,false);
 const indirect=appearance({score:0},true,false);
 const css=readFileSync(new URL('../src/features/map/network.css',import.meta.url),'utf8');
 assert.match(css,/--falloff: calc\(1.35 - .35 \* var\(--wireLight/);
 assert.match(css,/#plane\.deep:not\(\.spaceView\) \.band \.node\.best \{ z-index: 2600/);
 assert.match(css,/#plane\.deep:not\(\.spaceView\) \.band:has\(\.node\.best\)/);
 graph.awaiting=true;graph.inheritedLevel=7;
 try{
  for(const space of [false,true]){
   if(space)toggle.onclick();
   for(const z of [.21,.115]){
    travel(Math.log(z)/Math.log(.73));
    const style=elements.wires.style,light=+style['--wireLight'],scale=+style['--wireScale'];
    const inner=+graph.mounted.get(0).lines.style['--bandLight'];
    assert(direct.width*scale>1.6);
    assert(indirect.width*scale>1);
    for(let i=0;i<(space?12:1);i++){
     if(space){view.orbit(43,103);frame()}
     const air=edges.map(({path})=>Number(path.style['--wireAir']??1));
     const center=direct.opacity*light*(1.35-.35*light)*air[0];
     const outer=indirect.opacity*light*style['--indirectLight']*inner*air[1];
     assert(center>.45&&outer>.16&&center>outer*1.8);
    }
   }
  }
 }finally{
  if(view.enabled)toggle.onclick();
  delete graph.awaiting;delete graph.inheritedLevel;
  travel(2);
 }
});

test('Un lazo directo débil supera al secundario más fuerte incluso en la misma capa y al rotar en 3D',()=>{
 const source=readFileSync(new URL('../src/features/map/layout.js',import.meta.url),'utf8');
 const routes=Function('limit','projectPoint',source+';return routes')(limit,(_,p)=>p);
 const direct={parent:-1,depth:0,x:620,y:250,score:0};
 const indirect={parent:0,depth:0,x:700,y:380,score:24};
 const tree={...graph,atlas:{kind:'artists'},records:[direct,indirect]};
 for(const depth of [0,1]){
  indirect.depth=depth;
  const markup=routes(tree,[0,1]);
  assert.match(markup,/class="wire" data-line="0"/);
  assert.match(markup,/class="wire indirect" data-line="1"/);
  const [[w1,a1],[w2,a2]]=[...markup.matchAll(/--weight:([\d.]+);--alpha:([\d.]+)/g)].map(m=>m.slice(1).map(Number));
  assert(w1>w2&&a1>a2);
  travel(2);toggle.onclick();
  for(let i=0;i<12;i++){
   view.orbit(75,95);frame();
   const air=edges.map(({path})=>+path.style['--wireAir']);
   assert(a1*air[0]>a2*air[1]);
  }
  toggle.onclick();
 }
});

test('La rotación vertical no tiene topes, cambia la opacidad y sobrevive al redibujo de la misma raíz',()=>{
 const angles=[];
 ctx.motion.orient=(...v)=>angles.push(v);
 const opacity=()=>graph.records.map(r=>+r.el.style['--air']);
 travel(2);toggle.onclick();
 const original=opacity(),before=graph.mounted.get(0).lines.firstChild.attrs.d;
 assert(original.every(v=>v>=.46&&v<=1));
 assert(original.some(v=>v===1));
 // Variar únicamente la cámara mantiene las tres capas montadas durante
 // la prueba. Acercar la misma escena no atenúa las portadas.
 for(const level of [1,0,-1,-4]){
  projectAt(level);assert.deepEqual(opacity(),original);
 }
 travel(2);
 view.orbit(0,-600);frame();checkProjection();
 assert(Math.abs(angles.at(-1)[1]-Math.PI)<1e-8);
 assert.notDeepEqual(opacity(),original);
 assert.notEqual(graph.mounted.get(0).lines.firstChild.attrs.d,before);
 replace({...graph});view.render();
 assert(Math.abs(angles.at(-1)[1]-Math.PI)<1e-8);
 view.orbit(0,1200);frame();checkProjection();
 assert(Math.abs(angles.at(-1)[1]+Math.PI)<1e-8);
 view.orbit(0,600);frame();checkProjection();
 assert.deepEqual(opacity(),original);
 replace(graph);toggle.onclick();checkFlat(2);
});

test('El paneo no vuelve a crear los trazos y las capas exteriores conservan portadas de tamaño manejable',()=>{
 travel(2);toggle.onclick();checkProjection();
 const paths=[...edges.map(e=>e.path),...Array.from(graph.mounted.values(),m=>m.lines.firstChild)];
 const methods=paths.map(p=>p.setAttribute);
 let writes=0;
 for(const path of paths)path.setAttribute=()=>writes++;
 try{
  pan(62,-27);checkProjection();
  assert.match(elements.plane.style.transform,/translate\(62px,-27px\)/);
  pan(0,0);
  assert.equal(writes,0);
 }finally{
  paths.forEach((p,i)=>p.setAttribute=methods[i]);
  toggle.onclick();checkFlat(2);
 }
 const remote=mapCamera(graph,1,0,.1,.01).point(graph.records[3],3);
 assert(remote.size<1.6);
});

test('El zoom conserva la profundidad sin reescribir opacidades ni registrar un giro',()=>{
 travel(2);toggle.onclick();
 const revision=view.revision;
 const styles=[...graph.records.map(p=>p.el.style),...edges.map(e=>e.path.style)];
 const set=styles.map(style=>style.setProperty);
 let writes=0;
 for(const [i,style] of styles.entries())style.setProperty=function(k,v){
  if(k==='--air'||k==='--wireAir')writes++;
  set[i].call(this,k,v);
 };
 try{
  for(const step of [2.1,2.2,2.3,2])travel(step);
  assert.equal(writes,0);
  assert.equal(view.revision,revision);
  view.orbit(100,200);frame();
  assert(writes>0);
  assert(view.revision>revision);
 }finally{
  styles.forEach((style,i)=>style.setProperty=set[i]);
  toggle.onclick();checkFlat(2);
 }
});

test('La orientación del fondo sigue al mapa y se restablece al volver a 2D',()=>{
 const angles=[];
 ctx.motion.orient=(...coords)=>angles.push(coords);
 travel(2);toggle.onclick();
 assert.deepEqual(angles.at(-1),[0,0,layerScale(0,2)]);
 view.orbit(122,-30);frame();
 const [yaw,pitch]=angles.at(-1);
 assert(yaw>0&&pitch>0);
 travel(2.1);
 assert.deepEqual(angles.at(-1),[yaw,pitch,layerScale(0,2.1)]);
 toggle.onclick();
 assert.deepEqual(angles.at(-1),[0,0,1]);
});

test('Un cuadro agrupa ráfagas del trackpad, incluso con escala y giro simultáneos',()=>{
 travel(2);
 const before=scheduled;
 for(let i=1;i<=80;i++)travel(2+i*.002,0,0,true);
 assert.equal(scheduled,before+1);
 checkFlat(2);
 frame();checkFlat(2.16);
 toggle.onclick();
 const d=edges[0].path.attrs.d;
 for(let i=1;i<=80;i++){
  view.orbit(.45,.38);
  travel(2.16+i*.002,0,0,true);
 }
 assert.equal(scheduled,before+2);
 assert.equal(edges[0].path.attrs.d,d);
 frame();checkProjection();
 assert.notEqual(edges[0].path.attrs.d,d);
 toggle.onclick();checkFlat(2.16+80*.002);
});

test('Desplazar el plano no reescribe las matrices SVG de las capas visibles',()=>{
 travel(2);
 const layers=Array.from(graph.mounted.values(),v=>v.lines);
 const original=layers.map(el=>el.setAttribute);
 let writes=0;
 layers.forEach(el=>el.setAttribute=()=>writes++);
 try{
  for(let i=1;i<=36;i++)pan(i*2,i/2);
  pan(0,0);
  assert.equal(writes,0);
  checkFlat(2);
 }finally{
  layers.forEach((el,i)=>el.setAttribute=original[i]);
 }
});

test('Durante el arrastre táctil en 3D no se miden títulos ni se reconstruyen órbitas al desplazar',()=>{
 travel(2);toggle.onclick();
 const layers=Array.from(graph.mounted.values(),v=>v.lines);
 const original=layers.map(el=>el.setAttribute);
 let writes=0;
 layers.forEach(el=>el.setAttribute=()=>writes++);
 try{
  setQuickMap(true);
  for(let i=1;i<=36;i++)pan(i*2,i/2);
  assert.equal(writes,0);
  checkProjection();
 }finally{
  layers.forEach((el,i)=>el.setAttribute=original[i]);
  setQuickMap(false);
  pan(0,0);
  toggle.onclick();
 }
});

test('En un giro denso las curvas secundarias comparten el SVG y se restauran al soltar',()=>{
 const {lines}=graph.mounted.get(2),paths=lines.querySelectorAll();
 const previous=[paths.length,edges.length,graph.records.length,graph.bands[2].length];
 try{
  for(let i=4;i<9;i++){
   graph.bands[2].push(i);
   graph.records.push({el:attrs(),depth:2,x:100+i*40,y:120+i*15,parent:1,v:{title:'B'+i},s:50,l:100});
   paths.push(edge(i,1));
  }
  travel(2);toggle.onclick();checkProjection();
  setQuickMap(true);view.orbit(170,54);frame();
  assert.equal(lines.firstChild.attrs.class,'movingRoutes');
  const grouped=lines.firstChild.attrs.d.match(/M[^M]+/g);
  assert.equal(grouped.length,graph.bands[2].length);
  setQuickMap(false);checkProjection();
  assert.deepEqual(grouped,paths.filter(p=>!p.hasAttribute('data-between')).map(p=>p.attrs.d));
 }finally{
  setQuickMap(false);
  if(view.enabled)toggle.onclick();
  [paths.length,edges.length,graph.records.length,graph.bands[2].length]=previous;
 }
});

const {advanceTilt,initialTilt}=Function('limit',code.split('const explorer3d=')[0]+
 ';return {advanceTilt,initialTilt}')(limit);
const tiltLimit=35*Math.PI/180;

test('La cámara automática frena a 35 grados a ambos lados sin acumular inclinación',()=>{
 for(const h of [380,440,739,820]){
  const state={};
  let angle=initialTilt(h),low=angle,high=angle;
  for(let i=0;i<12000;i++){
   const seconds=i%3===0?.015:.045;
   const next=advanceTilt(state,angle,seconds);
   assert(Math.abs(next)<=tiltLimit);
   assert(Math.abs(next-angle)<=.083*seconds);
   if(Math.abs(angle)>tiltLimit-.001)assert(Math.abs(next-angle)<.007*seconds);
   low=Math.min(low,next);high=Math.max(high,next);angle=next;
  }
  assert(low < -tiltLimit+.00001 && high > tiltLimit-.00001);
 }
});

test('Al soltar una vista manual muy inclinada la cámara vuelve suavemente al intervalo',()=>{
 for(const sign of [-1,1]){
  const state={};
  let angle=sign*1.48;
  for(let i=0;i<160;i++){
   const next=advanceTilt(state,angle,.02);
   if(Math.abs(angle)>tiltLimit)assert(Math.abs(next)<Math.abs(angle));
   assert(Math.abs(next-angle)<.014);
   angle=next;
  }
  assert(Math.abs(angle)<tiltLimit);
 }
});

test('Tras un giro manual al reverso la animación no vuelve a pasar de canto',()=>{
 const original=ctx.motion.orient;
 let angle;
 ctx.motion.orient=(_,pitch)=>{angle=initialTilt(graph.h)+pitch};
 travel(2);toggle.onclick();
 try{
  view.orbit(0,-330);frame();
  assert(angle>Math.PI/2);
  let low=Infinity,high=-Infinity;
  for(let i=0;i<520;i++){
   view.drift(.001,0,0,true,.1);
   assert(angle>Math.PI/2);
   if(i>15){
    const tilt=angle-Math.PI;
    assert(Math.abs(tilt)<=tiltLimit+1e-10);
    low=Math.min(low,tilt);high=Math.max(high,tilt);
   }
  }
  assert(low < -tiltLimit+.0001 && high > tiltLimit-.0001);
 }finally{
  toggle.onclick();ctx.motion.orient=original;
 }
});

test('Hay cruces por delante y por detrás con el mapa abierto en móvil y escritorio',()=>{
 for(const [w,h] of [[393,440],[393,739],[1366,820]]){
  const g=geometry(w,h,8),records=g.spots.map(p=>({...p,depth:0}));
  const net={w,h,g,center:{x:g.cx,y:g.cy,s:g.size},records,bands:[records.map((_,i)=>i)]};
  const sides=new Set(),state={};
  let tilt=initialTilt(h);
  for(let j=0;j<=480;j++){
   net.planetTime=j/10;
   const phase=net.planetTime*Math.PI/60;
   if(j)tilt=advanceTilt(state,tilt,.1);
   const cam=mapCamera(net,1,0,.12*Math.sin(phase),tilt-initialTilt(h),.07*Math.sin(1.25*phase));
   const points=records.map((p,i)=>cam.point(p,i));
   const ys=points.map(q=>q.y);
   assert(Math.max(...ys)-Math.min(...ys)>g.size*.8);
   for(const q of points){
    if(Math.hypot(q.x-g.cx,q.y-g.cy)<g.size/2)sides.add(Math.sign(q.z));
   }
  }
  assert.deepEqual(sides,new Set([1,-1]),w+' × '+h);
 }
});

test('Cada planeta cambia de lado respecto al centro incluso durante el arrastre',()=>{
 const css=readFileSync(new URL('../src/features/explore3d/explore3d.css',import.meta.url),'utf8');
 const center=Number(css.match(/#plane\.spaceView \.node\.center\s*\{\s*z-index:\s*(\d+)/)[1]);
 travel(2);toggle.onclick();
 try{
  for(const quick of [false,true]){
   setQuickMap(quick);
   const sides=new Set();
   for(let n=0;n<48;n++){
    const angle=n*Math.PI/24;
    view.reset();view.drift(angle,1.3);
    const cam=mapCamera(graph,layerScale(0,2),2,angle,1.3);
    for(const [i,p] of graph.records.entries()){
     const q=cam.point(p,i),order=Number(p.el.style.zIndex);
     assert(q.z>0?order>center:order<center);
     if(Math.hypot(q.x-cam.center.x,q.y-cam.center.y)<graph.center.s*layerScale(0,2)/2){
      sides.add(Math.sign(q.z));
      if(!quick&&q.z<0)assert(p.el.classList.contains('behind3d'));
     }
    }
   }
   assert.deepEqual(sides,new Set([1,-1]));
  }
 }finally{setQuickMap(false);toggle.onclick()}
});

test('La distancia proyectada y el tamaño de cada portada siguen el zoom de la cámara',()=>{
 for(const [w,h] of [[393,440],[393,739],[1024,768],[1366,820]]){
  const g=geometry(w,h,8),records=g.spots.map(p=>({...p,depth:0}));
  const net={w,h,g,center:{x:g.cx,y:g.cy,s:g.size},records,bands:[records.map((_,i)=>i)],planetTime:5};
  // Congelar la rotación para aislar el desplazamiento causado por la cámara.
  const project=zoom=>{
   const level=Math.log(zoom)/Math.log(.73),cam=mapCamera(net,zoom,level,.1,.2,.03);
   return records.map((p,i)=>{
    const q=cam.point(p,i);
    return {radius:Math.hypot(q.x-cam.center.x,q.y-cam.center.y),size:q.size};
   });
  };
  const start=project(1);
  assert(start.length);
  for(const zoom of [.95,.8,.65,.8,.95,1]){
   for(const [i,q] of project(zoom).entries()){
    assert(Math.abs(q.radius-start[i].radius*zoom)<1e-6);
    assert(Math.abs(q.size-start[i].size*zoom)<1e-6);
   }
  }
 }
});

test('El relevo conserva la orientación 3D y la navegación normal vuelve al ángulo inicial',()=>{
 const original=ctx.motion.orient;
 let pose;
 ctx.motion.orient=(yaw,pitch)=>{pose=[yaw,pitch]};
 travel(2);toggle.onclick();
 try{
  view.drift(.12,.09,.05,true,.15);
  const before=pose;
  assert.notEqual(before[0],0);
  const next={...graph,root:{title:'Destino'},carryOrbit:true};
  replace(next);view.render();
  assert.deepEqual(pose,before);
  replace(graph);view.render();
  assert.deepEqual(pose,[0,0]);
 }finally{replace(graph);toggle.onclick();ctx.motion.orient=original}
});

test('El mapa de canciones aprovecha los laterales del portátil sin cortar los títulos junto al video',()=>{
 for(const [w,h] of [[1280,430],[1366,478],[1440,520]]){
  const g=geometry(w,h,8),records=g.spots.map(p=>({...p,depth:0}));
  assert.equal(records.length,6);
  const camera=mapCamera({w,h,center:{x:g.cx,y:g.cy,s:g.size},records,bands:[records.map((_,i)=>i)]},1,0,0,0);
  records.forEach((p,i)=>{
   const q=camera.point(p,i);
   assert(p.y+p.s/2+50<h);
   assert(q.y+q.size*p.s/2+50<h);
  });
 }
});

test('Bachata con tres ramas deja libre la columna de Canciones en el encuadre inicial',()=>{
 for(const [w,h] of [[1280,430],[1024,478],[768,734],[1440,842]]){
  const records=[[.27,.22],[.73,.22],[.11,.47]].map(([x,y],i)=>({
   x:w*x,y:h*y,s:Math.round(h*.14),depth:0,score:3-i,reach:1-i*.075
  }));
  const net={w,h,center:{x:w/2,y:h*.42},atlas:{kind:'genres'},records,bands:[[0,1,2]]};
  const camera=mapCamera(net,1,0,0,0);
  records.forEach((p,i)=>{
   const q=camera.point(p,i);
   assert(Math.abs(q.x-w/2)>q.size*p.s/2+72);
   assert(q.y+q.size*p.s/2+50<h);
  });
 }
});
