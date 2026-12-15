import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spanishModule} from './localized-module.mjs';

const source=['shared/ui','shared/artwork','features/share/story-poster'].map(name=>
 readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8')).join('\n');

function setup(filters=true){
 const requests=[],texts=[],images=[],exports=[],surfaces=[],blurs=[];
 class Image{
  set src(url){
   this.url=url;
   requests.push({url,cors:this.crossOrigin,referrer:this.referrerPolicy});
   if(url.includes('denied'))return this.onerror();
   this.naturalWidth=this.naturalHeight=240;
   this.onload();
  }
  removeAttribute(){}
 }
 // Registrar las portadas y los caminos de un fotograma sin depender de un
 // motor gráfico. Las miniaturas conservan la identidad de la imagen fuente.
 function context(canvas){
  const frame={tiles:new Map(),curves:[],badges:[],stars:[],rings:[],rotations:[],scale:[]};
  let from,curve,arc,segments;
  return {
   canvas,frame,globalAlpha:1,...(filters?{filter:'none'}:{}),
   createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},clearRect(){},
   save(){},restore(){},ellipse(){},setLineDash(){},clip(){},scale(x,y){frame.scale.push([x,y])},translate(){},rotate(a){frame.rotations.push(a)},fillRect(){},
   beginPath(){from=curve=arc=null;segments=0},
   moveTo(x,y){from=[x,y]},lineTo(){segments++},
   quadraticCurveTo(a,b,x,y){curve={from,control:[a,b],to:[x,y]}},
   arc(x,y,r){arc={x,y,r}},
   stroke(){
    if(curve)frame.curves.push({...curve,color:this.strokeStyle});
    if(arc)frame.rings.push({...arc,color:this.strokeStyle});
   },
   fill(){
    if(arc)frame.badges.push({...arc,color:this.fillStyle});
    if(segments===9)frame.stars.push(from);
   },
   createRadialGradient:()=>({addColorStop(){}}),createLinearGradient:()=>({addColorStop(){}}),
   measureText:value=>({width:value.length*25}),fillText:text=>texts.push(text),
   drawImage(image,...args){
    const [x,y,w,h]=args.slice(-4);
    if(image.url){images.push(image.url);this.url=image.url}
    else if(image.context&&canvas.width<1080){
     this.url=image.context.url;
     blurs.push({url:this.url,filter:this.filter,ratio:image.width/canvas.width});
    }else if(image.context?.url&&w&&h){
     const prev=frame.tiles.get(image.context.url),opacity=this.globalAlpha;
     const level=args.length===8?args[0]/args[2]:0;
     frame.tiles.set(image.context.url,{x:x+w/2,y:y+h/2,r:w/2-8,opacity:opacity+(prev?.opacity||0)*(1-opacity),
      focus:(prev?.focus||0)*(1-opacity)+level*opacity});
    }
   }
  };
 }
 const document={createElement(tag){
  assert.equal(tag,'canvas');
  const canvas={getContext(){return this.context},toBlob(done,type){
   exports.push([this.width,this.height,type]);done(new Blob([],{type}));
  }};
  canvas.context=context(canvas);
  surfaces.push(canvas);
  return canvas;
 }};
 const api=spanishModule('Image','document','unique','solarLayers',source+'\nreturn storyPoster')(
  Image,document,arr=>[...new Set(arr)],[{url:'corona'},{url:'sun'}]);
 function frame(scene,t,animate=true){
  const ctx=context({width:1080,height:1920});
  scene.draw(ctx,t,animate);
  return ctx.frame;
 }
 return {api,requests,texts,images,exports,surfaces,blurs,frame};
}

const track={title:'Luz azul',artist:'Grupo',art:['https://example.org/denied.jpg'],percent:null,linked:true};
const cover='https://is1-ssl.mzstatic.com/image/thumb/ex/400x400bb.jpg';
const planet={...track,title:'Río',art:[cover],percent:75,lead:true};
const galaxy={kind:'galaxy',title:track.title,subtitle:track.artist,stats:['1 conexión'],heading:'Afinidad musical',
 center:track,items:[planet],highlights:[planet]};
const moon=i=>({...track,title:'Luna '+i,art:[cover.replace('/ex/','/luna'+i+'/')],lead:i===0});
const point=tile=>[tile.x,tile.y];
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.01;
const link=(frame,a,b)=>frame.curves.find(c=>near(c.from,point(a))&&near(c.to,point(b)));

test('La historia exporta un JPG vertical con iniciales al bloquearse una portada, sin recargar al cambiar color',async()=>{
 const {api,requests,texts,images,exports,surfaces}=setup();
 assert.equal(requests.length,0);
 const render=await api.prepare(galaxy);
 const count=requests.length;
 for(const index of [0,2])assert.equal((await render(index)).type,'image/jpeg');
 assert.equal(requests.length,count);
 assert(requests.every(r=>r.cors==='anonymous'&&r.referrer==='no-referrer'));
 assert(!images.includes(track.art[0]));
 assert(images.includes(cover.replace('400x400','256x256')));
 assert(texts.includes('LA')&&texts.includes('75%')&&texts.includes('1 conexión'));
 assert.deepEqual(exports,Array(2).fill([1080,1920,'image/jpeg']));
 assert(surfaces.every(canvas=>canvas.width===0&&canvas.height===0));
});

