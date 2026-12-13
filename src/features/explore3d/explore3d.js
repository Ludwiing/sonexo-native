// Los radios de cada nivel crecen geométricamente con el zoom. Girar cada
// anillo un ángulo constante traza espirales logarítmicas. Al conservar el
// orden angular los enlaces vecinos forman brazos y cada pista del álbum
// comparte radio con su recomendación. La geometría se calcula una sola vez.
const orbitLayers=new WeakMap();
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
  const a=Math.atan2((p.y-(depth?h/2:center.y))/h,(p.x-w/2)/w);
  entries.push({i,a});
 }
 entries.sort((a,b)=>a.a-b.a);
 const count=entries.length,step=Math.PI*2/Math.max(1,count);
 const mobile=w<=680,short=h<460;
 // Conservar la franja de búsqueda y los controles del reproductor.
 const rx=Math.max(w*.28,w/2-Math.max(w*(depth?.052:.087),maxCover*.51+(mobile?8:30)));
 const padding=short?50:mobile?72:depth?74:94;
 const ry=Math.max(h*.22,h/2-padding-maxCover*.48);
 const shift=depth?0:h/2-center.y-(short?17:mobile?6:15);
 // Los extremos de un diámetro quedan libres para las etiquetas del centro.
 const phase=count===2?0:count%4===0?.5:count%2?-.25:0;
 // Desplazar el comienzo del anillo al sector más próximo a los vecinos 2D.
 const start=Math.round((entries[0]?.a||0)/step-phase)+phase;
 // Los puntos intermedios describen el mismo disco que las portadas.
 // Se muestrean una sola vez y no generan nodos del DOM ni líneas de afinidad.
 function sample(theta){
  const z=.12*Math.sin(2*theta+.52-depth*.61);
  const radial=Math.sqrt(1-z*z);
  return {x:Math.cos(theta)*radial,y:Math.sin(theta)*radial,z,
   lift:z*1.9+.11*Math.cos(theta*3-depth*.83)};
 }
 const knots=[],segments=Math.ceil(12/Math.max(count,1));
 for(let k=0;k<count;k++){
  const theta=(start+k)*step+depth*.52;
  const v=sample(theta);
  orbit.set(entries[k].i,v);
  if(count>24)continue;
  knots.push(v);
  for(let j=1;j<segments;j++)knots.push(sample(theta+step*j/segments));
 }
 if(count>24)for(let k=0;k<20;k++)knots.push(sample(k*Math.PI/10));
 const layer={orbit,rx,ry,shift,knots,outer:!album||ids.length>count};
 orbitLayers.set(ids,layer);
 return layer;
}

// La portada elegida permanece de frente. Solo giran las capas. Portadas,
// extremos de cada curva y destellos reciben la misma proyección.
function mapCamera(net,zoom,level,yaw,pitch){
 const w=net.w/2,h=net.h/2;
 const cy=h+(net.center.y-h)*Math.min(1,zoom);
 const sy=Math.sin(yaw),cyaw=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
 function project(x,y,z,rx=w,ry=h,offset=0){
  const side=x*cyaw+z*sy,depth=z*cyaw-x*sy;
  const up=y*cp-depth*sp,near=y*sp+depth*cp;
  const gain=1/(1-.16*near);
  return {x:w+rx*side*gain,y:cy+offset+ry*up*gain,z:near,gain};
 }
 // El giro vertical atraviesa ambos polos y deja ver el reverso del disco.
 // Cerca de la vista de canto acentuamos su relieve para que las portadas
 // se distribuyan en profundidad en lugar de alinearse en una recta.
 const inclination=(net.h<460?.16:.24)+pitch;
 const tiltY=Math.cos(inclination),tiltZ=Math.sin(inclination);
 const t=limit((Math.abs(tiltZ)-.48)/.52,0,1),edge=t*t*(3-2*t);
 const inner=net.slim?.68:.625;
 const center=project(0,0,0);
 // Alinear las órbitas exteriores con el área libre entre las barras.
 // La corrección se escala con el zoom para que los pellizcos rápidos y
 // la proyección completa produzcan exactamente las mismas coordenadas.
 const correction=(h-net.center.y)*layerScale(0,Math.max(0,level));
 let prev=-1,layer,s;
 function useLayer(depth){
  if(depth!==prev){
   prev=depth;
   s=layerScale(prev,Math.max(0,level));
   layer=net.bands?.[prev]&&orbitLayer(net,prev);
  }
 }
 function onOrbit(v,ring){
  const x=v.x*cyaw-v.y*sy,y=v.x*sy+v.y*cyaw;
  const height=v.z+edge*v.lift;
  const z=y*tiltZ+height*tiltY,up=y*tiltY-height*tiltZ;
  const gain=1/(1-.06*z),r=gain*s*ring;
  const spread=.12+limit(.5+2*up,0,1)*(net.w<=680?.70:.30);
  const dx=x*Math.sqrt(1+spread*y*y),dy=up*Math.sqrt(1+spread*x*x);
  return {x:w+layer.rx*dx*r,y:cy+(prev?correction:layer.shift*s)+layer.ry*dy*r,z,gain};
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
  const v=layer?.orbit.get(p.suggestion?p.parent:i);
  if(!v){
   // Coordenadas libres mientras se prepara una capa parcial.
   const q=project((p.x-w)/w,(p.y-h)/h,.43*Math.sin(i*2.39996+.4),w*s,h*s);
   q.size=s*q.gain;
   return q;
  }
  const q=onOrbit(v,net.disc&&!p.depth&&p.number?inner:1);
  q.size=Math.min(s,1.26)*(net.h<460?.69:net.w<=680&&!net.disc?.8:.9)*(1+q.z*.31)*(1-.28*edge);
  return q;
 }
 return {center,point,project,rings};
}

