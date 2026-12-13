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
const graph={w:800,h:600,center:{x:400,y:265,s:100},centerEl:attrs(),controls:[],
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
 const lines={...attrs(),firstChild:paths[0],querySelectorAll:()=>paths};
 graph.mounted.set(depth,{group:attrs(),lines});
}
const noop=()=>{},toggle=attrs(),light={...attrs(),dataset:{routeIndex:'2'}};
const elements={explore3d:toggle,plane:attrs(),nodes:{querySelectorAll:()=>[light]}};
let frame;
const ctx={loopMotion:{release:noop,project:noop},seedGraph:graph,limit,SEED:[{}],item:v=>v,app:{...attrs(),clientWidth:800,clientHeight:600},
 $:id=>elements[id]??=attrs(),motion:{enabled:true,move:noop},
 matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>{frame=fn;return 1},
 cancelAnimationFrame:noop,cancelClick:noop,refreshMotion:noop,notify:noop};
const mapCode=['network','viewport','render'].map(name=>
 readFileSync(new URL('../src/features/map/'+name+'.js',import.meta.url),'utf8')).join('\n');
const {view,travel}=Function(...Object.keys(ctx),mapCode+'\n'+code+
 '\ngraph=seedGraph;visibleDepth=graph.depth;return {view:explorer3d,travel}')(...Object.values(ctx));
function checkProjection(){
 for(const {group,lines} of graph.mounted.values()){
  assert(!lines.hasAttribute('transform'),'El SVG aún aplica la escala 2D');
  assert(!group.style.transform,'Las portadas aún aplican la escala 2D');
 }
 const positions=graph.records.map(({x,y,el})=>{
  const [,dx,dy]=el.style.transform.match(/translate\(([-.\d]+)px,\s*([-.\d]+)px\)/);
  return [x+Number(dx),y+Number(dy)];
 });
 const center=[graph.center.x,parseFloat(graph.centerEl.style.top)];
 for(const {path,i,j} of edges){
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
  assert.equal(group.style.transform,'scale('+s+')');
  assert.equal(lines.attrs.transform,'translate('+graph.w/2*(1-s)+' '+graph.h/2*(1-s)+') scale('+s+')');
 }
 for(const {path,d} of edges)assert.equal(path.attrs.d,d);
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
