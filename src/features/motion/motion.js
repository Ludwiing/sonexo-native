// Agrupar el polvo por brillo permite mover el fondo completo con dos
// transformaciones, sin un elemento ni un cálculo por partícula y fotograma.
function starField(random){
 const path=(d,w,alpha,color='currentColor')=>'<path d="'+d.join('')+'" stroke="'+color+'" stroke-width="'+w+'" opacity="'+alpha+'"/>';
 const specks=[[],[],[],[]],dust=[[],[],[]],glints=[];
 const point=(x,y)=>'M'+x+' '+y+'h.01';
 for(let i=0;i<470;i++){
  const x=Math.round(random()*1600),y=Math.round(random()*960);
  const mid=Math.hypot((x-800)/650,(y-480)/420)<.75;
  const k=random()**2*(mid?2:3.25);
  specks[Math.floor(k)].push(point(x,y));
  if(k>3.07)glints.push(point(x,y));
 }
 for(let i=0;i<1050;i++){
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

function addHalo(node,album,tints){
 if(node.classList.contains('trackPoint'))return;
 // Un género comparte datos con su primer álbum, pero tiene su propio
 // espectro de color. Respetar su matiz incluso si coincide con un disco local.
 const palette=tints[album.i];
 const art=!palette||node.classList.contains('entity')?node.querySelector('.art'):null;
 const hue=art?.style.getPropertyValue('--tone');
 const tint=hue?'hsl('+hue+' 80% 65%)':palette;
 node.style.setProperty('--coverTint',tint||art?.style.getPropertyValue('--c1')||'#94b5e4');
 node.classList.add('coverGlow');
 if(tint)return;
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
 const background=document.createElement('div');
 background.className='soundscape';
 background.setAttribute('aria-hidden','true');
 let seed=4137;
 const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
 background.innerHTML=starField(random);
 const sky=document.createElement('div');
 sky.className='sky';
 const stars=background.firstElementChild;
 background.prepend(sky);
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
  const x=Math.sin(yaw),y=Math.sin(pitch),z=1-Math.cos(yaw);
  const depth=limit(Math.log2(Math.max(.05,zoom)),-2,1.5);
  const turn=(angle,dx,dy,k)=>'translate3d('+dx.toFixed(2)+'%,'+dy.toFixed(2)+'%,0) rotate('+angle.toFixed(2)+'deg) scale('+k.toFixed(3)+')';
  sky.style.transform=turn(6*x+2*y,3.5*x,3*y+1.4*z,1.04+.018*depth);
  stars.style.transform=turn(10*x+3*y,5*x,4*y+1.8*z,1.13+.03*depth);
 }
 let allowed=!read('stillMap',false);
 const tints=palettes.map(haloTint),lit=new WeakSet();
 function illuminate(){
  if(!graph||!plane.classList.contains('wide'))return;
  if(!lit.has(graph.centerEl)){
   addHalo(graph.centerEl,graph.root.a,tints);
   lit.add(graph.centerEl);
  }
  for(const [depth,{group}] of graph.mounted){
   if(lit.has(group))continue;
   for(const i of graph.bands[depth]){
    const {el,v}=graph.records[i];
    if(el)addHalo(el,v.a,tints);
   }
   lit.add(group);
  }
 }
 const pulses=[];
 const active=()=>allowed&&!reduced.matches;
 function paint(){
  illuminate();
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
