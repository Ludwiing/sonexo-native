// El recorrido llega al centro con el reloj del reproductor. La posición
// almacenada en el grafo nunca cambia, incluso durante una pausa o un giro.
function loopEase(t){
 const p=Math.max(0,Math.min(1,t));
 return p*p*(3-2*p);
}
function loopEnvelope(fraction,duration,arriving=false){
 // Un disco largo y un fragmento comparten los últimos tres segundos.
 // Acortar ambos fundidos si la pista dura muy poco.
 const seconds=Number.isFinite(duration)&&duration>0?duration:30;
 const remaining=(1-fraction)*seconds;
 const outgoing=loopEase(remaining/Math.min(3,seconds*.2));
 const incoming=arriving?loopEase(fraction*seconds/Math.min(.75,seconds*.15)):1;
 return {outgoing,incoming,gain:outgoing*incoming};
}
function loopPose(fraction,from,to,duration) {
 const f=Math.max(0,Math.min(1,fraction||0));
 const {outgoing}=loopEnvelope(f,duration);
 // Reservar la última parte del trayecto para el fundido. Al llegar, la
 // velocidad es cero y la portada entrante mide exactamente lo que la central.
 // Antes del fundido, dejar sitio para ambas portadas incluso en órbitas cortas.
 const distance=Math.hypot(to.x-from.x,to.y-from.y);
 const gap=(to.s+from.s)*.55;
 const approach=Math.min(.67,.8*Math.max(0,1-gap/Math.max(1,distance))+.05);
 const travel=1-(1-approach*f)*outgoing;
 return {x:(to.x-from.x)*travel,y:(to.y-from.y)*travel,travel,
  scale:1+(to.s/from.s-1)*(1-(1-.2*f)*outgoing),outgoing,
  caption:Math.max(0,Math.min(1,(.68-f)/.2))};
}

// Dos perfiles circulares en el eje de unión. El máximo suavizado de
// sus secciones crea un cuello continuo y se reduce a un disco al llegar.
function loopMorph(from,to,pose){
 const mix=1-pose.outgoing,dx=(from.x-to.x)*(1-pose.travel)/to.s;
 const dy=(from.y-to.y)*(1-pose.travel)/to.s,d=Math.hypot(dx,dy);
 const x=d?dx/d:1,y=d?dy/d:0;
 const a=.5*(1-.32*mix),b=from.s*pose.scale/(2*to.s);
 const gap=d-a-b,join=loopEase((.19-gap)/.19);
 const round=loopEase(mix/.22)*loopEase((1-mix)/.23);
 const liquid=gap<.19&&mix>.015&&mix<.98;
 const result={dx,dy,a,b,join,round,alpha:loopEase((mix-.015)/.1)*loopEase((.98-mix)/.12)*loopEase((.19-gap)/.1),
  angle:Math.atan2(x,-y)*180/Math.PI,blend:loopEase((mix-.18)/.64),outline:[]};
 if(!liquid)return result;
 const low=Math.min(-a,d-b),high=Math.max(a,d+b);
 const soft=Math.min(.24,Math.min(a,b)*.84)*loopEase(d/.5);
 const top=[],bottom=[];
 // Muestreo más denso en los extremos verticales de la curva.
 for(let i=0;i<=72;i++){
  const u=low+(high-low)*(.5-.5*Math.cos(Math.PI*i/72));
  const l=a*a-u*u,r=b*b-(u-d)*(u-d);
  const h=soft?Math.max(0,1-Math.abs(l-r)/soft):0;
  const v=Math.sqrt(Math.max(0,Math.max(l,r)+soft*h*h*.25));
  top.push([x*u-y*v,y*u+x*v]);
  bottom.push([x*u+y*v,y*u-x*v]);
 }
 result.outline=top.concat(bottom.reverse());
 return result;
}

