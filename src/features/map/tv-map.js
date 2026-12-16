// El receptor dibuja con su geometría de escritorio. Solo se comparte el
// mapa público que está en pantalla, nunca el perfil, el historial o Mi Órbita.
const tvMap=(()=>{
 const round=n=>Math.round(n*10000)/10000;
 const text=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\x00-\x1f]/.test(s);
 let source,scene,lastScene,lastCamera,displayed,serial=0,frame=0,pose;
 const covers=new Set();
 function encode(v){
  if(v.a.i!=null)return [v.a.id,v.t];
  // Los identificadores y URL de servicios externos pueden ser privados.
  // El formato de galaxias ya filtra el dominio y el formato de las portadas.
  const entry=galaxies.encodeTrack(v);
  entry[0]='tv';
  entry[6]=0;
  return entry;
 }
 function validEntry(v){
  if(!Array.isArray(v))return false;
  if(v.length===2)return v[1]===''?byId.get(v[0])?.i!=null:galaxies.validTrack(v);
  if(v.length!==8||v[0]!=='tv'||v[6]!==0)return false;
  return galaxies.validTrack(v[1]===''?[v[0],v[3],...v.slice(2)]:v);
 }
 function entry(v){
  if(v.length===2)return item(byId.get(v[0]),v[1]);
  const [,t,artist,title,year,art,,tags]=v;
  const a={id:'tv:'+ ++serial,title:title||t,artist,year,tags,tracks:t?[t]:[],origin:'shared',
   cover:art?'https://'+art:''};
  // loadArt consulta por ID. No añadir estos discos al catálogo ni a guardados.
  byId.set(a.id,a);
  covers.add(a.id);
  return item(a,t);
 }
 function releaseCovers(){
  for(const id of covers)byId.delete(id);
  covers.clear();
 }
 function capture(){
  const atlas=graph.atlas;
  if(atlas){
   const ref=atlas.node.tracks.find(v=>v.t);
   return {kind:atlas.kind,key:atlas.node.key,count:atlas.node.tracks.length,ref:ref?encode(ref):null,
    hits:graph.artistTree?atlas.step.hits.slice(0,10).map(hit=>encode(hit.v)):[]};
  }
  const root=encode(cur);
  if(graph.disc)return {kind:'tracks',root,titles:cur.a.tracks.slice(0,80).map(t=>t.slice(0,200))};
  const rows=graph.records.filter(p=>p.depth===0).slice(0,8).map(p=>
   [encode(p.v),round(limit(p.score||0,0,24)),!!p.origin,!!p.starEligible,p.linked!==false]);
  return {kind:'map',root,rows};
 }
 function validMap(m){
  if(!m||typeof m!=='object')return false;
  if(m.kind==='artists'||m.kind==='genres'){
   return text(m.key,200)&&Number.isInteger(m.count)&&m.count>=0&&m.count<=100000&&(m.ref===null||validEntry(m.ref))&&Array.isArray(m.hits)&&
    m.hits.length<=(m.kind==='artists'?10:0)&&m.hits.every(v=>validEntry(v)&&!!v[1]);
  }
  if(!validEntry(m.root))return false;
  if(m.kind==='tracks')return Array.isArray(m.titles)&&m.titles.length>0&&m.titles.length<=80&&
   m.titles.every(t=>text(t,200)&&!!t.trim());
  return m.kind==='map'&&Array.isArray(m.rows)&&m.rows.length<=8&&
   m.rows.every(r=>Array.isArray(r)&&r.length===5&&validEntry(r[0])&&Number.isFinite(r[1])&&
    r[1]>=0&&r[1]<=24&&r.slice(2).every(b=>typeof b==='boolean'));
 }
 function snapshot(){
  if(!graph?.root||!cur||myOrbit.active)return null;
  if(source!==graph||graph.atlas&&scene?.count!==graph.atlas.node.tracks.length){
   const next=capture();
   scene=validMap(next)?next:null;
   source=graph;
  }
  if(!scene)return null;
  const {theme,covers}=document.documentElement.dataset;
  const angles=explorer3d.angles;
  return {map:scene,theme,covers,camera:[level,tx/(graph.w||1),ty/(graph.h||1),graph.planetTime||0,
   ...(angles||[])].map(round)};
 }
 function show(m){
  releaseCovers();
  let atlas;
  suggestionCache=null;
  active=[];
  if(m.kind==='artists'||m.kind==='genres'){
   const reference=m.ref?entry(m.ref):null;
   cur=reference||item(SEED[0]);
   atlas={kind:m.kind,key:m.key,reference,expand:!!m.hits.length,checked:true,
    hits:m.hits.map(v=>({v:entry(v)}))};
   if(m.kind==='genres')atlas.genre={tracks:new Map(reference?[[reference.id,reference]]:[])};
   mode=m.kind;
  }else{
   cur=entry(m.root);
   if(m.kind==='tracks'){
    // Nunca sustituir la lista de un álbum del catálogo del receptor.
    if(cur.a.i==null)cur=item({...cur.a,tracks:m.titles.slice()});
    active=albumTracks(cur.a);
    suggestionCache=new Map();
    mode='tracks';
   }else{
    active=m.rows.map(([v,score,origin,starEligible,linked])=>({
     ...match(cur,entry(v)),score,origin,starEligible,linked
    }));
    mode='galaxy';
   }
  }
  // go() añade la canción al historial y puede lanzar un proveedor.
  // Una única vista efímera basta para dibujar y redimensionar el receptor.
  ++renderId;
  trail=[{v:cur,disc:mode==='tracks',atlas}];
  at=0;
  level=tx=ty=0;
  draw();
  if(m.kind==='genres'&&m.key)genreLabel(networkTrackCount(m.count));
 }
 function validCamera(c){
  const bounds=[8,12,12,86400,7,7,.23];
  return Array.isArray(c)&&(c.length===4||c.length===7)&&
   c.every((n,i)=>Number.isFinite(n)&&Math.abs(n)<=bounds[i]);
 }
 function apply(data){
  if(!data||!validCamera(data.camera)||!validMap(data.map))return false;
  const {theme,covers,camera}=data;
  if(!['neon','classic'].includes(theme)||!['round','original'].includes(covers))return false;
  const key=JSON.stringify(data.map);
  if(key.length>24000)return false;
  const look=document.documentElement.dataset;
  if(look.theme!==theme)look.theme=theme;
  if(look.covers!==covers)look.covers=covers;
  if(lastScene!==key){
   show(data.map);
   lastScene=key;lastCamera=null;
  }
  if(displayed===graph&&lastCamera&&camera.length===lastCamera.length&&camera.every((v,i)=>v===lastCamera[i]))return true;
  idleOrbit.activity();
  const smooth=displayed===graph&&pose?.length===camera.length&&lastCamera&&
   Math.abs(camera[3]-pose[3])<1&&typeof requestAnimationFrame==='function'&&motion.enabled&&!document.hidden;
  if(frame)cancelAnimationFrame(frame);
  frame=0;
  if(smooth)glide(pose,camera);
  else paint(camera);
  displayed=graph;
  lastCamera=camera.slice();
  return true;
 }
 function paint(camera){
  pose=camera.slice();
  explorer3d.receiveCamera(camera.length===7?camera.slice(4):null);
  level=camera[0];tx=camera[1]*graph.w;ty=camera[2]*graph.h;
  if(!camera[3]&&graph.planetTime&&!explorer3d.enabled)explorer3d.clearFlat();
  graph.planetTime=camera[3];
  // La búsqueda de nuevas conexiones pertenece al emisor.
  graph.explored=Infinity;
  graph.inheritedLevel=Math.max(0,level);
  setTransform();
 }
 // El emisor mide la cámara ocho veces por segundo. Interpolar localmente
 // evita enviar más paquetes y no crea un segundo reloj de reproducción.
 function glide(from,to){
  const start=performance.now();
  let last=-Infinity;
  const delta=to.map((v,i)=>{
   const d=v-from[i];
   return i===4||i===5?Math.atan2(Math.sin(d),Math.cos(d)):d;
  });
  function step(now){
   frame=0;
   if(displayed!==graph||document.hidden)return;
   const f=Math.max(0,(now-start)/115);
   if(f>=1){paint(to);return}
   if(now-last>=30){
    last=now;
    paint(from.map((v,i)=>v+f*delta[i]));
   }
   frame=requestAnimationFrame(step);
  }
  frame=requestAnimationFrame(step);
 }
 function reset(){
  if(frame)cancelAnimationFrame(frame);
  frame=0;pose=null;
  releaseCovers();
  source=scene=lastScene=lastCamera=displayed=null;
 }
 return {snapshot,apply,reset};
})();
