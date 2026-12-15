// La imagen recibe solo los textos y las portadas que va a dibujar. No se
// conservan el perfil, las consultas ni los contadores de cada canción.
const storyData=(()=>{
 function cover(v){
  const entry={title:v.title,artist:v.artist,art:artSources(v.a).slice(0,2),percent:null,lead:false,linked:true};
  if(v.a.i!=null)entry.seedId=v.a.id;
  return entry;
 }
 const artistCount=n=>n+(n===1?tr(' artista',' artist'):tr(' artistas',' artists'));
 const artists=rows=>artistCount(new Set(rows.map(row=>clean(row.artist))).size);
 const outerLimit=16;
 // Una sola portada por disco en el fondo, aunque varias canciones suyas
 // sean afines. Excluir también otras ediciones de los títulos centrales.
 function background(first){
  const seen=new Set(first.map(affinityKey)),discs=new Set(first.map(v=>v.a.id)),outer=[];
  function add(v,format=cover){
   if(outer.length===outerLimit||discs.has(v.a.id))return;
   const key=affinityKey(v);
   if(seen.has(key))return;
   seen.add(key);discs.add(v.a.id);
   outer.push(format(v));
  }
  return {outer,add};
 }
 function localMatches(v){
  // Reutilizar la caché de related() mientras esté activa. En sesiones
  // largas, limitar el cálculo a un centro y su ventana de catálogo.
  if(albums.length<=100)return related(v,8+outerLimit);
  const {near,outer}=orbitSongSystems([{v,key:keyOf(v)}]).get(0);
  return near.concat(outer);
 }

 function galaxy(v,edges,layout,records=edges){
  if(!v?.t)return null;
  const center=cover(v),seen=new Set([affinityKey(v)]);
  // El líder de la miniatura se refiere al orden original de la primera
  // órbita. Ordenar una copia para no tocar el mapa ni la cola de audio.
  const lead=layout&&edges[layout.lead-1];
  const rows=edges.filter(p=>p.v.t&&!p.number&&!p.depth).sort((a,b)=>
   Number(a.linked===false)-Number(b.linked===false)||Number(b===lead)-Number(a===lead)||compareGroupMatches(a,b));
  const items=[],first=[v];
  let acoustic=true,evidence=false;
  for(const p of rows){
   const key=affinityKey(p.v);
   if(seen.has(key))continue;
   seen.add(key);
   first.push(p.v);
   const entry=cover(p.v);
   entry.linked=p.linked!==false;
   if(entry.linked){
    entry.lead=layout?p===lead:!items.length&&p.score>0;
    // Mismas unidades que la ficha de cada rama. Las puntuaciones de
    // ListenBrainz son recuentos, nunca porcentajes de afinidad.
    const measured=Number.isFinite(p.seedBpm)&&Number.isFinite(p.score);
    entry.percent=measured?Math.round(100*p.score):match(v,p.v,true).percent;
    evidence||=p.score>0&&(p.linked===true||entry.percent>0);
    acoustic&&=measured;
   }
   items.push(entry);
   if(items.length===8)break;
  }
  const linked=items.filter(p=>p.linked),n=linked.length;
  const {outer,add}=background(first);
  if(evidence){
   // No ampliar el grafo ni alterar la instantánea que se envía por enlace.
   const excluded=new Set();
   for(const p of records.slice(0,96)){
    if(outer.length===outerLimit)break;
    if(!p.v.t)continue;
    if(p.number||p.origin||p.linked===false||!(p.score>0))excluded.add(affinityKey(p.v));
    else if(allowsSong(v,p.v))add(p.v);
   }
   if(outer.length<outerLimit){
    for(const p of localMatches(v))if(!excluded.has(affinityKey(p.v)))add(p.v);
   }
  }
  const stats=n?[n+(n===1?tr(' conexión',' connection'):tr(' conexiones',' connections')),artists([center,...linked])]:
   [v.a.year&&String(v.a.year),v.bpm&&v.bpm+' BPM'].filter(Boolean);
  const heading=n&&acoustic?tr('Afinidad acústica','Acoustic affinity'):tr('Afinidad musical','Musical affinity');
  return {kind:'galaxy',title:center.title,subtitle:center.artist,center,items,outer,highlights:linked.slice(0,3),heading,stats};
 }

 function orbit(kind,groups,ranked,systems){
  const n=groups.length;
  if(!n)return null;
  // Tomar el orden de la pestaña activa, incluso para álbumes guardados
  // sin canciones en el ranking. Los totales incluyen toda la órbita.
  function groupCover(group){
   const entry=cover(group.v);
   if(kind==='artists'||kind==='genres'){
    entry.title=kind==='genres'?musicTerm(group.name):group.name;
    entry.artist=mixCount(group.members.length);
   }
   return entry;
  }
  const first=groups.slice(0,8),items=first.map(groupCover);
  // Intercalar favoritas y lunas del mapa abierto sin sumar sugerencias
  // a la colección ni guardar puntuaciones o actividad en la historia.
  const {outer,add}=background(first.map(g=>g.v));
  const moons=kind==='songs'&&systems?[...systems.values()].flatMap(s=>s.near.concat(s.outer))
   .sort((a,b)=>Number(!!b.best)-Number(!!a.best)||b.score-a.score):[];
  const more=groups.slice(8,8+outerLimit*3);
  for(let i=0;i<Math.max(more.length,moons.length)&&outer.length<outerLimit;i++){
   if(more[i])add(more[i].v,()=>groupCover(more[i]));
   if(moons[i])add(moons[i].v);
  }
  const heading={songs:tr('Mis canciones','My songs'),albums:tr('Mis álbumes','My albums'),
   artists:tr('Mis artistas','My artists'),genres:tr('Mis géneros','My genres')}[kind];
  const total=kind==='songs'?mixCount(n):kind==='artists'?artistCount(n):
   kind==='albums'?n+(n===1?tr(' álbum',' album'):tr(' álbumes',' albums')):
    n+(n===1?tr(' género',' genre'):tr(' géneros',' genres'));
  const stats=[total,kind==='artists'||kind==='genres'?mixCount(ranked.length):artists(groups.map(g=>g.v))];
  return {kind:'orbit',title:tr('Mi Órbita','My Orbit'),subtitle:stats.join(' · '),center:null,items,outer,
   highlights:items.slice(0,3),heading,stats};
 }
 return {galaxy,orbit};
})();
