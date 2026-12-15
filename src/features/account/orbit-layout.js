// classList.toggle necesita un booleano explícito incluso en las hojas
// sin miembros, o invertiría el resaltado cada vez que entra una portada.
function orbitSounding(row,key){
 return !!key&&(row.key===key||!!row.members?.some(r=>r.key===key));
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

// Reservar el borde para la luna más grande y el pie para los datos de
// la selección. En horizontal, el texto cabe al lado de la elipse.
function orbitSystemFrame(w,h,scale=1){
 const side=h<300&&w>=500;
 const compact=!side&&h<320;
 const room=side?h/2:Math.max(h*.22,h/2-(compact?52:84));
 let span=Math.min(260,w*(side?.21:.385),room/1.07);
 const lateral=w/2-span*1.26>=116||side;
 const sun=Math.min(lateral?96:68,Math.max(36,Math.min(w*.16,h*.135)));
 // Al lado en escritorio, en la esquina del mismo lado en un teléfono.
 // Reservar el espacio incluso al acercar o alejar las lunas.
 const backX=lateral?Math.min(w/2-64,span*1.24+sun+32):w/2-54;
 const backY=lateral?0:Math.max(-h/2+sun/2+12,-span-sun-12);
 const clearance=Math.hypot(Math.max(0,backX-49),Math.max(0,-backY-sun/2-25));
 span=Math.min(span,clearance/1.23);
 const radius=span*scale;
 return {radius,span,size:radius*.70,moon:radius*.32,side,compact,sun,backX,backY};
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

// Recorrer la misma curva en los dos sentidos, incluso al volver antes
// de que la cámara haya terminado de acercarse.
function orbitSystemProgress(system,now,animate){
 const direction=system.back?-1:1;
 const t=animate?system.startPosition+direction*(now-system.start)/780:(system.back?0:1);
 system.position=Math.max(0,Math.min(1,t));
 return system.position**2*(3-2*system.position);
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
 return (i+(band%2)*.5)*2*Math.PI/Math.min(count,total);
}

// Al desplazar colecciones grandes, priorizar las portadas cercanas al
// centro de la ventana y conservar siempre la que tiene el foco.
const orbitWindowSize=24;
function orbitWindow(slots,x,y,w,h,focus){
 const rank=slots.map(({x:px,y:py},i)=>({i,d:i===focus?-1:((px+x)/w)**2+((py+y)/h)**2}));
 return rank.sort((a,b)=>a.d-b.d).slice(0,orbitWindowSize).map(r=>r.i).sort((a,b)=>a-b);
}

// Conservar el origen y la estrella de cada rama durante el zoom. Las
// franjas exteriores tienen más espacio y admiten más portadas por vuelta.
function orbitArms(systems,total){
 const bands=Array.from({length:6},()=>[]),arms=new Map();
 for(const [parent,{near,outer}] of systems){
  const arm=[];
  arms.set(parent,arm);
  const rows=near.concat(outer);
  let k=0;
  for(const [layer,fraction] of [0,.10,.25,.45,.70,1].entries()){
   const end=1+Math.round((rows.length-1)*fraction);
   for(;k<end&&k<rows.length;k++){
    const slot={row:rows[k],layer,local:k<near.length};
    arm.push(slot);
    bands[layer].push(slot);
   }
  }
 }
 for(const band of bands){
  band.sort((a,b)=>orbitBearing(a.row.parent,total)-orbitBearing(b.row.parent,total));
  for(const [i,slot] of band.entries()){
   // Distribuir de forma uniforme aunque algunas ramas tengan pocos datos.
   // Las primeras de cada capa quedan alineadas con su origen.
   const {layer}=slot;
   const offset=Math.max(0,band.length/systems.size-1)/2;
   slot.angle=2*Math.PI*(i-offset)/band.length+.28+layer*.32;
   slot.jitter=layer?.065*Math.sin(2.4*i+layer):0;
   // Selección estable de hasta seis miniaturas por franja exterior.
   // No cambia durante el giro ni alcanza la estrella de cada canción.
   slot.soft=layer>=3&&i%Math.ceil(band.length/6)===0;
  }
 }
 return arms;
}

function orbitReveal(zoom,start,end){
 const t=Math.max(0,Math.min(1,(start-zoom)/(start-end)));
 return t*t*(3-2*t);
}

// Un ciclo lento sin música. Con audio, la apertura sigue a la canción.
// Acortar el recorrido en los fragmentos evita acelerar la cámara.
function personalOrbitZoom(lens,zoom,dt,amount,duration,mobile,minimum){
 const period=100,base=lens.base;
 if(amount==null){
  lens.elapsed=(lens.elapsed+dt)%period;
  amount=.5-.5*Math.cos(2*Math.PI*lens.elapsed/period);
 }else{
  lens.elapsed=0;
  amount*=Math.min(1,duration/period);
 }
 const far=Math.max(minimum,base*(mobile?.50:.65));
 const target=base+(far-base)*amount;
 // Entrar a media pista, adelantar o volver del fondo no debe dar un salto.
 const step=base*.018*dt;
 return zoom+Math.max(-step,Math.min(step,target-zoom));
}

// Una textura compartida en coordenadas normalizadas, sin bucles de
// animación propios ni escalado por la densidad de píxeles de la pantalla.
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
 const colors=['#b3d6ff','#d7c9ff','#ffe4b9'];
 for(let i=0;i<(compact?1050:2100);i++){
  const r=.06+.44*random();
  const a=i%5*2*Math.PI/5+4.8*r+.95*(random()+random()-1);
  const x=.5+r*Math.cos(a),y=.5+r*Math.sin(a);
  const size=.65+random()**3*1.15;
  ctx.globalAlpha=(.18+random()*.62)*Math.min(1,(.5-r)*10);
  ctx.fillStyle=colors[i%3];
  ctx.fillRect(x*side,y*side,size,size);
 }
 return sheet;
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
