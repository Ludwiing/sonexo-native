import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/features/account/orbit-layout.js',import.meta.url),'utf8');
const {orbitSounding,orbitSystemLayers,orbitBondOpacity,satellitePlane,satellitePoint,orbitLane,orbitBearing,orbitWindow,orbitArms,orbitReveal,orbitBandLight,orbitCaptions}=
 new Function(source+'\nreturn {orbitSounding,orbitSystemLayers,orbitBondOpacity,satellitePlane,satellitePoint,orbitLane,orbitBearing,orbitWindow,orbitArms,orbitReveal,orbitBandLight,orbitCaptions}')();
test('El zoom de un planeta revela capas de afinidades sucesivas dentro de su propio encuadre',()=>{
 for(const span of [78,151,224]){
  assert.deepEqual(orbitSystemLayers(0,span,1),[]);
  assert.equal(orbitSystemLayers(3,span,.73)[0].end,3);
  let count=0;
  for(let i=0;i<=3;i++){
   const scale=.73**i,layers=orbitSystemLayers(48,span,scale);
   const visible=layers.filter(l=>l.opacity>0);
   assert.equal(visible.length,i);
   let last=0,inner=span*scale;
   for(const layer of visible){
    assert.equal(layer.start,last);
    assert.equal(layer.opacity,1);
    assert(layer.radius>inner&&layer.radius<=1.06*span);
    inner=layer.radius;last=layer.end;
   }
   if(i)assert(last>count&&last<=48);
   count=last;
  }
 }
});

const {orbitPlaybackTarget,orbitPlaybackFrame}=new Function(source+'\nreturn {orbitPlaybackTarget,orbitPlaybackFrame}')();

test('La recarga acepta las cuatro vistas y descarta encuadres incompletos o inválidos',()=>{
 const valid=Function(source+'\nreturn validOrbitView')();
 const view={kind:'songs',width:390,height:552,panX:-16,panY:32,zoom:.73,yaw:.22,pitch:-.27,shear:.05,time:16,cameraTime:5};
 for(const kind of ['albums','songs','genres','artists'])assert.ok(valid({...view,kind}));
 for(const change of [{kind:'other'},{zoom:0},{panY:null},{width:0},{pitch:NaN},{time:Infinity},{cameraTime:-1}]){
  assert.equal(valid({...view,...change}),false);
 }
 assert.equal(valid({kind:'songs'}),false);
});

test('La cámara sigue la grabación al cambiar de puesto y reconoce sus grupos y lunas',()=>{
 const songs=Array.from({length:44},(_,i)=>({key:'song'+i}));
 const key=songs[40].key;
 assert.equal(orbitPlaybackTarget(key,songs).index,40);
 assert.equal(orbitPlaybackTarget(key,songs.toReversed()).index,3);
 assert.equal(orbitPlaybackTarget(key,[{key:'album',members:songs}]).index,0);
 const spot={row:{key:'satellite'},local:true};
 const arms=new Map([[3,[{row:{key:'other'}},spot]]]);
 assert.deepEqual(orbitPlaybackTarget('satellite',songs,arms),{index:3,moon:1,spot});
 assert.equal(orbitPlaybackTarget('missing',songs,arms),undefined);
 assert.equal(orbitPlaybackTarget('satellite',[spot.row],arms).index,0);
});

test('El enfoque se acerca suavemente, respeta el zoom manual y mantiene visibles las lunas lejanas',()=>{
 const frame=(elapsed,spot,zoom=1)=>orbitPlaybackFrame({zoom},spot,elapsed,false,2.4);
 assert.deepEqual(frame(0),{zoom:1,blend:0});
 const middle=frame(310),end=frame(620);
 assert.ok(middle.zoom>1&&middle.zoom<end.zoom);
 assert.equal(middle.blend,.5);
 assert.equal(end.blend,1);
 assert.deepEqual(frame(Infinity),end);
 assert.equal(frame(Infinity,null,2.35).zoom,2.35);
 assert.equal(frame(Infinity,null,4).zoom,2.4);
 assert.ok(frame(Infinity,{local:true}).zoom>end.zoom);
 for(let layer=1;layer<=5;layer++){
  const {zoom}=frame(Infinity,{local:false,layer},.36);
  assert.ok(zoom>.36);
  assert.equal(orbitBandLight(zoom,layer,orbitReveal(zoom,.91,.74)),1);
 }
});

test('Al alejarse cada luna conserva su elipse relativa al centro de su sistema',()=>{
 const project=new Function(source+'\nreturn orbitMoonPoint')();
 const plane=satellitePlane(0,.3,.1);
 for(const n of [1,3,8])for(let index=0;index<n;index++){
  const near=project({x:12,y:-36},plane,50,.3,index,n);
  const far=project({x:120,y:80},plane,18,.3,index,n);
  assert.ok(Math.abs((near.x-12)*.36-(far.x-120))<1e-9);
  assert.ok(Math.abs((near.y+36)*.36-(far.y-80))<1e-9);
  assert.equal(near.z,far.z);
 }
});

