// La cámara gira en torno a la selección. Cada portada mira al observador.
// Las capas conservan su topología y la profundidad se mantiene al volver atrás.
function mapCamera(net,zoom,level,yaw,pitch){
 const w=net.w/2,h=net.h/2;
 const cy=h+(net.center.y-h)*Math.min(1,zoom);
 const sy=Math.sin(yaw),cyaw=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
 const lens=3.1/Math.sqrt(Math.max(1,zoom));
 // Coordenadas normalizadas por eje para aprovechar pantallas verticales.
 function project(x,y,z){
  const side=x*cyaw+z*sy,depth=z*cyaw-x*sy;
  const up=y*cp-depth*sp,near=y*sp+depth*cp;
  const gain=lens/Math.max(.52,lens-near);
  return {x:w+w*side*gain,y:cy+h*up*gain,z:near,gain};
 }
 const center=project(0,0,0);
 function point(p,i){
  const s=layerScale(p.depth,Math.max(0,level));
  const x=(p.x-w)*s/w,y=((p.y-h)*s+h-cy)/h;
  // Una pista y su recomendación quedan en el mismo sector del volumen.
  const seed=p.suggestion?p.parent:i;
  const spread=net.disc&&!p.depth?.28:.55;
  const z=s*spread*Math.sin(seed*2.39996+.4);
  // Ajuste del encuadre inicial para que los nodos lejanos no se oculten
  // detrás del centro y los cercanos dejen espacio a los controles táctiles.
  const framing=1-z/3.1*(net.w<=680||net.disc?1:.65);
  const q=project(x*framing,y*framing,z);
  q.size=s*limit(q.gain,.54,1.47);
  return q;
 }
 return {center,point,project};
}

const explorer3d=(()=>{
 const toggle=$('explore3d');
 let enabled=false,yaw=0,pitch=0,frame=0,lastGraph;
 const groups=new WeakMap();
 const number=v=>Math.round(v*10)/10;
 const pair=q=>number(q.x)+' '+number(q.y);
 function reset(){
  yaw=graph?.disc?-.04:graph?.w<=680?-.056:-.16;
  pitch=graph?.w<=680?.01:graph?.disc?.03:.085;
 }
 function orbit(dx,dy){
  const factor=Math.PI/Math.max(300,Math.min(graph.w,graph.h));
  yaw=(yaw+dx*factor)%(2*Math.PI);
  pitch=limit(pitch-dy*factor,-1.48,1.48);
  $('trace').hidden=true;
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;render()});
 }
 // Aislar la geometría proyectada de la del mapa plano, también cuando el
 // zoom sustituye un grupo o lo colapsa en la portada central.
 function paths(lines){
  const known=groups.get(lines);
  if(known&&known.first===lines.firstChild)return known.items;
  const items=Array.from(lines.querySelectorAll('.route,.branch'),path=>{
   const side=path.hasAttribute('data-between');
   const [i,j]=side?path.dataset.between.split(' ').map(Number):[+path.parentNode.dataset.line];
   return {path,i,j,side,d:path.getAttribute('d')};
  });
  groups.set(lines,{first:lines.firstChild,items});
  return items;
 }
 function curve(a,b,turn){
  const cx=(a.x+b.x)/2+(a.y-b.y)*turn,cy=(a.y+b.y)/2+(b.x-a.x)*turn;
  return 'M'+pair(a)+'Q'+number(cx)+' '+number(cy)+' '+pair(b);
 }
 function render(){
  if(!enabled||!graph)return;
  loopMotion.release();
  if(lastGraph!==graph){lastGraph=graph;reset()}
  const camera=mapCamera(graph,zoom,level,yaw,pitch);
  const projected=new Map(),routes3d=new Map();
  const {records,center}=graph;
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
    projected.set(i,q);rows.push({p,q});
    el.style.transform='translate(-50%,-50%) translate('+number(q.x-p.x)+'px,'+number(q.y-p.y)+'px) scale('+q.size.toFixed(4)+')';
    el.style.zIndex=String(2000+Math.round(q.z*900));
    el.style.setProperty('--air',limit(.93+q.z*.42,.5,1).toFixed(2));
    el.style.setProperty('--bandInverse',1/q.size);
    el.style.setProperty('--tilt',limit((camera.center.x-q.x)*32/graph.w,-19,19).toFixed(1)+'deg');
   }
  }
  for(const {lines} of graph.mounted.values()){
   for(const {path,i,j,side} of paths(lines)){
    const a=projected.get(side?j:records[i].parent)||camera.center,b=projected.get(i);
    if(!b)continue;
    const d=curve(a,b,side?-.055:(i%2?.07:-.07));
    path.setAttribute('d',d);
    if(!side)routes3d.set(i,d);
   }
  }
  for(const light of nodes.querySelectorAll('.signalLight')){
   const d=routes3d.get(+light.dataset.routeIndex);
   if(d)light.style.offsetPath='path("'+d+'")';
  }
  // Reservar espacio para las portadas y colocar primero los títulos cercanos.
  const far=plane.classList.contains('far'),z=Math.max(1,zoom);
  const rects=rows.map(({q,p})=>({x:q.x,y:q.y,a:p.s*q.size/2+2,b:p.s*q.size/2+2}));
  const r=center.s*limit(zoom,.32,1)/2;
  rects.push({x:camera.center.x,y:camera.center.y+(far?8:48),a:far?r+18:Math.max(100,r),b:r+(far?12:49)});
  for(const c of graph.controls)rects.push({x:(c.x-tx-graph.w/2)/z+graph.w/2,y:(c.y-ty-graph.h/2)/z+graph.h/2,a:c.a/z,b:c.b/z});
  if(graph.measure)graph.measure.font='600 13px Arial';
  rows.sort((a,b)=>b.q.z-a.q.z);
  for(const {q,p} of rows){
   const el=p.el,s=q.size*p.s;
   let width=0,above=false;
   if(s>=(p.number?16:23)){
    const text=p.v.title;
    const measured=graph.measure?.measureText(text).width||text.length*7;
    const max=Math.min(p.l*(far?1:q.size),measured+16);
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
  loopMotion.project();
 }
 function leave(){
  loopMotion.release();
  cancelAnimationFrame(frame);frame=0;lastGraph=null;
  for(const [depth,{lines}] of graph.mounted){
   for(const {path,d} of paths(lines))path.setAttribute('d',d);
   for(const i of graph.bands[depth]){
    const el=graph.records[i].el;
    if(!el)continue;
    for(const name of ['transform','z-index','--air','--bandInverse','--tilt'])el.style.removeProperty(name);
    el.classList.remove('obscured3d');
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
  render();
  notify('Arrastra para moverte. Activa Girar para cambiar la perspectiva.',3800);
 };
 return {get enabled(){return enabled},render,reset,orbit};
})();
