// Una fase común para el mapa y Mi Órbita. Cada vista conserva su cámara.
const orbitPhase=time=>(time*2*Math.PI/120)%(8*Math.PI);
function orbitWaves(phase,before){
 const wave=rate=>Math.sin(rate*phase)-Math.sin(rate*before);
 return [.12*wave(1),.10*wave(.75),.07*wave(1.25)];
}
function flatOrbitMatrix(w,h,phase){
 const amplitude=Math.min(.055,.08*w/h,.08*h/w);
 const turn=amplitude*Math.sin(phase),skew=.38*amplitude*Math.sin(phase*1.25);
 const tilt=1-.035*Math.sin(.75*phase);
 return [Math.cos(turn),(Math.sin(turn)+skew)*tilt,-Math.sin(turn)+skew,Math.cos(turn)*tilt];
}

// Un único reloj. El gesto toma el control en el ángulo
// actual, sin devolver la portada que se está pulsando a su posición inicial.
const idleOrbit=(()=>{
 const delay=5000,speed=.36,trace=$('trace');
 let personal=null;
 const held=new Set(),pipGuide=$('pipGuide');
 let timer=0,wake=0,frame=0,idleDue=0,playDue=0,last=0,started=0,phase=0,root,space;
 const intervals=[1000/30,50,1000/15,1000/12];
 const personalIntervals=[1000/60,1000/30,50,1000/15];
 let quality=0,pressure=0,steady=0,cost=-1,lite=false,credit=0;
 let idlePlayback=false;
 function setIdlePlayback(on){
  if(on===idlePlayback)return;
  idlePlayback=on;
  app.classList.toggle('idlePlayback',on);
 }
 function simplify(on){
  if(on===lite)return;
  lite=on;
  app.classList.toggle('orbitLite',on);
 }
 // Compartir el dibujo con la órbita. Durante la pausa o la espera
 // inicial basta un solo cuadro para todos los eventos de la barra.
 let seekFrame=0,pendingSeek=null,rotationClock;
 function cancelSeek(){
  if(seekFrame)cancelAnimationFrame(seekFrame);
  seekFrame=0;pendingSeek=null;
 }
 function seek(fraction){
  if(personal||!Number.isFinite(fraction)||!currentSample?.t||currentSample.id!==graph?.root?.id||
     graph.disc||graph.atlas||!eligible())return;
  // El reproductor llama antes de enviar el salto al servicio. Tomar una
  // sola referencia por pista respeta el giro heredado y la espera inicial.
  if(rotationClock?.track!==currentSample){
   const rate=pace(true)*speed;
   const seconds=loopMotion.elapsed(performance.now());
   const time=graph.planetTime||0;
   const origin=time&&Number.isFinite(seconds)?time-rate*seconds:time;
   rotationClock={track:currentSample,origin,rate};
  }
  pendingSeek={fraction:Math.max(0,Math.min(1,fraction)),track:currentSample};
  if(!seekFrame&&!frame&&!wake)seekFrame=requestAnimationFrame(drawSeek);
 }
 function drawSeek(){
  const target=pendingSeek;
  cancelSeek();
  if(!target||target.track!==currentSample||currentSample.id!==graph?.root?.id||
     graph.disc||graph.atlas||!eligible())return;
  const duration=loopMotion.duration;
  const span=Number.isFinite(duration)&&duration>0?duration:30;
  const {origin,rate}=rotationClock;
  rotateTo(origin+target.fraction*span*rate);
  orbitZoom(0,expansion(target.fraction,1),target.fraction>=.5,duration,true);
 }
 function playingHere(){
  if(typeof streaming!=='undefined'&&streaming?.service==='spotify')return false;
  if(personal)return personal.playing;
  if(!currentSample?.t||currentSample.id!==graph?.root?.id)return false;
  return streaming?streamPlaying:typeof audio!=='undefined'&&!audio.paused&&!audio.ended;
 }
 function eligible(){
  return (personal?personal.canMove:graph?.root&&graph.records.length)&&motion.enabled&&!document.hidden&&!motion.backgrounded&&
   overlay.hidden&&results.hidden&&!pipGuide?.open&&!quickMap&&
   !stage.classList.contains('drag')&&!stage.classList.contains('gesturing');
 }
 function stop(){
  cancelSeek();
  for(const animation of personal?.moonAnimations||[]){
   if(animation.playState==='running')animation.pause();
  }
  clearTimeout(timer);
  if(wake)clearTimeout(wake);
  if(frame)cancelAnimationFrame(frame);
  frame=wake=timer=playDue=0;
  setIdlePlayback(false);
  motion.setOrbit?.(false);
  simplify(false);
 }
 function reset(){
  stop();phase=0;rotationClock=null;
  if(graph?.planetTime){delete graph.planetTime;explorer3d.clearFlat?.()}
  plane.classList.remove('flatOrbit');
  plane.style.removeProperty('--orbit-matrix');
  plane.style.removeProperty('--orbit-inverse');
 }
 // La cámara sigue la duración completa. El fundido de audio tiene su
 // propio reloj y no adelanta el final del recorrido visual.
 function expansion(seconds,duration){
  if(!Number.isFinite(seconds)||!Number.isFinite(duration)||duration<=0)return null;
  const progress=Math.max(0,Math.min(1,seconds/duration));
  return .5-.5*Math.cos(2*Math.PI*progress);
 }
 function pace(playing){
  const bpm=personal?(playing&&currentSample?.bpm):graph.tempo||(playing&&currentSample.bpm);
  // Las canciones rápidas solo aceleran ligeramente las órbitas.
  return Number.isFinite(bpm)&&bpm>0?Math.max(.90,Math.min(1.1,(bpm/108)**.23)):1;
 }
 function tiltMap(){
  // La misma proyección en el SVG y en las portadas da velocidades
  // angulares distintas según la posición, sin separar los enlaces.
  const [a,b,c,d]=flatOrbitMatrix(graph.w,graph.h,phase);
  const det=a*d-b*c;
  const matrix=(...values)=>'matrix('+values.map(n=>n.toFixed(7)).join(',')+',0,0)';
  plane.style.setProperty('--orbit-matrix',matrix(a,b,c,d));
  plane.style.setProperty('--orbit-inverse',matrix(d/det,-b/det,-c/det,a/det));
  if(!plane.classList.contains('flatOrbit'))plane.classList.add('flatOrbit');
 }
 // Una sola proyección para el arrastre y la reproducción. La diferencia
 // de fase permite rebobinar sin simular los cuadros intermedios.
 function rotateTo(time){
  const before=phase,seconds=time-(graph.planetTime||0);
  graph.planetTime=time;
  phase=orbitPhase(time);
  if(space){
   explorer3d.drift(...orbitWaves(phase,before),false,seconds);
  }else{
   if(time===0)explorer3d.clearFlat?.();
   tiltMap();
  }
 }
 function tick(now){
  if(!eligible()){stop();return}
  // Medir la proyección y el siguiente cuadro del navegador. Si se atrasa
  // repetidamente, dibujar menos veces sin cambiar la velocidad musical.
  const mobile=motion.lightweight;
  // Al despertar, el sello de rAF puede ser el del refresco anterior.
  // Leer el reloj actual evita pedir otro fotograma para la misma posición.
  now=performance.now();
  const playing=playingHere();
  setIdlePlayback(playing&&!personal&&!graph.disc&&!graph.atlas&&!held.size&&now>=idleDue);
  // El video y la órbita comparten el presupuesto del compositor.
  // Mantener el reloj musical y la velocidad aun si hay más anillos.
  const resting=!playing&&(!!personal||now-started>15000);
  const video=typeof youtubePlayback!=='undefined'&&streaming===youtubePlayback&&streamPlaying;
  const cadence=personal?personalIntervals:intervals;
  let minimum;
  if(personal){
   // Contar las portadas visibles sin tratar cada grupo de lunas como
   // un anillo del mapa. El coste real de cada cuadro ajusta el límite.
   minimum=motion.limited?3:personal.count>240?2:
    resting||video||personal.area>1600000||personal.count>96?1:0;
  }else{
   const rings=graph.mounted.size,large=graph.w*graph.h>1600000;
   minimum=video&&large?3:
    motion.limited||rings>2||video&&rings>1||resting&&large?2:
    resting||video||large||rings>1?1:0;
  }
  if(cost>=0){
   const budget=cadence[Math.max(minimum,quality)];
   const elapsed=now-last-budget;
   if(cost>5||elapsed>Math.max(personal?12:26,budget*.78)){
    steady=0;
    if(++pressure>=3){quality=Math.min(3,Math.max(minimum,quality)+1);pressure=0}
   }else if(elapsed<=24&&cost<3){
    pressure=Math.max(0,pressure-1);
    if(++steady>=45){quality=Math.max(0,quality-1);steady=0}
   }else steady=0;
   cost=-1;
  }
  simplify(mobile||minimum>=2||quality>=2||personal?.count>48);
  const interval=cadence[Math.max(minimum,quality)];
  if(now-last+credit>=interval-(mobile?3:1)){
   const begin=performance.now();
   // Medir la portada antes de escribir la siguiente proyección.
   if(!personal&&!trace.hidden)graph.followTrace?.();
   // Compensar el redondeo al refresco de la pantalla. Nunca acumular
   // cuadros pendientes que obliguen a dibujar una ráfaga al volver.
   credit=Math.min(interval*.3,Math.max(0,now-last+credit-interval));
   const elapsed=Math.max(0,now-last);
   last=now;
   const dragging=!personal&&typeof seeking!=='undefined'&&seeking&&currentSample?.id===graph.root.id;
   if(!pendingSeek&&!dragging){
    const ramp=Math.max(0,Math.min(1,(now-started)/2400));
    const dt=Math.min(elapsed,150)/1000*ramp*ramp*(3-2*ramp);
    const delta=dt*pace(playing)*speed;
    if(personal){
     const duration=playing?loopMotion.duration:0;
     const amount=playing?expansion(loopMotion.elapsed(now),duration):null;
     personal.advance(delta,playing,dt,amount,duration);
    }else rotateTo((graph.planetTime||0)+delta);
   }
   // Conservar el orden de las pistas y la jerarquía de los árboles.
   // En estas vistas solo se mueve la cámara, sin abrir más niveles.
   if(personal){
    personal.draw();
   }else if(graph.disc||graph.atlas){
    if(space)explorer3d.render(true);
   }else if(pendingSeek){
    drawSeek();
   }else if(!dragging){
    // Si el usuario pausa, la apertura se queda en ese punto. La rotación
    // de fondo sigue disponible tras cinco segundos, incluso sin audio.
    const seconds=playing?loopMotion.elapsed(now):null;
    const duration=loopMotion.duration;
    const amount=expansion(seconds,duration);
    orbitZoom(elapsed,amount,seconds>=duration/2,duration);
   }
   if(!personal)motion.advanceLights?.(now);
   cost=performance.now()-begin;
  }
  // Dormir entre dibujos también en escritorio y pantallas de alta frecuencia.
  // Despertar antes del siguiente refresco. Esperar el intervalo completo
  // y después otro rAF añadía un cuadro de latencia en cada paso de Safari.
  const wait=interval-credit-(performance.now()-last)-(personal?13:8);
  if(wait>0){
   frame=0;
   wake=setTimeout(()=>{wake=0;frame=requestAnimationFrame(tick)},wait);
  }else frame=requestAnimationFrame(tick);
 }
 function start(){
  timer=0;
  if(!eligible())return;
  // Un solo temporizador para los dos motivos de inicio. Al pausar
  // sigue contando el último toque, aunque haya ocurrido antes de la pausa.
  const due=Math.min(held.size?Infinity:idleDue,playDue&&playingHere()?playDue:Infinity);
  if(!Number.isFinite(due))return;
  const now=performance.now();
  if(now<due){timer=setTimeout(start,due-now);return}
  // Una portada puede pasar bajo un puntero inmóvil al minimizar el video.
  // Solo los gestos reales reinician el plazo, nunca ese cambio de hover.
  if(!personal&&!trace.hidden&&!graph.followTrace){
   trace.hidden=true;
   for(const node of app.querySelectorAll('.node.on'))node.classList.remove('on');
   lightPath(-1);
  }
  last=started=now;cost=-1;quality=pressure=steady=credit=0;
  motion.setOrbit?.(true);
  frame=requestAnimationFrame(tick);
 }
 function setPersonal(view){
  stop();
  personal=view;
  sync();
 }
 function sync(){
  if(!personal&&(root!==graph?.root||space!==explorer3d.enabled)){
   // Conservar el reloj, la velocidad y la inclinación entre canciones.
   rotationClock=null;
   if(graph?.carryOrbit&&space===explorer3d.enabled)cancelSeek();
   else reset();
   root=graph?.root;space=explorer3d.enabled;
  }
  if(!eligible()){stop();return}
  const playing=playingHere();
  // Al enfocar un solo planeta no hay cámara que proyectar. Las lunas
  // avanzan en el navegador sin esperar el reposo del mapa ni pedir rAF.
  if(personal?.moonAnimations){
   if(timer||frame||wake||held.size)stop();
   if(held.size)return;
   const rate=pace(playing);
   for(const animation of personal.moonAnimations){
    if(animation.playbackRate!==rate)animation.updatePlaybackRate(rate);
    if(animation.playState!=='running')animation.play();
   }
   return;
  }
  if(frame||wake){
   if(!playing)setIdlePlayback(false);
   return;
  }
  if(!playing)playDue=0;
  else if(!playDue)playDue=performance.now()+delay;
  if(!timer&&(!held.size||playing)){
   idleDue=performance.now()+delay;
   timer=setTimeout(start,delay);
  }
 }
 function activity(){
  if(personal?.moonAnimations)return sync();
  if(frame||wake)stop();
  if(!timer)return sync();
  idleDue=performance.now()+delay;
  if(playDue)playDue=idleDue;
 }
 // El audio puede iniciar la órbita antes de que el puntero se detenga.
 // Recuperar las acciones al instante sin interrumpir el giro.
 // Consultar la cola no es un gesto de cámara.
 const isPeek=e=>e?.target?.closest?.('#peekNext, #nextSongInfo');
 function input(e){
  if(isPeek(e))return;
  if(timer||frame||wake)idleDue=performance.now()+delay;
  setIdlePlayback(false);
 }
 const capture={capture:true,passive:true};
 window.addEventListener('pointerdown',e=>{
  if(isPeek(e))return;
  held.add(e.pointerId);input();
  if(personal?.moonAnimations)stop();
 },capture);
 function release(e){
  // Un iframe que toma el foco no es un gesto en el mapa. No aplazar
  // el inicio con cada cambio de foco, ni procesar dos veces una suelta.
  if(!held.size)return;
  if(e.type==='blur')held.clear();
  else if(!held.delete(e.pointerId))return;
  if(held.size)return;
  if(timer||frame||wake)input();
  else sync();
 }
 for(const type of ['pointerup','pointercancel'])window.addEventListener(type,release,capture);
 window.addEventListener('blur',release);
 for(const type of ['keydown','wheel','input'])window.addEventListener(type,input,capture);
 // Al soltar el ratón sobre un iframe, Firefox puede no entregar pointerup
 // a la página. El siguiente movimiento sin botones confirma la suelta.
 window.addEventListener('pointermove',e=>{
  if(e.buttons===0&&held.has(e.pointerId))release(e);
  if(!personal&&(e.movementX||e.movementY))input(e);
 },capture);
 window.addEventListener('lostpointercapture',e=>{if(!e.buttons)release(e)},capture);
 // El escenario marca el arrastre y el pellizco. Solo el movimiento de
 // cámara reinicia el plazo. La letra y los controles tienen gestos propios.
 window.addEventListener('focus',sync);
 // Conservar el ángulo y descartar el tiempo oculto, incluso si la pestaña
 // vuelve horas después. Una pista distinta mantiene su espera habitual.
 let resumeRoot,resumeDue;
 function visibility(hidden){
  if(hidden){
   held.clear();
   resumeRoot=frame||wake||timer?personal||root:null;
   // Conservar también la espera inicial: cambiar de pestaña justo antes
   // del primer cuadro no debe reiniciar los cinco segundos de reposo.
   resumeDue=timer?Math.min(idleDue,playDue&&playingHere()?playDue:Infinity):0;
   stop();
   return;
  }
  const continuing=resumeRoot&&(personal?resumeRoot===personal:resumeRoot===graph?.root&&space===explorer3d.enabled);
  resumeRoot=null;
  if(continuing&&eligible()&&!held.size&&!personal?.moonAnimations){
   stop();
   idleDue=resumeDue;
   start();
  }else sync();
 }
 const changes=new MutationObserver(()=>{
  motion.cover?.(!overlay.hidden||!results.hidden||!!pipGuide?.open);
  sync();
 });
 if(pipGuide)changes.observe(pipGuide,{attributeFilter:['open']});
 for(const el of [results,overlay,trace])changes.observe(el,{attributeFilter:['hidden']});
 for(const el of [app,plane,stage])changes.observe(el,{attributeFilter:['class']});
 return {sync,reset,activity,isPeek,visibility,seek,cancelSeek,setPersonal,get moving(){return !personal&&!!(frame||wake)}};
})();
