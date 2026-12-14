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

// Deformación en el eje que une las portadas. Una matriz simétrica
// estira en esa dirección sin girar las imágenes ni sus controles.
function loopMorph(from,to,pose){
 const dx=from.x-to.x,dy=from.y-to.y,d=Math.hypot(dx,dy);
 const x=d?dx/d:1,y=d?dy/d:0;
 const mix=1-pose.outgoing;
 const radius=(to.s+from.s*pose.scale)/2;
 const separation=d*(1-pose.travel)/radius;
 const contact=loopEase((1.35-separation)/.85);
 const pulse=4*mix*(1-mix);
 const stretch=pulse*(.055+.12*contact);
 const a=1+stretch*x*x,b=stretch*x*y,c=1+stretch*y*y;
 return {
  matrix:'matrix('+[a,b,b,c].map(v=>v.toFixed(4)).join(',')+',0,0)',
  angle:(Math.atan2(x,-y)*180/Math.PI).toFixed(2)+'deg',
  blend:contact*pulse,
  opacity:1-loopEase((mix-.2)/.8),
  rim:1-loopEase(mix/.36),
  round:20*pulse
 };
}

// Formatos de routes() y mapCamera(): M…C… y M…Q…. Se corrigen también
// los extremos de las ramas secundarias y las conexiones del siguiente nivel.
function loopEdge(d,atStart,atEnd,ratio=1){
 const points=d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi).map(Number);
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
  edge.path.setAttribute('d',d);
  const light=edge.index!=null&&motion.lightFor?.(edge.index);
  if(light)light.style.offsetPath='path("'+d+'")';
 }
 function release(){
  if(!binding)return;
  const {el,center,edges,wire}=binding;
  el.style.removeProperty('translate');
  el.style.removeProperty('--arrival-scale');
  el.style.removeProperty('--arrival-label');
  el.classList.remove('loopIncoming');
  if(binding.outgoing<1)clearMorph();
  plane.classList.remove('loopFading');
  center.classList.remove('loopOutgoing');
  wire.classList.remove('loopPull');
  for(const e of edges)updateEdge(e,e.d);
  binding=null;
 }
 function canMove(){
  return loopOn && graph?.loopIndex>=0 && cur.id===loopSeed?.id &&
   graph.records[graph.loopIndex]?.el && motion.enabled;
 }
 function bind(){
  const i=graph.loopIndex,point=graph.records[i],el=point.el;
  const first=graph.mounted.get(0);
  const wire=first?.lines.querySelector('[data-line="'+i+'"]');
  if(!wire||!el)return null;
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
    const d=path.getAttribute('d');
    edges.push({path,d,index:side?null:a,move:loopEdge(d,start===i,end===i,explorer3d.enabled?1:layerScale(0,depth))});
   }
  }
  const coords=wire.querySelector('.route').getAttribute('d').match(/-?[\d.]+(?:e[+-]?\d+)?/gi).map(Number);
  const projected=explorer3d.enabled;
  const bandScale=projected?1:Math.min(1,zoom);
  const nodeScale=projected?1/(Number(el.style.getPropertyValue('--bandInverse'))||1):1;
  const center=graph.centerEl;
  const from={x:coords.at(-2),y:coords.at(-1),s:point.s*nodeScale};
  const to={x:coords[0],y:coords[1],s:graph.center.s*limit(zoom,.32,1)/bandScale};
  el.classList.add('loopIncoming');
  center.classList.add('loopOutgoing');
  wire.classList.add('loopPull');
  return {el,center,from,to,wire,edges};
 }
 function clearMorph(){
  plane.style.removeProperty('--loop-out');
  for(const node of [binding.el,binding.center])
   for(const key of ['matrix','angle','blend','opacity','rim','round'])
    node.style.removeProperty('--loop-'+key);
 }
 function paint(f){
  if(offscreen()||typeof motion!=='undefined'&&motion.suspended)return;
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
    for(const node of [el,binding.center]){
     node.style.setProperty('--loop-matrix',shape.matrix);
     node.style.setProperty('--loop-rim',shape.rim.toFixed(4));
     node.style.setProperty('--loop-round',shape.round.toFixed(2)+'%');
    }
    el.style.setProperty('--loop-angle',shape.angle);
    el.style.setProperty('--loop-blend',shape.blend.toFixed(4));
    binding.center.style.setProperty('--loop-opacity',shape.opacity.toFixed(4));
   }else if(wasFading)clearMorph();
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
  if(!loopOn){release();return}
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
  const interpolate=binding&&!orbiting&&!motion.suspended&&(!streaming||!motion.lightweight);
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
  if(!loopOn){
   held=arriving=false;applyGain(1);
  }else if(held){
   // La portada queda en el centro hasta confirmar el audio de destino.
   if(streaming&&arriving&&!loadingSample&&loopSeed?.id!==currentSample?.id)applyGain(0);
   return;
  }
  if(!graph?.mounted){project(now);return}
  if(offscreen()){deferred=true;project(now);return}
  const following=!graph.atlas&&loopOn&&loopSeed?.id===cur.id&&cur.t&&currentSample?.id===cur.id;
  const next=following?loopCandidate():null;
  const index=following?(next?graph.bands[0].find(i=>keyOf(graph.records[i].v)===keyOf(next))??-1:-1):undefined;
  const tip=next?tr('Siguiente · ','Next · ')+next.title+' · '+next.artist:loopOn?tr('Siguiente','Next'):streaming?tr('Canción siguiente','Next song'):tr('Fragmento siguiente','Next preview');
  $('nextAudio').title=tip;$('nextAudio').setAttribute('aria-label',tip);
  if(graph.loopIndex!==index){
   graph.loopIndex=index;
   if(visibleDepth>=0){showLeader(visibleDepth);refreshMotion()}
  }
  // Si las ramas visibles ya se escucharon se incorpora la nueva candidata
  // a la primera capa. Mantener el origen como enlace de regreso.
  if(branchFrame){cancelAnimationFrame(branchFrame);branchFrame=0}
  if(next&&index===-1){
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
 return {sync,seek,finish,begin,resetTrack,project,release,getVolume,setVolume,visibility,
  get duration(){return duration},
  elapsed:now=>duration*readPosition(now)};
})();
