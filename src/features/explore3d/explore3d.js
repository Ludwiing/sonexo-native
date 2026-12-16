// Los radios de cada nivel crecen geométricamente con el zoom. Girar cada
// anillo un ángulo constante traza espirales logarítmicas. Al conservar el
// orden angular los enlaces vecinos forman brazos y cada pista del álbum
// comparte radio con su recomendación. La geometría se calcula una sola vez.
const orbitLayers=new WeakMap();
// Un salto hacia atrás puede dejar el reloj antes del arranque automático.
function planetEase(time){
 const t=Math.min(1,Math.abs(time)/2);
 return t*t*(3-2*t);
}
// Los anillos exteriores tienen periodos más largos. Dentro de cada uno,
// la variación de velocidad tiene amplitud limitada por la separación angular.
// Así las órbitas vecinas no se adelantan ni se amontonan en una sola fase.
function planetMotion(time,index,depth,count,radialTime=time){
 const phase=(index+1)*2.399963+depth*.83;
 const speed=.21/(1+depth*.42);
 const wave=.25+.12*Math.cos(phase);
 // Limitar la oscilación evita retrocesos en los anillos lentos.
 const swing=Math.min(speed,1/Math.max(count,1));
 const ease=planetEase(time);
 // El ángulo decrece para girar en sentido antihorario.
 const turn=-(speed*time+swing*Math.sin(wave*time+phase)*ease);
 const radialEase=radialTime===time?ease:planetEase(radialTime);
 const radius=radialEase?1+radialEase*(.012*Math.cos(phase+radialTime*.19)-.016):1;
 return {turn,radius,ease};
}
function orbitSample(theta,depth){
 const z=.12*Math.sin(2*theta+.52-depth*.61);
 const radial=Math.sqrt(1-z*z);
 // Una variación periódica por anillo y por posición. También se calcula
 // para las guías y las muestras intermedias de cada curva.
 const drift=.38*Math.cos(1.57*depth+.61)+.62*Math.sin(theta+.37-.83*depth);
 return {theta,depth,x:Math.cos(theta)*radial,y:Math.sin(theta)*radial,z,drift,
  lift:z*1.9+.11*Math.cos(theta*3-depth*.83)};
}
// Elegir el arco antes de proyectar. Así al girar el disco, incluso al
// atravesar un polo, el enlace se mantiene en la misma cara de la órbita.
function orbitArc(from,to){
 const start=from?.theta??to.theta-.52;
 const depth=from?.depth??to.depth;
 const turn=2*Math.PI,delta=to.theta-start;
 const sweep=delta-turn*Math.round(delta/turn);
 const at=t=>{
  const v=orbitSample(start+sweep*t,depth+(to.depth-depth)*t);
  if(from?.passage||to.passage){
   const startPassage=from?from.passage||0:to.passage;
   v.passage=startPassage*(1-t)+(to.passage||0)*t;
  }
  return v;
 };
 return {from,to,first:at(1/3),second:at(2/3)};
}
// La ordenación usa la misma perspectiva que la cámara frontal. Se resuelve
// una vez al construir el nivel, nunca se intercambian nodos durante un giro.
function orbitVector(x,y,height,tiltY,tiltZ,mobile){
 const z=y*tiltZ+height*tiltY,up=y*tiltY-height*tiltZ;
 const gain=1/(1-.06*z);
 const spread=.12+Math.min(1,Math.max(0,.5+2*up))*(mobile?.70:.30);
 return {x:x*Math.sqrt(1+spread*y*y)*gain,y:up*Math.sqrt(1+spread*x*x)*gain,z,gain};
}
function orbitLayer(net,depth){
 const ids=net.bands[depth];
 if(orbitLayers.has(ids))return orbitLayers.get(ids);
 const {w,h,center,records}=net,album=net.disc&&!depth;
 const entries=[],orbit=new Map();
 let maxCover=0;
 for(const i of ids){
  const p=records[i];
  maxCover=Math.max(maxCover,p.s);
  if(album&&p.suggestion)continue;
  const a=p.discAngle??Math.atan2((p.y-(depth?h/2:center.y))/h,(p.x-w/2)/w);
  entries.push({i,a});
 }
 entries.sort((a,b)=>a.a-b.a);
 // Un anillo incompleto conserva el hueco de la portada ausente. Así una
 // tercera o quinta rama no pasa por el título ni por los controles.
 const phone=!depth&&net.g?.orbit;
 const shortDisc=album&&net.g?.shortDisc;
 // Repartir tres ramas entre las diagonales evita que la tercera quede
 // sobre el botón «Canciones» o encima del título de la referencia.
 const count=phone?.count||(!depth&&!album&&entries.length===3?4:entries.length),step=Math.PI*2/Math.max(1,count);
 const mobile=w<=680,short=h<460;
 // Conservar la franja de búsqueda y los controles del reproductor.
 let rx=Math.max(w*.28,w/2-Math.max(w*(depth?.052:.087),maxCover*.51+(mobile?8:30)));
 const padding=short?50:mobile?72:depth?74:94;
 let ry=Math.max(h*.22,h/2-padding-maxCover*.48);
 let shift=depth?0:h/2-center.y-(short?17:mobile?6:15);
 if(shortDisc){
  rx=w*.42;
  ry=count<=2?center.y*.8:h*.46;
  shift=count<=2?0:h/2-center.y;
 }
 // Los extremos de un diámetro quedan libres para las etiquetas del centro.
 const phase=count===2?0:count%4===0?.5:count%2?-.25:0;
 // Desplazar el comienzo del anillo al sector más próximo a los vecinos 2D.
 const start=Math.round((entries[0]?.a||0)/step-phase)+phase;
 // Los puntos intermedios describen el mismo disco que las portadas.
 // Se muestrean una sola vez y no generan nodos del DOM ni líneas de afinidad.
 const sample=theta=>orbitSample(theta,depth);
 const knots=[],segments=Math.ceil(12/Math.max(count,1));
 for(let k=0;k<count;k++){
  const theta=shortDisc?entries[k].a:(start+k)*step+depth*.52;
  const v=sample(theta);
  // En el teléfono compacto las órbitas ya pasan junto al centro.
  // Con más espacio, inclinar solo una o dos trayectorias del primer anillo.
  if(!depth&&count>=4&&(!phone||h>=500)){
   v.crossing=k===0||(count>=6&&k===Math.floor(count/2));
  }
  if(entries[k])orbit.set(entries[k].i,v);
  else v.reach=1;
  if(count>24)continue;
  knots.push(v);
  const arc=shortDisc?(entries[k+1]?.a??entries[0].a+2*Math.PI)-theta:step;
  const parts=shortDisc?Math.ceil(6*arc/Math.PI):segments;
  for(let j=1;j<parts;j++)knots.push(sample(theta+arc*j/parts));
 }
 if(count>24)for(let k=0;k<20;k++)knots.push(sample(k*Math.PI/10));
 const a=initialTilt(h);
 const front=v=>orbitVector(v.x,v.y,v.z,Math.cos(a),Math.sin(a),mobile);
 if(phone&&entries.length){
  // Medir la inclinación y la perspectiva una vez. La cámara conserva el
  // mismo margen para las acciones que el mapa plano, también en horizontal.
  const points=knots.filter((v,i)=>i%segments===0).map(front);
  const left=Math.min(...net.g.spots.map(p=>p.x));
  rx=(w/2-left)/Math.max(...points.map(p=>Math.abs(p.x)));
  if(count===2){
   ry=Math.min(h*.32,center.y*.82);
   shift=0;
  }else{
   const top=Math.min(...points.map(p=>p.y)),bottom=Math.max(...points.map(p=>p.y));
   ry=(phone.low-phone.high)/(bottom-top);
   shift=phone.high-center.y-ry*top;
  }
 }
 if(!depth&&!album&&entries.length&&records[entries[0].i].reach!=null){
  const dirs=entries.map(({i})=>{
   const v=orbit.get(i),d=front(v);
   return {v,distance:Math.hypot(rx*d.x,shift+ry*d.y)};
  }).sort((a,b)=>a.distance-b.distance);
  const ranked=entries.slice().sort((a,b)=>records[b.i].score-records[a.i].score);
  for(const [k,{i}] of ranked.entries()){
   const v=dirs[k].v;
   v.reach=records[i].reach;orbit.set(i,v);
  }
  // Interpolar también la guía para que atraviese todas las portadas.
  for(let j=0;j<knots.length;j+=segments){
   const r=knots[j].reach,next=knots[(j+segments)%knots.length].reach;
   for(let l=1;l<segments;l++)knots[j+l].reach=r+(next-r)*l/segments;
  }
 }
 const layer={orbit,rx,ry,shift,knots,outer:!album||ids.length>count};
 orbitLayers.set(ids,layer);
 return layer;
}