const explorer3d=(()=>{
 const toggle=$('explore3d');
 let enabled=false,yaw=0,pitch=0,frame=0,lastGraph,pose;
 const widths=new WeakMap();
 const groups=new WeakMap();
 const number=v=>Math.round(v*10)/10;
 const pair=q=>number(q.x)+' '+number(q.y);
 function reset(){
  yaw=pitch=0;pose=null;
 }
 function orbit(dx,dy){
  const factor=Math.PI/Math.max(300,Math.min(graph.w,graph.h));
  yaw=(yaw+dx*factor)%(2*Math.PI);
  pitch=(pitch-dy*factor)%(2*Math.PI);
  $('trace').hidden=true;
  if(typeof quickMap!=='undefined'&&quickMap&&typeof scheduleMapTransform==='function'){
   scheduleMapTransform();return;
  }
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;render()});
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
 function curve(a,b,turn){
  const cx=(a.x+b.x)/2+(a.y-b.y)*turn,cy=(a.y+b.y)/2+(b.x-a.x)*turn;
  return 'M'+pair(a)+'Q'+number(cx)+' '+number(cy)+' '+pair(b);
 }
 function render(){
  if(!enabled||!graph)return;
  loopMotion.release();
  if(lastGraph!==graph){
   if(lastGraph&&lastGraph.root===graph.root)pose=null;else reset();
   lastGraph=graph;
  }
  if(typeof motion!=='undefined')motion.orient?.(yaw,pitch,zoom);
  const camera=mapCamera(graph,zoom,level,yaw,pitch);
  const quick=typeof quickMap!=='undefined'&&quickMap;
  const levelNow=Math.max(0,level);
  const first=graph.mounted.values().next().value;
  const aligned=pose&&pose.first===first&&pose.depth===visibleDepth&&pose.yaw===yaw&&pose.pitch===pitch;
  // En un pellizco no cambian las órbitas. Aplicar una matriz por capa
  // desde el último fotograma completo y no volver a medir cada portada.
  if(quick&&aligned&&!(typeof loopOn!=='undefined'&&loopOn)){
   pose.rows=null;
   const scale=layerScale(pose.level,levelNow);
   const dx=graph.w*.5*(1-scale),dy=camera.center.y-pose.cy*scale;
   const offset=dy-graph.h*.5*(1-scale);
   const html='translateY('+(Math.abs(offset)<1e-7?0:offset)+'px) scale('+scale+')';
   const svg='translate('+dx+' '+dy+') scale('+scale+')';
   for(const {group,lines} of graph.mounted.values()){
    group.style.transform=html;
    lines.setAttribute('transform',svg);
   }
   return;
  }
  // Al desplazar la vista sin cambiar el ángulo basta mover el plano y
  // revisar los rótulos junto a las barras. Conservar los trazos proyectados.
  if(!quick&&aligned&&pose.level===levelNow&&pose.rows){
   placeLabels(pose.rows,camera);
   loopMotion.project();return;
  }
  pose={yaw,pitch,depth:visibleDepth,level:levelNow,cy:camera.center.y,first};
  const projected=new Map(),routes3d=new Map();
  const {records}=graph;
  const rows=[];
  // La cámara proyecta los puntos con el zoom incluido. Eliminar la escala
  // de ambas capas en el DOM evita que SVG vuelva a aplicar el zoom plano.
  for(const [depth,{group,lines}] of graph.mounted){
   group.style.removeProperty('transform');
   lines.removeAttribute('transform');
   for(const i of graph.bands[depth]){
    const p=records[i],el=p.el;
    if(!el)continue;
    const q=camera.point(p,i);
    projected.set(i,q);if(!quick)rows.push({p,q});
    el.style.transform='translate(-50%,-50%) translate('+number(q.x-p.x)+'px,'+number(q.y-p.y)+'px) scale('+q.size.toFixed(4)+')';
    el.style.zIndex=String(1420+Math.round(q.z*820));
    el.style.setProperty('--air',limit(.78+q.z*.84,.38,1).toFixed(2));
    if(quick&&!(typeof loopOn!=='undefined'&&loopOn))continue;
    el.style.setProperty('--bandInverse',1/q.size);
    el.style.setProperty('--tilt',limit((camera.center.x-q.x)*32/graph.w,-19,19).toFixed(1)+'deg');
   }
  }
  for(const [depth,{lines}] of graph.mounted){
   const {guide,items}=paths(lines);
   guide.setAttribute('d',camera.rings(depth).map(outline).join(''));
   for(const {path,i,j,side} of items){
    const a=projected.get(side?j:records[i].parent)||camera.center,b=projected.get(i);
    if(!b)continue;
    // Curvatura uniforme en sentido de giro. El extremo siempre coincide
    // con el centro proyectado y los destellos recorren esa misma curva.
    const d=curve(a,b,side?-.055:records[i].depth?-.14:-.21);
    path.setAttribute('d',d);
    if(!side){
     path.style.setProperty('--wireAir',limit(.83+.52*b.z,.56,1).toFixed(2));
     routes3d.set(i,d);
    }
   }
  }
  for(const light of nodes.querySelectorAll('.signalLight')){
   const d=routes3d.get(+light.dataset.routeIndex);
   if(d)light.style.offsetPath='path("'+d+'")';
  }
  if(quick){loopMotion.project();return}
  pose.rows=rows.sort((a,b)=>b.q.z-a.q.z);
  placeLabels(rows,camera);
  loopMotion.project();
 }
 function placeLabels(rows,camera){
  // Reservar espacio para las portadas y colocar primero los títulos cercanos.
  const far=plane.classList.contains('far'),z=Math.max(1,zoom);
  const rects=rows.map(({q,p})=>({x:q.x,y:q.y,a:p.s*q.size/2+2,b:p.s*q.size/2+2,z:q.z}));
  const r=graph.center.s*limit(zoom,.32,1)/2;
  rects.push({x:camera.center.x,y:camera.center.y+(far?8:48),a:far?r+18:Math.max(100,r),b:r+(far?12:49)});
  for(const c of graph.controls)rects.push({x:(c.x-tx-graph.w/2)/z+graph.w/2,y:(c.y-ty-graph.h/2)/z+graph.h/2,a:c.a/z,b:c.b/z});
  if(graph.measure)graph.measure.font='600 13px Arial';
  for(const {q,p} of rows){
   const el=p.el,s=q.size*p.s;
   // La cubierta en primer plano tiene prioridad. Al cruzarse las órbitas
   // se atenúa la de atrás y su rótulo vuelve al despejarse la vista.
   const behind=rects.some(b=>b.z>q.z&&Math.abs(b.x-q.x)<b.a-2&&Math.abs(b.y-q.y)<b.b-2)
    ||Math.abs(q.x-camera.center.x)<r&&Math.abs(q.y-camera.center.y)<r;
   el.classList.toggle('behind3d',behind);
   let width=0,above=false;
   if(!behind&&s>=(p.number?16:23)){
    const text=p.v.title;
    let measured=widths.get(p);
    if(measured===undefined){
     measured=graph.measure?.measureText(text).width||text.length*7;
     widths.set(p,measured);
    }
    const x=graph.w/2+(q.x-graph.w/2)*z+tx;
    const edge=Math.min(x,graph.w-x)/z;
    const max=Math.min(p.l*(far?1:q.size),measured+16,far?2*edge-6:Infinity);
    if(max<=0){el.classList.toggle('obscured3d',true);continue}
    const h=far?10:(graph.disc?14:22)*q.size;
    for(const dir of far?[1,-1]:[1]){
     const y=q.y+dir*(s*.5+(far?14:10*q.size+h));
     for(let a=max;a>=Math.min(max,58);a-=16){
      if(rects.some(b=>Math.abs(q.x-b.x)<a/2+b.a&&Math.abs(y-b.y)<h+b.b))continue;
      width=a;above=dir<0;rects.push({x:q.x,y,a:a/2+3,b:h});break;
     }
     if(width)break;
    }
   }
   el.classList.toggle('obscured3d',!width);
   if(far){
    el.classList.toggle('tagged',!!width);
    el.classList.toggle('labelAbove',above);
    if(width)el.style.setProperty('--tagW',Math.ceil(width)+'px');
   }
  }
 }
 function leave(){
  if(typeof motion!=='undefined')motion.orient?.(0,0,1);
  loopMotion.release();
  cancelAnimationFrame(frame);frame=0;lastGraph=null;pose=null;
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
    for(const name of ['transform','z-index','--air','--bandInverse','--tilt'])el.style.removeProperty(name);
    el.classList.remove('obscured3d');
    el.classList.remove('behind3d');
   }
  }
  graph.labelKey=null;
  setTransform();refreshMotion();
 }
 toggle.onclick=()=>{
  enabled=!enabled;
  cancelClick();$('trace').hidden=true;
  toggle.setAttribute('aria-pressed',String(enabled));
  toggle.title=enabled?'Volver al mapa 2D':'Explorar en 3D';
  toggle.setAttribute('aria-label',toggle.title);
  plane.classList.toggle('spaceView',enabled);
  if(!enabled){leave();return}
  setTransform();
  notify('Activa Girar para explorar la galaxia o arrastra para moverte.',3200);
 };
 return {get enabled(){return enabled},render,reset,orbit};
})();
