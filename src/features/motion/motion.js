// Agrupar el polvo por brillo permite mover el fondo completo con dos
// transformaciones, sin un elemento ni un cálculo por partícula y fotograma.
function starField(random,compact=false){
 const path=(d,w,alpha,color='currentColor')=>'<path d="'+d.join('')+'" stroke="'+color+'" stroke-width="'+w+'" opacity="'+alpha+'"/>';
 const specks=[[],[],[],[]],dust=[[],[],[]],glints=[];
 const point=(x,y)=>'M'+x+' '+y+'h.01';
 const count=compact?300:470,grains=compact?480:1050;
 for(let i=0;i<count;i++){
  const x=Math.round(random()*1600),y=Math.round(random()*960);
  const mid=Math.hypot((x-800)/650,(y-480)/420)<.75;
  const k=random()**2*(mid?2:3.25);
  specks[Math.floor(k)].push(point(x,y));
  if(k>3.07)glints.push(point(x,y));
 }
 for(let i=0;i<grains;i++){
  const x=Math.round(random()*1600);
  const spread=(random()+random()+random()-1.5)*230;
  const y=Math.round((i%3?790:430)-.29*x+spread+44*Math.sin(x/230));
  if(y>0&&y<960)dust[i%3].push(point(x,y));
 }
 return '<svg viewBox="0 0 1600 960" preserveAspectRatio="xMidYMid slice" focusable="false" fill="none" stroke-linecap="round">'+
  path(specks[0],.95,.24)+path(specks[1],1.25,.38)+path(specks[2],1.6,.53)+path(specks[3],2.1,.74)+
  '<g class="cosmicDust">'+path(dust[0],.78,.3,'#c0d6ff')+path(dust[1],1,.26,'#d6ccff')+
  path(dust[2],1.2,.25,'#ffe0da')+path(glints,6,.09)+path(glints,12,.04)+'</g></svg>';
}

// Usar la paleta editorial sin medir ni volver a descargar la portada.
// Las carátulas casi negras conservan un reflejo de su tinte original.
function haloTint(pair){
 const [a,b]=pair.split(' ').map(hex=>hex.match(/../g).map(c=>parseInt(c,16)));
 const rgb=a.map((v,i)=>v*.72+b[i]*.28);
 const gain=214/Math.max(1,...rgb);
 return 'rgb('+rgb.map(v=>Math.round(15+v*gain)).join(',')+')';
}

function addHalo(node,album,tints,compact){
 if(node.classList.contains('trackPoint'))return;
 // Un género comparte datos con su primer álbum, pero tiene su propio
 // espectro de color. Respetar su matiz incluso si coincide con un disco local.
 const palette=tints[album.i];
 const art=!palette||node.classList.contains('entity')?node.querySelector('.art'):null;
 const hue=art?.style.getPropertyValue('--tone');
 const tint=hue?'hsl('+hue+' 80% 65%)':palette;
 node.style.setProperty('--coverTint',tint||art?.style.getPropertyValue('--c1')||'#94b5e4');
 node.classList.add('coverGlow');
 // En móviles se conserva el tinte que ya usa la portada. Evitar un
 // contexto de lienzo y una máscara por cada resultado externo.
 if(tint||compact)return;
 // En búsquedas externas el color de sustitución no identifica al disco.
 // La miniatura de 2 × 2 se interpola en CSS. No se leen píxeles ni se
 // solicitan permisos de origen cruzado. Los fallos conservan la paleta.
 const img=art?.querySelector('img');
 if(!img||!window.CSS?.supports('mask-image','radial-gradient(white,transparent)'))return;
 function sample(){
  if(!node.isConnected||!img.naturalWidth)return;
  const tile=document.createElement('canvas');
  tile.width=tile.height=2;
  const ctx=tile.getContext('2d');
  if(!ctx)return;
  ctx.imageSmoothingQuality='high';
  try{ctx.drawImage(img,0,0,2,2)}catch{return}
  tile.className='coverLight';
  tile.setAttribute('aria-hidden','true');
  node.append(tile);
  node.classList.remove('coverGlow');
 }
 if(img.complete)sample();
 else img.addEventListener('load',sample,{once:true});
}