// La inclinación inicial está incluida en el límite, en ambas direcciones.
// En los extremos el seno frena y cambia de sentido sin detener la órbita.
const maxOrbitTilt=35*Math.PI/180;
const initialTilt=h=>h<460?.16:.24;
function advanceTilt(state,angle,seconds){
 if(state.phase==null){
  // Volver por la cara que dejó el usuario, sin pasar de canto
  // si el giro manual había mostrado el reverso.
  state.face=Math.round(angle/Math.PI)*Math.PI;
  angle-=state.face;
  const distance=Math.abs(angle)-maxOrbitTilt;
  if(seconds>=0&&distance>seconds*.65)return state.face+angle-Math.sign(angle)*seconds*.65;
  // El redondeo al restar π puede dejar el cociente fuera de [-1,1].
  state.phase=Math.asin(limit(angle/maxOrbitTilt,-1,1));
 }
 state.phase=(state.phase+seconds*.135)%(2*Math.PI);
 return state.face+maxOrbitTilt*Math.sin(state.phase);
}

// La misma perspectiva para las capas del mapa y los planetas personales.
function orbitDisk(w,h,yaw,pitch,shear=0,cx=0,cy=0){
 const sy=Math.sin(yaw),cyaw=Math.cos(yaw);
 // El giro vertical atraviesa ambos polos y deja ver el reverso del disco.
 // Cerca de la vista de canto acentuamos su relieve para que las portadas
 // se distribuyan en profundidad en lugar de alinearse en una recta.
 const inclination=initialTilt(h)+pitch;
 const tiltY=Math.cos(inclination),tiltZ=Math.sin(inclination);
 const t=limit((Math.abs(tiltZ)-.48)/.52,0,1),edge=t*t*(3-2*t);
 function onDisk(v,rx,ry,offset=0){
  const angle=yaw+shear*v.drift;
  const cos=shear?Math.cos(angle):cyaw,sin=shear?Math.sin(angle):sy;
  const x=v.x*cos-v.y*sin,y=v.x*sin+v.y*cos;
  // Mantener relieve en los polos sin desviar el paso por el centro.
  const passage=v.passage||0;
  const angleZ=inclination+(Math.PI/2-inclination)*passage;
  const height=(v.z+edge*v.lift)*(1-passage);
  const q=orbitVector(x,y,height,passage?Math.cos(angleZ):tiltY,passage?Math.sin(angleZ):tiltZ,w<=680);
  q.x=cx+rx*q.x;
  q.y=cy+offset*(1-passage)+ry*q.y;
  return q;
 }
 // Ajustar una cúbica a los puntos del disco a 1/3 y 2/3 del arco.
 // Las muestras angulares se calculan una sola vez por enlace. Durante
 // el giro solo cambian la cámara y los radios proyectados de cada capa.
 function curve(a,b,wire){
  if(wire.arc?.from!==a.orbit||wire.arc?.to!==b.orbit)wire.arc=orbitArc(a.orbit,b.orbit);
  const rx=a.rx||0,ry=a.ry||0,offset=a.offset||0;
  const p=onDisk(wire.arc.first,(2*rx+b.rx)/3,(2*ry+b.ry)/3,(2*offset+b.offset)/3);
  const q=onDisk(wire.arc.second,(rx+2*b.rx)/3,(ry+2*b.ry)/3,(offset+2*b.offset)/3);
  const handle=(a,p,q,b)=>(-5*a+18*p-9*q+2*b)/6;
  return [
   {x:handle(a.x,p.x,q.x,b.x),y:handle(a.y,p.y,q.y,b.y)},
   {x:handle(b.x,q.x,p.x,a.x),y:handle(b.y,q.y,p.y,a.y)}
  ];
 }
 return {onDisk,curve,edge};
}

