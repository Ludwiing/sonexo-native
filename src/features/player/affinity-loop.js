// Cada salto parte de la pista que sí se pudo escuchar, nunca de una omitida.
let loopOn=false,loopSeed=null,consecutiveMisses=0;
// El historial de navegación conserva 80 entradas. La sesión conserva todas
// las identidades musicales, incluidas las que salen de esa ventana.
const loopUnavailable=new Set(),loopVisited=new Set();
// Guardar solo claves para ampliar las 50 escuchas de la biblioteca.
function recentRecordings(){
 const keys=read('heardKeys'),history=read('heard');
 return new Set([...(Array.isArray(keys)?keys:[]),
  ...(Array.isArray(history)?history.map(row=>row?.key):[])]
  .filter(key=>typeof key==='string'&&key));
}
function rememberRecording(v){
 if(!v?.t)return;
 const keys=recentRecordings(),key=keyOf(v);
 keys.delete(key);keys.add(key);
 save('heardKeys',[...keys].slice(-500));
}
// Una elección manual tiene prioridad sobre el plan del mapa. No pertenece
// al historial ni cuenta como escuchada hasta que se solicita el salto.
let loopPlan=null,queuedNext=null,personalLoop=null;
function resetLoop(){
 loopOn=false;loopSeed=null;consecutiveMisses=0;loopPlan=queuedNext=personalLoop=null;
 loopVisited.clear();loopUnavailable.clear();
}
function confirmLoopPlayback(v){
 if(!loopOn||!v?.t)return;
 if(personalLoop&&myOrbit.active)personalLoop=myOrbit.songRoute()||personalLoop;
 loopSeed=v;consecutiveMisses=0;loopVisited.add(keyOf(v));
}
function loopDirect(seed){
 if(!graph||cur?.id!==seed.id)return [];
 const rows=graph.bands?.[0]?.map(i=>graph.records[i])??graph.records;
 return rows.filter(p=>!p.depth&&p.parent===-1);
}
function loopCandidate(){
 if(!loopOn||!loopSeed)return;
 if(consecutiveMisses>=10)return;
 if(queuedNext)return queuedNext;
 const seed=loopSeed,seen=loopVisited.size,missing=loopUnavailable.size,source=personalLoop||graph;
 // El indicador del mapa, la animación y el reproductor comparten el destino.
 // Al cambiar de mapa o al omitir un fallo hay que volver a elegir.
 if(loopPlan&&loopPlan.seed===seed&&loopPlan.source===source&&loopPlan.position===position&&
    loopPlan.seen===seen&&loopPlan.missing===missing&&(loopPlan.next||loopPlan.albumCount===albums.length))
  return loopPlan.next;
 const next=personalLoop?personalLoop.next(seed,loopVisited,loopUnavailable):
  nextInLoop(seed,loopVisited,loopUnavailable,loopDirect(seed));
 loopPlan={seed,source,position,seen,missing,albumCount:albums.length,next};
 return next;
}