// Una sola máscara recorta las dos imágenes sin rotar el arte ni los textos.
// La cámara 3D vuelve a enlazar las ramas en cada proyección. Reutilizar
// la capa mientras sean las mismas dos portadas.
let liquidPair;
function paintLiquid(center,el,shape){
 const old=center.querySelector?.('.coverlink > .art'),next=el.querySelector?.('.coverlink > .art');
 if(!old||!next||!shape.outline.length)return;
 if(liquidPair?.old!==old||liquidPair.next!==next){
  liquidPair?.layer.remove();
  const layer=document.createElement('span');
  layer.className='liquidPair';
  layer.setAttribute('aria-hidden','true');
  const images=[old,next].map(art=>{
   const copy=art.cloneNode(true);
   copy.removeAttribute('data-art');
   copy.className='liquidCover';
   layer.append(copy);
   return copy;
  });
  // Las dos texturas desenfocadas rellenan únicamente la unión entre
  // las portadas. No se aplica un filtro a todo el mapa.
  const bridge=document.createElement('span');
  bridge.className='liquidBridge';
  for(const image of images)bridge.append(image.cloneNode(true));
  layer.prepend(bridge);
  center.querySelector('.unit').append(layer);
  liquidPair={old,next,layer,images,bridge};
 }
 const {layer,bridge,images:[first,second]}=liquidPair;
 const pct=n=>(50+25*n).toFixed(3)+'%';
 layer.style.clipPath='polygon('+shape.outline.map(([x,y])=>pct(x)+' '+pct(y)).join(',')+')';
 layer.style.background='linear-gradient('+shape.angle+'deg,'+(old.style.getPropertyValue('--c1')||'#292536')+','+(next.style.getPropertyValue('--c2')||'#50394a')+')';
 // El excedente cubre el puente y se retira al recuperar la forma final.
 const bleed=1+.16*shape.join*(1-shape.blend);
 first.style.width=50*shape.a*bleed+'%';
 second.style.width=50*shape.b*bleed+'%';
 second.style.left=pct(shape.dx);second.style.top=pct(shape.dy);
 bridge.style.left=pct(shape.dx/2);bridge.style.top=pct(shape.dy/2);
 bridge.lastElementChild.style.opacity=shape.blend;
 // Recortar la textura en coordenadas radiales antes de llegar a la
 // esquina de la foto. Así no queda una arista recta dentro del cuello.
 const fade=loopEase((1-shape.blend)/.34);
 const radial='radial-gradient(circle closest-side,black '+(100-27*fade)+'%,transparent '+(120-20*fade)+'%)';
 first.style.webkitMaskImage=first.style.maskImage=radial;
 const edge=6-65*shape.blend;
 const mask='linear-gradient('+shape.angle+'deg,transparent '+edge+'%,black '+(edge+45)+'%)';
 second.style.webkitMaskImage=second.style.maskImage=radial+','+mask;
 layer.hidden=false;layer.style.opacity=shape.alpha;
}

// Formatos de routes() y mapCamera(): M…C… y M…Q…. Se corrigen también
// los extremos de las ramas secundarias y las conexiones del siguiente nivel.
function loopEdge(d,atStart,atEnd,ratio=1){
 const points=Array.isArray(d)?d:d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi).map(Number);
 const n=points.length/2-1;
 return ({x,y})=>{
  const out=points.map((value,i)=>{
   const t=Math.floor(i/2)/n;
   const amount=ratio*((atStart?1-t:0)+(atEnd?t:0));
   return Math.round((value+amount*(i%2?y:x))*100)/100;
  });
  return 'M'+out[0]+' '+out[1]+(n===3?'C':n===2?'Q':'L')+out.slice(2).join(' ');
 };
}

