nodes.addEventListener('click',ev=>{
 const node=ev.target.closest('.node');if(!node)return;
 const j=Number(node.dataset.i),v=j<0?cur:graph.records[j]?.v;if(!v)return;
 if(ev.target.closest('.fav')){cancelClick();if(v.t)galaxies.saveChoice(v);else toggleSave(v);return}
 if(ev.target.closest('#seeTracks')){
  cancelClick();
  if(v.t||graph.disc)openRecord(v);else expandAlbum(item(v.a));
  return;
 }
 if(!ev.target.closest('.coverlink'))return;
 const start=node.querySelector('.art')?.getBoundingClientRect();
 if(graph.atlas){
  cancelClick();
  if(j>=0&&graph.artistTree)go(v,true,start);
  else if(j===-1&&graph.atlas.kind==='artists')$('showArtistTree').click();
  else if(j===-1)openNetworkTracks();
  else enterNetwork(graph.atlas.kind,v.node.key);
  return;
 }
 if(graph.disc&&j===-1){cancelClick();fit();return}
 // Solo los álbumes necesitan esperar un posible doble clic. Una canción
 // se centra antes de que la inercia de la rueda cancele la selección.
 if(j>=0&&v.t){cancelClick();go(v,true,start);return}
 if(!start){cancelClick();go(v);return}
 if(ev.detail===0&&!ev.pointerType&&j===-1&&!v.t){expandAlbum(v);return}
 chooseCover(ev,v,()=>j===-1?openRecord(v):go(v,true,start));
});
nodes.addEventListener('dblclick',ev=>{
 if(graph.atlas)return;
 const node=ev.target.closest('.coverlink')?.closest('.node');
 if(!node)return;
 const i=+node.dataset.i;
 if(i===-1?graph.disc:graph.records[i]?.v.t)return;
 if(node.querySelector('.art'))doubleCover(ev,i===-1?cur:graph.records[i]?.v);
});
$('home').onclick=()=>openChartHome();
$('prev').onclick=()=>navigate(-1);$('next').onclick=()=>navigate(1);
$('albums').onclick=()=>cur.t||graph.disc||mode==='genres'||mode==='artists'?go(item(cur.a)):fit();
$('songs').onclick=()=>cur.t&&(mode==='genres'||mode==='artists')?go(cur):cur.t||graph.disc?fit():expandAlbum(cur);
$('lucky').onclick=()=>{
 if(graph.atlas){
  const {kind,net,node}=graph.atlas;
  const options=net.list.filter(n=>n!==node&&n.tracks.length);
  if(options.length)enterNetwork(kind,options[Math.floor(Math.random()*options.length)].key);
  return;
 }
 let choices=SEED.filter(a=>a!==cur.a),a=choices[Math.floor(Math.random()*choices.length)];
 if(graph.disc){expandAlbum(item(a));return}
 go(item(a,cur.t?a.tracks[Math.floor(Math.random()*a.tracks.length)]:''))
};
$('in').onclick=()=>zoomStep(1);$('out').onclick=()=>zoomStep(-1);
$('fit').onclick=fit;$('zoomVal').onclick=fit;
if(!document.fullscreenEnabled)$('full').hidden=true;
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{notify(tr('Pantalla completa no disponible en esta ventana.','Full screen is unavailable in this window.'))}};
function syncFullscreenLabel(){
 const button=$('full');
 button.title=document.fullscreenElement?tr('Salir de pantalla completa','Exit full screen'):tr('Pantalla completa','Full screen');
 button.setAttribute('aria-label',button.title);
}
document.addEventListener('fullscreenchange',()=>{
 $('full').innerHTML=ic(document.fullscreenElement?'shrink':'full');
 syncFullscreenLabel();
});
function syncRotationLabel(active){
 const button=$('rotateMap');
 button.title=active?tr('Volver a desplazar al arrastrar','Switch back to dragging to pan'):tr('Girar al arrastrar','Drag to rotate');
 button.setAttribute('aria-label',button.title);
}
// Los gestos pertenecen al mapa. Los paneles y la búsqueda conservan el
// desplazamiento, el zoom del navegador y la selección de texto habituales.
const syncMapGestures=(()=>{
 const points=new Map(),rotateControl=$('rotateMap');
 let preferRotation=read('mapDrag','rotate')!=='pan';
 let rotating=false,dragging=false,held,blockedUntil=0,gesture=null,twist=0,gestureRect;
 // Solo una portada táctil queda abierta. Se guarda el elemento del mapa,
 // no el ID de la canción, para no confirmar una rama que ya se redibujó.
 let touchBranch=null;
 function dismissBranch(){
  if(!touchBranch)return;
  touchBranch.classList.remove('on');
  touchBranch=null;
  $('trace').hidden=true;
  lightPath(-1);
 }
 function previewBranch(node){
  if(!node.isConnected)return;
  const i=+node.dataset.i;
  touchBranch=node;
  node.classList.add('on');
  lightPath(i);
  describeBranch(i,node.querySelector('.coverlink'),true);
 }
 window.addEventListener('pointerdown',ev=>{
  if(touchBranch&&!stage.contains(ev.target)&&!$('trace').contains(ev.target))dismissBranch();
 },true);
 window.addEventListener('pointerover',ev=>{
  if(ev.pointerType==='mouse')dismissBranch();
 },true);
 window.addEventListener('keydown',dismissBranch,true);
 function bounds(){
  // El escenario no cambia de tamaño al transformar su contenido. Medir
  // una sola vez evita forzar layout entre dos actualizaciones de los dedos.
  return points.size||gesture ? (gestureRect??=stage.getBoundingClientRect()) : stage.getBoundingClientRect();
 }
 let wheelIdle;
 // A partir del tercer anillo el giro ya mueve decenas de portadas.
 // En el plano 2D el navegador puede trasladar las capas sin reproyectarlas.
 const dense=()=>graph?.mounted?.size>=(explorer3d.enabled?3:4);
 function settle(){
  if(points.size||gesture)return;
  gestureRect=null;
  setQuickMap(false);
 }
 window.addEventListener('resize',()=>{gestureRect=null});
 function clearHighlight(){
  dismissBranch();
  const focus=document.activeElement;
  if(focus&&stage.contains(focus))focus.blur();
  const on=nodes.querySelectorAll('.node.on');
  for(const el of on)el.classList.remove('on');
  if(on.length||!$('trace').hidden){$('trace').hidden=true;lightPath(-1)}
 }
 function setRotation(active){
  rotating=active;
  cancelClick();clearTimeout(held);clearHighlight();
  stage.classList.toggle('rotating',active);
  rotateControl.setAttribute('aria-pressed',String(active));
  syncRotationLabel(active);
 }
 rotateControl.onclick=()=>{
  if(!explorer3d.enabled)return;
  preferRotation=!rotating;
  save('mapDrag',preferRotation?'rotate':'pan');
  setRotation(preferRotation);
  notify(rotating?tr('Arrastra para girar la red.','Drag to rotate the network.'):tr('Arrastra para mover el mapa.','Drag to pan the map.'),2000);
 };
 // El clic sintético tras un gesto puede llegar a un botón que acaba de
 // pasar por debajo del dedo. Interceptarlo antes del reproductor delegado.
 function guardClick(ev){
  if(!stage.contains(ev.target))return;
  // Un clic táctil tardío sigue sin tener una pulsación nueva sobre la
  // portada. pointerdown levanta el bloqueo al iniciar otra interacción.
  const stale=blockedUntil&&ev.detail>0&&ev.target.closest('.coverlink');
  if(dragging||gesture||stale||performance.now()<blockedUntil){
   ev.preventDefault();ev.stopImmediatePropagation();
  }
 }
 for(const type of ['click','dblclick','auxclick'])window.addEventListener(type,guardClick,true);
 for(const type of ['dragstart','selectstart'])stage.addEventListener(type,ev=>ev.preventDefault());
 stage.addEventListener('contextmenu',ev=>{
  if(explorer3d.enabled||dragging||ev.pointerType==='touch')ev.preventDefault();
 });
 function startDrag(){
  clearTimeout(held);
  if(points.values().next().value.touch||dense())setQuickMap(true);
  if(!dragging){
   dragging=true;cancelClick();clearHighlight();stage.classList.add('drag');
  }
  for(const id of points.keys()){
   if(!stage.hasPointerCapture(id))stage.setPointerCapture(id);
  }
 }
 function fingers(){
  const [a,b]=points.values();
  const dx=b.x-a.x,dy=b.y-a.y;
  return {x:a.x+dx/2,y:a.y+dy/2,d:Math.hypot(dx,dy),angle:Math.atan2(dy,dx)};
 }
 // Una pequeña zona muerta evita girar por el temblor de un pellizco.
 function turn(angle){
  if(!explorer3d.enabled||!angle)return;
  const delta=Math.atan2(Math.sin(angle),Math.cos(angle));
  if(twist!==null){
   twist+=delta;
   if(Math.abs(twist)<.12)return;
   angle=twist-Math.sign(twist)*.12;twist=null;
  }else angle=delta;
  const rect=bounds();
  explorer3d.orbit(angle*Math.max(300,Math.min(rect.width,rect.height))/Math.PI,0);
 }
 function zoomAt(factor,x,y){
  const rect=bounds();
  magnifyBy(factor,Number.isFinite(x)?x-rect.left-rect.width/2:0,Number.isFinite(y)?y-rect.top-rect.height/2:0);
 }
 function panBy(dx,dy){
  if(!dx&&!dy)return;
  // El primer desplazamiento real devuelve el control de las capas al usuario.
  if(graph?.orbitLens)delete graph.orbitLens;
  tx+=dx;ty+=dy;
 }
 stage.addEventListener('pointerdown',ev=>{
  const mouse=ev.pointerType==='mouse',touch=ev.pointerType==='touch';
  const right=explorer3d.enabled&&mouse&&(ev.button===2||ev.ctrlKey);
  if(ev.button!==0&&!right&&ev.button!==1)return;
  if(right||ev.button===1)ev.preventDefault();
  if(!points.size)blockedUntil=0;
  clearTimeout(held);
  const control=ev.target.closest('[data-sample],.focus-actions,.chartBadge,.bestPin');
  // El modo se elige al pulsar y dura todo el arrastre. Mayús invierte
  // el botón izquierdo y la rueda pulsada siempre desplaza la cámara.
  const spin=right||explorer3d.enabled&&!control&&ev.button===0&&
    (mouse&&ev.shiftKey?!rotating:rotating);
  const tap=!right&&!control&&!points.size&&ev.button===0;
  const node=tap&&ev.target.closest('.coverlink')?.closest('.node');
  const cover=node&&node.querySelector('.art')?(+node.dataset.i<0?cur:graph.records[+node.dataset.i]?.v):null;
  // En Girar, distinguir una pulsación de un arrastre sobre la portada
  // con el mismo umbral de 6 px para el puntero y el dedo.
  const song=touch&&cover?.t&&+node.dataset.i>=0&&!graph.records[+node.dataset.i].number?node:null;
  // Una pista numerada conserva el toque para abrirla. Mantener pulsado
  // permite consultar su ficha y encolarla también en el mapa del álbum.
  const track=touch&&node&&graph.records[+node.dataset.i]?.number&&canQueueNext(graph.records[+node.dataset.i].v);
  const confirm=song&&song===touchBranch&&!$('trace').hidden;
  if(!confirm){
   dismissBranch();
   if(!$('trace').hidden){$('trace').hidden=true;lightPath(-1)}
  }
  const repeat=tap&&!song&&!graph?.atlas&&beginCoverPress(cover);
  points.set(ev.pointerId,{x:ev.clientX,y:ev.clientY,repeat,spin,touch,song,confirm});
  if(gesture)gesture.pointer=true;
  if(points.size>1){
   ev.preventDefault();twist=0;startDrag();return;
  }
  if(song){cancelClick();ev.preventDefault()}
  if(node&&!mouse&&(!spin||song||track)&&+node.dataset.i>=0){
   held=setTimeout(()=>{
    if(!node.isConnected)return;
    cancelClick();blockedUntil=Infinity;
    if(song||track){previewBranch(node);return}
    const i=+node.dataset.i;
    lightPath(i);describeBranch(i,node.querySelector('button'));
   },420);
  }
 });
 window.addEventListener('pointermove',ev=>{
  const p=points.get(ev.pointerId);if(!p)return;
  if(ev.pointerType==='mouse'&&ev.buttons===0)return endPointer(ev);
  if(!dragging&&Math.hypot(ev.clientX-p.x,ev.clientY-p.y)<6)return;
  if(!dragging)startDrag();
  // Con un puntero no hay que calcular dos veces el centro del gesto
  // ni crear objetos por cada evento de un ratón de alta frecuencia.
  if(points.size===1){
   const dx=ev.clientX-p.x,dy=ev.clientY-p.y;
   if(!dx&&!dy)return;
   p.x=ev.clientX;p.y=ev.clientY;
   if(explorer3d.enabled&&p.spin)explorer3d.orbit(dx,dy);
   else {panBy(dx,dy);scheduleMapTransform(true)}
   return;
  }
  const before=fingers();
  p.x=ev.clientX;p.y=ev.clientY;
  const after=fingers(),dx=after.x-before.x,dy=after.y-before.y;
  panBy(dx,dy);
  if(before.d>24&&after.d>24)turn(after.angle-before.angle);
  if(before.d>8&&after.d>8&&before.d!==after.d)zoomAt(after.d/before.d,after.x,after.y);
  else scheduleMapTransform(true);
 });
 function endPointer(ev){
  const press=points.get(ev.pointerId);if(!press)return;
  clearTimeout(held);points.delete(ev.pointerId);
  if(ev.type!=='pointerup'){cancelClick();dismissBranch();blockedUntil=Infinity}
  if(press.song&&!dragging&&!gesture&&!blockedUntil){
   // Resolver aquí protege también frente a los click/dblclick sintéticos
   // de Safari, que no siempre incluyen el tipo de puntero.
   blockedUntil=Infinity;
   const node=press.song;
   if(node.isConnected&&Math.hypot(ev.clientX-press.x,ev.clientY-press.y)<6){
    if(press.confirm&&touchBranch===node&&!$('trace').hidden){
     const v=graph.records[+node.dataset.i].v,start=node.querySelector('.art').getBoundingClientRect();
     dismissBranch();
     go(v,true,start);
    }else previewBranch(node);
   }else dismissBranch();
  }
  // En pantallas táctiles la segunda pulsación puede no emitir dblclick.
  if(!dragging&&!blockedUntil&&finishCoverPress(press.repeat))blockedUntil=Infinity;
  if(!points.size){
   if(dragging||blockedUntil)blockedUntil=performance.now()+450;
   if(gesture?.pointer)endGesture();
   dragging=false;stage.classList.remove('drag');
   settle();
  }
 }
 window.addEventListener('pointerup',endPointer);
 window.addEventListener('pointercancel',endPointer);
 stage.addEventListener('lostpointercapture',ev=>{if(ev.target===stage)endPointer(ev)});
 function cancelGesture(){
  clearTimeout(held);points.clear();cancelClick();dismissBranch();endGesture();
  dragging=false;stage.classList.remove('drag');blockedUntil=0;
 }
 window.addEventListener('blur',cancelGesture);
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&(points.size||gesture))cancelGesture();
 });

 // Safari envía escalas absolutas. En iOS los dos punteros táctiles ya
 // describen el mismo gesto, así que solo se aplica una de las dos señales.
 function endGesture(){
  gesture=null;stage.classList.remove('gesturing');
  blockedUntil=performance.now()+450;
  settle();
 }
 function safariGesture(ev){
  if(ev.type!=='gesturestart'&&!gesture)return;
  ev.preventDefault();
  if(ev.type==='gesturestart'){
   twist=0;clearTimeout(held);cancelClick();clearHighlight();
   stage.classList.add('gesturing');
   gesture={scale:1,rotation:0,pointer:points.size>0};
   if(graph?.w<=900||dense())setQuickMap(true);
  }
  if(ev.type==='gestureend'){endGesture();return}
  if(gesture.pointer||points.size)return;
  const scale=ev.scale>0?ev.scale:gesture.scale;
  const rotation=ev.rotation??gesture.rotation;
  turn((rotation-gesture.rotation)*Math.PI/180);
  if(scale!==gesture.scale)zoomAt(scale/gesture.scale,ev.clientX,ev.clientY);
  gesture.scale=scale;gesture.rotation=rotation;
 }
 stage.addEventListener('gesturestart',safariGesture,{passive:false});
 for(const type of ['gesturechange','gestureend'])window.addEventListener(type,safariGesture,{passive:false});

 // El trackpad entrega píxeles en ambos ejes, incluso enteros. Conservamos
 // su inercia aunque una ráfaga alcance el tamaño de un paso de rueda.
 let lastScroll=-Infinity;
 stage.addEventListener('wheel',ev=>{
  ev.preventDefault();
  if(gesture||points.size>1)return;
  clearTimeout(held);cancelClick();dismissBranch();
  const now=performance.now(),y=ev.deltaY,x=ev.deltaX||0,abs=Math.abs(y);
  if(!x&&!y)return;
  if(typeof idleOrbit!=='undefined')idleOrbit.activity();
  const pinch=ev.ctrlKey||ev.metaKey,pixels=ev.deltaMode===0;
  if(dense()||wheelIdle){
   setQuickMap(true);
   clearTimeout(wheelIdle);
   wheelIdle=setTimeout(()=>{wheelIdle=null;settle()},130);
  }
  const notch=abs>=40&&(ev.wheelDeltaY?ev.wheelDeltaY%120===0:Number.isInteger(abs));
  const unit=ev.deltaMode===1?16:ev.deltaMode===2?stage.clientHeight:1;
  const scroll=x||pixels&&(!notch||now-lastScroll<150);
  // En Girar los dos ejes del trackpad controlan la órbita. El pellizco
  // conserva su ancla y una rueda por pasos sigue acercando o alejando.
  if(!pinch&&explorer3d.enabled&&(ev.altKey||rotating&&scroll&&!ev.shiftKey)){
   lastScroll=now;
   explorer3d.orbit(-x*unit,-y*unit);return;
  }
  if(!pinch&&(ev.shiftKey||scroll)){
   lastScroll=now;
   if(ev.shiftKey&&!x)panBy(-y*unit,0);
   else panBy(-x*unit,-y*unit);
   scheduleMapTransform(true);return;
  }
  const sensitivity=pinch&&pixels ? .01 : .0029;
  if(y)zoomAt(Math.exp(-limit(y*unit,-140,140)*sensitivity),ev.clientX,ev.clientY);
 },{passive:false});
 // El mapa plano siempre desplaza. Volver a 3D recupera el último gesto
 // elegido, incluso cuando el navegador tiene el almacenamiento bloqueado.
 return enabled=>setRotation(enabled&&preferRotation);
})();
let lastSize='';
const mapSizeObserver=new ResizeObserver(()=>{
 const w=app.clientWidth,full=app.clientHeight;
 if(!w||!full)return;
 // Medir el espacio del reproductor dentro del mapa. En móvil la cuadrícula
 // ya lo descuenta y una ventana libre no modifica la cámara.
 const dock=$('transportDock'),video=$('youtubeDock'),player=$('player');
 const docked=!video.hidden&&!video.classList.contains('detached')&&!video.classList.contains('floating')&&
  dock.offsetHeight&&$('youtubeFrame').querySelector('iframe');
 const embedded=$('spotifyFrame').offsetHeight||$('soundcloudFrame').offsetHeight;
 const songBar=!player.hidden&&player.classList.contains('withSong')&&player.offsetHeight;
 const bar=docked?dock:(embedded||songBar)?player:null;
 const overlap=bar?limit(Math.ceil(app.getBoundingClientRect().bottom-bar.getBoundingClientRect().top),0,full-1):0;
 const h=full-overlap,size=w+'x'+h;
 // Reservar el alto real para todo el dibujo, incluidos los títulos y los
 // extremos de las órbitas. Desplazar solo el centro cortaba ambos bordes.
 stage.style.bottom=overlap?overlap+'px':'';
 stage.classList.toggle('compactFocus',overlap>0&&h<380);
 stage.classList.toggle('tinyFocus',overlap>0&&h<210);
 if(lastSize?lastSize!==size:overlap&&graph?.h!==h){
  cancelClick();
  if(graph){
   // El reproductor y las barras de Safari pueden cambiar la altura en
   // mitad de una exploración. Conservar el punto de vista relativo.
   tx*=w/graph.w;ty*=h/graph.h;draw(false,visibleDepth);
  }else{level=tx=ty=0;draw(false)}
 }
 lastSize=size;
});
mapSizeObserver.observe(app);
mapSizeObserver.observe($('transportDock'));
mapSizeObserver.observe($('player'));
async function compareSound(){
 const id=++renderId,v=cur,dead=()=>id!==renderId;
 notify(tr('Consultando grabaciones y perfiles acústicos…','Looking up recordings and acoustic profiles…'),24000);
 try{
  const candidates=await neighbors(v,dead);if(dead())return;
  const compared=await acousticComparison(v,candidates,dead);if(dead())return;
  if(!compared.length)throw Error('no profiles');
  active=keepOrigin(v,compared.slice(0,8),trail[at]?.origin,true);mode='sound';fit();draw();notify(tr('Afinidad acústica según AcousticBrainz','Acoustic affinity from AcousticBrainz'));
 }catch{if(!dead())notify(tr('Sin perfiles acústicos comparables disponibles. Se mantiene tu mapa.','No comparable acoustic profiles available. Your map is unchanged.'),4000)}
}