function startLoop(v,center=false,route=null){
 resetLoop();loopOn=true;loopSeed=v;personalLoop=route;
 // Una guardada puede ser favorita precisamente porque ya se escuchó.
 for(const key of recentRecordings())if(!route?.centers.has(key))loopVisited.add(key);
 loopVisited.add(keyOf(v));
 queue=[v];position=0;queueId=route?'orbit:loop':'loop';
 if(route)return;
 if(center&&cur.id!==v.id)go(v);
 for(const row of loopDirect(v))if(row.origin)loopVisited.add(keyOf(row.v));
}
function canQueueNext(v){
 return !!(v?.t&&currentSample?.t&&v.id!==currentSample.id&&(loopOn||queue.length===1));
}
function toggleQueuedNext(v){
 if(!canQueueNext(v))return;
 // Al escuchar una pista suelta podemos iniciar el recorrido sin reiniciar
 // el medio, cambiar el centro del mapa ni reanudar una pausa.
 if(!loopOn){startLoop(currentSample);credit(currentSample)}
 queuedNext=queuedNext?.id===v.id?null:v;
 syncLoopChoice();
 $('toast').hidden=true;
 $('live').textContent=queuedNext?tr('Siguiente en cola · ','Up next · ')+v.title+' · '+v.artist:
  tr('Affinity Loop vuelve a elegir la siguiente canción.','Affinity Loop will choose the next song again.');
}
function refreshLoopAffinity(){
 if(!loopOn)return;
 loopPlan=null;
 if(personalLoop&&myOrbit.active)personalLoop=myOrbit.songRoute()||personalLoop;
 syncLoopChoice();
}
function syncLoopChoice(){
 const next=loopCandidate();
 if(previewPlan&&previewPlan.id!==next?.id)cancelPreviewPlan();
 if(preparedVideo&&preparedVideo!==next?.id)cancelVideoPlan();
 syncPlayer();
 if(streaming)planNextVideo(playbackFraction,loopMotion.duration);
}
function syncLoop(){
 for(const b of document.querySelectorAll('.loopButton')){
  const inOrbit=typeof myOrbit!=='undefined'&&myOrbit.active;
  const on=loopOn&&(b.id==='playerLoop'?(!inOrbit||!!personalLoop):!personalLoop&&cur.id===currentSample?.id);
  b.setAttribute('aria-pressed',String(on));
  b.title=(on?tr('Desactivar','Disable'):tr('Activar','Enable'))+' Affinity Loop';
  if(b.id==='playerLoop')b.setAttribute('aria-label',b.title);
 }
 $('nextAudio').hidden=queue.length<2&&!loopOn;
 $('nextAudio').disabled=!loopOn&&position>=queue.length-1;
 const pending=$('queuedNext');
 pending.hidden=!queuedNext;
 if(queuedNext){
  const song=queuedNext.title+' · '+queuedNext.artist;
  $('queuedTitle').textContent=tr('Siguiente · ','Next · ')+song;
  pending.title=tr('Quitar de la cola · ','Remove from queue · ')+song;
  pending.setAttribute('aria-label',pending.title);
 }
}
function toggleLoop(v){
 const inOrbit=typeof myOrbit!=='undefined'&&myOrbit.active;
 if(loopOn&&v?.t&&currentSample?.id===v.id&&(!inOrbit||personalLoop)){
  resetLoop();queue=[v];queueId=v.id;position=0;
  credit(v);syncPlayer();
  notify(tr('Affinity Loop desactivado','Affinity Loop is off'));return;
 }
 const route=inOrbit?myOrbit.songRoute(true):null;
 if(inOrbit){
  v=route?.start(currentSample);
  if(!v)return notify(tr('Guarda una canción o dale Me gusta para iniciar el recorrido.',
   'Save or like a song to start your orbit loop.'));
 }
 if(!v?.t)return;
 const keep=currentSample?.id===v.id;
 if(!keep)stopSample();
 else if(route){cancelPreviewPlan();cancelVideoPlan()}
 startLoop(v,true,route);
 if(!keep)playAt(0);
 else{
  credit(v);syncPlayer();
  if(!isRunning())toggleAudio();
 }
 notify(route?tr('Affinity Loop · Siguiendo los lazos de Mi Órbita.','Affinity Loop · Following the connections in My Orbit.'):
  tr('Affinity Loop · La siguiente será la más afín disponible.','Affinity Loop · The closest available match plays next.'));
}
function advanceAudio(manual=false){
 if(!loopOn){playAt(position+1);return}
 // Solo el botón Siguiente puede volver a recorrer la cola tras usar Anterior.
 if(manual&&!queuedNext&&position<queue.length-1){playAt(position+1);return}
 const next=loopCandidate();
 if(!next){
  const message=affinityOtherArtist&&consecutiveMisses<10?
   tr('No quedan canciones afines de otro artista. Puedes cambiar el filtro en Ajustar afinidad.',
    'No matches by a different artist remain. You can change the filter in Adjust affinity.'):
   personalLoop?tr('Terminó el recorrido de Mi Órbita.','My Orbit playback has finished.'):
   tr('No quedan canciones nuevas disponibles en esta rama.','No more new songs on this branch.');
  stopSample();notify(message);return;
 }
 queuedNext=null;
 queue.length=position+1;
 // Reservar al programar también evita repetir una pista saltada durante la carga.
 loopVisited.add(keyOf(next));
 queue.push(next);
 if(queue.length>80){queue.shift();position--}
 playAt(position+1);
}