// La portada elegida permanece de frente. Solo giran las capas. Portadas,
// extremos de cada curva y destellos reciben la misma proyección.
function mapCamera(net,zoom,level,yaw,pitch,shear=0){
 const w=net.w/2,h=net.h/2;
 const cy=h+(net.center.y-h)*Math.min(1,zoom);
 const sy=Math.sin(yaw),cyaw=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
 function project(x,y,z,rx=w,ry=h,offset=0){
  const side=x*cyaw+z*sy,depth=z*cyaw-x*sy;
  const up=y*cp-depth*sp,near=y*sp+depth*cp;
  const gain=1/(1-.16*near);
  return {x:w+rx*side*gain,y:cy+offset+ry*up*gain,z:near,gain};
 }
 const {onDisk,curve,edge}=orbitDisk(net.w,net.h,yaw,pitch,shear,w,cy);
 const inner=net.slim?.68:.625;
 const center=project(0,0,0);
 // Alinear las órbitas exteriores con el área libre entre las barras.
 // La corrección se escala con el zoom para que los pellizcos rápidos y
 // la proyección completa produzcan exactamente las mismas coordenadas.
 const correction=(h-net.center.y)*layerScale(0,Math.max(0,level));
 if(net.artistTree){
  // La vista frontal coincide con las filas 2D. El tronco queda anclado
  // bajo el artista y las ramas giran alrededor de su propio plano.
  const edge=1-cyaw*cyaw*cp*cp;
  function point(p,i){
   const scale=layerScale(p.depth,Math.max(0,level));
   const pivot=p.depth?0:h*.24;
   // La fracción áurea reparte a hermanos contiguos en profundidad.
   // Acentuar el relieve de canto evita reducir el árbol a una línea.
   const z=edge*1.04*(((i+1)*.61803398875)%1-.5);
   const q=project((p.x-w)/w,(p.y-h-pivot)/h,z,w*scale,h*scale,correction+pivot*scale);
   q.size=Math.min(scale,1.26)*(1-.21*edge)*q.gain;
   q.rank=p.rank;
   return q;
  }
  function controls(a,b){
   const dx=b.x-a.x,dy=b.y-a.y;
   if(b.rank)return [
    {x:a.x+.08*dx,y:a.y+.45*dy},
    {x:b.x-.08*dx,y:b.y-.45*dy}
   ];
   // Las recomendaciones siguen una curva suave que cambia de cara
   // junto al árbol, sin forzar las filas de las canciones principales.
   const bend=.12*cp*cyaw;
   return [
    {x:a.x+dx/3+dy*bend,y:a.y+dy/3-dx*bend},
    {x:b.x-dx/3+dy*bend,y:b.y-dy/3-dx*bend}
   ];
  }
  return {center,point,project,rings:()=>[],controls};
 }
 let prev=-1,layer,s;
 function useLayer(depth){
  if(depth!==prev){
   prev=depth;
   s=layerScale(prev,Math.max(0,level));
   layer=net.bands?.[prev]&&orbitLayer(net,prev);
  }
 }
 function onOrbit(v,ring){
  // El zoom ya está en la escala de la capa. El radio y la portada
  // deben reducirse juntos al alejar la cámara.
  const scale=s*(v.reach??1);
  // En un disco estrecho los números aprovechan el alto entre las
  // sugerencias. Ambas órbitas conservan su ángulo y su profundidad.
  const vertical=!prev&&net.g?.shortDisc&&ring<1?.91:ring;
  const rx=layer.rx*scale*ring,ry=layer.ry*scale*vertical,offset=(prev?correction:layer.shift*scale)*(net.disc?1:1-edge);
  const q=onDisk(v,rx,ry,offset);
  q.orbit=v;q.rx=rx;q.ry=ry;q.offset=offset;
  return q;
 }
 function controls(a,b,wire){
  if(!b.orbit||(!a.orbit&&a!==center))return [a,b];
  return curve(a,b,wire);
 }
 function rings(depth){
  useLayer(depth);
  const result=[];
  if(!layer?.knots.length)return result;
  if(layer.outer)result.push(layer.knots.map(v=>onOrbit(v,1)));
  if(net.disc&&!depth)result.push(layer.knots.map(v=>onOrbit(v,inner)));
  return result;
 }
 function point(p,i){
  useLayer(p.depth);
  let v=layer?.orbit.get(p.suggestion?p.parent:i);
  if(!v){
   // Coordenadas libres mientras se prepara una capa parcial.
   const q=project((p.x-w)/w,(p.y-h)/h,.43*Math.sin(i*2.39996+.4),w*s,h*s);
   q.size=s*q.gain;
   return q;
  }
  if(net.planetTime&&!net.disc&&!net.atlas){
   const {turn,radius,ease}=planetMotion(net.planetTime,i,p.depth,layer.orbit.size);
   const moved=orbitSample(v.theta+turn,p.depth);
   moved.reach=(v.reach??1)*radius;
   if(v.crossing)moved.passage=ease*.94;
   // Las cuatro esquinas del mapa vertical dejan más espacio que los
   // extremos horizontales. Limitar la elipse completa al espacio disponible.
   if(!p.depth&&net.w<=680){
    const room=Math.min(1,(w-p.s*.44-5)/layer.rx,(h-p.s*.44-5)/layer.ry);
    moved.reach*=1-ease*(1-Math.max(.52,room));
   }
   v=moved;
  }
  const q=onOrbit(v,net.disc&&!p.depth&&p.number?inner:1);
  const size=!p.depth&&(net.g?.orbit||net.g?.shortDisc)?.9:net.h<460?.69:net.w<=680&&!net.disc?.8:.9;
  q.size=Math.min(s,1.26)*size*(1+q.z*.31)*(1-.28*edge);
  return q;
 }
 return {center,point,project,rings,controls};
}

