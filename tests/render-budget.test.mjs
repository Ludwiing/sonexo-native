import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=name=>readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8');

test('Miniaturas de ramas con respaldo, sin contaminar la portada completa de Media Session',()=>{
 const full='https://is1-ssl.mzstatic.com/image/thumb/album/400x400bb.jpg';
 const a={id:'A',cover:full},byId=new Map([[a.id,a]]);
 const document={createElement:()=>({dataset:{}})};
 const {loadArt,artSources,branchCover,readyArt,noArt,rememberArt}=Function('document','byId','audioSessionControls','unique',
  source('shared/ui')+source('shared/artwork')+';return {loadArt,artSources,branchCover,readyArt,noArt,rememberArt}')(
   document,byId,{artworkLoaded(){}},list=>Array.from(new Set(list)));
 const image=depth=>{
  const n={dataset:{art:'A'},append(img){this.img=img}};
  loadArt({dataset:{depth},querySelectorAll:()=>[n]});
  return n.img;
 };
 assert.equal(image().src,full);
 const first=image('0');assert.match(first.src,/256x256bb.jpg$/);first.onload();
 assert.equal(first.dataset.fullCover,full);
 assert.equal(readyArt.size,0);
 assert.equal(artSources(a)[0],full);
 const outer=image('1');assert.match(outer.src,/160x160bb.jpg$/);
 outer.onerror();assert.equal(outer.src,full);outer.onload();
 assert.equal(image('1').src,full);
 assert.equal(readyArt.get('A'),full);
 for(const url of [full+'?signed=1',full.replace('mzstatic.com','example.com')])
  assert.equal(branchCover(url,'2'),url);
 for(let i=0;i<1000;i++){rememberArt(readyArt,i,full);rememberArt(noArt,i)}
 assert.equal(readyArt.size,256);assert.equal(noArt.size,256);
 assert(!readyArt.has(1)&&readyArt.has(999));
});

test('Affinity Loop conserva los enlaces durante la órbita y restaura la última curva al salir',()=>{
 const element=()=>({style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]},getPropertyValue(){return 1}},
  classList:{add(){},remove(){},toggle(){}}});
 let scans=0;
 const link=(i,d)=>({d,parentNode:{dataset:{line:i}},hasAttribute:()=>false,getAttribute(){return this.d},setAttribute(_,d){this.d=d}});
 const route=link(0,'M100 100C150 100 180 100 200 100'),child=link(1,'M200 100C220 125 250 155 300 200');
 const wire={...element(),querySelector:()=>route};
 const lines={querySelector:()=>wire,querySelectorAll(){scans++;return [route,child]}};
 const graph={loopIndex:0,center:{s:100},centerEl:element(),mounted:new Map([[0,{lines}]]),
  records:[{s:50,el:element(),parent:-1},{parent:0}]};
 const cur={id:'a'},motion={enabled:true},plane=element();
 const env={graph,plane,loopOn:true,cur,loopSeed:cur,motion,explorer3d:{enabled:true},zoom:1,
  document:{hidden:false},streaming:{},limit:n=>n};
 const drive=Function(...Object.keys(env),source('features/player/loop-motion')+';return loopMotion')(...Object.values(env));
 drive.seek(.3,180);
 const pt=(x,y)=>({x,y,size:1});
 for(let n=0;n<100;n++){
  const snap=drive.reproject(),x=200+n;
  assert(snap(route,'M100 100C150 100 180 100 '+x+' 100',pt(100,100),pt(150,100),pt(180,100),pt(x,100)));
  assert(snap(child,'M'+x+' 100C320 120 350 150 380 200',pt(x,100),pt(320,120),pt(350,150),pt(380,200)));
  assert(!snap({}));
  drive.project();
  const coordinates=p=>p.d.match(/[-.\d]+/g).map(Number);
  assert.deepEqual(coordinates(route).slice(-2),coordinates(child).slice(0,2));
  assert(coordinates(route).at(-2)<x);
 }
 assert.equal(scans,1);
 motion.suspended=true;assert.equal(drive.reproject(),undefined);motion.suspended=false;
 graph.mounted.set(1,{});assert.equal(drive.reproject(),undefined);
 drive.release();
 assert.equal(route.d,'M100 100C150 100 180 100 299 100');
 assert.equal(child.d,'M299 100C320 120 350 150 380 200');
});