const loopMotion=(()=>{
 let binding=null,frame=0,last=0,progress=0,held=false;
 let branchFrame=0,deferred=false;
 const offscreen=()=>document.hidden||(typeof motion!=='undefined'&&motion.backgrounded);
 // La cámara personal cubre el mapa. Seguir preparando la pista y el
 // fundido, sin repintar la portada que está detrás de Mi Órbita.
 const covered=()=>motion.suspended||(typeof stage!=='undefined'&&stage.inert);
 function visibility(hidden){
  if(hidden){
   if(frame)cancelAnimationFrame(frame);
   if(branchFrame){cancelAnimationFrame(branchFrame);deferred=true}
   frame=branchFrame=last=0;
  }else if(deferred){
   deferred=false;
   sync();
  }else project();
 }
 let duration=0,reportedAt=0,running=false,arriving=false;
 let gain=1,baseVolume,lastVolume,locked=false;
 function applyGain(factor){
  if(gain===factor)return;
  gain=factor;
  if(streaming){
   try{streaming.setLoopGain?.(factor)?.catch?.(()=>{})}catch{}
   return;
  }
  // Conservar cualquier cambio de volumen del oyente. Algunos dispositivos
  // solo aceptan volumen físico. Mantener allí la salida nativa del audio.
  if((locked&&factor!==1)||!Number.isFinite(audio.volume))return;
  if(baseVolume==null||Math.abs(audio.volume-lastVolume)>.0001)baseVolume=audio.volume;
  try{
   const target=baseVolume*factor;
   audio.volume=target;
   lastVolume=audio.volume;
   locked=Math.abs(target-lastVolume)>.05;
  }catch{locked=true}
  if(factor===1){baseVolume=lastVolume=undefined;locked=false}
 }
 function getVolume(){
  return baseVolume!=null&&Math.abs(audio.volume-lastVolume)<.0001?baseVolume:audio.volume;
 }
 function setVolume(value){
  if(streaming||!Number.isFinite(value))return false;
  const target=value*gain;
  audio.volume=target;
  if(Math.abs(audio.volume-target)>.01)return false;
  baseVolume=value;lastVolume=audio.volume;
  if(loopOn)project();
  return true;
 }
 function resetTrack(){
  applyGain(1);
  if(frame)cancelAnimationFrame(frame);
  if(branchFrame)cancelAnimationFrame(branchFrame);
  frame=branchFrame=last=duration=progress=reportedAt=0;
  deferred=false;
  baseVolume=lastVolume=undefined;
  locked=running=false;
  arriving=loopOn&&held;
 }
 // Un haz puede cambiar de rama al terminar el recorrido. Consultar solo
 // la asociación actual, sin volver a buscar elementos en el DOM.
 function updateEdge(edge,d){
  if(!motion.surface?.defer(edge.path,d))edge.path.setAttribute('d',d);
  const light=edge.index!=null&&motion.lightFor?.(edge.index);
  if(light&&!motion.surface?.track(light,d))light.style.offsetPath='path("'+d+'")';
 }
 function release(){
  if(!binding)return;
  const {el,center,edges,wire}=binding;
  el.style.removeProperty('translate');
  el.style.removeProperty('--arrival-scale');
  el.style.removeProperty('--arrival-label');
  el.classList.remove('loopIncoming');
  if(binding.outgoing<1)clearMorph();
  if(liquidPair){liquidPair.layer.remove();liquidPair=null}
  plane.classList.remove('loopFading');
  center.classList.remove('loopOutgoing');
  wire.classList.remove('loopPull');
  for(const e of edges)updateEdge(e,e.d);
  binding=null;
 }
 function canMove(){
  return loopOn && graph?.loopIndex>=0 && cur.id===loopSeed?.id &&
   graph.records[graph.loopIndex]?.el && graph.records[graph.loopIndex].parent===-1 && motion.enabled;
 }
 function bind(){
  const i=graph.loopIndex,point=graph.records[i],el=point.el;
  const first=graph.mounted.get(0);
  const wire=first?.lines.querySelector('[data-line="'+i+'"]');
  if(!wire||!el)return null;
  const readPath=path=>motion.surface?motion.surface.readPath(path):path.getAttribute('d');
  const edges=[];
  for(const [depth,band] of graph.mounted){
   if(depth>1)break;
   for(const path of band.lines.querySelectorAll('.route,.branch')){
    const side=path.hasAttribute('data-between');
    const [a,b]=side?path.dataset.between.split(' ').map(Number):[+path.parentNode.dataset.line];
    // Las ramas punteadas invierten el sentido en la cámara 3D.
    const start=side?(explorer3d.enabled?b:a):graph.records[a].parent;
    const end=side?(explorer3d.enabled?a:b):a;
    if(start!==i&&end!==i)continue;
    const d=readPath(path);
    edges.push({path,d,index:side?null:a,start:start===i,end:end===i,
     move:loopEdge(d,start===i,end===i,explorer3d.enabled?1:layerScale(0,depth))});
   }
  }
  const coords=readPath(wire.querySelector('.route')).match(/-?[\d.]+(?:e[+-]?\d+)?/gi).map(Number);
  const projected=explorer3d.enabled;
  const bandScale=projected?1:Math.min(1,zoom);
  const nodeScale=projected?1/(Number(el.style.getPropertyValue('--bandInverse'))||1):1;
  const center=graph.centerEl;
  const from={x:coords.at(-2),y:coords.at(-1),s:point.s*nodeScale};
  const to={x:coords[0],y:coords[1],s:graph.center.s*limit(zoom,.32,1)/bandScale};
  el.classList.add('loopIncoming');
  center.classList.add('loopOutgoing');
  wire.classList.add('loopPull');
  return {el,center,from,to,wire,edges,projected,bands:graph.mounted.size};
 }
 // Durante una órbita la cámara calcula estas cúbicas de todas formas.
 // Usar sus puntos numéricos directamente, sin buscar ni analizar de nuevo
 // el SVG ni invalidar las clases que controlan el fundido en cada cuadro.
 function reproject(){
  if(!binding?.projected||!canMove()||offscreen()||covered()||
     binding.center!==graph.centerEl||binding.bands!==graph.mounted.size||
     binding.el!==graph.records[graph.loopIndex].el)return;
  const state=binding;
  state.f=undefined;
  state.byPath??=new Map(state.edges.map(edge=>[edge.path,edge]));
  return (path,d,a,u,v,b)=>{
   const edge=state.byPath.get(path);
   if(!edge)return false;
   edge.d=d;
   edge.move=loopEdge([a.x,a.y,u.x,u.y,v.x,v.y,b.x,b.y],edge.start,edge.end);
   if(edge.index===graph.loopIndex){
    state.from={x:b.x,y:b.y,s:graph.records[edge.index].s*b.size};
    state.to={x:a.x,y:a.y,s:graph.center.s*limit(zoom,.32,1)};
   }
   return true;
  };
 }
 function clearMorph(){
  plane.style.removeProperty('--loop-out');
  if(liquidPair)liquidPair.layer.hidden=true;
  for(const node of [binding.el,binding.center])
   for(const key of ['base','rim','round'])
    node.style.removeProperty('--loop-'+key);
 }
 function paint(f){
  if(offscreen()||typeof motion!=='undefined'&&covered())return;
  if(!canMove()){release();return}
  binding??=bind();
  if(!binding||binding.f===f)return;
  const {el,from,to,edges}=binding;
  const pose=loopPose(f,from,to,duration);
  binding.f=f;
  el.style.translate=pose.x.toFixed(2)+'px '+pose.y.toFixed(2)+'px';
  el.style.setProperty('--arrival-scale',pose.scale.toFixed(4));
  el.style.setProperty('--arrival-label',pose.caption.toFixed(3));
  if(binding.outgoing!==pose.outgoing){
   const wasFading=binding.outgoing<1;
   binding.outgoing=pose.outgoing;
   plane.classList.toggle('loopFading',pose.outgoing<1);
   if(pose.outgoing<1){
    const shape=loopMorph(from,to,pose);
    plane.style.setProperty('--loop-out',pose.outgoing.toFixed(4));
    const mix=1-pose.outgoing;
    for(const node of [el,binding.center]){
     node.style.setProperty('--loop-rim',(1-loopEase(mix/.2)).toFixed(4));
     node.style.setProperty('--loop-round',(50*shape.round).toFixed(2)+'%');
    }
    el.style.setProperty('--loop-base',(1-shape.alpha).toFixed(4));
    binding.center.style.setProperty('--loop-base',((1-shape.alpha)*(1-shape.blend)).toFixed(4));
    if(shape.outline.length)paintLiquid(binding.center,el,shape);
    else if(liquidPair)liquidPair.layer.hidden=true;
   }else if(wasFading){
    clearMorph();
    if(liquidPair){liquidPair.layer.remove();liquidPair=null}
   }
  }
  for(const e of edges)updateEdge(e,e.move(pose));
 }
 function readPosition(now){
  if(!streaming&&Number.isFinite(audio.duration)&&audio.duration>0){
   duration=audio.duration;
   return Math.min(1,audio.currentTime/duration);
  }
  // Los SDK envían el reloj a intervalos. Interpolar como máximo 750 ms
  // impide que la música avance indefinidamente si deja de llegar audio.
  if(!streaming||!running)return progress;
  const dt=Math.min(.75,Math.max(0,(now-reportedAt)/1000));
  return Math.min(1,progress+dt/(duration||30));
 }
 function tick(now){
  frame=0;
  if(!loopOn||held||!isRunning()||offscreen())return;
  if(now-last<(gain<1?16:32)){frame=requestAnimationFrame(tick);return}
  last=now;
  project(now);
 }
 function project(now=performance.now()){
  if(!loopOn||streaming?.service==='spotify'){release();return}
  if(held){paint(1);return}
  const f=readPosition(now);
  const fade=loopEnvelope(f,duration,arriving);
  if(fade.incoming===1)arriving=false;
  let factor=fade.gain;
  if(!streaming){
   // El solapamiento ya hizo subir el volumen de la muestra entrante. Si
   // no estaba permitido, evitar silenciar el inicio del relevo secuencial.
   arriving=false;
   factor=fade.outgoing;
   const remaining=duration*(1-f);
   const next=planNextPreview(remaining);
   if(next){
    const master=getVolume();
    factor=previewMix.gains(remaining,Math.min(3,duration*.2),master);
   }
  }
  applyGain(factor);
  // Aunque el mapa duerma, el fundido sigue al reloj del audio.
  if(offscreen())return;
  paint(f);
  // En canciones completas el reloj del proveedor y la cámara ya mueven
  // la portada en móvil. Reservar la interpolación rápida para los fundidos.
  // La órbita ya proyecta la llegada en su propio fotograma. Mantener
  // el reloj independiente para el audio durante los fundidos.
  const orbiting=typeof idleOrbit!=='undefined'&&idleOrbit.moving;
  const interpolate=binding&&!orbiting&&!covered()&&(!streaming||!motion.lightweight);
  const fading=fade.gain<1||(duration>0&&duration*(1-f)<=3.75);
  if(!frame&&running&&(interpolate||fading)&&typeof requestAnimationFrame==='function'){
   frame=requestAnimationFrame(tick);
  }
 }
 function seek(fraction,seconds){
  if(!Number.isFinite(fraction))return;
  progress=Math.min(1,Math.max(0,fraction));
  if(Number.isFinite(seconds)&&seconds>0)duration=seconds;
  reportedAt=performance.now();
  if(loopOn&&!held)project(reportedAt);
 }
 function finish(){
  if(!loopOn)return;
  held=true;progress=1;
  if(streaming)applyGain(0);
  project();
 }
 function begin(){
  if(!held)return;
  held=false;reportedAt=performance.now();
 }
 function sync(){
  const now=performance.now();
  if(running!==isRunning()){
   progress=readPosition(now);
   reportedAt=now;running=isRunning();
  }
  if(!loopOn||streaming?.service==='spotify'){
   held=arriving=false;applyGain(1);
  }else if(held){
   // La portada queda en el centro hasta confirmar el audio de destino.
   if(streaming&&arriving&&!loadingSample&&loopSeed?.id!==currentSample?.id)applyGain(0);
   return;
  }
  if(!graph?.mounted){project(now);return}
  if(offscreen()){deferred=true;project(now);return}
  const personal=typeof personalLoop!=='undefined'&&personalLoop;
  const following=!personal&&!graph.atlas&&loopOn&&loopSeed?.id===cur.id&&cur.t&&currentSample?.id===cur.id;
  const next=following||personal?loopCandidate():queuedNext;
  // Una elección manual identifica la edición exacta, incluso en una rama
  // exterior. Solo las conexiones directas pueden viajar por el enlace al centro.
  const manual=!!(following&&queuedNext);
  let index;
  if(manual)index=graph.records.findIndex(p=>p.v.id===next.id);
  else if(following)index=next?graph.bands[0].find(i=>keyOf(graph.records[i].v)===keyOf(next))??-1:-1;
  const tip=next?tr('Siguiente · ','Next · ')+next.title+' · '+next.artist:loopOn?tr('Siguiente','Next'):streaming?tr('Canción siguiente','Next song'):tr('Fragmento siguiente','Next preview');
  $('nextAudio').title=tip;$('nextAudio').setAttribute('aria-label',tip);
  if(graph.loopIndex!==index||!!graph.manualNext!==manual){
   graph.loopIndex=index;graph.manualNext=manual;
   if(visibleDepth>=0){showLeader(visibleDepth,true);refreshMotion()}
  }
  // Si las ramas visibles ya se escucharon se incorpora la nueva candidata
  // a la primera capa. Mantener el origen como enlace de regreso.
  if(branchFrame){cancelAnimationFrame(branchFrame);branchFrame=0}
  if(next&&index===-1&&!manual){
   const net=graph;
   branchFrame=requestAnimationFrame(()=>{
    branchFrame=0;
    if(offscreen()){deferred=true;return}
    if(net!==graph||!loopOn||next!==loopCandidate()||currentSample?.id!==cur.id)return;
    const remaining=active.filter(p=>keyOf(p.v)!==keyOf(next));
    const origin=remaining.find(p=>p.origin);
    active=[{...match(cur,next),planned:true},...(origin?[origin]:[]),...remaining.filter(p=>!p.origin)].slice(0,8);
    draw(false);
   });
  }
  if(binding&&binding.el!==graph.records[index]?.el)release();
  if(!following)release();
  project(now);
 }
 return {sync,seek,finish,begin,resetTrack,project,release,reproject,getVolume,setVolume,visibility,
  get duration(){return duration},
  elapsed:now=>duration*readPosition(now)};
})();
