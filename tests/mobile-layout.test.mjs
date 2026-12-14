import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=file=>readFileSync(new URL('../src/features/'+file,import.meta.url),'utf8');
const sources=[read('map/layout.js'),read('map/network.js'),read('map/album.js'),
 read('explore3d/explore3d.js').split('const explorer3d=')[0]];
const {geometry,chartRoot,albumLayout,mapCamera}=Function('limit','matchMedia','innerHeight',
 sources.join('\n')+'\nreturn {geometry,chartRoot,albumLayout,mapCamera}')(
 (x,min,max)=>Math.max(min,Math.min(max,x)),()=>({matches:false}),844);

function checkFront(net,controls){
 const {w,h,records,center}=net;
 net.bands=[records.map((_,i)=>i)];
 const camera=mapCamera(net,1,0,0,0);
 const rings=camera.rings(0).flat();
 for(const [i,p] of records.entries()){
  const projected=camera.point(p,i);
  assert(rings.some(q=>q.x===projected.x&&q.y===projected.y));
  for(const {x,y,size=1} of [p,projected]){
   const r=p.s*size/2,dx=Math.abs(x-center.x);
   const context=JSON.stringify({w,h,i,x,y,r,center,controls});
   assert(x>=r&&x<=w-r&&y>=r&&y<=h-r,context);
   assert(dx>=center.s/2+r||Math.abs(y-center.y)>=center.s/2+r,context);
   if(controls){
    assert(y+r<=controls.top||y-r>=controls.bottom||dx>=controls.width/2+r,context);
   }
  }
 }
}
test('El video deja libres la portada y las seis acciones en las dos vistas del teléfono',()=>{
 for(const [w,h] of [[320,100],[320,111],[375,196],[392,213],[498,220],[375,260],[667,275],
  [390,364],[320,394],[430,436],[320,460],[375,500],[375,553],[390,660],[430,818]]){
  for(const n of [1,2,3,4,5,8]){
   const rows=Array.from({length:n},(_,i)=>({score:n-i})),g=geometry(w,h,n);
   assert.equal(g.spots.length,Math.min(n,h<260?2:h>=580&&w>=346?6:4));
   const top=g.cy+g.size/2+(h<128?8:h<320?34:h<500?56:60);
   const bottom=top+40;
   assert(bottom<=h,JSON.stringify({w,h,n,top,bottom}));
   checkFront({...chartRoot(g,{},rows,w,h),g},{top,bottom,width:h<580?275:w-12});
  }
 }
});

test('En un disco móvil cada pista comparte su órbita con la sugerencia sin ocultar el centro',()=>{
 for(const [w,h] of [[320,111],[375,196],[392,213],[390,364],[430,436]]){
  for(const n of [1,2,5,12]){
   const tracks=Array.from({length:n},(_,i)=>({number:i+1}));
   const links=new Map(tracks.map((_,i)=>[i,{}]));
   const net=albumLayout(w,h,tracks,links,{});
   assert.equal(net.records.length,n*2);
   checkFront(net);
  }
 }
});