test('El cielo comparte una superficie acotada, conserva la afinidad y vuelve al SVG al salir',()=>{
 const classes=new Set(['orbitMoving']),strokes=[],sheets=[];
 const ctx={setTransform(){},fillRect(){},beginPath(){},ellipse(){},fill(){},save(){},restore(){},translate(){},rotate(){},drawImage(){},
  stroke(d){strokes.push([d.path,this.lineWidth,this.globalAlpha])}};
 const sheet=()=>({style:{},setAttribute(){},getContext:()=>ctx,addEventListener(){},remove(){this.removed=true}});
 const path={getAttribute:()=>'M0 0L1 1',classList:new Set(),parentNode:{classList:new Set(),style:{getPropertyValue:()=>2}}};
 const env={app:{classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c)}},
  graph:{w:2056,h:1341,mounted:new Map([[0,{}]]),leader:3},quickMap:false,zoom:1,tx:0,ty:0,level:0,
  document:{documentElement:{dataset:{}},createElement:sheet},window:{devicePixelRatio:2},
  stage:{prepend:s=>sheets.push(s)},plane:{classList:{contains:c=>classes.has(c)},style:{getPropertyValue:()=>'.25'}},
  Path2D:class{constructor(path){this.path=path}}};
 path.classList=path.parentNode.classList=env.app.classList;
 const {orbitSurface,orbitResolution}=Function(...Object.keys(env),source('features/motion/orbit-surface')+
  ';return {orbitSurface,orbitResolution}')(...Object.values(env));
 for(const args of [[390,844,3],[2056,1341,2],[7680,4320,2],[8500,70,4]]){
  const [w,h]=orbitResolution(...args);
  assert(w*h<=1650000&&w<=4096&&h<=4096&&w>0&&h>0);
 }
 const surface=orbitSurface(sheet(),{},{}),paths=()=>({guide:path,items:[{path,i:3}]});
 surface.paint(paths,0,0);
 assert(classes.has('orbitSurface'));
 assert.deepEqual(strokes.at(-1),['M0 0L1 1',3,1]);
 classes.add('loopFading');classes.add('lit');
 const light={isConnected:true,style:{},dataset:{period:'4000',routeIndex:'3'},elapsed:1000};
 const d='M0 0C1 2 3 4 5 6';
 assert(surface.track(light,d));
 surface.paint(paths,0,0);
 assert.deepEqual(strokes.at(-1),['M0 0L1 1',3.5,.25]);
 // El lienzo combina la salida de pista con la entrada de los anillos.
 env.graph.mounted.set(1,{alpha:.5});
 surface.paint(paths,0,0);
 assert.deepEqual(strokes.slice(-4).map(s=>s[2]),[.19*.25,.25,.19*.125,.125]);
 env.graph.mounted.get(1).alpha=0;
 const previous=strokes.length;
 surface.paint(paths,0,0);
 assert.equal(strokes.length-previous,2);
 assert.equal(sheets.length,1);
 const writes=[];
 path.isConnected=true;
 path.setAttribute=(attr,value)=>writes.push([attr,value]);
 const detached={isConnected:false,setAttribute(){assert.fail('La capa retirada no debe redibujarse')}};
 for(let i=0;i<40;i++)assert(surface.defer(path,'M0 0L'+i+' 1'));
 surface.defer(detached,d);
 surface.paint(paths,0,0);
 assert.equal(surface.readPath(path),'M0 0L39 1');
 assert.equal(strokes.at(-1)[0],'M0 0L39 1');
 assert.deepEqual(writes,[]);
 surface.clear();
 assert.deepEqual(writes,[['d','M0 0L39 1']]);
 assert(!surface.defer(path,d));
 assert.equal(light.style.offsetPath,'path("'+d+'")');
 assert.equal(light.style.offsetDistance,'25.00%');
 assert(!surface.track(light,d));
 assert(!classes.has('orbitSurface'));assert(sheets[0].removed);assert.equal(sheets[0].width,0);
 env.document.createElement=()=>({...sheet(),getContext:()=>null});
 surface.paint(paths,0,0);assert(!classes.has('orbitSurface'));
});

test('Las portadas grandes del catálogo comparten una consulta y conservan sus originales si Apple tarda',async()=>{
 const seed=Array.from({length:8},(_,i)=>({id:String(i+1),i,cover:'https://example.org/'+i+'.png'}));
 const byId=new Map(seed.map(a=>[a.id,a]));
 const store='https://is1-ssl.mzstatic.com/image/thumb/album/';
 let calls=0,complete,expire;
 const env={document:{createElement:()=>({dataset:{}})},byId,unique:list=>[...new Set(list)],SEED:seed,
  apple(path,{id}){
   assert.equal(path,'lookup');assert.equal(id,'1,2,3,4,5,6,7,8');calls++;
   return new Promise(done=>complete=()=>done(seed.map(a=>({collectionId:Number(a.id),artworkUrl100:store+a.id+'/100x100bb.jpg'}))));
  },artUrl:r=>r.artworkUrl100.replace('100x100','400x400'),navigator:{onLine:true},
  setTimeout:fn=>{expire=fn;return 5},clearTimeout(){},audioSessionControls:{artworkLoaded(){}}};
 const loadArt=Function(...Object.keys(env),source('shared/ui')+source('shared/artwork')+';return loadArt')(...Object.values(env));
 const imgs=()=>{
  const nodes=seed.map(a=>({dataset:{art:a.id},append(img){this.img=img}}));
  loadArt({dataset:{depth:'0'},contains:()=>true,querySelectorAll:()=>nodes});
  return nodes.map(n=>n.img);
 };
 const slow=imgs();slow[1].isConnected=false;
 assert.equal(calls,1);expire();await Promise.resolve();
 assert.equal(slow[0].src,seed[0].cover);assert(!slow[1].src);
 complete();await new Promise(resolve=>setImmediate(resolve));
 const next=imgs();await Promise.resolve();
 assert.equal(calls,1);
 for(const [i,img] of next.entries()){
  assert.equal(img.src,store+seed[i].id+'/256x256bb.jpg');img.onload();
  assert.equal(img.dataset.fullCover,store+seed[i].id+'/400x400bb.jpg');
 }
 next[0].onerror();assert.equal(next[0].src,seed[0].cover);
});

