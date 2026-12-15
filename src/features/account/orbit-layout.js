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

// Dar más espacio a los sistemas interiores sin arrastrar los de los
// bordes fuera de la pantalla. Las guías y las portadas usan el mismo radio.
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
  }
 }
 return arms;
}

function orbitReveal(zoom,start,end){
 const t=Math.max(0,Math.min(1,(start-zoom)/(start-end)));
 return t*t*(3-2*t);
}
