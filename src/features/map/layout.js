function phoneMap(w,h){
 if(w<=680)return true;
 if(h>=720||w>1080)return false;
 // En una tableta también medimos solo el espacio libre del mapa.
 return globalThis.matchMedia?.('(pointer: coarse), (max-width: 1080px) and (orientation: portrait)').matches===true;
}
// En el teléfono, el lienzo ya excluye las barras y el reproductor. Las
// portadas comparten con la cámara frontal los límites de su primera órbita.
function phoneGeometry(w,h,n){
 const cx=w/2;
 const count=h<260||n<=2?2:h>=580&&w>=346&&n>4?6:4;
 let cy,size,s,high,low,x,side;
 if(count===2){
  // Con el video abierto en pantallas pequeñas queda una sola fila.
  const tail=h<128?48:h<172?73:h<260?78:98;
  const head=h<172?8:36;
  size=Math.max(24,Math.round(Math.min(w*.29,h*.43,h-tail-head,130)));
  cy=Math.round((h+head-tail)/2);
  s=Math.round(Math.min(w*.18,size*.7,84));
  x=Math.round(w*.154);
  high=low=cy;
 }else if(h<500){
  // Las cuatro portadas flanquean el título. Las dos inferiores terminan
  // antes de la fila de acciones incluso con el rótulo de la canción.
  size=Math.round(Math.min(w*.305,h*.30,138));
  s=Math.round(Math.min(w*.17,h*.178,74));
  cy=Math.round(h*.49);
  high=Math.round(h*.17);
  low=Math.round(cy+size/2-s/2+(h<320?-4:12));
  x=Math.round(w*.14);
 }else{
  // En vertical quedan dos filas completas, una a cada lado del bloque
  // central. Si hay altura, se añaden los dos extremos del diámetro.
  size=Math.round(Math.min(w*.305,h*.18,146));
  s=Math.round(Math.min(w*.19,h*.122,96));
  cy=Math.round(h*.45);
  high=Math.round(h*.123);
  low=Math.round(h*.862);
  x=Math.round(w*.26);
  side=Math.round(w*.145);
 }
 const wide=count===4&&h>=500;
 const label=Math.floor(Math.min(w*(wide?.66:.398),284));
 const width=Math.floor(Math.min(w*(wide?.36:.208),148));
 const spots=[];
 function pair(y,left,span){
  for(const x of [left,w-left])if(spots.length<n)spots.push({x,y,s,l:span});
 }
 pair(high,x,width);
 if(count>2)pair(low,x,width);
 if(count===6)pair(cy,side,width);
 return {cx,cy,size,label,spots,orbit:spots.length?{count,high,low}:null};
}
// En escritorio el alto ya descuenta el espacio ocupado por el reproductor.
function geometry(w,h,n){
 if(phoneMap(w,h))return phoneGeometry(w,h,n);
 const short=h<430,tablet=w<900;
 const spec={cx:w*.5,cy:h*.442,size:Math.round(Math.min(w*.168,h*.209,198)),label:Math.min(w*.273,334),spots:[]};
 let pts=[],s,width;
 if(short){
  s=Math.round(limit(h*.18,38,74));width=Math.min(w*.215,158);spec.size=Math.round(limit(h*.245,45,98));spec.cy=h*.385;spec.label=w*.315;
  const high=Math.max(53+s*.5,h*.29),low=h-(innerHeight<=500?77:106)-s*.48;
  pts=[[w*.24,high,1],[w*.76,high,1],[w*.155,low,.9],[w*.845,low,.92]];
  if(low-high<s+34)pts=[[w*.197,h*.464,1],[w*.803,h*.464,1]];
 }else if(h<580||w<790){
  s=Math.round(Math.min(h*.151,w*.102,98));width=Math.min(w*.164,155);
  spec.size=Math.round(Math.min(w*.172,h*.218,151));spec.cy=h*.421;spec.label=w*.29;
  const high=Math.max(79+s*.55,h*.214),low=h-(innerHeight<=620?108:126)-s*.52;
  pts=[[w*.275,high,1],[w*.725,high-3,1.04],[w*.112,h*.466,.93],[w*.888,h*.473,.97],[w*.262,low,1.01],[w*.738,low-3,1.02]];
  // En un portátil aún caben las dos portadas laterales al acoplar el video.
  if(h<553&&w<1100)pts.splice(2,2);
 }else{
  s=Math.floor(Math.min(h*.126,w*.091,128));width=Math.min(w*.175,228);
  const upper=Math.max(h*.182,(tablet?65:77)+s*.56),lower=Math.min(.761*h,h-121-s*.52);
  const wide=Math.min(w,1810),X=t=>w/2+(t-.5)*wide;
  pts=[[X(.301),upper+12,1.035],[X(.687),upper-1,.97],[X(.128),h*.389,1],[X(.879),h*.392,1.05],[X(.319),lower,.97],[X(.689),lower-12,1.02],[X(.145),h*.655,.904],[X(.86),h*.684,.925]];
  if(h<650){pts[2][1]+=9;pts[3][1]+=18;pts[6][1]-=7;pts[7][1]+=2}
 }
 if(n<pts.length&&n===2){pts[0][1]=spec.cy;pts[1][1]=spec.cy;pts[0][0]=w*.21;pts[1][0]=w*.79}
 if(n===4&&pts.length===8)pts=[pts[0],pts[1],pts[4],pts[5]];
 spec.spots=pts.slice(0,n).map(([x,y,k])=>({x:Math.round(x),y:Math.round(y),s:Math.round(s*k),l:Math.floor(width)}));
 return spec;
}
// Solo unimos vecinos si comparten afinidad musical. Se descartan enlaces
// que atraviesen la portada central u otra portada del grupo.
function crossLinks(graph,indices){
 const {center,records}=graph,candidates=[],degree=new Map(),out=[];
 const start=indices[0],local=indices.map(i=>records[i]);
 for(const i of indices){
  const a=records[i];
  for(let j=start;j<i;j++){
   const other=records[j];
   if(a.parent===j||a.depth-other.depth>1)continue;
   const b=a.depth===other.depth?other:projectPoint(graph,other,a.depth);
   const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
   if(d>Math.max(2.1*(a.s+b.s),graph.w*.18))continue;
   const rel=match(a.v,other.v);
   if(!rel.linked||rel.score<3.2)continue;
   const crosses=c=>{
    if(c===a||c===b)return false;
    const t=limit(((c.x-a.x)*dx+(c.y-a.y)*dy)/(d*d),0,1);
    return Math.hypot(a.x+dx*t-c.x,a.y+dy*t-c.y)<c.s*.73;
   };
   if(crosses(projectPoint(graph,center,a.depth))||local.some(crosses))continue;
   candidates.push({i,j,b,priority:rel.score/d});
  }
 }
 for(const {i,j,b} of candidates.sort((a,b)=>b.priority-a.priority)){
  if((degree.get(i)||0)>=2||(degree.get(j)||0)>=2)continue;
  const a=records[i];
  const x=(a.x+b.x)*.5+(a.y-b.y)*.076,y=(a.y+b.y)*.5+(b.x-a.x)*.076;
  out.push('<path class="branch" data-between="'+i+' '+j+'" d="M'+a.x+' '+a.y+' Q'+x+' '+y+' '+b.x+' '+b.y+'"/>');
  for(const n of [i,j])degree.set(n,(degree.get(n)||0)+1);
 }
 return out.join('');
}
// Interpolar ángulo y radio en el plano de la elipse. Tomar el giro corto
// evita que un enlace entre anillos atraviese la portada central.
function flatArc(graph,a,p,deep){
 const {w,h}=graph,dx=p.x-a.x,dy=p.y-a.y;
 if(!deep){
  // En móvil las dos conexiones inferiores rodean los controles centrales.
  const lower=w<681&&dy>h*.21;
  const bend=lower?Math.sign(dx)*Math.min(w*.29,dy*.48):dy*w/h*.15;
  return [a.x+dx*.34+bend,a.y+dy*.29-dx*h/w*.12,
   a.x+dx*.7+bend*.68,a.y+dy*.68-dx*h/w*.08];
 }
 const ax=(a.x-w/2)/w,ay=(a.y-h/2)/h,bx=(p.x-w/2)/w,by=(p.y-h/2)/h;
 const r0=Math.hypot(ax,ay),r1=Math.hypot(bx,by);
 if(r0<.025||r1<.025)return flatArc(graph,a,p,false);
 const sweep=Math.atan2(ax*by-ay*bx,ax*bx+ay*by);
 const tangent=4/3*Math.tan(sweep/4);
 const dr=(r1-r0)/3;
 return [a.x+w*(dr*ax/r0-tangent*ay),a.y+h*(dr*ay/r0+tangent*ax),
  p.x-w*(dr*bx/r1-tangent*by),p.y-h*(dr*by/r1+tangent*bx)];
}
// La escala absoluta evita que una coincidencia débil parezca intensa
// solo porque los demás vecinos del nivel tienen la misma puntuación.
function wireAppearance(p,indirect,genres){
 if(p.rank)return indirect?{width:1.3,opacity:.38}:{width:1.9,opacity:.65};
 if(p.number)return {width:1.8,opacity:.60};
 const value=genres?p.strength:p.score/(Number.isFinite(p.seedBpm)?1:24);
 const affinity=Number.isFinite(value)?limit(value,0,1):0;
 const pressure=affinity*affinity;
 // La relación con el centro manda, incluso cuando otra rama tiene
 // una coincidencia local más alta o pertenece al mismo nivel visual.
 const width=indirect?1.12+.40*pressure:1.8+2.1*pressure;
 const opacity=indirect?.31+.12*affinity**1.5:.60+.30*affinity**1.5;
 return {width,opacity};
}
function routes(graph,indices,collapsed=false){
 const lines=[graph.atlas||graph.disc&&indices[0]===0?'':crossLinks(graph,indices)];
 for(const i of indices){
  const p=graph.records[i],parent=p.parent<0?graph.center:graph.records[p.parent];
  const a=collapsed?{x:graph.w/2,y:graph.h/2}:p.depth?projectPoint(graph,parent,p.depth):parent;
  const dx=p.x-a.x,dy=p.y-a.y,deep=p.parent>=0;
  const [x1,y1,x2,y2]=p.rank?[a.x+dx*.08,a.y+dy*.45,p.x-dx*.08,p.y-dy*.45]:flatArc(graph,a,p,deep);
  const fan=graph.disc&&!p.depth;
  const d=fan?'M'+a.x+' '+a.y+' Q'+(a.x+dx*.52-dy*.064)+' '+(a.y+dy*.52+dx*.064)+' '+p.x+' '+p.y:'M'+a.x+' '+a.y+' C'+x1+' '+y1+' '+x2+' '+y2+' '+p.x+' '+p.y;
  const {width,opacity}=wireAppearance(p,deep,graph.atlas?.kind==='genres');
  const t=[.59,.64,.46,.63,.63,.62,.56,.39][i%8],u=1-t;
  const at=(v,c1,c2,z)=>u*u*u*v+3*u*u*t*c1+3*u*t*t*c2+t*t*t*z;
  const x=at(a.x,x1,x2,p.x),y=at(a.y,y1,y2,p.y);
  const dot=deep||fan||p.rank?'':'<circle cx="'+x+'" cy="'+y+'" r="'+(1.75+width*.55).toFixed(1)+'" class="joint"/>';
  lines.push('<g class="wire'+(deep?' indirect':'')+'" data-line="'+i+'" style="--weight:'+width.toFixed(3)+';--alpha:'+opacity.toFixed(3)+'"><path d="'+d+'" class="route" pathLength="1"/>'+dot+'</g>');
 }
 return lines.join('');
}
