const orbitTabs=['albums','songs','genres','artists'];
// El encuadre se recupera en bloque para no mezclar coordenadas incompletas.
function validOrbitView(view){
 return orbitTabs.includes(view?.kind)&&
  view.width>0&&view.height>0&&view.zoom>0&&view.time>=0&&view.cameraTime>=0&&
  [view.zoom,view.panX,view.panY,view.width,view.height,view.yaw,view.pitch,view.shear,view.time,view.cameraTime]
   .every(n=>Number.isFinite(n)&&Math.abs(n)<1e9);
}

// classList.toggle necesita un booleano explícito incluso en las hojas
// sin miembros, o invertiría el resaltado cada vez que entra una portada.
function orbitSounding(row,key){
 return !!key&&(row.key===key||!!row.members?.some(r=>r.key===key));
}

// La escucha puede cambiar el orden de los planetas. Resolver por grabación
// también cuando el nodo queda fuera de la pantalla o cambia de grupo.
function orbitPlaybackTarget(key,groups,arms){
 const index=groups.findIndex(row=>orbitSounding(row,key));
 if(index>=0)return {index};
 if(arms)for(const [index,arm] of arms){
  const moon=arm.findIndex(spot=>spot.row.key===key);
  if(moon>=0)return {index,moon,spot:arm[moon]};
 }
}

function orbitPlaybackFrame(from,spot,elapsed,compact,maxZoom){
 const t=Math.min(1,Math.max(0,elapsed/620));
 const blend=t*t*(3-2*t);
 // Una luna exterior desaparece al plegarse su franja. Acercar la
 // cámara hasta la escala en la que todavía se ve completa.
 const goal=spot&&!spot.local?Math.min(.74,.91-.09*spot.layer):
  Math.min(maxZoom,Math.max(from.zoom,spot?2.2:compact?1.55:1.8));
 return {blend,zoom:from.zoom+(goal-from.zoom)*blend};
}

// Seguir el avance de la canción. En fragmentos cortos el recorrido es menor.
function personalOrbitZoom(base,zoom,dt,amount,duration,mobile,minimum){
 amount*=Math.min(1,duration/100);
 const far=Math.max(minimum,base*(mobile?.50:.65));
 const target=base+(far-base)*amount;
 // Entrar a media pista, adelantar o volver del fondo no debe dar un salto.
 const step=base*.018*dt;
 return zoom+Math.max(-step,Math.min(step,target-zoom));
}

// Reservar el mayor contraste para las afinidades altas. Al enfocar una
// canción, iluminar sus lazos sin perder las diferencias entre ellos.
function orbitBondOpacity(score,inspecting){
 const affinity=Math.max(0,Math.min(1,score/24));
 return (inspecting ? .32:.14)+.64*affinity**1.5;
}

// Una órbita inclinada por canción. El eje menor y la distancia al plano
// de la portada son las dos proyecciones de la misma coordenada.
function satellitePlane(parent,turn,pitch){
 const tilt=.83+.09*Math.sin(parent*2.4+pitch);
 const angle=.39*Math.sin(parent*2.4+.8+turn);
 return {angle,cos:Math.cos(angle),sin:Math.sin(angle),ratio:Math.cos(tilt),depth:Math.sin(tilt)};
}
function satellitePoint(plane,radius,theta){
 const x=radius*Math.cos(theta),t=Math.sin(theta),y=radius*t*plane.ratio;
 return {x:x*plane.cos-y*plane.sin,y:x*plane.sin+y*plane.cos,z:t*plane.depth};
}

// La cámara, la guía y cada luna comparten el mismo centro proyectado.
function orbitMoonPoint(center,plane,radius,turn,index,count){
 const {x,y,z}=satellitePoint(plane,radius,turn+index*2*Math.PI/count);
 return {x:center.x+x,y:center.y+y,z,depth:z};
}

// Las sugerencias de una sola canción ocupan a lo sumo tres elipses
// adicionales. Cada capa aparece cuando la anterior deja sitio.
function orbitSystemLayers(count,span,scale){
 const capacities=span<105?[6,9,12]:span<165?[9,14,18]:[10,16,22];
 const layers=[];
 for(let i=0,start=0;i<capacities.length&&start<count;i++){
  const end=Math.min(start+capacities[i],count);
  const target=.73**(i+1);
  const opacity=orbitReveal(scale,[.92,.67,.49][i],target);
  const radius=span*Math.min(1.06,scale+(i+1)*(.105+.31*scale));
  layers.push({start,end,target,opacity,radius,level:i+1});
  start=end;
 }
 return layers;
}

