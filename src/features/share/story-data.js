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

 function galaxy(v,edges,layout){
  if(!v?.t)return null;
  const center=cover(v),seen=new Set([affinityKey(v)]);
  // El líder de la miniatura se refiere al orden original de la primera
  // órbita. Ordenar una copia para no tocar el mapa ni la cola de audio.
  const lead=layout&&edges[layout.lead-1];
  const rows=edges.filter(p=>p.v.t&&!p.number&&!p.depth).sort((a,b)=>
   Number(a.linked===false)-Number(b.linked===false)||Number(b===lead)-Number(a===lead)||compareGroupMatches(a,b));
  const items=[];
  let acoustic=true;
  for(const p of rows){
   const key=affinityKey(p.v);
   if(seen.has(key))continue;
   seen.add(key);
   const entry=cover(p.v);
   entry.linked=p.linked!==false;
   if(entry.linked){
    entry.lead=layout?p===lead:!items.length&&p.score>0;
    // Mismas unidades que la ficha de cada rama. Las puntuaciones de
    // ListenBrainz son recuentos, nunca porcentajes de afinidad.
    const measured=Number.isFinite(p.seedBpm)&&Number.isFinite(p.score);
    entry.percent=measured?Math.round(100*p.score):match(v,p.v,true).percent;
    acoustic&&=measured;
   }
   items.push(entry);
   if(items.length===8)break;
  }
  const linked=items.filter(p=>p.linked),n=linked.length;
  const stats=n?[n+(n===1?tr(' conexión',' connection'):tr(' conexiones',' connections')),artists([center,...linked])]:
   [v.a.year&&String(v.a.year),v.bpm&&v.bpm+' BPM'].filter(Boolean);
  const heading=n&&acoustic?tr('Afinidad acústica','Acoustic affinity'):tr('Afinidad musical','Musical affinity');
  return {kind:'galaxy',title:center.title,subtitle:center.artist,center,items,highlights:linked.slice(0,3),heading,stats};
 }

 function orbit(kind,groups,ranked){
  const n=groups.length;
  if(!n)return null;
  // Tomar el orden de la pestaña activa, incluso para álbumes guardados
  // sin canciones en el ranking. Los totales incluyen toda la órbita.
  const items=groups.slice(0,8).map(group=>{
   const entry=cover(group.v);
   if(kind==='artists'||kind==='genres'){
    entry.title=kind==='genres'?musicTerm(group.name):group.name;
    entry.artist=mixCount(group.members.length);
   }
   return entry;
  });
  const heading={songs:tr('Mis canciones','My songs'),albums:tr('Mis álbumes','My albums'),
   artists:tr('Mis artistas','My artists'),genres:tr('Mis géneros','My genres')}[kind];
  const total=kind==='songs'?mixCount(n):kind==='artists'?artistCount(n):
   kind==='albums'?n+(n===1?tr(' álbum',' album'):tr(' álbumes',' albums')):
    n+(n===1?tr(' género',' genre'):tr(' géneros',' genres'));
  const stats=[total,kind==='artists'||kind==='genres'?mixCount(ranked.length):artists(groups.map(g=>g.v))];
  return {kind:'orbit',title:tr('Mi Órbita','My Orbit'),subtitle:stats.join(' · '),center:null,items,
   highlights:items.slice(0,3),heading,stats};
 }
 return {galaxy,orbit};
})();