test('Mi Órbita dibuja el sol propio y admite una sola canción sin inventar porcentajes',async()=>{
 const {api,images,texts}=setup();
 const render=await api.prepare({kind:'orbit',title:'Mi Órbita',subtitle:'1 canción',items:[track],
  highlights:[track],heading:'Mis canciones',stats:['1 canción']});
 await render(1);
 assert(images.includes('corona')&&images.includes('sun'));
 assert(texts.includes('Mi Órbita')&&texts.includes('1 canción')&&texts.includes('Luz azul'));
 assert(!texts.some(t=>t.includes('%')||t==='02'));
});

test('La imagen conecta cada luna a su planeta, conserva los lazos y distingue la estrella dorada',async()=>{
 const {api,frame,surfaces}=setup();
 const a={...planet,lead:false},b={...a,title:'Mar',art:[cover.replace('/ex/','/mar/')]};
 const render=await api.prepare({...galaxy,kind:'orbit',center:null,items:[a,b],highlights:[a,b],
  branches:[[moon(0),moon(1)],[moon(2)]],bonds:[{i:0,j:1}]});
 const scene=render.scene(1);
 const still=frame(scene,0,false);
 const get=(p,size)=>still.tiles.get(p.art[0].replace('400x400',size+'x'+size));
 const first=get(a,256),second=get(b,256),best=get(moon(0),160),other=get(moon(1),160),last=get(moon(2),160);
 assert(link(still,first,second));
 assert(link(still,second,last));
 assert(!link(still,first,last));
 const gold=link(still,first,best),blue=link(still,first,other);
 assert.ok(gold&&blue&&gold.color!==blue.color);
 assert.notDeepEqual(gold.control,[(first.x+best.x)/2,(first.y+best.y)/2]);
 assert.equal(still.stars.length,1);
 assert.equal(still.badges.length,1);
 assert.equal(still.badges[0].color,'#ffd383');
 assert.ok(Math.hypot(still.badges[0].x-best.x,still.badges[0].y-best.y)<55);
 scene.dispose();
 assert.ok(surfaces.every(c=>!c.width&&!c.height));
});

test('El video mueve las ramas durante 15 s, destaca tres canciones y reutiliza las miniaturas',async()=>{
 const {api,requests,frame,surfaces}=setup();
 const items=[planet,moon(1),moon(2)];
 const render=await api.prepare({...galaxy,items,highlights:items,branches:[[moon(0)],[],[]]});
 const scene=render.scene(0),before=surfaces.length,requestsBefore=requests.length;
 const sample=t=>{
  const f=frame(scene,t);
  const parent=f.tiles.get(planet.art[0].replace('400x400','256x256'));
  const child=f.tiles.get(moon(0).art[0].replace('400x400','160x160'));
  assert.ok(link(f,parent,child));
  const selected=f.rings.filter(c=>c.color==='#ffd383'&&c.y>1200);
  assert.equal(selected.length,1);
  return {parent,child,y:selected[0].y};
 };
 const samples=[0,7.5,14.99].map(sample);
 assert.ok(samples[0].y<samples[1].y&&samples[1].y<samples[2].y);
 for(let i=1;i<samples.length;i++)for(const key of ['parent','child']){
  assert.ok(!near(point(samples[i-1][key]),point(samples[i][key])));
 }
 assert.deepEqual(sample(0),samples[0]);
 assert.equal(requests.length,requestsBefore);
 assert.equal(surfaces.length,before);
 scene.dispose();
 assert.ok(surfaces.every(c=>!c.width&&!c.height));
});

const spriteUrl=(p,size)=>p.art[0].replace('400x400',size+'x'+size);
const fullMap=()=>{
 const items=Array.from({length:8},(_,i)=>({...moon(i+100),lead:i===0}));
 const branches=items.map((_,i)=>Array.from({length:12},(_,j)=>({...moon(12*i+j),lead:j===0})));
 return {...galaxy,items,branches,highlights:items.slice(0,3)};
};

