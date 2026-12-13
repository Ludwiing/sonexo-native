const reduced=matchMedia('(prefers-reduced-motion: reduce)');
// Las posiciones están en coordenadas del mapa, independientes del desplazamiento.
// Cada zona exterior conserva los resultados y su enlace de origen durante el zoom.
// La identidad musical gobierna las recomendaciones. El reproductor y el
// buscador mantienen el identificador exacto de cada edición.
const keyOf=v=>v.key??=(v.t?(recordingKey(v)||v.id):'album|'+clean(v.artist)+'|'+clean(v.title));
function chartRoot(g,root,direct,w,h){
 // Acerca entre sí los vecinos con mayor afinidad sin cambiar el conjunto elegido.
 const slots=g.spots.slice(),base=direct.slice(0,slots.length);
 const affinity=base.map(a=>base.map(b=>{const m=match(a.v,b.v);return m.linked?m.score:0}));
 const cost=()=>slots.reduce((value,a,i)=>{
  for(let j=0;j<i;j++)value+=affinity[i][j]*Math.hypot((a.x-slots[j].x)/w,(a.y-slots[j].y)/h);
  return value;
 },0);
 const swap=(i,j)=>{[slots[i],slots[j]]=[slots[j],slots[i]]};
 let best=cost();
 for(let pass=0;pass<3;pass++)for(let i=1;i<slots.length;i++)for(let j=i+1;j<slots.length;j++){
  swap(i,j);const total=cost();
  if(total<best-.01)best=total;else swap(i,j);
 }
 const records=slots.map((p,i)=>({...direct[i],...p,parent:-1,depth:0}));
 const center={x:g.cx,y:g.cy,s:g.size,l:g.label,depth:0};
 return {root,records,center,w,h,depth:0,frontier:records.map((_,i)=>i)};
}
// Cada capa guarda sus posiciones en el marco en el que apareció. Así solo se
// proyectan distancias cortas y nunca se multiplican coordenadas gigantes.
const stepRatio=.73, retained=6;
const layerScale=(layer,level)=>Math.pow(stepRatio,level-layer);
const levelFor=scale=>Math.log(scale)/Math.log(stepRatio);
// Comparar dentro de cada nivel evita mezclar escalas de proveedores distintos.
// Los registros pertenecen al mapa. Nunca se modifican los resultados en caché.
function weightBand(net,ids){
 const rows=ids.map(i=>net.records[i]);
 const scores=rows.filter(p=>!p.number&&p.linked!==false&&Number.isFinite(p.score)&&p.score>0);
 if(!scores.length)return -1;
 const min=Math.min(...scores.map(p=>p.score)),max=Math.max(...scores.map(p=>p.score));
 let leader;
 const base=Math.max(...scores.map(p=>p.s));
 for(const p of scores){
  // ListenBrainz y AcousticBrainz aportan una puntuación propia. Comprobar
  // los criterios locales frente al origen real de esta rama antes de premiarla.
  if(typeof p.starEligible!=='boolean'){
   const local=match(net.records[p.parent]?.v||net.root,p.v);
   p.criteria=local.criteria;
   p.starEligible=local.starEligible;
  }
  if(qualifies(p)&&(!leader||p.score>leader.score))leader=p;
  const strength=max===min?1:(p.score-min)/(max-min);
  p.strength=strength;
  // Solo reducimos el espacio reservado. Los círculos numerados conservan su tamaño.
  const size=p.depth||net.disc?p.s:base;
  p.s=Math.round(size*(1-(1-strength)*(p.depth?.15:net.disc?.24:.32)));
 }
 return leader?ids[rows.indexOf(leader)]:-1;
}
function initLayers(net){
 if(net.bands)return;
 net.bands=[net.records.map((_,i)=>i)];
 net.leaders=[weightBand(net,net.bands[0])];
 net.first=net.frontier.slice();
 net.shown=new Map(net.records.map(p=>[keyOf(p.v),0]));
 net.shown.set(keyOf(net.root),Infinity);
 net.links=new Map();
 net.mounted=new Map();
}
function branchSlots(w,h,depth){
 const mobile=w<681,short=h<530;
 const count=limit(Math.round((w+h)/132)+(depth===1?-3:0),mobile?5:7,mobile?11:19);
 const size=limit(Math.round(Math.min(w*(mobile?.115:.055),h*.078)),mobile?31:34,70);
 const rx=w/2-size*.68-(mobile?6:24),ry=h/2-size*.61-(short?30:mobile?46:45);
 const phase=depth*2.39996;
 const curve=v=>Math.sign(v)*Math.pow(Math.abs(v),.83);
 const spots=[];
 for(let j=0;j<count;j++){
  const t=(j+(.47*Math.sin(phase))+.096*Math.cos(j*3.1+phase))*Math.PI*2/count;
  const d=.98+.041*Math.cos(phase+j*7.4);
  const s=Math.round(size*(.95+.08*Math.sin(phase+j*8.13)));
  const x=limit(Math.round(w/2+rx*curve(Math.cos(t))*d),s/2+7,w-s/2-7);
  let y=Math.round(h/2+ry*curve(Math.sin(t))*d);
  // El espacio de los controles se descuenta en pantalla, incluso en un iPad.
  const toolbar=mobile||x<411+s/2||x>w-242-s/2;
  const footer=mobile?Math.abs(x-w/2)<94+s/2:x<228+s/2||x>w-92-s/2||Math.abs(x-w/2)<148+s/2;
  const top=toolbar?(short?46:mobile?58:w<=1000?63:78):9;
  const bottom=footer?(short?45:mobile?53:70):12;
  y=limit(y,top+s/2,h-bottom-s/2);
  spots.push({x,y,s,l:Math.round(Math.min(163,w*.26)),depth});
 }
 return spots;
}
function projectPoint(net,p,level){
 const z=layerScale(p.depth||0,level);
 return {x:net.w/2+(p.x-net.w/2)*z,y:net.h/2+(p.y-net.h/2)*z,s:p.s*z};
}
function relationId(from,to){
 const a=keyOf(from),b=keyOf(to);
 return a<b?a+'\n'+b:b+'\n'+a;
}
// Las pistas externas se enriquecen al abrir un álbum o buscar más música.
// Mantener sus perfiles entre niveles mientras no cambien los metadatos.
const discoveredItems=new WeakMap();
function branchItem(a,t){
 if(a.i!=null)return item(a,t);
 let entry=discoveredItems.get(a);
 if(!entry||entry.tracks!==a.tracks||entry.length!==a.tracks.length||entry.tags!==a.tags||
    entry.topics!==a.topics||entry.genres!==a.profileGenres){
  entry={tracks:a.tracks,length:a.tracks.length,tags:a.tags,topics:a.topics,genres:a.profileGenres,items:new Map()};
  discoveredItems.set(a,entry);
 }
 let v=entry.items.get(t);
 if(!v||v.artist!==(a.artists?.[clean(t)]||a.artist)){
  v=item(a,t);entry.items.set(t,v);
 }
 return v;
}
// Solo se reutilizan títulos que ya salieron del área visible. Se anteponen
// títulos inéditos y enlaces distintos a los recorridos, incluso sin red.
function expandPool(net,depth){
 const pool={songs:[],discs:[]},seen=new Set(),songsOnly=net.root.t||net.disc;
 const add=(a,t='')=>{
  const v=branchItem(a,t),key=keyOf(v),last=net.shown.get(key);
  if(last>=depth-retained-2||seen.has(key))return;
  seen.add(key);
  (t?pool.songs:pool.discs).push({v,key,last});
 };
 for(const a of albums){
  if(net.disc&&a.id===net.root.a.id)continue;
  if(!songsOnly)add(a);
  for(const t of a.tracks)if(!/^(intro|skit|outro)\b/i.test(t))add(a,t);
 }
 return pool;
}
const branchChoices=7;
function branchOptions(net,origin,pool,depth,capacity){
 const parent=origin.v,options=[];
 function score(candidate){
  const {v,key,last}=candidate;
  if((parent.a.id===v.a.id&&parent.t)||keyOf(parent)===key)return;
  const affinity=linkedScore(parent,v);
  if(!affinity)return;
  const link=last==null?null:relationId(parent,v),prev=link&&net.links.get(link);
  const freshness=last==null?100:Math.min(12,(depth-last)*.18);
  const novelty=prev==null?20:0;
  const single=!v.t&&/ - (single|ep)$/i.test(v.title);
  const rank=freshness+novelty+Math.min(18,affinity)+(v.t?0:(!parent.t?19:2))-(single?13:0);
  // Insertar después de los empates conserva el orden del catálogo.
  if(options.length===capacity&&rank<=options[capacity-1].rank)return;
  let pos=options.length;
  while(pos>0&&options[pos-1].rank<rank)pos--;
  options.splice(pos,0,{key,v,rank});
  if(options.length>capacity)options.pop();
 }
 if(!parent.t)for(const a of pool.discs)score(a);
 // Si se agotan los discos afines, la rama continúa con pistas reales.
 if(parent.t||options.length<4||options[3].rank<=100)for(const s of pool.songs)score(s);
 if(parent.t&&!net.root.t&&!net.disc)for(const a of pool.discs)score(a);
 return options;
}
function extendChart(net){
 initLayers(net);
 const {w,h,records}=net,depth=net.depth+1,pool=expandPool(net,depth);
 const parentIds=depth===1?net.first:net.bands[depth-1];
 const makeOrigin=i=>({i,...projectPoint(net,records[i],depth),uses:0});
 const origins=parentIds.map(makeOrigin);
 if(net.disc&&depth===1){
  for(let i=0;i<net.trackCount;i++)if(!parentIds.includes(i))origins.push(makeOrigin(i));
 }
 const added=[],artists=new Map(),taken=new Set();
 const previous=net.bands.slice(-2).flat().map(i=>projectPoint(net,records[i],depth));
 const spots=branchSlots(w,h,depth);
 // En la última posición ya se tomaron, a lo sumo, spots.length−1
 // títulos. Conservar siete alternativas más alcanza para cualquier origen.
 const capacity=spots.length-1+branchChoices;
 for(const spot of spots){
  const dist=p=>Math.hypot((spot.x-p.x)/w,(spot.y-p.y)/h);
  // Las posiciones vecinas toman distintas bifurcaciones si hay espacio.
  const candidates=origins.map(o=>({o,d:dist(o)+o.uses*.125})).sort((a,b)=>a.d-b.d);
  let best=null,high=-Infinity;
  for(const {o,d} of candidates){
   if(best&&d>best.d+.16)break;
   o.options??=branchOptions(net,records[o.i],pool,depth,capacity);
   let checked=0;
   for(const opt of o.options){
    if(taken.has(opt.key))continue;
    const artist=opt.v.a.artist;
    const rank=opt.rank-d*38-(artists.get(artist)||0)*4;
    if(rank>high){best={o,d,opt,artist};high=rank}
    if(++checked===branchChoices)break;
   }
  }
  if(!best)continue;
  const {o,opt,artist}=best;
  // Deja un pequeño margen frente a la capa anterior en pantallas estrechas.
  const space=Math.min(...previous.map(p=>2*Math.hypot(p.x-spot.x,p.y-spot.y)-p.s-9));
  if(space<Math.min(21,spot.s*.53)&&added.length)continue;
  spot.s=limit(Math.floor(space),Math.min(23,spot.s),spot.s);
  artists.set(artist,(artists.get(artist)||0)+1);
  taken.add(opt.key);net.shown.set(opt.key,depth);net.links.set(relationId(records[o.i].v,opt.v),depth);
  o.uses++;
  added.push(records.length);
  records.push({...spot,...match(records[o.i].v,opt.v),parent:o.i});
  previous.push(spot);
 }
 if(!added.length)return added;
 net.leaders.push(weightBand(net,added));
 net.bands.push(added);net.frontier=added;net.depth=depth;
 return added;
}
