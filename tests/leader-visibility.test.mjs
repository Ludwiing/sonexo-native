import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const source=readFileSync(new URL('../src/features/map/leader-visibility.js',import.meta.url),'utf8');
test('Al recortar la estrella, el acceso fijo reutiliza su portada y descarta observaciones anteriores',()=>{
 const stage={},draws=[];
 let callback,watched,thumb,created=0,insertions=0;
 class Observer{
  constructor(fn,opts){
   callback=fn;created++;
   assert.equal(opts.root,stage);assert(opts.threshold>.9);
  }
  observe(el){watched=el}
  disconnect(){watched=null}
 }
 const icon={append:el=>{insertions++;thumb=el}};
 const document={createElement(tag){
  assert.equal(tag,'canvas');
  return {getContext:()=>({drawImage:img=>draws.push(img)})};
 }};
 const watch=Function('IntersectionObserver','stage','document','$',source+';return watchLeader')(
  Observer,stage,document,()=>({querySelector:()=>icon}));
 function node(image){
  const art={
   cloneNode(deep){
    assert.equal(deep,false);
    return {classList:{add(){}},removeAttribute(){},get isConnected(){return thumb===this},
     remove(){thumb=null},replaceChildren(){},append(){}};
   },
   querySelector:q=>q==='img'?image:{cloneNode:()=>({})}
  };
  const star={parentNode:{querySelector:()=>art}};
  return {querySelector:()=>star};
 }
 const show=(ratio,target=watched)=>callback([{target,intersectionRatio:ratio}]);
 const first={naturalWidth:300,removeEventListener(){}};
 watch(node(first));const original=watched;
 show(1);assert(!thumb);assert.equal(draws.length,0);
 show(.5);assert(thumb);assert.deepEqual(draws,[first]);
 show(1);assert(!thumb);
 // La portada central puede ocultarla sin que salga del área visible.
 for(let i=0;i<60;i++)watch.covered(true);
 assert(thumb);assert.equal(insertions,2);
 show(.2);watch.covered(false);assert(thumb);assert.equal(insertions,2);
 show(1);assert(!thumb);
 watch.covered(true);show(1);assert(thumb);
 watch.covered(false);assert(!thumb);
 show(0);assert(thumb);assert.equal(draws.length,1);
 const pending={addEventListener(type,cb){this.load=cb},removeEventListener(){this.load=null}};
 watch(node(pending));assert(!thumb);assert.equal(created,1);
 show(0,original);assert(!thumb);
 show(0);assert(thumb);assert(pending.load);
 pending.naturalWidth=100;pending.load();assert.deepEqual(draws,[first,pending]);
 watch(null);assert(!thumb&&!watched&&!pending.load);
});