const motion=(()=>{
 const device=window.navigator||{};
 const compactView=window.matchMedia?.('(max-width: 680px), (pointer: coarse), (update: slow)');
 const reducedData=window.matchMedia?.('(prefers-reduced-data: reduce)');
 const saving=()=>!!(device.connection?.saveData||reducedData?.matches);
 const limited=device.deviceMemory<=2||device.hardwareConcurrency<=2;
 const compact=()=>saving()||compactView?.matches||limited;
 const background=document.createElement('div');
 background.className='soundscape';
 background.setAttribute('aria-hidden','true');
 let seed=4137;
 const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
 background.innerHTML=starField(random,compact());
 const sky=document.createElement('div');
 sky.className='sky';
 // Dibujar el polvo una vez a la resolución de su diseño. Escalar
 // el mismo mapa de bits, sin rasterizar un SVG Retina en cada giro.
 const field=background.firstElementChild;
 let stars=field;
 if(window.Path2D&&field.querySelectorAll){
  const sheet=document.createElement('canvas');
  sheet.width=compact()?1200:1600;
  sheet.height=sheet.width*.6;
  const ctx=sheet.getContext('2d');
  if(ctx){
   ctx.scale(sheet.width/1600,sheet.height/960);
   ctx.lineCap='round';
   for(const path of field.querySelectorAll('path')){
    const color=path.getAttribute('stroke');
    ctx.strokeStyle=color==='currentColor'?'#cedaff':color;
    ctx.lineWidth=+path.getAttribute('stroke-width');
    ctx.globalAlpha=+path.getAttribute('opacity');
    ctx.stroke(new Path2D(path.getAttribute('d')));
   }
   sheet.className='starSheet';
   field.replaceWith(sheet);
   stars=sheet;
  }
 }
 background.prepend(sky);
 // Las dos nubes son texturas pequeñas. El compositor puede conservar
 // sus píxeles originales en lugar de pintar fondos del tamaño del visor.
 function cloud(host,src){
  const image=document.createElement('img');
  image.alt='';image.draggable=false;
  image.onload=()=>host.classList.add('textured');
  image.src='./assets/'+src;
  host.append(image);
  return image;
 }
 const nebula=cloud(sky,'nebula-soft.webp');
 // Una sola estela detrás de las portadas. Cambia de rumbo en la fase
 // invisible de cada ciclo, sin temporizadores ni animación en JavaScript.
 const meteor=document.createElement('i');
 meteor.className='shootingStar';
 function nextMeteor(){
  const right=random()>.5;
  const angle=16+Math.floor(random()*20);
  meteor.style.left=Math.round((right?8:64)+random()*28)+'%';
  meteor.style.top=Math.round(8+random()*58)+'%';
  meteor.style.setProperty('--course',(right?angle:180-angle)+'deg');
 }
 nextMeteor();
 meteor.addEventListener('animationiteration',nextMeteor);
 background.append(meteor);
 app.prepend(background);
 const mist=document.createElement('div');
 mist.className='galacticMist';
 mist.setAttribute('aria-hidden','true');
 const fog=cloud(mist,'nebula-mist.webp');
 const surface=typeof orbitSurface==='function'?orbitSurface(stars,nebula,fog):null;
 stage.append(mist);
 // El fondo lejano recorre menos distancia que las portadas. Usar senos
 // evita saltos al completar una vuelta y mantiene los márgenes acotados.
 function orient(yaw,pitch,zoom){
  const orbiting=plane.classList.contains('spaceView');
  background.classList.toggle('deep',orbiting);
  if(!orbiting||!active()){
   sky.style.transform=stars.style.transform='';
   return;
  }
  if(app.classList.contains('orbitLite')||app.classList.contains('orbitSurface'))return;
  const x=Math.sin(yaw),y=Math.sin(pitch),z=1-Math.cos(yaw);
  const depth=limit(Math.log2(Math.max(.05,zoom)),-2,1.5);
  const turn=(angle,dx,dy,k)=>'translate3d('+dx.toFixed(2)+'%,'+dy.toFixed(2)+'%,0) rotate('+angle.toFixed(2)+'deg) scale('+k.toFixed(3)+')';
  // La bruma tiene su propia deriva lenta. Solo las estrellas
  // necesitan seguir el ángulo de la cámara durante la órbita.
  if(!app.classList.contains('orbitMoving')){
   sky.style.transform=turn(6*x+2*y,3.5*x,3*y+1.4*z,1.04+.018*depth);
  }
  const transform=turn(10*x+3*y,5*x,4*y+1.8*z,1.13+.03*depth);
  if(stars.style.transform!==transform)stars.style.transform=transform;
 }
 let allowed=!read('stillMap',false);
 const tints=palettes.map(haloTint),lit=new WeakSet();
 function illuminate(lightweight){
  if(!graph||!plane.classList.contains('wide'))return;
  // La corona de la canción ya ilumina el centro, incluso al alejarse.
  if((!graph.root.t||graph.disc||graph.atlas)&&!lit.has(graph.centerEl)){
   addHalo(graph.centerEl,graph.root.a,tints,lightweight);
   lit.add(graph.centerEl);
  }
  for(const [depth,{group}] of graph.mounted){
   if(lit.has(group))continue;
   for(const i of graph.bands[depth]){
    const {el,v}=graph.records[i];
    if(el)addHalo(el,v.a,tints,lightweight);
   }
   lit.add(group);
  }
 }
 const pulses=[],byRoute=new Map();
 const active=()=>allowed&&!reduced.matches;
 let deferred=false,covered=false,paced=false,orbiting=false;
 let timer=0,frame=0,last=0;
 // Safari puede enviar pagehide antes de visibilitychange. Volver de la
 // caché o descongelar el documento tampoco implica que la pestaña se vea.
 let away=false,frozen=false,backgrounded=!!document.hidden;
 const offscreen=()=>backgrounded||document.hidden;
 const asleep=()=>offscreen()||covered;
 // En móvil, mover todos los destellos juntos. Mientras la cámara gira
 // aprovechamos su propio fotograma en vez de despertar otra vez la pantalla.
 function advanceLights(now){
  if(!paced||asleep())return;
  const delta=last?limit(now-last,0,150):0;
  last=now;
  for(const light of pulses){
   const period=+light.dataset.period;
   light.elapsed+=delta;
   if(light.elapsed>=period){light.elapsed%=period;redirect(light)}
   if(surface?.active)continue;
   const f=light.elapsed/period;
   light.style.offsetDistance=(f*100).toFixed(2)+'%';
   const alpha=graph.mounted.get(graph.records[+light.dataset.routeIndex]?.depth)?.alpha??1;
   light.style.opacity=(alpha*(.25+.73*Math.min(1,f*10,(1-f)*10))).toFixed(2);
  }
 }
 function scheduleLights(){
  if(!paced||!pulses.length||asleep()||orbiting||stage.inert){
   if(timer)clearTimeout(timer);
   if(frame)cancelAnimationFrame(frame);
   timer=frame=0;
   if(!paced||asleep())last=0;
   return;
  }
  if(timer||frame)return;
  timer=setTimeout(()=>{
   timer=0;
   frame=requestAnimationFrame(now=>{
    frame=0;
    advanceLights(now);
    scheduleLights();
   });
  },limited?75:58);
 }
 function paint(){
  if(offscreen()){deferred=true;return}
  deferred=false;
  const lightweight=compact()||graph?.w<681;
  const saveData=saving(),animate=active()&&!saveData;
  illuminate(lightweight);
  app.classList.toggle('flowing',active());
  app.classList.toggle('solarDetail',!saveData&&!limited);
  app.classList.toggle('meteorEnabled',animate);
  app.classList.toggle('drifting',animate&&!lightweight);
  paced=animate&&typeof requestAnimationFrame==='function';
  app.classList.toggle('pacedLights',paced);
  if(!active())sky.style.transform=stars.style.transform='';
  if(!animate||!graph||!window.CSS?.supports('offset-path','path("M0 0L1 1")')){
   byRoute.clear();
   while(pulses.length)pulses.pop().remove();
   scheduleLights();
   return;
  }
  syncLights(lightweight);
  scheduleLights();
 }
 // Elegir una conexión libre de la misma capa. El navegador conserva el
 // reloj CSS del haz y solo se lee el SVG al completar cada recorrido.
 function redirect(light){
  const previous=+light.dataset.routeIndex;
  if(asleep()||byRoute.get(previous)!==light||previous===graph.leader||
     (typeof quickMap!=='undefined'&&quickMap))return;
  const depth=graph.records[previous]?.depth,band=graph.mounted.get(depth);
  if(!band||band.group!==light.parentNode)return;
  let count=0,next;
  for(const i of graph.bands[depth]){
   if(byRoute.has(i))continue;
   count++;
   if(Math.random()<1/count)next=i;
  }
  if(next==null)return;
  const route=band.lines.querySelector('[data-line="'+next+'"] .route');
  if(!route)return;
  byRoute.delete(previous);
  assign(light,next,route);
 }
 function assign(light,i,route){
  byRoute.set(i,light);
  light.dataset.routeIndex=i;
  light.className=i===graph.leader?'signalLight goldenLight':'signalLight';
  const d=surface?surface.readPath(route):route.getAttribute('d');
  if(!surface?.track(light,d))light.style.offsetPath='path("'+d+'")';
 }
 function createLight(){
  const light=document.createElement('span');
  light.setAttribute('aria-hidden','true');
  light.addEventListener('animationiteration',()=>redirect(light));
  return light;
 }
 function syncLights(lightweight){
  const budget=limited||visibleDepth>1?3:lightweight?4:6;
  const selected=new Set(),leader=graph.leader;
  if(leader>=0&&graph.mounted.has(graph.records[leader].depth))selected.add(leader);
  // Una rama libre permite alternar incluso en mapas pequeños. Conservar
  // los trayectos en curso al actualizar las etiquetas o cambiar de nivel.
  const rings=[];
  let total=selected.size;
  for(const depth of [visibleDepth,visibleDepth-1]){
   const band=graph.mounted.get(depth);
   if(!band)continue;
   const ids=graph.bands[depth].filter(i=>!selected.has(i));
   total+=ids.length;
   if(ids.length)rings.push({band,ids});
  }
  const count=Math.min(budget,total>3?total-1:total);
  // Repartir los haces entre la capa nueva y la anterior. La conexión
  // dorada sigue apuntando a la recomendación destacada.
  let ring=0;
  while(selected.size<count&&rings.length){
   const {band,ids}=rings[ring];
   const light=pulses[selected.size];
   const previous=light?.parentNode===band.group?ids.indexOf(+light.dataset.routeIndex):-1;
   const j=previous>=0?previous:Math.floor(Math.random()*ids.length);
   selected.add(ids[j]);
   ids[j]=ids[ids.length-1];ids.pop();
   if(!ids.length)rings.splice(ring,1);
   else ring++;
   if(ring===rings.length)ring=0;
  }
  byRoute.clear();
  const beat=graph.tempo>0?limit(60000/graph.tempo,380,650):520;
  const beats=[8,6,9,7,8,6];
  let slot=0;
  for(const i of selected){
   const band=graph.mounted.get(graph.records[i].depth);
   const route=band?.lines.querySelector('[data-line="'+i+'"] .route');
   if(!route)continue;
   const light=pulses[slot]??=createLight();
   assign(light,i,route);
   const period=Math.round(beat*beats[slot]);
   if(light.parentNode!==band.group||+light.dataset.period!==period){
    light.dataset.period=period;
    const phase=(slot+.25+.5*Math.random())/count;
    light.elapsed=Math.round(period*phase);
    light.style.animationDelay=-light.elapsed+'ms';
    light.style.animationDuration=period+'ms';
    if(light.parentNode!==band.group)band.group.prepend(light);
   }
   slot++;
  }
  while(pulses.length>slot)pulses.pop().remove();
 }
 function visibility(){
  app.classList.toggle('sleeping',asleep());
  if(!asleep()&&deferred)paint();
  else scheduleLights();
 }
 function pageVisibility(){
  const hidden=away||frozen||!!document.hidden;
  if(hidden===backgrounded)return;
  backgrounded=hidden;
  app.classList.toggle('backgrounded',hidden);
  visibility();
  // Suspender solo el dibujo. El proveedor, PiP y el reloj de la canción
  // siguen recibiendo sus propios eventos de reproducción.
  mapVisibility(hidden);
  idleOrbit.visibility(hidden);
  loopMotion.visibility(hidden);
  scheduleLyricAffinity.visibility(hidden);
 }
 app.classList.toggle('backgrounded',backgrounded);
 visibility();
 document.addEventListener('visibilitychange',pageVisibility);
 window.addEventListener('pagehide',()=>{away=true;pageVisibility()});
 window.addEventListener('pageshow',()=>{away=false;pageVisibility()});
 document.addEventListener('freeze',()=>{frozen=true;pageVisibility()});
 document.addEventListener('resume',()=>{frozen=false;pageVisibility()});
 // Reenlazar el destello al trayecto móvil del loop si cambió su presupuesto.
 function preferences(){loopMotion.release();paint();loopMotion.project()}
 for(const source of [reduced,compactView,reducedData]){
  source?.addEventListener?.('change',preferences);
 }
 // Los cambios de latencia o velocidad de red no cambian el mapa.
 let saveData=device.connection?.saveData;
 device.connection?.addEventListener?.('change',()=>{
  if(saveData===device.connection.saveData)return;
  saveData=device.connection.saveData;
  preferences();
 });
 function playing(){app.classList.toggle('audible',isRunning())}
 audio.addEventListener('playing',playing);
 audio.addEventListener('pause',playing);
 audio.addEventListener('ended',playing);
 let lastX=0,lastY=0;
 return {
  orient,advanceLights,surface,
  cover(on){
   if(on===covered)return;
   covered=on;
   visibility();
   loopMotion.project();
  },
  setOrbit(on){
   // Al entrar o salir de Mi Órbita cambia el escenario visible, incluso
   // cuando el reloj automático todavía está esperando el primer gesto.
   if(on===orbiting)return scheduleLights();
   orbiting=on;
   if(!on)surface?.clear();
   app.classList.toggle('orbitMoving',on);
   scheduleLights();
  },
  get suspended(){return asleep()},
  get backgrounded(){return offscreen()},
  get enabled(){return active()},
  get lightweight(){return compact()||graph?.w<681},
  get limited(){return limited||saving()},
  get saving(){return saving()},
  refreshLights(){if(offscreen())deferred=true;else if(pulses.length)syncLights(this.lightweight)},
  get lights(){return pulses},
  lightFor:i=>byRoute.get(i),
  move(x,y){
   const dx=Math.round(limit(x*.045,-34,34)),dy=Math.round(limit(y*.045,-22,22));
   if(dx===lastX&&dy===lastY)return;
   lastX=dx;lastY=dy;
   background.style.transform=dx||dy?'translate3d('+dx+'px,'+dy+'px,0)':'';
  },
  setEnabled(value){allowed=!!value;save('stillMap',!allowed);preferences()},
  refresh:paint
 };
})();
function refreshMotion(){motion.refresh()}