// Dos radios que giran en sentidos opuestos suman (rx·cos t, ry·sin t).
// El último giro mantiene la portada vertical. El navegador interpola la
// vuelta completa sin que JS mida ni recoloque las lunas en cada cuadro.
function orbitMoonFrames(rx,ry,angle){
 const sum=(rx+ry)/2,diff=(rx-ry)/2;
 return [angle,angle-2*Math.PI].map(t=>({
  transform:'translate(-50%,-50%) rotate('+t+'rad) translateX('+sum+'px) '+
   'rotate('+(-2*t)+'rad) translateX('+diff+'px) rotate('+t+'rad)'
 }));
}

// Coordenadas relativas al centro del cielo. En vertical, reservar la
// primera fila al sol y su botón para aprovechar todo el ancho de la elipse.
function orbitSystemLayout(w,height){
 const compact=w>=520&&height<300;
 const stacked=w<600&&!compact;
 const h=Math.max(height,stacked?294:138);
 const sun=stacked?Math.min(88,h*.16):Math.min(136,w*.115,Math.max(56,h*.22));
 const head=stacked?sun+32:0,foot=compact?0:Math.min(92,h*.21);
 const available=h-head-foot;
 const rx=Math.min(stacked?w*.35:compact?w*.18:w*.215,available*.62,330);
 const ry=Math.min(rx*(stacked?1.05:.77),available*.37);
 const size=Math.min(204,rx*.73,ry*.94);
 const x=stacked?0:compact?w*.065:rx*.16,y=(head-foot)/2;
 const sx=stacked?-Math.min(85,w*.21):compact?Math.max(154+sun/2-w/2,x-210):x-1.76*rx;
 const sy=stacked?(head-h)/2:y;
 // El lazo comparte los dos centros y se curva hacia el hueco entre lunas.
 const dx=sx-x,dy=sy-y;
 const path='M'+dx+' '+dy+'Q'+(dx*.54+dy*.26)+' '+(dy*.5+dx*.32)+' 0 0';
 return {stacked,compact,h,sun,rx,ry,size,x,y,sx,sy,path};
}

// La profundidad de la luna se mide respecto a su sistema. En los
// extremos del campo y a pocos píxeles basta un disco de luz sin imagen.
function orbitDefocus(spot,zoom){
 const {point,layer,width,row,via}=spot;
 const z=row.satellite?via.point.depth+point.z*.52:point.depth;
 const distance=orbitReveal(zoom,.78,.36);
 const blur=depthOfField(z*1.55);
 const small=row.satellite?orbitReveal(width,12,6):orbitReveal(width,14,6)*.42;
 return Math.max(blur,small*distance,Math.min(1,(layer-1)*.19)*distance);
}

// Dar más espacio a los sistemas interiores sin arrastrar los de los
// bordes fuera de la pantalla.
function orbitLane(radius,spread){
 return radius+spread*Math.max(0,1.6-radius)*2.3;
}

// Distribuir por vueltas completas para que las canciones nuevas no caigan
// en el mismo ángulo que las del anillo anterior.
function orbitBearing(i,total){
 let count=8,band=0;
 while(i>=count){
  i-=count;total-=count;count+=4;band++;
 }
 // Desfasar media celda de la vuelta anterior. Si solo quedan dos
 // canciones, media celda de la nueva vuelta las alinearía con el centro.
 return (i*2*Math.PI/Math.min(count,total)+band*Math.PI/(count-4))%(2*Math.PI);
}

// Al desplazar colecciones grandes, priorizar las portadas cercanas al
// centro de la ventana y conservar siempre la que tiene el foco.
const orbitWindowSize=24;
function orbitWindow(slots,x,y,w,h,focus){
 const rank=slots.map(({x:px,y:py},i)=>({i,d:i===focus?-1:((px+x)/w)**2+((py+y)/h)**2}));
 return rank.sort((a,b)=>a.d-b.d).slice(0,orbitWindowSize).map(r=>r.i).sort((a,b)=>a-b);
}

const orbitLayersCount=6,orbitTwist=.39;
const spiralStart=.64,spiralSpacing=Math.PI/2;