test('La órbita ligera limita los píxeles de fondo en teléfonos y pantallas grandes',()=>{
 const resolution=Function(source('features/motion/orbit-surface')+';return orbitResolution')();
 for(const [w,h,dpr] of [[390,960,3],[1366,768,2],[3840,2160,1]]){
  const [x,y]=resolution(w,h,dpr,true),[fullX,fullY]=resolution(w,h,dpr);
  assert.ok(x*y<=820000&&x*y<fullX*fullY);
  assert.ok(Math.abs(x/w-y/h)<.003);
 }
 assert.deepEqual(resolution(390,844,1,true),[390,844]);
});

test('Mi Órbita comparte las texturas, libera el worker y evita pintar una vista que se cerró',async()=>{
 const workers=[],received=[],released=[];
 const env={
  solarWorkerUrl:'/assets/solar-worker.js',OffscreenCanvas:class{},
  Worker:class{
   constructor(url){assert.equal(url,env.solarWorkerUrl);workers.push(this)}
   terminate(){this.stopped=true}
  },
  document:{createElement:()=>({style:{setProperty(){}},getContext:()=>({drawImage:img=>received.push(img)})})},
 };
 const api=Function(...Object.keys(env),source('features/account/solar-texture')+source('features/account/sun')+
  ';return {paintSun,detachSun,ready:()=>solarReady}')(...Object.values(env));
 const host={isConnected:true,replaceChildren(...layers){this.layers=layers}};
 api.paintSun({isConnected:false,replaceChildren:()=>assert.fail('Vista cerrada')});
 api.paintSun(host);
 assert.equal(workers.length,1);
 const data=Array.from({length:6},(_,i)=>({width:512,height:512,close(){released.push(i)}}));
 workers[0].onmessage({data});
 await api.ready();
 assert.ok(workers[0].stopped);
 assert.deepEqual(received,data);
 assert.deepEqual(released,[0,1,2,3,4,5]);
 const previous=host.layers,removed=[];
 for(const layer of previous)layer.remove=()=>removed.push(layer);
 api.detachSun();
 assert.deepEqual(removed,previous);
 assert.equal(previous.filter(layer=>layer.className==='solarWave').length,4);
 api.paintSun(host);
 assert.equal(workers.length,1);
 assert.ok(previous.every((layer,i)=>layer===host.layers[i]));
});

test('El fondo comparte cuadros cercanos, se renueva al cambiar la vista y libera el lienzo temporal',()=>{
 const stars={getContext(){}},cloud={},buffers=[],dataset={};
 let renders=0,copies=0,lost=false;
 const ctx={setTransform(){},save(){},restore(){},fillRect(){},rotate(){},translate(){},
  drawImage(image){if(image===stars)renders++;if(image===buffers[0])copies++}};
 const env={graph:{w:390,h:720,mounted:new Map()},window:{devicePixelRatio:2,innerHeight:844},
  document:{documentElement:{dataset},createElement:()=>({style:{},setAttribute(){},addEventListener(){},remove(){},getContext:()=>ctx})},
  app:{classList:{contains:name=>['orbitMoving','orbitLite'].includes(name),add(){},remove(){}}},
  stage:{prepend(){}},plane:{classList:{contains:()=>false}},zoom:1,tx:0,ty:0,quickMap:false,
  OffscreenCanvas:class{
   constructor(width,height){Object.assign(this,{width,height});buffers.push(this)}
   getContext(){return {...ctx,isContextLost:()=>lost}}
  }};
 const surface=Function(...Object.keys(env),source('features/motion/orbit-surface')+';return orbitSurface')(...Object.values(env))(stars,cloud,{});
 const paint=(yaw=0)=>{surface.paint(null,yaw,0);assert.ok(surface.active)};
 paint();paint(.00001);paint(.00002);
 assert.deepEqual([renders,copies],[1,3]);
 cloud.naturalWidth=100;paint();
 dataset.theme='neon';paint();
 env.graph.w=350;paint();
 paint(.2);paint(.2);
 assert.deepEqual([renders,copies,buffers.length],[5,8,1]);
 lost=true;paint(.2);paint(.2);
 assert.deepEqual([renders,copies],[7,8]);
 surface.clear();
 assert.deepEqual([buffers[0].width,buffers[0].height],[0,0]);
});
