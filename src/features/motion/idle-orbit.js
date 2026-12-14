// Una órbita de vaivén por canción. El gesto toma el control en el ángulo
// actual, sin devolver la portada que se está pulsando a su posición inicial.
const idleOrbit=(()=>{
 const delay=10000,period=120000,held=new Set(),trace=$('trace');
 let timer=0,frame=0,due=0,last=0,started=0,phase=0,root,space;
 function eligible(){
  return streaming&&streamPlaying&&currentSample?.t&&currentSample.id===graph?.root?.id&&
   !graph.disc&&!graph.atlas&&graph.records.length&&motion.enabled&&!document.hidden&&
   overlay.hidden&&results.hidden&&trace.hidden&&!held.size&&!quickMap&&
   !stage.classList.contains('drag')&&!stage.classList.contains('gesturing');
 }
 function stop(){
  clearTimeout(timer);
  if(frame)cancelAnimationFrame(frame);
  frame=timer=0;
 }
 function reset(){
  stop();phase=0;
  plane.classList.remove('flatOrbit');
  plane.style.removeProperty('--orbit-turn');
 }
 function tick(now){
  if(!eligible()){stop();return}
  // Como máximo 30 fps. A distancia hay más capas y el movimiento de
  // cada portada es pequeño. Evitar saltos después de un cuadro lento.
  if(now-last>=(graph.mounted.size>2?64:32)){
   const delta=Math.min(now-last,100)*Math.min(1,(now-started)/1500);
   const before=Math.sin(phase);
   phase=(phase+delta*2*Math.PI/period)%(2*Math.PI);
   last=now;
   if(space)explorer3d.drift(.21*(Math.sin(phase)-before));
   else{
    const amplitude=Math.min(.10,.14*graph.w/graph.h,.14*graph.h/graph.w);
    plane.style.setProperty('--orbit-turn',(amplitude*Math.sin(phase)).toFixed(6)+'rad');
    if(!plane.classList.contains('flatOrbit'))plane.classList.add('flatOrbit');
   }
  }
  frame=requestAnimationFrame(tick);
 }
 function start(){
  timer=0;
  if(!eligible())return;
  const now=performance.now();
  if(now<due){timer=setTimeout(start,due-now);return}
  last=started=now;
  frame=requestAnimationFrame(tick);
 }
 function sync(){
  if(root!==graph?.root||space!==explorer3d.enabled){
   reset();root=graph?.root;space=explorer3d.enabled;
  }
  if(!eligible()){stop();return}
  if(!frame&&!timer){
   due=performance.now()+delay;
   timer=setTimeout(start,delay);
  }
 }
 function activity(){
  if(frame)stop();
  if(timer)due=performance.now()+delay;
  else sync();
 }
 // Un solo plazo, incluso con un trackpad de alta frecuencia. Un dedo
 // inmóvil sobre el mapa sigue contando como una interacción en curso.
 const capture={capture:true,passive:true};
 window.addEventListener('pointerdown',e=>{held.add(e.pointerId);stop()},capture);
 for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{
  held.delete(e.pointerId);activity();
 },{passive:true});
 for(const type of ['wheel','pointermove','gesturestart','gesturechange','gestureend'])
  app.addEventListener(type,activity,capture);
 window.addEventListener('keydown',activity,capture);
 window.addEventListener('blur',()=>{held.clear();activity()});
 window.addEventListener('focus',sync);
 document.addEventListener('visibilitychange',sync);
 const changes=new MutationObserver(sync);
 for(const el of [results,overlay,trace])changes.observe(el,{attributeFilter:['hidden']});
 for(const el of [app,plane,stage])changes.observe(el,{attributeFilter:['class']});
 return {sync,reset};
})();