// Solo los centros nuevos ocupan posiciones en los brazos. Cada luna
// mantiene el índice de su elipse, independientemente del nivel de zoom.
function orbitArms(systems,total){
 const bands=Array.from({length:orbitLayersCount},()=>[]),arms=new Map();
 for(const [parent,{near,outer}] of systems){
  const arm=near.map((row,index)=>({row,index,local:true,layer:0}));
  arms.set(parent,arm);
  const centers=new Map();
  for(const row of outer){
   const {layer,satellite}=row,via=centers.get(row.from);
   const spot={row,layer,via,local:false};
   if(satellite)spot.index=via.moons++;
   else{
    spot.moons=0;
    centers.set(row,spot);
    bands[layer].push(spot);
   }
   arm.push(spot);
  }
 }
 // Conservar el orden de las raíces, también cuando una se bifurca.
 // Distribuir cada generación en su propia vuelta para que los sistemas
 // queden separados incluso si una sola favorita aporta toda la música.
 for(const band of bands){
  if(!band.length)continue;
  const origin=s=>s.via?.angle??orbitBearing(s.row.parent,total);
  band.sort((a,b)=>origin(a)-origin(b));
  const step=2*Math.PI/band.length;
  const start=band.reduce((sum,s,i)=>sum+origin(s)-step*i,0)/band.length;
  for(const [i,spot] of band.entries()){
   spot.index=i;
   spot.count=band.length;
   spot.jitter=.12*Math.sin(2.4*i+spot.layer*2);
   spot.angle=start+step*i+orbitTwist+spot.jitter*.42;
  }
 }
 return arms;
}

// En cada portada, una dirección radial y una tangente proyectadas por
// la misma cámara. Los ramales comparten ambas incluso al inclinar el disco.
function spiralPoint(bearing,turn,radius,rx,ry,camera,depth=0){
 const angle=bearing+turn,epsilon=.025;
 const point=orbitProject(angle,radius,rx,ry,camera,depth);
 const side=orbitProject(angle+epsilon,radius,rx,ry,camera,depth);
 point.radius=radius;
 point.angle=angle;
 point.bearing=bearing;
 point.ux=point.x/radius;point.uy=point.y/radius;
 point.tx=(side.x-point.x)/epsilon;point.ty=(side.y-point.y)/epsilon;
 return point;
}
function spiralOrigin(point,rx,ry,camera){
 const sweep=Math.min(1.35,.95*point.radius);
 const start=orbitProject(point.angle-sweep,1,rx,ry,camera);
 return {x:0,y:0,ux:start.x,uy:start.y,tx:0,ty:0,radius:0,
  angle:point.angle-sweep,bearing:point.bearing-sweep};
}
function orbitHandles(a,b,peer=false,mix=1){
 // Elegir el lado del arco con los ángulos de reposo, para que una
 // oscilación entre planetas opuestos nunca invierta el trazo.
 const turns=Math.round((b.bearing-a.bearing)/(2*Math.PI));
 const delta=b.angle-a.angle-turns*2*Math.PI;
 const dr=b.radius-a.radius;
 // Los lazos entre canciones personales siguen la elipse. Al salir
 // hacia una luna, favorecer la tangente de la espiral compartida.
 const bend=Math.min(.48,Math.abs(delta)*.8);
 const sweep=peer?delta:delta+.55*Math.max(-bend,Math.min(bend,.92*dr-delta));
 const k=4/3*Math.tan(sweep/4)*mix,r=dr*mix/3;
 return [
  {x:a.x+r*a.ux+k*a.tx,y:a.y+r*a.uy+k*a.ty},
  {x:b.x-r*b.ux-k*b.tx,y:b.y-r*b.uy-k*b.ty}
 ];
}

function orbitReveal(zoom,start,end){
 const t=Math.max(0,Math.min(1,(start-zoom)/(start-end)));
 return t*t*(3-2*t);
}

// Cada sistema exterior aparece junto a sus lunas y su enlace.
function orbitBandLight(zoom,layer,unfold){
 if(!layer)return unfold;
 return Math.min(unfold,orbitReveal(zoom,1.01-layer*.09,.91-layer*.09));
}

// El nombre accesible ya está en el botón. Materializar el rótulo visual
// al mostrarlo por primera vez, sea por foco, puntero, reproducción o espacio.
function orbitMoonLabel(moon){
 if(moon.hasLabel)return;
 const row=moon.orbitItem;
 const label=document.createElement('span'),artist=document.createElement('small');
 label.className='orbitLabel';
 artist.textContent=row.v.artist;
 label.append(row.name,artist);
 moon.append(label);
 moon.hasLabel=true;
}

// Solo rotular los cruces principales que tienen espacio. Todas las
// medidas proceden de la proyección, sin consultar la geometría del DOM.
function orbitCaptions(candidates,covers,view,panY){
 const captions=[];
 for(const {x,y,r,slot,above} of candidates){
  const cy=y+(above?-1:1)*(r+14);
  const clear=captions.length<12&&x>view.left+70&&x<view.right-70&&Math.abs(cy+panY)<view.h/2-12&&
   !covers.some(c=>Math.abs(c.y-cy)<c.r+11&&Math.abs(c.x-x)<c.r+66)&&
   !captions.some(c=>Math.abs(c.y-cy)<24&&Math.abs(c.x-x)<136);
  if(clear)captions.push({x,y:cy});
  if(slot.caption!==clear){
   if(clear&&slot.moon)orbitMoonLabel(slot.moon);
   slot.caption=clear;
   slot.classList.toggle('caption',clear);
  }
 }
}

