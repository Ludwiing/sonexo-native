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
let loopPlan=null;
function resetLoop(){
 loopOn=false;loopSeed=null;consecutiveMisses=0;loopPlan=null;
 loopVisited.clear();loopUnavailable.clear();
}
function confirmLoopPlayback(v){
 if(!loopOn||!v?.t)return;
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
 const seed=loopSeed,seen=loopVisited.size,missing=loopUnavailable.size;
 // El indicador del mapa, la animación y el reproductor comparten el destino.
 // Al cambiar de mapa o al omitir un fallo hay que volver a elegir.
 if(loopPlan&&loopPlan.seed===seed&&loopPlan.graph===graph&&loopPlan.position===position&&
    loopPlan.seen===seen&&loopPlan.missing===missing&&(loopPlan.next||loopPlan.albumCount===albums.length))
  return loopPlan.next;
 const next=nextInLoop(seed,loopVisited,loopUnavailable,loopDirect(seed));
 loopPlan={seed,graph,position,seen,missing,albumCount:albums.length,next};
 return next;
}

function syncLoop(){
 for(const b of document.querySelectorAll('.loopButton')){
  const on=loopOn&&(b.id==='playerLoop'||cur.id===currentSample?.id);
  b.setAttribute('aria-pressed',String(on));
  b.title=(on?tr('Desactivar','Disable'):tr('Activar','Enable'))+' Affinity Loop';
  if(b.id==='playerLoop')b.setAttribute('aria-label',b.title);
 }
 $('nextAudio').hidden=queue.length<2&&!loopOn;
 $('nextAudio').disabled=!loopOn&&position>=queue.length-1;
}
function toggleLoop(v){
 if(!v?.t)return;
 if(loopOn&&currentSample?.id===v.id){
  resetLoop();queue=[v];queueId=v.id;position=0;
  credit(v);syncPlayer();
  notify(tr('Affinity Loop desactivado','Affinity Loop is off'));return;
 }
 const keep=currentSample?.id===v.id;
 if(!keep)stopSample();
 resetLoop();loopOn=true;loopSeed=v;
 for(const key of recentRecordings())loopVisited.add(key);
 loopVisited.add(keyOf(v));
 queue=[v];position=0;queueId='loop';
 if(cur.id!==v.id)go(v);
 for(const row of loopDirect(v))if(row.origin)loopVisited.add(keyOf(row.v));
 if(!keep)playAt(0);
 else{
  credit(v);syncPlayer();
  if(!isRunning())toggleAudio();
 }
 notify(tr('Affinity Loop · La siguiente será la más afín disponible.','Affinity Loop · The closest available match plays next.'));
}
function advanceAudio(manual=false){
 if(!loopOn){playAt(position+1);return}
 // Solo el botón Siguiente puede volver a recorrer la cola tras usar Anterior.
 if(manual&&position<queue.length-1){playAt(position+1);return}
 const next=loopCandidate();
 if(!next){
  stopSample();notify(tr('No quedan canciones nuevas disponibles en esta rama.','No more new songs on this branch.'));return;
 }
 queue.length=position+1;
 // Reservar al programar también evita repetir una pista saltada durante la carga.
 loopVisited.add(keyOf(next));
 queue.push(next);
 if(queue.length>80){queue.shift();position--}
 playAt(position+1);
}
