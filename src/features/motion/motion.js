// Un campo tenue e irregular, generado una sola vez. Cada capa comparte
// la misma transformación y no necesita un bucle de dibujo.
const motion=(()=>{
 const background=document.createElement('div');
 background.className='soundscape';
 background.setAttribute('aria-hidden','true');
 let seed=4137;
 const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
 const points=[],dots=[],threads=[];
 for(let i=0;i<330;i++){
  const x=Math.round(random()*1600),y=Math.round(random()*960);
  const central=Math.hypot((x-800)/650,(y-480)/420)<.8;
  const radius=random()>.91?1.28:.46+random()*.43;
  const opacity=(.1+random()*.32)*(central?.48:1);
  dots.push('<circle cx="'+x+'" cy="'+y+'" r="'+radius.toFixed(2)+'" opacity="'+opacity.toFixed(2)+'"/>');
  if(!central && radius>.78){
   const last=points.find(p=>p.count<2 && Math.hypot(x-p.x,y-p.y)<111);
   if(last){threads.push('M'+x+' '+y+'L'+last.x+' '+last.y);last.count++}
   points.push({x,y,count:last?1:0});
  }
 }
 background.innerHTML='<svg viewBox="0 0 1600 960" preserveAspectRatio="xMidYMid slice" focusable="false">'+
   '<path d="'+threads.join(' ')+'" fill="none" stroke="currentColor" stroke-width=".65" opacity=".095"/>'+
   '<g fill="currentColor">'+dots.join('')+'</g></svg>';
 const sky=document.createElement('div');
 sky.className='sky';
 const stars=background.firstElementChild;
 background.prepend(sky);
 app.prepend(background);
 // El fondo lejano recorre menos distancia que las portadas. Usar senos
 // evita saltos al completar una vuelta y mantiene los márgenes acotados.
 function orient(yaw,pitch,zoom){
  const orbiting=plane.classList.contains('spaceView');
  background.classList.toggle('deep',orbiting);
  if(!orbiting||!active()){
   sky.style.transform=stars.style.transform='';
   return;
  }
  const x=Math.sin(yaw),y=Math.sin(pitch),z=1-Math.cos(yaw);
  const depth=limit(Math.log2(Math.max(.05,zoom)),-2,1.5);
  const turn=(angle,dx,dy,k)=>'translate3d('+dx.toFixed(2)+'%,'+dy.toFixed(2)+'%,0) rotate('+angle.toFixed(2)+'deg) scale('+k.toFixed(3)+')';
  sky.style.transform=turn(7*x+2*y,3.7*x,4*y+1.6*z,1.035+.018*depth);
  stars.style.transform=turn(13*x+3*y,6*x,6*y+2*z,1.1+.04*depth);
 }
 let allowed=!read('stillMap',false);
 const pulses=[];
 const active=()=>allowed&&!reduced.matches;
 function paint(){
  app.classList.toggle('flowing',active());
  if(!active())sky.style.transform=stars.style.transform='';
  while(pulses.length)pulses.pop().remove();
  if(!active()||!graph||!window.CSS?.supports('offset-path','path("M0 0L1 1")'))return;
  // La luz sigue la geometría exacta de la rama. Se monta en la misma capa que
  // la portada para que gestos y zoom la muevan sin recalcular el recorrido.
  const ids=graph.bands[visibleDepth]||[];
  const budget=graph.w<681?3:5;
  const selected=new Set();
  if(graph.leader>=0)selected.add(graph.leader);
  const candidates=ids.filter(i=>!selected.has(i)&&!graph.records[i].number);
  const n=Math.min(candidates.length,budget-selected.size);
  for(let j=0;j<n;j++)selected.add(candidates[Math.floor(j*candidates.length/n)]);
  for(const i of selected){
   const p=graph.records[i],band=graph.mounted.get(p.depth);
   const route=band?.lines.querySelector('[data-line="'+i+'"] .route');
   if(!route)continue;
   const light=document.createElement('span');
   light.dataset.routeIndex=i;
   light.className=i===graph.leader?'signalLight goldenLight':'signalLight';
   light.setAttribute('aria-hidden','true');
   light.style.offsetPath='path("'+route.getAttribute('d')+'")';
   light.style.animationDelay=(.35+pulses.length*1.17)+'s';
   light.style.animationDuration=((p.parent>=0?4.4:6.2)+(i%4)*.33)+'s';
   band.group.prepend(light);
   pulses.push(light);
  }
 }
 function visibility(){app.classList.toggle('sleeping',document.hidden)}
 visibility();
 document.addEventListener('visibilitychange',()=>{visibility();loopMotion.project()});
 reduced.addEventListener?.('change',()=>{paint();loopMotion.project()});
 function playing(){app.classList.toggle('audible',isRunning())}
 audio.addEventListener('playing',playing);
 audio.addEventListener('pause',playing);
 audio.addEventListener('ended',playing);
 return {
  orient,
  get enabled(){return active()},
  move(x,y){
   background.style.transform='translate3d('+Math.round(limit(x*.045,-34,34))+'px,'+Math.round(limit(y*.045,-22,22))+'px,0)';
  },
  setEnabled(value){allowed=!!value;save('stillMap',!allowed);paint();loopMotion.project()},
  refresh:paint
 };
})();
function refreshMotion(){motion.refresh()}
