import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../src/features/map/'+file+'.js',import.meta.url),'utf8');
function camera(space){
 const app={clientWidth:430,clientHeight:856};
 const root={id:1,t:'First',a:{i:1}},other={id:2,t:'Second',a:{i:2}};
 const labels=new Map();
 const element=()=>({blur(){},style:{setProperty(){}},classList:{toggle(){}},hidden:true});
 const env={app,root,other,item:()=>root,SEED:[{}],$:id=>{if(!labels.has(id))labels.set(id,element());return labels.get(id)},
  previousNode:()=>null,weights:{},cancelClick(){},closeSearch(){},dismiss(){},pack:v=>v,save(){},
  keepOrigin:(v,list)=>list,related:()=>[],motion:{enabled:false},explorer3d:{enabled:space,render(){},reset(){}},
  levelFor:s=>Math.log(s)/Math.log(.73),layerScale:(a,b)=>.73**(b-a),retained:6,limit:(x,l,h)=>Math.min(h,Math.max(l,x)),
  tr:es=>es,showBranches(){},opening:null,suggestionCache:null,recent:[]};
 return Function(...Object.keys(env),[read('viewport'),read('navigation'),read('history'),`
 function draw(_,depth,stored){
  graph=stored||{w:app.clientWidth,h:app.clientHeight,mounted:new Map()};visibleDepth=Math.max(0,Math.floor(level+.56));setTransform();
 }
 go(root);
 return {set(n){level=n;tx=32;ty=15;setTransform()},jump(){go(other,true,null,false,root)},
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
