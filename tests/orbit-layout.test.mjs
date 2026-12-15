import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/features/account/orbit-layout.js',import.meta.url),'utf8');
const {orbitSounding,satellitePlane,satellitePoint,orbitLane,orbitBearing,orbitWindow,orbitArms,orbitReveal}=
 new Function(source+'\nreturn {orbitSounding,satellitePlane,satellitePoint,orbitLane,orbitBearing,orbitWindow,orbitArms,orbitReveal}')();

test('Cada luna recorre una elipse inclinada, alternando el frente y el fondo de la canción',()=>{
 for(let parent=0;parent<12;parent++){
  const plane=satellitePlane(parent,parent*.5,.3),radius=51;
  assert.ok(plane.ratio>.55&&plane.ratio<.8);
  for(let i=0;i<32;i++){
   const angle=i*Math.PI/16;
   const {x,y,z}=satellitePoint(plane,radius,angle);
   const u=(x*plane.cos+y*plane.sin)/radius;
   const v=(y*plane.cos-x*plane.sin)/radius;
   assert.ok(Math.abs(u*u+(v/plane.ratio)**2-1)<1e-10);
   assert.ok(Math.abs(u*u+v*v+z*z-1)<1e-10);
  }
  assert.ok(satellitePoint(plane,radius,Math.PI/2).z>0);
  assert.ok(satellitePoint(plane,radius,3*Math.PI/2).z<0);
 }
});

test('El espacio adicional conserva el orden de las órbitas y deja libres los bordes',()=>{
 const radii=[.7,.79,.9,1.02,1.24,1.5,1.6,2.8];
 for(const spread of [0,.09,.16]){
  const lanes=radii.map(r=>orbitLane(r,spread));
  assert.ok(lanes.every((n,i)=>n>(lanes[i-1]||0)));
  assert.equal(lanes.at(-1),radii.at(-1));
 }
 assert.ok(orbitLane(.7,.16)>.95);
});

test('Los brazos conservan la identidad de todas las lunas y sus estrellas al ampliar la galaxia',()=>{
 for(const count of [1,2,7,18,24]){
  const systems=new Map();
  for(let i=0;i<count;i++){
   const rows=Array.from({length:i===3?0:21+i%5},(_,j)=>({parent:i,best:j===0}));
   systems.set(i,{near:rows.slice(0,5),outer:rows.slice(5)});
   assert.ok(Number.isFinite(orbitBearing(i,count)));
  }
  const arms=orbitArms(systems,count);
  const soft=[...arms.values()].flat().filter(slot=>slot.soft);
  assert.ok(soft.length>0&&soft.length<=18);
  assert.ok(soft.every(slot=>slot.layer>=3&&!slot.row.best));
  for(const [parent,arm] of arms){
   const {near,outer}=systems.get(parent);
   assert.deepEqual(arm.map(s=>s.row),near.concat(outer));
   assert.deepEqual(arm.filter(s=>s.local).map(s=>s.row),near);
   for(const spot of arm){
    assert.equal(spot.layer===0,spot.row.best);
    assert.ok(Number.isFinite(spot.angle)&&Number.isFinite(spot.jitter));
   }
  }
 }
 assert.equal(orbitReveal(1,.91,.74),0);
 assert.equal(orbitReveal(.73,.91,.74),1);
 assert.ok(orbitReveal(.8,.91,.74)>0&&orbitReveal(.8,.91,.74)<1);
});

test('Desplazar una colección grande acerca nuevos grupos sin perder la canción enfocada',()=>{
 const points=Array.from({length:90},(_,i)=>({x:i*50,y:0}));
 const near=orbitWindow(points,0,0,390,600,-1);
 const far=orbitWindow(points,-4000,0,390,600,2);
 assert.equal(near.length,24);
 assert.equal(far.length,24);
 assert.ok(!near.includes(80)&&far.includes(80)&&far.includes(2));
});

test('Actualizar el reproductor solo destaca la canción activa y sus grupos',()=>{
 const moon={key:'moon'},group={key:'album',members:[moon]};
 for(const row of [moon,group]){
  assert.equal(orbitSounding(row,null),false);
  assert.equal(orbitSounding(row,'other'),false);
  assert.equal(orbitSounding(row,'moon'),true);
 }
});

test('El polvo aparece al alejarse y se reutiliza al girar, acercarse y volver a alejarse',()=>{
 let grains=0;
 const document={createElement(tag){
  return {tag,style:{},setAttribute(){},remove(){this.parentNode=null},
   getContext(){return {fillRect(){grains++}}}};
 }};
 const draw=new Function('document',source+'\nreturn orbitAtmosphere')(document);
 for(const lightweight of [true,false]){
  grains=0;
  const sky={prepend(el){el.parentNode=this}},planets={dataset:{}};
  const show=(zoom,limited=false)=>draw(sky,planets,zoom,{lightweight,limited});
  show(1);
  assert.equal(sky.dust,undefined);
  assert.equal(planets.focusLevel,0);
  show(.64);
  const dust=sky.dust;
  assert.equal(dust.tag,'canvas');
  assert.equal(dust.width,lightweight?448:704);
  assert.ok(dust.style.opacity>0&&dust.style.opacity<1);
  assert.equal(planets.focusLevel,1);
  show(.36);
  assert.equal(dust.style.opacity,1);
  assert.equal(planets.focusLevel,2);
  for(let i=0;i<30;i++)show(.36);
  show(1);
  assert.equal(dust.parentNode,null);
  assert.equal(planets.focusLevel,0);
  show(.36);
  assert.equal(sky.dust,dust);
  assert.equal(dust.parentNode,sky);
  assert.equal(grains,lightweight?1050:2100);
  show(.36,true);
  assert.equal(planets.focusLevel,0);
  assert.equal(dust.parentNode,null);
  assert.equal(sky.dust.tag,'div');
  assert.equal(grains,lightweight?1050:2100);
 }
});
