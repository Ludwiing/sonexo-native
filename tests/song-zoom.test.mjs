import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../src/features/map/'+file+'.js',import.meta.url),'utf8');
function camera(space){
 const app={clientWidth:430,clientHeight:856};
 const root={id:1,t:'First',a:{i:1}},other={id:2,t:'Second',a:{i:2}};
 const labels=new Map(),picked=new Set();
 let frame;
 const art={getBoundingClientRect:()=>({left:180,top:360,width:60,height:60}),animate:frames=>{frame=frames[0]}};
 const element=()=>({blur(){},style:{setProperty(){}},classList:{toggle(){}},hidden:true,querySelector:()=>art});
 const env={app,root,other,picked,flight:()=>frame,item:()=>root,SEED:[{}],$:id=>{if(!labels.has(id))labels.set(id,element());return labels.get(id)},
  previousNode:()=>null,weights:{},cancelClick(){},closeSearch(){},dismiss(){},pack:v=>v,save(){},
  keepOrigin:(v,list)=>list,related:()=>[],motion:{enabled:false,move(){}},explorer3d:{enabled:space,render(){},reset(){}},
  levelFor:s=>Math.log(s)/Math.log(.73),layerScale:(a,b)=>.73**(b-a),retained:6,limit:(x,l,h)=>Math.min(h,Math.max(l,x)),
  tr:es=>es,showBranches(){},opening:null,suggestionCache:null,recent:[]};
 return Function(...Object.keys(env),[read('viewport'),read('navigation'),read('history'),`
 function draw(_,depth,stored){
  graph=stored||{w:app.clientWidth,h:app.clientHeight,mounted:new Map()};graph.centerEl={classList:picked};
  visibleDepth=Math.max(0,Math.floor(level+.56));setTransform();
 }
 go(root);
 return {picked,flight,set(n){level=n;tx=32;ty=15;setTransform()},jump(start){motion.enabled=!!start;go(other,true,start,false,root)},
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