test('Al abrir un planeta el lazo une los dos centros y deja espacio al botón de regreso y a las lunas',()=>{
 const layout=new Function(source+'\nreturn orbitSystemLayout')();
 for(const [w,height] of [[1440,720],[1024,460],[600,300],[667,148],[568,97],[844,215],[390,540],[320,280]]){
  const {stacked,compact,h,sun,rx,ry,size,x,y,sx,sy,path}=layout(w,height);
  if(w===568)assert.ok(compact&&Math.abs(y)+size/2<height/2);
  const [dx,dy,cx,cy,ex,ey]=path.slice(1).split(/[Q ]/).map(Number);
  assert.deepEqual([dx,dy],[sx-x,sy-y]);
  assert.deepEqual([ex,ey],[0,0]);
  assert.notEqual(dx*cy,dy*cx);
  assert.ok(Math.abs(x)+rx+size/4<w/2);
  assert.ok(Math.abs(y)+ry+size/4<h/2);
  assert.ok(Math.min(rx,ry)>size*.75);
  const buttonX=sx+(stacked?sun/2+17+65:compact?-sun/2-12-65:0);
  assert.ok(Math.abs(buttonX)+(stacked||compact?65:78)<w/2);
  assert.ok(Math.abs(sy)+sun/2<h/2);
 }
});

test('La opacidad distingue las afinidades incluso al enfocar una canción',()=>{
 const scores=[3.2,6,12,18,24];
 for(const inspecting of [false,true]){
  const values=scores.map(score=>orbitBondOpacity(score,inspecting));
  assert.ok(values[0]>0&&values.at(-1)<1);
  assert.ok(values.every((value,i)=>!i||value>values[i-1]));
  assert.ok(values[4]-values[3]>values[2]-values[1]);
 }
 for(const score of scores)assert.ok(orbitBondOpacity(score,true)>orbitBondOpacity(score,false));
});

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

test('La segunda vuelta de diez planetas queda entre los radios de la primera',()=>{
 const angles=Array.from({length:10},(_,i)=>orbitBearing(i,10));
 assert.equal(new Set(angles).size,10);
 for(const angle of angles.slice(8)){
  const sector=angle/(Math.PI/4);
  assert.ok(Math.abs(sector-Math.floor(sector)-.5)<1e-8);
 }
});

test('Solo los centros nuevos ocupan los brazos. Las lunas mantienen su origen y posición local',()=>{
 for(const count of [1,2,7,18,24]){
  const systems=new Map();
  for(let parent=0;parent<count;parent++){
   const near=Array.from({length:parent===3?0:6},(_,j)=>({parent,best:j===0}));
   const outer=[];
   let from={parent};
   for(let layer=1;layer<=5;layer++){
    const center=Object.freeze({parent,layer,from});
    outer.push(center,...Array.from({length:3},()=>Object.freeze({parent,layer,from:center,satellite:true})));
    from=center;
   }
   systems.set(parent,{near,outer});
  }
  const arms=orbitArms(systems,count);
  for(const [parent,arm] of arms){
   const {near,outer}=systems.get(parent);
   assert.deepEqual(arm.map(s=>s.row),near.concat(outer));
   assert.deepEqual(arm.filter(s=>s.local).map(s=>s.row),near);
   for(const spot of arm){
    if(spot.local){
     assert.equal(spot.via,undefined);
     assert.equal(spot.layer,0);
     assert.equal(spot.row,near[spot.index]);
     continue;
    }
    if(spot.row.satellite){
     assert.equal(spot.via.layer,spot.layer);
     assert.equal(spot.via.row,spot.row.from);
     assert.equal(spot.angle,undefined);
    }else{
     assert.equal(spot.moons,3);
     assert.ok(Number.isFinite(spot.angle)&&Number.isFinite(spot.jitter));
     assert.equal(spot.count,count);
     if(spot.layer===1)assert.equal(spot.via,undefined);
     else assert.equal(spot.via.row,spot.row.from);
    }
   }
  }
 }
 assert.equal(orbitReveal(1,.91,.74),0);
 assert.equal(orbitReveal(.73,.91,.74),1);
 assert.ok(orbitReveal(.8,.91,.74)>0&&orbitReveal(.8,.91,.74)<1);
});

test('Una bifurcación abre dos sistemas distintos sin conectar las lunas entre sí',()=>{
 const parent=0,root={parent},first={parent,from:root,layer:1};
 const a={parent,from:first,layer:2},b={...a};
 const moon=from=>({from,parent,satellite:true,layer:from.layer});
 const outer=[first,moon(first),a,moon(a),b,moon(b),moon(a),moon(b)];
 const arm=orbitArms(new Map([[0,{near:[],outer}]]),1).get(0);
 assert.equal(arm[2].via,arm[0]);
 assert.equal(arm[4].via,arm[0]);
 assert.notEqual(arm[2].angle,arm[4].angle);
 assert.equal(arm[6].via,arm[2]);
 assert.equal(arm[7].via,arm[4]);
 assert.deepEqual(arm.filter(s=>s.row.satellite).map(s=>s.index),[0,0,0,1,1]);
});