// La cámara enfoca el plano de la referencia. Tanto las portadas que
// vienen hacia el observador como las que se alejan pierden detalle.
function depthOfField(z){
 const d=limit((Math.abs(z)-.20)/.60,0,1);
 return d*d*(3-2*d);
}
// Recuperar nitidez al cruzar la portada central o el sol.
function coverDefocus(z,x,y,extent){
 const amount=depthOfField(z);
 if(!amount||z<=0||extent<=0)return amount;
 return amount*(.18+.82*limit((Math.hypot(x,y)/extent-.75)*2,0,1));
}
// Evitar filtros sobre el plano nítido y no invalidar los estilos en
// cada cuadro por cambios de desenfoque imperceptibles.
function focusCover(el,paint,amount){
 const step=Math.round(amount*16);
 if(step===paint.blur)return;
 paint.blur=step;
 el.classList.toggle('outOfFocus',step>0);
 if(step)el.style.setProperty('--defocus',step/16);
 else el.style.removeProperty('--defocus');
}
const explorer3d=(()=>{
 const toggle=$('explore3d');
 let enabled=read('mapDimension','3d')!=='2d',yaw=0,pitch=0,shear=0,revision=0,lastGraph,pose;
 const tiltState={};
 const widths=new WeakMap();
 const groups=new WeakMap();
 const lens=new WeakMap();
 const number=v=>Math.round(v*10)/10;
 const pair=q=>number(q.x)+' '+number(q.y);
 function setPath(path,d){
  if(!motion.surface?.defer(path,d))path.setAttribute('d',d);
 }
 function clearPreview(){
  if(pose?.previewLevel==null)return;
  nodes.style.removeProperty('transform');
  const center=graph?.centerEl;
  if(center){
   center.style.top=graph.h/2+(graph.center.y-graph.h/2)*Math.min(1,zoom)+'px';
   center.style.transform='translate(-50%,-50%) scale('+limit(zoom,.32,1)+')';
  }
  for(const {lines} of graph?.mounted.values()??[])lines.removeAttribute('transform');
 }
 function reset(){
  clearPreview();
  yaw=pitch=shear=0;pose=null;tiltState.phase=null;
 }
 function orbit(dx,dy){
  if(!dx&&!dy)return;
  revision++;
  const factor=Math.PI/Math.max(300,Math.min(graph.w,graph.h));
  yaw=(yaw+dx*factor)%(2*Math.PI);
  if(dy)tiltState.phase=null;
  pitch=(pitch-dy*factor)%(2*Math.PI);
  const trace=$('trace');
  if(!trace.hidden)trace.hidden=true;
  scheduleMapTransform(true,true);
 }
 // Aislar la geometría proyectada de la del mapa plano, también cuando el
 // zoom sustituye un grupo o lo colapsa en la portada central.
 function paths(lines){
  const known=groups.get(lines);
  if(known&&known.guide===lines.firstChild)return known;
  const items=Array.from(lines.querySelectorAll('.route,.branch'),path=>{
   const side=path.hasAttribute('data-between');
   const [i,j]=side?path.dataset.between.split(' ').map(Number):[+path.parentNode.dataset.line];
   return {path,i,j,side,d:path.getAttribute('d')};
  });
  const guide=lines.ownerDocument.createElementNS(lines.namespaceURI,'path');
  guide.setAttribute('class','orbitGuide');
  lines.prepend(guide);
  const bundle={guide,items};
  groups.set(lines,bundle);
  return bundle;
 }
 // Spline cerrada que cruza los puntos de cada rama. Todas las órbitas del
 // nivel (incluidas pistas y sugerencias del álbum) caben en un solo trazo.
 function outline(points){
  const n=points.length;
  const handle=(p,a,b)=>number(p.x+(a.x-b.x)/6)+' '+number(p.y+(a.y-b.y)/6);
  let d='M'+pair(points[0])+'C'+handle(points[0],points[1],points[n-1])+' ';
  for(let i=0;i<n;i++){
   const next=points[(i+1)%n];
   d+=(i?'S':'')+handle(next,points[i],points[(i+2)%n])+' '+pair(next);
  }
  return d+'Z';
 }
 // El mapa 2D conserva sus capas y su escala. Proyectar las curvas en
 // coordenadas de cada anillo, sin volver a crear botones ni nodos SVG.
 function clearFlat(){
  if(!graph?.mounted)return;
  for(const [depth,{lines}] of graph.mounted){
   const bundle=groups.get(lines);
   if(!bundle?.flat)continue;
   for(const {path,d} of bundle.items)path.setAttribute('d',d);
   for(const i of graph.bands[depth])graph.records[i].el?.style.removeProperty('transform');
   for(const joint of lines.querySelectorAll('.joint'))joint.style.removeProperty('display');
   bundle.guide.remove();groups.delete(lines);
  }
  for(const light of motion.lights||[])light.style.removeProperty('offset-path');
 }
 function flatPlanets(){
  const {w,h,records,center,planetTime}=graph;
  // El paneo y la escala los aplica el plano. Solo cambia la geometría
  // local al avanzar el reloj o al montar o reconstruir un anillo.
  let changed=false;
  for(const {lines} of graph.mounted.values()){
   const bundle=groups.get(lines);
   if(bundle?.flatTime!==planetTime||bundle.guide!==lines.firstChild){changed=true;break}
  }
  if(!changed)return;
  if(graph.loopIndex>=0)loopMotion.release();
  const points=new Map(),curves=new Map();
  for(const [depth,{lines,collapsed}] of graph.mounted){
   const ids=graph.bands[depth],cx=w/2,cy=depth?h/2:center.y;
   const bundle=paths(lines);
   bundle.flatTime=planetTime;
   if(!bundle.flat){
    bundle.flat=true;
    for(const joint of lines.querySelectorAll('.joint'))joint.style.display='none';
   }
   for(const i of ids){
    const p=records[i];
    const {turn,radius,ease}=planetMotion(planetTime,i,depth,ids.length);
    const theta=Math.atan2((p.y-cy)/h,(p.x-cx)/w);
    const length=Math.hypot((p.x-cx)/w,(p.y-cy)/h);
    const reach=depth?length:Math.min(length,Math.max(.28,.49-p.s/(2*Math.min(w,h))));
    const r=(length+(reach-length)*ease)*radius;
    const x=cx+w*r*Math.cos(theta+turn),y=cy+h*r*Math.sin(theta+turn);
    points.set(i,{x,y,depth});
    if(p.el)p.el.style.transform='translate(-50%,-50%) translate('+number(x-p.x)+'px,'+number(y-p.y)+'px)';
   }
   for(const {path,i,j,side} of bundle.items){
    const b=points.get(i),target=points.get(side?j:records[i].parent);
    if(!b)continue;
    const a=collapsed&&!side?{x:cx,y:cy}:target?projectPoint(graph,target,depth):center;
    const [x1,y1,x2,y2]=flatArc(graph,a,b,side||depth>0);
    const d='M'+pair(a)+'C'+number(x1)+' '+number(y1)+' '+number(x2)+' '+number(y2)+' '+pair(b);
    path.setAttribute('d',d);
    if(!side)curves.set(i,d);
   }
  }
  for(const light of motion.lights||[]){
   const d=curves.get(+light.dataset.routeIndex);
   if(d)light.style.offsetPath='path("'+d+'")';
  }
 }
 function render(automatic=false){
  if(!automatic||!enabled)motion.surface?.clear();
  if(!graph)return;
  if(!enabled){
   if(graph.planetTime&&!graph.atlas&&!graph.disc){
    flatPlanets();
    if(graph.loopIndex>=0)loopMotion.project();
   }
   return;
  }
  if(lastGraph!==graph){
   if(lastGraph&&(lastGraph.root===graph.root||graph.carryOrbit)){clearPreview();pose=null}else reset();
   lastGraph=graph;
  }
  const quick=quickMap;
  const following=typeof loopOn!=='undefined'&&loopOn;
  const levelNow=Math.max(0,level);
  const first=graph.mounted.values().next().value;
  const aligned=pose&&pose.planetTime===graph.planetTime&&pose.first===first&&pose.depth===visibleDepth&&pose.yaw===yaw&&pose.pitch===pitch&&pose.shear===shear;
  const panOnly=aligned&&(pose.previewLevel??pose.level)===levelNow;
  if(!panOnly||pose.zoom!==zoom){
   motion.orient?.(yaw,pitch,zoom);
   if(aligned)pose.zoom=zoom;
  }
  if(quick&&panOnly&&(!following||pose.previewLevel==null)){
   if(following)loopMotion.project();
   return;
  }
  const camera=mapCamera(graph,zoom,level,yaw,pitch,shear);
  // Escalar todos los nodos juntos. Transformar cada anillo por separado
  // aislaría su orden de apilado y ocultaría los tránsitos durante el zoom.
  if(quick&&aligned&&!following){
   pose.previewLevel=levelNow;
   const scale=layerScale(pose.level,levelNow);
   const dx=graph.w*.5*(1-scale),dy=camera.center.y-pose.cy*scale;
   const offset=dy-graph.h*.5*(1-scale);
   const html='translateY('+(Math.abs(offset)<1e-7?0:offset)+'px) scale('+scale+')';
   const svg='translate('+dx+' '+dy+') scale('+scale+')';
   nodes.style.transform=html;
   graph.centerEl.style.top=pose.cy+'px';
   graph.centerEl.style.transform='translate(-50%,-50%) scale('+limit(zoom,.32,1)/scale+')';
   for(const {lines} of graph.mounted.values())lines.setAttribute('transform',svg);
   return;
  }
  clearPreview();
  // Al desplazar la vista sin cambiar el ángulo basta mover el plano y
  // revisar los rótulos junto a las barras. Conservar los trazos proyectados.
  if(panOnly&&pose.previewLevel==null&&pose.rows){
   placeLabels(pose.rows,camera);
   loopMotion.project();return;
  }
  // Conservar el destino y las ramas mientras no cambie la topología.
  const capture=automatic&&following&&!pose?.points&&loopMotion.reproject?.();
  if(!capture)loopMotion.release();
  // Tras soltar un giro ya se trazó el último cuadro. Reutilizarlo para
  // añadir rótulos, enfoque y órbitas sin reproyectar portadas ni curvas.
  const settled=panOnly&&pose.previewLevel==null&&pose.points;
  // Las curvas, los haces y las posiciones siguen cada cuadro. En la
  // órbita lenta espaciamos el cálculo de colisiones, sombras y rótulos.
  const far=plane.classList.contains('far');
  const compactMotion=automatic&&(motion.lightweight||app.classList.contains('orbitLite'));
  const details=!automatic||!pose||pose.first!==first||pose.depth!==visibleDepth||
   pose.far!==far||Math.abs(graph.planetTime-pose.detailTime)>.18||Math.abs(pose.detailLevel-levelNow)>.012||
   !compactMotion&&Math.abs(pose.detailYaw-yaw)+Math.abs(pose.detailPitch-pitch)+Math.abs(pose.detailShear-shear)>.004;
  pose={yaw,pitch,shear,zoom,planetTime:graph.planetTime,detailTime:details?graph.planetTime:pose.detailTime,depth:visibleDepth,level:levelNow,cy:camera.center.y,first,far,
   detailLevel:details?levelNow:pose.detailLevel,detailYaw:details?yaw:pose.detailYaw,
   detailPitch:details?pitch:pose.detailPitch,detailShear:details?shear:pose.detailShear};
  const projected=settled||new Map();
  const {records}=graph;
  const sunRadius=graph.center.s*limit(zoom,.32,1)/2;
  const rows=[];
  // La cámara proyecta los puntos con el zoom incluido. Eliminar la escala
  // de ambas capas en el DOM evita que SVG vuelva a aplicar el zoom plano.
  for(const [depth,{group,lines}] of graph.mounted){
   if(group.style.transform){
    group.style.removeProperty('transform');
    lines.removeAttribute('transform');
   }
   for(const i of graph.bands[depth]){
    const p=records[i],el=p.el;
    if(!el)continue;
    let paint=lens.get(el);
    if(!paint){paint={blur:0};lens.set(el,paint)}
    const q=settled?projected.get(i):camera.point(p,i);
    if(!settled){
     projected.set(i,q);
     const xy=number(q.x-p.x)+'px,'+number(q.y-p.y)+'px';
     const move=automatic?'translate3d('+xy+',0)':'translate('+xy+')';
     el.style.transform='translate(-50%,-50%) '+move+' scale('+q.size.toFixed(4)+')';
    }
    // Durante el arrastre no hace falta reordenar todos los hermanos
    // por diferencias de profundidad imperceptibles. Al soltar, restaurar
    // la profundidad exacta incluso si se reutiliza la proyección final.
    // El cambio de lado no puede esperar al siguiente cuadro de detalle.
    const front=q.z>0;
    if(details||front!==paint.front){
     const order=1420+(front?1:-1)*Math.max(1,Math.round(Math.abs(q.z)*820));
     if(order!==paint.order&&(!quick||front!==paint.front||Math.abs(order-paint.order)>=80)){
      paint.order=order;paint.front=front;el.style.zIndex=String(order);
     }
    }
    if(!details)continue;
    if(!settled||!quick){
     // El frente se mantiene opaco y el fondo pierde intensidad por tramos.
     const back=limit(-q.z,0,1),air=(100-Math.round(54*back*back*(3-2*back)))/100;
     if(air!==paint.air&&(!quick||paint.air==null||Math.abs(air-paint.air)>=.08)){paint.air=air;el.style.setProperty('--air',air)}
    }
    if(quick&&!following)continue;
    if(!quick){
     rows.push({p,q});
     q.defocus=coverDefocus(q.z,q.x-camera.center.x,q.y-camera.center.y,sunRadius>0?sunRadius+p.s*q.size/2:0);
     if(!compactMotion)focusCover(el,paint,q.defocus);
    }
    const inverse=automatic?Math.round(200/q.size)/200:1/q.size;
    const tilt=limit((camera.center.x-q.x)*32/graph.w,-19,19).toFixed(1)+'deg';
    if(inverse!==paint.inverse){paint.inverse=inverse;el.style.setProperty('--bandInverse',inverse)}
    if(tilt!==paint.tilt){paint.tilt=tilt;el.style.setProperty('--tilt',tilt)}
   }
  }
  for(const [depth,{lines}] of graph.mounted){
   const bundle=paths(lines),{guide,items}=bundle;
   // En el giro denso, reutilizar el SVG de la órbita (oculto durante
   // gestos) para dibujar en una única escritura todas las cúbicas de
   // afinidad secundaria. Las directas y la estrella conservan su estilo.
   const batch=(quick||compactMotion)&&!following&&depth>0&&items.length>=6&&
    !items.some(w=>!w.side&&w.i===graph.leader);
   if(Boolean(bundle.batch)!==batch){
    bundle.batch=batch;
    guide.setAttribute('class',batch?'movingRoutes':'orbitGuide');
   }
   let strokes='';
   if(!quick&&!batch&&details)setPath(guide,camera.rings(depth).map(outline).join(''));
   for(const wire of items){
    const {path,i,j,side}=wire;
    const b=projected.get(i);
    if(!b)continue;
    if(!settled){
     // Una sola cúbica sirve también para los destellos y Affinity Loop.
     const a=projected.get(side?j:records[i].parent)||camera.center;
     const [u,v]=camera.controls(a,b,wire);
     const d='M'+pair(a)+'C'+pair(u)+' '+pair(v)+' '+pair(b);
     let held=false;
     if(batch&&!side&&records[i].parent>=0){
      strokes+=d;
      wire.pending=d;
     }else{
      // Las curvas de llegada reciben su desplazamiento en project().
      // Evitar escribir primero la curva sin desplazar.
      held=capture&&capture(path,d,a,u,v,b);
      if(!held)setPath(path,d);
      wire.pending=null;
     }
     if(!side&&!held)b.route=d;
    }else if(wire.pending){
     path.setAttribute('d',wire.pending);
     wire.pending=null;
    }
    if(!quick&&!side&&details){
     const air=limit(.96+.20*b.z,.84,1)*(1-.09*b.defocus);
     // Un enlace directo conserva contraste aun detrás del plano focal.
     const light=(records[i].parent<0?.5+.5*air:air).toFixed(2);
     if(wire.light!==light){wire.light=light;path.style.setProperty('--wireAir',light)}
    }
   }
   if(batch)setPath(guide,strokes);
  }
  // Incluso en un giro rápido, solo las curvas con destello necesitan
  // actualizar su trayectoria CSS. La animación continúa en el navegador.
  for(const light of motion.lights??nodes.querySelectorAll('.signalLight')){
   const d=projected.get(+light.dataset.routeIndex)?.route;
   if(d&&!motion.surface?.track(light,d))light.style.offsetPath='path("'+d+'")';
  }
  if(quick){
   pose.points=projected;
   if(following)loopMotion.project();
   return;
  }
  if(details){
   pose.rows=rows.sort((a,b)=>b.q.z-a.q.z);
   placeLabels(rows,camera);
  }
  loopMotion.project();
  if(automatic)motion.surface?.paint(paths,yaw,pitch);
 }
 function placeLabels(rows,camera){
  // Reservar espacio para las portadas y colocar primero los títulos cercanos.
  const far=plane.classList.contains('far'),z=Math.max(1,zoom);
  // El paneo solo cambia las colisiones con los bordes y los controles.
  // Conservar cuáles portadas tapan a otras mientras dure esta proyección.
  if(!pose.covers){
   const r=graph.center.s*limit(zoom,.32,1)/2,covers=pose.covers=[];
   const central=(x,y)=>Math.abs(x-camera.center.x)<r&&Math.abs(y-camera.center.y)<r;
   for(const row of rows){
    const {q,p}=row,a=p.s*q.size/2;
    const under=q.z<=0&&central(q.x,q.y);
    row.behind=under||
     covers.some(b=>b.z>q.z&&Math.abs(b.x-q.x)<b.a-2&&Math.abs(b.y-q.y)<b.b-2);
    // La estrella está en la esquina superior derecha de la portada.
    if(p===graph.records[graph.leader]&&typeof watchLeader==='function')
     watchLeader.covered(under||(q.z<=0&&central(q.x+a,q.y-a)));
    const paint=lens.get(p.el);
    if(paint.behind!==row.behind){
     paint.behind=row.behind;
     p.el.classList.toggle('behind3d',row.behind);
    }
    covers.push({x:q.x,y:q.y,a:a+2,b:a+2,z:q.z});
   }
   const half=(graph.g?.orbit||graph.g?.shortDisc)&&zoom===1?graph.center.l/2+2:100;
   covers.push({x:camera.center.x,y:camera.center.y+(far?8:48),a:far?r+18:Math.max(half,r),b:r+(far?12:49)});
  }
  const rects=pose.covers.slice();
  for(const c of graph.controls)rects.push({x:(c.x-tx-graph.w/2)/z+graph.w/2,y:(c.y-ty-graph.h/2)/z+graph.h/2,a:c.a/z,b:c.b/z});
  if(graph.measure)graph.measure.font='600 13px Arial';
  for(const row of rows){
   const {q,p,behind}=row;
   const el=p.el,s=q.size*p.s;
   let width=0,above=false;
   if(!behind&&s>=minimumLabelSize(p,p===graph.records[graph.leader],p.number?16:23,zoom,graph.w)){
    const text=p.v.title;
    let measured=widths.get(p);
    if(measured===undefined){
     measured=graph.measure?.measureText(text).width||text.length*7;
     widths.set(p,measured);
    }
    const x=graph.w/2+(q.x-graph.w/2)*z+tx;
    const edge=Math.min(x,graph.w-x)/z;
    const max=Math.min(p.l*(far?1:q.size),measured+16,far?2*edge-6:Infinity);
    const h=far?10:(graph.disc?14:22)*q.size;
    if(max>0)for(const dir of far?[1,-1]:[1]){
     const y=q.y+dir*(s*.5+(far?14:10*q.size+h));
     for(let a=max;a>=Math.min(max,58);a-=16){
      if(rects.some(b=>Math.abs(q.x-b.x)<a/2+b.a&&Math.abs(y-b.y)<h+b.b))continue;
      width=a;above=dir<0;rects.push({x:q.x,y,a:a/2+3,b:h});break;
     }
     if(width)break;
    }
   }
   const label=above?-Math.ceil(width):Math.ceil(width);
   const paint=lens.get(el);
   if(paint.label===label&&paint.far===far)continue;
   paint.label=label;paint.far=far;
   el.classList.toggle('obscured3d',!width);
   if(far){
    el.classList.toggle('tagged',!!width);
    el.classList.toggle('labelAbove',above);
    if(width)el.style.setProperty('--tagW',Math.ceil(width)+'px');
   }
  }
 }
 function leave(){
  if(typeof watchLeader==='function')watchLeader.covered(false);
  if(typeof motion!=='undefined'){
   motion.surface?.clear();
   motion.orient?.(0,0,1);
  }
  loopMotion.release();
  lastGraph=null;reset();
  if(!graph)return;
  for(const [depth,{lines}] of graph.mounted){
   lines.removeAttribute('transform');
   const bundle=groups.get(lines);
   if(bundle?.guide===lines.firstChild){
    bundle.guide.remove();
    groups.delete(lines);
    for(const {path,d} of bundle.items){
     path.setAttribute('d',d);
     path.style.removeProperty('--wireAir');
    }
   }
   for(const i of graph.bands[depth]){
    const el=graph.records[i].el;
    if(!el)continue;
    const paint=lens.get(el);
    if(paint){focusCover(el,paint,0);lens.delete(el)}
    for(const name of ['transform','z-index','--air','--bandInverse','--tilt'])el.style.removeProperty(name);
    el.classList.remove('obscured3d');
    el.classList.remove('behind3d');
   }
  }
  graph.labelKey=null;
  setTransform();refreshMotion();
 }
 function syncLabel(){
  toggle.setAttribute('aria-pressed',String(enabled));
  toggle.title=enabled?tr('Volver al mapa 2D','Back to the 2D map'):tr('Explorar en 3D','Explore in 3D');
  toggle.setAttribute('aria-label',toggle.title);
 }
 function syncView(){
  syncLabel();
  plane.classList.toggle('spaceView',enabled);
  syncMapGestures(enabled);
 }
 syncView();
 toggle.onclick=()=>{
  revision++;
  if(!enabled&&graph?.planetTime)clearFlat();
  enabled=!enabled;
  save('mapDimension',enabled?'3d':'2d');
  syncView();
  if(!enabled){leave();return}
  setTransform();
  notify(stage.classList.contains('rotating')?tr('Arrastra para girar la red.','Drag to rotate the network.'):tr('Arrastra para mover el mapa.','Drag to pan the map.'),2000);
 };
 // El avance automático no cuenta como un gesto ni programa otro cuadro.
 function drift(deltaYaw,deltaPitch=0,deltaShear=0,paint=true,seconds){
  if(!enabled||!graph)return;
  yaw=(yaw+deltaYaw)%(2*Math.PI);
  if(seconds!=null&&!graph.disc&&!graph.atlas){
   const base=initialTilt(graph.h);
   pitch=advanceTilt(tiltState,base+pitch,seconds)-base;
  }else{
   tiltState.phase=null;
   pitch=(pitch+deltaPitch)%(2*Math.PI);
  }
  // La pendiente del ángulo final es como mínimo 1 − .62 × .22.
  // Los vecinos conservan el orden aun después de muchos gestos.
  shear=limit(shear+deltaShear,-.22,.22);
  if(paint)render();
 }
 function restoreBackground(){
  motion.move(tx,ty);
  motion.orient(yaw,pitch,zoom);
 }
 // En una pantalla vinculada el gesto viene del emisor. No guardar la
 // dimensión recibida como preferencia del navegador del televisor.
 function receiveCamera(angles){
  if(enabled!==!!angles){
   if(!enabled&&graph?.planetTime)clearFlat();
   enabled=!!angles;
   syncView();
   if(!enabled)leave();
  }
  if(angles){[yaw,pitch,shear]=angles;tiltState.phase=null}
 }
 return {get angles(){return enabled?[yaw,pitch,shear]:null},receiveCamera,restoreBackground,get enabled(){return enabled},get revision(){return revision},render,reset,orbit,drift,clearFlat,syncLabel};
})();