for(const kind of ['galaxy','orbit'])test(`${kind}: el disco, las canciones y las ramas giran en sentido antihorario`,async()=>{
 const {api,frame}=setup();
 const model={...fullMap(),kind};
 if(kind==='orbit')model.center=null;
 const render=await api.prepare(model),scene=render.scene(2);
 let last;
 for(const t of [0,1,4,7.5,12,14.99]){
  const f=frame(scene,t,t!==0);
  const [tilt,phase]=f.rotations;
  const [zoom,vertical]=f.scale[0],flatten=vertical/zoom;
  assert(tilt<-.3&&tilt>-.8&&flatten>.5&&flatten<.8);
  function polar(p,size){
   const tile=f.tiles.get(spriteUrl(p,size));
   const dx=tile.x-540,dy=tile.y-854;
   const x=dx*Math.cos(tilt)+dy*Math.sin(tilt),y=(dy*Math.cos(tilt)-dx*Math.sin(tilt))/flatten;
   return {angle:Math.atan2(y,x),r:Math.hypot(x,y),dx,dy};
  }
  const parent=polar(model.items[0],256),child=polar(model.branches[0][0],160);
  assert(parent.r>270&&parent.r<310&&child.r>400&&child.r<430);
  assert(child.angle>parent.angle);
  if(last){
   assert(phase<last.phase);
   for(const [prev,next] of [[last.parent,parent],[last.child,child]]){
    // Medir el giro visible alrededor del centro en coordenadas de pantalla.
    assert(prev.dx*next.dy-prev.dy*next.dx<0);
    assert(Math.abs((next.angle-prev.angle)-(phase-last.phase))<.065);
   }
  }
  last={parent,child,phase};
  const visible=[...f.tiles.values()].filter(tile=>tile.opacity>.12&&tile.x>=0&&tile.x<=1080);
  assert(visible.length>=84);
  for(const tile of visible){
   const y=854+(tile.y-854)*zoom;
   assert(y-tile.r*zoom>411&&y+tile.r*zoom<1300);
  }
 }
 scene.dispose();
});

for(const kind of ['galaxy','orbit'])test(`${kind}: la cámara se acerca un 6 % y el JPG conserva su encuadre`,async()=>{
 const {api,frame}=setup();
 const model={...fullMap(),kind};
 if(kind==='orbit')model.center=null;
 const scene=(await api.prepare(model)).scene(2);
 function zoom(t,animate=true){
  const {scale}=frame(scene,t,animate);
  const factor=scale[0][0];
  assert.deepEqual(scale[1],[factor,factor]);
  return factor;
 }
 const samples=[0,1,6.5,7.5,8.5,14,15].map(t=>zoom(t));
 assert.equal(samples[0],1);
 assert.equal(samples[3],1.03);
 assert.equal(samples[6],1.06);
 assert(samples.slice(1).every((v,i)=>v>samples[i]));
 assert(samples[1]-1<samples[3]-samples[2]);
 assert(1.06-samples[5]<samples[4]-samples[3]);
 assert.equal(zoom(15,false),1);
 scene.dispose();
});

for(const filters of [true,false])test('La profundidad de campo varía al girar '+(filters?'con filtro':'sin filtro'),async()=>{
 const {api,frame,blurs,requests,surfaces}=setup(filters);
 const model=fullMap(),render=await api.prepare(model),scene=render.scene(0);
 const count=surfaces.length,prepared=blurs.length;
 const first=frame(scene,0),last=frame(scene,13);
 assert.equal(requests.filter(r=>r.url.endsWith('160x160bb.jpg')).length,96);
 const focus=tile=>tile.focus/tile.opacity;
 const primary=first.tiles.get(spriteUrl(model.items[0],256));
 assert.equal(focus(primary),0);
 assert.equal(primary.opacity,1);
 const moons=model.branches.flat().map(p=>spriteUrl(p,160));
 const samples=moons.filter(url=>first.tiles.has(url)&&last.tiles.has(url));
 assert(samples.some(url=>focus(first.tiles.get(url))>1.5));
 assert(samples.some(url=>Math.abs(focus(first.tiles.get(url))-focus(last.tiles.get(url)))>.6));
 if(filters)assert.deepEqual([...new Set(blurs.map(b=>b.filter))].sort(),['blur(1.8px)','blur(4.6px)','none']);
 else assert(blurs.some(b=>b.ratio>=7));
 assert.equal(surfaces.length,count);
 assert.equal(blurs.length,prepared);
 scene.dispose();
 assert.ok(surfaces.every(canvas=>canvas.width===0&&canvas.height===0));
});

test('Las dos ramas más pobladas se reparten a lados opuestos aunque sean contiguas en la lista',async()=>{
 const {api,frame}=setup();
 const model=fullMap();
 model.branches=model.branches.map((rows,i)=>i===4||i===5?rows:rows.slice(0,2));
 const render=await api.prepare(model),scene=render.scene(2);
 for(const t of [0,7.5,14.99]){
  const f=frame(scene,t);
  const parent=i=>f.tiles.get(spriteUrl(model.items[i],256));
  const a=parent(4),b=parent(5);
  assert(Math.hypot(a.x+b.x-1080,a.y+b.y-1708)<70);
  for(const [i,branch] of model.branches.entries()){
   const moon=f.tiles.get(spriteUrl(branch[0],160));
   assert(link(f,parent(i),moon));
  }
 }
 scene.dispose();
});