test('Al 50 % se distinguen ya todas las capas y nunca se adelantan a la de origen',()=>{
 for(let i=0;i<=100;i++){
  const z=i/100,unfold=orbitReveal(z,.91,.74);
  const values=Array.from({length:6},(_,layer)=>orbitBandLight(z,layer,unfold));
  assert.ok(values.every((v,j)=>v>=0&&v<=(j?values[j-1]:unfold)));
  if(z<=.5)assert.ok(values.at(-1)>.5);
  if(z>=.91)assert.equal(values[0],0);
 }
});

test('Al mover el mapa se retiran títulos que taparían portadas, otros títulos o los controles',()=>{
 const point=(x,y)=>({x,y,r:12,slot:{classList:{toggle(){}}}});
 const a=point(0,0),b=point(120,0),c=point(270,0),edge=point(380,0);
 const rows=[a,b,c,edge],view={left:-400,right:400,h:450};
 orbitCaptions(rows,[...rows,point(270,30)],view,0);
 assert.deepEqual(rows.map(s=>s.slot.caption),[true,false,false,false]);
 orbitCaptions(rows,rows,view,0);
 assert.ok(c.slot.caption);
 orbitCaptions(rows,rows,view,195);
 assert.ok(rows.every(s=>!s.slot.caption));
});

test('Desplazar una colección grande acerca nuevos grupos sin perder la canción enfocada',()=>{
 const points=Array.from({length:90},(_,i)=>({x:i*50,y:0}));
 const near=orbitWindow(points,0,0,390,600,-1);
 const far=orbitWindow(points,-4000,0,390,600,2);
 assert.equal(near.length,24);
 assert.equal(far.length,24);
 assert.ok(!near.includes(80)&&far.includes(80)&&far.includes(2));
});

test('El indicador identifica la canción, cambia dentro del álbum y se retira al pausar',()=>{
 const code=readFileSync(new URL('../src/features/account/orbit.js',import.meta.url),'utf8');
 const labels=new Map([['aria-label','Álbum']]),classes=new Set(),tags=new Set();
 const node={orbitItem:{key:'album',name:'Álbum',members:[{key:'a'},{key:'b'}]},
  classList:{toggle:(k,on)=>on?classes.add(k):classes.delete(k)},
  getAttribute:k=>labels.get(k),setAttribute:(k,v)=>labels.set(k,v),removeAttribute:k=>labels.delete(k),
  append:tag=>tags.add(tag)};
 const document={createElement(){
  const parts={b:{},small:{}};
  return {setAttribute(){},querySelector:k=>parts[k],remove(){tags.delete(this)}};
 }};
 const sync=Function('document','orbitSounding','tr','node','currentSample','loopFrom','camera',
  'const loopTo=null;'+code.slice(code.indexOf(' function syncPoint('),code.indexOf(' function sync()'))+
  'syncPoint(node)');
 const play=(song,playing=true)=>sync(document,orbitSounding,s=>s,node,song,song.key,{playing});
 const a={key:'a',title:'Primera',artist:'Artista'},b={key:'b',title:'Segunda',artist:'Dúo'};
 play(a);play(a);
 assert.equal(tags.size,1);
 assert.equal(labels.get('aria-current'),'true');
 assert.equal(node.nowPlaying.querySelector('b').textContent,a.title);
 play(b);
 assert.equal(tags.size,1);
 assert.equal(node.nowPlaying.querySelector('b').textContent,b.title);
 assert.equal(node.nowPlaying.querySelector('small').textContent,b.artist);
 assert.match(labels.get('aria-label'),/Reproduciendo · Segunda · Dúo · Álbum/);
 play(b,false);
 assert.equal(tags.size,0);
 assert.ok(classes.has('sounding'));
 assert.ok(!labels.has('aria-current'));
 assert.equal(labels.get('aria-label'),'Álbum');
 play(b);play({key:'other'});
 assert.equal(tags.size,0);
 assert.ok(!classes.has('sounding'));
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
 let grains=0,clouds=0;
 const document={createElement(tag){
  return {tag,style:{},setAttribute(){},remove(){this.parentNode=null},
   getContext(){return {
    createRadialGradient:()=>({addColorStop(){}}),setTransform(){},resetTransform(){},
    fillRect(x){if(x<0)clouds++;else grains++}
   }}};
 }};
 const draw=new Function('document',source+'\nreturn orbitAtmosphere')(document);
 for(const lightweight of [true,false]){
  grains=clouds=0;
  const sky={prepend(el){el.parentNode=this}},planets={dataset:{}};
  const show=(zoom,limited=false)=>draw(sky,planets,zoom,{lightweight,limited});
  show(1);
  assert.equal(sky.dust,undefined);
  assert.equal(planets.focusLevel,0);
  show(.64);
  const dust=sky.dust;
  const rendered=clouds;
  assert.ok(rendered>0);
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
  assert.equal(clouds,rendered);
  assert.equal(grains,lightweight?1050:2100);
 }
});
