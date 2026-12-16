// Una sola superficie para el cielo y las curvas de la órbita automática.
// Los controles, textos y portadas conservan la resolución nativa.
function orbitResolution(w,h,dpr,compact=false){
 // El modo ligero solo cambia la resolución del fondo y sus enlaces.
 const pixels=compact?820000:1650000;
 const scale=Math.min(dpr,compact?1.15:1.6,Math.sqrt(pixels/(w*h)),4096/Math.max(w,h));
 return [Math.max(1,Math.floor(w*scale)),Math.max(1,Math.floor(h*scale))];
}
function orbitSurface(stars,cloud,mist){
 let sheet,ctx,failed=false,fade=1;
 const styles=new WeakMap(),curves=new WeakMap();
 // Mientras el lienzo tapa el SVG, mantener solo la última geometría.
 // El bucle y los haces consultan esa misma curva sin pasar por el DOM.
 const pending=new Map();
 function defer(path,d){
  if(!sheet)return false;
  pending.set(path,d);
  return true;
 }
 function readPath(path){return pending.get(path)??path.getAttribute('d')}
 // Reservar curvas solo para los pocos haces que viajan por la órbita.
 // Al volver al SVG, entregar la posición final al navegador.
 const beams=new Map();
 function track(light,d){
  if(!sheet)return false;
  beams.set(light,d);
  return true;
 }
 function glint(light,d,color){
  const f=light.elapsed/Number(light.dataset.period);
  if(!Number.isFinite(f))return;
  const p=d.match(/-?[\d.]+(?:e[+-]?\d+)?/gi)?.map(Number);
  if(p?.length!==8)return;
  const at=(i,t)=>{
   const r=1-t;
   return r*r*r*p[i]+3*r*r*t*p[i+2]+3*r*t*t*p[i+4]+t*t*t*p[i+6];
  };
  const x=at(0,f),y=at(1,f),end=Math.min(1,f+.002);
  const intensity=fade*(.25+.73*Math.min(1,f*10,(1-f)*10));
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(Math.atan2(at(1,end)-y,at(0,end)-x));
  const size=graph.w<681?4:6;
  for(const radius of [8,4,2]){
   ctx.globalAlpha=intensity*(radius===8?.12:radius===4?.55:1);
   ctx.fillStyle=radius===2?'#fff':color;
   ctx.beginPath();
   ctx.ellipse(0,0,size+radius-2,radius,0,0,2*Math.PI);
   ctx.fill();
  }
  ctx.restore();
 }
 function clear(){
  if(!sheet)return;
  for(const [path,d] of pending)if(path.isConnected)path.setAttribute('d',d);
  pending.clear();
  for(const [light,d] of beams){
   light.style.offsetPath='path("'+d+'")';
   light.style.offsetDistance=(100*light.elapsed/Number(light.dataset.period)).toFixed(2)+'%';
  }
  beams.clear();
  app.classList.remove('orbitSurface');
  sheet.remove();
  sheet.width=sheet.height=0;
  sheet=ctx=null;
 }
 function style(wire){
  const parent=wire.path.parentNode;
  let cached=styles.get(parent);
  if(!cached){
   cached={width:+parent.style.getPropertyValue('--weight')||1.5,
    alpha:+parent.style.getPropertyValue('--alpha')||.6};
   styles.set(parent,cached);
  }
  return cached;
 }
 function stroke(path,color,width,alpha){
  const d=readPath(path);
  if(!d)return;
  ctx.strokeStyle=color;
  ctx.globalAlpha=alpha*fade;
  ctx.lineWidth=width;
  // Las guías y las curvas redondeadas pueden durar varios cuadros.
  // Guardar solo la última geometría de cada trazo, incluso al hacer zoom.
  let curve=curves.get(path);
  if(curve?.d!==d){
   curve={d,shape:new Path2D(d)};
   curves.set(path,curve);
  }
  ctx.stroke(curve.shape);
 }
 function draw(paths,yaw,pitch){
  if(failed||!stars.getContext||!graph.w||!graph.h||quickMap||zoom>1||
     graph.atlas||graph.disc||!app.classList.contains('orbitMoving'))return clear();
  const {w,h}=graph;
  // El zoom puede retirar anillos sin interrumpir la animación.
  for(const path of pending.keys())if(!path.isConnected)pending.delete(path);
  if(!sheet){
   sheet=document.createElement('canvas');
   sheet.className='orbitSurfaceLayer';
   sheet.setAttribute('aria-hidden','true');
   ctx=sheet.getContext('2d',{alpha:false});
   if(!ctx){failed=true;clear();return}
   sheet.addEventListener('contextlost',e=>{if(e.target===sheet){failed=true;clear()}},{once:true});
   stage.prepend(sheet);
  }
  // En el teléfono la barra y el reproductor quedan fuera del mapa.
  // Incluir sus márgenes para no cortar el cielo al desplazar el visor.
  const pad=Math.max(0,(window.innerHeight||h)-h);
  const total=h+2*pad;
  const [width,height]=orbitResolution(w,total,window.devicePixelRatio||1,app.classList.contains('orbitLite'));
  if(sheet.style.top!==-pad+'px'||sheet.style.height!==total+'px'){
   sheet.style.top=-pad+'px';
   sheet.style.height=total+'px';
  }
  if(sheet.width!==width||sheet.height!==height){
   sheet.width=width;sheet.height=height;
  }
  ctx.setTransform(width/w,0,0,height/total,0,0);
  const {theme,music}=document.documentElement.dataset;
  const neon=theme==='neon',spotify=music==='spotify';
  ctx.globalAlpha=1;
  ctx.fillStyle=neon?'#07081a':'#08090d';
  ctx.fillRect(0,0,w,total);
  const t=(graph.planetTime||0)/.36;
  const x=Math.sin(yaw),y=Math.sin(pitch);
  // Las nubes se dibujan en la misma capa que los puntos de luz.
  if(cloud.naturalWidth){
   ctx.globalAlpha=.4;
   ctx.drawImage(cloud,w*(-.09+.035*x+.012*Math.sin(t*.075)),total*(-.09+.03*y),w*1.18,total*1.18);
  }
  ctx.save();
  ctx.globalAlpha=.82+.1*Math.sin(t*.12);
  ctx.translate(w*(.5+.05*x),total*(.5+.04*y));
  ctx.rotate((10*x+3*y)*Math.PI/180);
  const span=Math.max(w,total/.6)*1.32;
  ctx.drawImage(stars,-span*.5,-span*.3,span,span*.6);
  ctx.restore();
  ctx.translate(0,pad);
  if(zoom<.966&&mist.naturalWidth){
   ctx.globalAlpha=zoom<.66?.55:.38;
   ctx.drawImage(mist,w*(-.075+.085*Math.sin(t*.13)),h*(.1+.14*Math.cos(t*.13)),w*1.15,h*.8);
  }
  // Leer únicamente atributos, nunca estilos calculados ni geometría DOM.
  const red=neon?'#44d9ff':spotify?'#1ed760':'#fa2848';
  const side=neon?'#b8a7ff':spotify?'#a8d4b8':'#cba7ae';
  const scale=.9+.1*zoom**.78,light=.79+.21*zoom**.82;
  const sceneFade=plane.classList.contains('loopFading')?Number(plane.style.getPropertyValue('--loop-out')):1;
  ctx.translate(tx,ty);
  ctx.lineCap='round';
  for(const [depth,band] of graph.mounted){
   fade=sceneFade*(band.alpha??1);
   if(!fade)continue;
   const {guide,items,batch}=paths(band.lines);
   const falloff=depth?(.74+.26*.5**depth)*(.93+.07*zoom):1.35-.35*light;
   const color=depth&&neon?'#a79aff':red;
   if(batch)stroke(guide,color,1.36*scale,.4*light);
   else stroke(guide,'#b9c7e4',1,level>.4?.125:.19);
   for(const wire of items){
    if(wire.side){
     const near=wire.path.classList.contains('near');
     ctx.setLineDash([3,6]);
     stroke(wire.path,near?red:side,1.1*scale,near?.84:wire.path.classList.contains('muted')?.13:.23*light);
     ctx.setLineDash([]);
    }else if(!batch){
     const best=wire.i===graph.leader;
     const {width,alpha}=style(wire);
     const lit=wire.path.classList.contains('lit');
     const muted=wire.path.parentNode.classList.contains('muted');
     const tint=neon?'#a4fff9':spotify?'#84ffb3':'#ff7284';
     const strength=muted?(best?.86:plane.classList.contains('far')?(depth?.67:.82):.14):1;
     const boost=lit?(best?1.5:.8):Number(best);
     stroke(wire.path,best?'#ffcc60':lit?tint:color,(width+boost)*scale,
      strength*(best||lit?1:alpha*light*falloff*(+wire.light||1)));
    }
   }
  }
  for(const [light,d] of beams){
   if(!light.isConnected){beams.delete(light);continue}
   const i=Number(light.dataset.routeIndex);
   fade=sceneFade*(graph.mounted.get(graph.records?.[i]?.depth)?.alpha??1);
   if(fade)glint(light,d,i===graph.leader?'#ffba40':red);
  }
  if(!app.classList.contains('orbitSurface'))app.classList.add('orbitSurface');
 }
 function paint(paths,yaw,pitch){
  // Si el navegador rechaza la superficie, dejar el SVG original visible.
  if(failed)return;
  try{draw(paths,yaw,pitch)}catch{failed=true;clear()}
 }
 return {clear,paint,track,defer,readPath,get active(){return !!sheet}};
}