// La última franja ocupa el 86 % del diámetro. Dejar un margen de
// transparencia para que los extremos se disipen al ampliar la vista.
const dustEdge=.43;
function dustAngle(r){
 return spiralStart+orbitTwist*(orbitLayersCount-1+(r/dustEdge-1)/.115);
}

// Haces difusos y polvo se pintan una vez, a resolución acotada.
function orbitDust(compact,limited){
 const sheet=document.createElement(limited?'div':'canvas');
 sheet.className='orbitDust';
 sheet.setAttribute('aria-hidden','true');
 sheet.limited=limited;
 if(limited)return sheet;
 const side=sheet.width=sheet.height=compact?448:704;
 const ctx=sheet.getContext('2d');
 if(!ctx)return sheet;
 let seed=2145;
 const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
 // Nubes difusas de distintos tamaños para evitar bordes de banda.
 const clouds=['#ffb276','#c8a6f6','#79b5ff'].map(color=>{
  const glow=ctx.createRadialGradient(0,0,0,0,0,1);
  glow.addColorStop(0,color);
  glow.addColorStop(.42,color+'66');
  glow.addColorStop(1,color+'00');
  return glow;
 });
 for(let i=0;i<720;i++){
  const r=.045+.405*random(),scatter=random()+random()-1;
  const a=i%4*spiralSpacing+dustAngle(r)+scatter*.60;
  const size=Math.min(.49-r,.014+.094*random()**2)*side;
  ctx.fillStyle=clouds[r<.096?0:r<.24||random()<.20?1:2];
  ctx.globalAlpha=.045+.07*random();
  ctx.setTransform(size,0,0,size,(.5+r*Math.cos(a))*side,(.5+r*Math.sin(a))*side);
  ctx.fillRect(-1,-1,2,2);
 }
 ctx.resetTransform();
 const colors=['#b3d6ff','#d7c9ff','#ffe4b9'];
 for(let i=0;i<(compact?1050:2100);i++){
  const r=.04+.46*random();
  const a=i%4*spiralSpacing+dustAngle(r)+.72*(random()+random()-1);
  const x=.5+r*Math.cos(a),y=.5+r*Math.sin(a);
  const size=.65+random()**3*1.15;
  ctx.globalAlpha=(.18+random()*.62)*Math.min(1,(.5-r)*10);
  ctx.fillStyle=colors[i%3];
  ctx.fillRect(x*side,y*side,size,size);
 }
 return sheet;
}

// El polvo comparte la cámara de los enlaces. Transformar la textura,
// sin volver a calcular las partículas al girar o cambiar de perspectiva.
function projectOrbitDust(dust,scene,time,yaw,pitch,panX,panY){
 if(!dust?.parentNode||dust.limited)return;
 const {edge,phase,rx,ry,projection,view}=scene;
 const scale=edge/(dust.width*dustEdge);
 const angle=phase+planetMotion(time,0,0,Infinity).turn;
 const matrix=projection.onDisk?[1,0,0,Math.cos(initialTilt(view.h)+pitch)]:projection;
 dust.style.transform='translate(-50%,-50%) translate('+panX+'px,'+panY+'px) matrix('+matrix.join(',')+
  ',0,0) scale('+rx*scale+','+ry*scale+') rotate('+(angle+(projection.onDisk?yaw:0))+'rad)';
}

// Cada escena conserva una sola textura. El giro no modifica la capa y
// volver a acercarse la retira del dibujo sin tener que generarla de nuevo.
function orbitAtmosphere(sky,planets,zoom,motion){
 const level=Math.round(16*orbitReveal(zoom,.91,.36));
 const limited=motion.limited;
 const focus=limited||level<5?0:level<12?1:2;
 if(planets.focusLevel!==focus){
  planets.focusLevel=focus;
  planets.dataset.distance=focus;
 }
 if(!level){
  if(sky.dust?.parentNode)sky.dust.remove();
  return;
 }
 if(sky.dust?.limited!==limited){
  sky.dust?.remove();
  sky.dust=orbitDust(motion.lightweight,limited);
 }
 const dust=sky.dust;
 if(!dust.parentNode)sky.prepend(dust);
 if(dust.level!==level){
  dust.level=level;
  dust.style.opacity=level/16;
 }
}
