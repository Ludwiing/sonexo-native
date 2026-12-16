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
 const perBranch=12;
 const acousticScore=p=>Number.isFinite(p.seedBpm)&&Number.isFinite(p.score);
 // ListenBrainz aporta recuentos. Solo la afinidad acústica se expresa
 // directamente en [0,1]. Para el resto se usa la misma ficha del mapa.
 const percent=(from,p)=>acousticScore(p)?Math.round(100*p.score):match(from,p.v,true).percent;

 // Ocho centros como máximo, con hasta doce lunas cada uno. Repartir
 // por rondas da prioridad a las ramas menos pobladas en cada pasada.
 function branchesFor(parents,choices,exclude,active=[]){
  const selected=parents.map(()=>[]),seen=new Set(exclude?.map(affinityKey));
  function fill(sources,indices){
   const cursor=parents.map(()=>0);
   for(let round=0;round<perBranch;round++)for(const i of indices){
    if(selected[i].length>round)continue;
    const rows=sources[i];
    while(cursor[i]<rows.length){
     const row=rows[cursor[i]++],key=affinityKey(row.v);
     if(seen.has(key))continue;
     seen.add(key);
     selected[i].push(row);
     break;
    }
   }
  }
  fill(choices,[...parents.keys()]);
  const missing=active.filter(i=>selected[i].length<perBranch);
  if(missing.length){
   // La órbita exige 3,2/24 para sugerir lunas. Si quedan huecos, usar
   // las demás coincidencias del mapa con evidencia musical. Una muestra
   // constante mantiene la imagen reproducible sin alterar la mezcla.
   const reserved=exclude.concat(selected.flat().map(row=>row.v)).map(v=>({v,origin:true}));
   const extra=[];
   for(const i of missing){
    extra[i]=shuffleAffinity(parents[i],reserved,new Set(),perBranch*missing.length,()=>.5)
     .filter(row=>row.linked&&Math.round(100*row.score/24)>0);
   }
   fill(extra,missing);
  }
  return selected.map((rows,i)=>{
   if(!exclude)return rows.map(row=>cover(row.v));
   const branch=rows.map(row=>({...cover(row.v),percent:percent(parents[i],row),lead:!!row.best}));
   // Conservar la estrella de Mi Órbita. En su ausencia destacar la
   // mayor afinidad con el padre, no con el centro.
   branch.sort((a,b)=>Number(b.lead)-Number(a.lead)||(b.percent??-1)-(a.percent??-1));
   branch.forEach((p,j)=>p.lead=j===0);
   return branch;
  });
 }
 function galaxyBranches(root,parents,active,records){
  const choices=parents.map(()=>[]);
  if(!active.length)return choices;
  // parent es un índice en records, que tiene un orden distinto del de
  // las portadas destacadas. Resolver el origen antes de dibujar los lazos.
  const bySong=new Map(active.map(i=>[affinityKey(parents[i]),i]));
  const ancestry=[];
  for(const [i,row] of records.slice(0,192).entries()){
   if(!row.v?.t||row.number||row.origin||row.linked===false||!(row.score>0))continue;
   if(!row.depth){ancestry[i]=bySong.get(affinityKey(row.v));continue}
   const index=ancestry[row.parent];
   if(index==null||(records[row.parent].depth||0)!==row.depth-1)continue;
   ancestry[i]=index;
   const parent=parents[index];
   if(choices[index].length>=perBranch||!allowsSong(parent,row.v))continue;
   // Una nieta no hereda la afinidad del enlace intermedio. La historia
   // solo la conecta directamente si la comparación lo justifica.
   const candidate=row.depth===1?row:match(parent,row.v);
   if(candidate.linked!==false&&candidate.score>0)choices[index].push(candidate);
  }
  // Los hijos visibles tienen prioridad. Para las plazas vacías solo se
  // consulta el catálogo local acotado de Mi Órbita, sin ampliar el mapa.
  const missing=active.filter(i=>choices[i].length<perBranch);
  if(missing.length){
   const reserved=[...parents,root,...choices.flat().map(row=>row.v)];
   const systems=orbitSongSystems(reserved.map(v=>({v,key:keyOf(v)})),missing);
   for(const [i,{near,outer}] of systems)choices[i].push(...near,...outer);
  }
  return branchesFor(parents,choices,[root,...parents],active);
 }
 // Una búsqueda recién abierta puede traer solo un tema por álbum. Usar
 // metadatos del género para esas ramas sin registrar álbumes en el mapa.
 function expandedBranches(root,parents,active,branches){
  const sparse=active.filter(i=>branches[i].length<8);
  if(!sparse.length)return;
  const terms=new Map();
  for(const i of sparse){
   const a=parents[i].a;
   if(a.origin!=='apple'||!a.storeGenre)continue;
   const name=a.storeGenre.split(':')[0].trim();
   const term=/^(christmas|holiday|navidad)$/i.test(name)?'Christmas':name;
   if(term.length>=2&&term.length<64)terms.set(term,(terms.get(term)||0)+1);
  }
  const [term]=[...terms.keys()].sort((a,b)=>terms.get(b)-terms.get(a));
  if(!term)return;
  return async()=>{
   if(navigator.onLine===false||navigator.connection?.saveData)return branches;
   let timer,backup;
   try{
    // Una búsqueda por texto puede tardar o traer solo álbumes. Usar
    // entonces las listas del género, con la misma caché del explorador.
    const genre=term==='Christmas'?'christmas music':term.toLowerCase();
    const songs=rows=>{
     const tracks=rows.filter(x=>x?.kind==='song'&&x.primaryGenreName);
     if(!tracks.length)throw Error('No tracks');
     return tracks;
    };
    const search=apple('search',{term,entity:'song',limit:150}).then(songs);
    const directory=new Promise(resolve=>{
     backup=setTimeout(resolve,600);
     search.catch(()=>resolve());
    }).then(()=>catalogRows({genre})).then(songs);
    const rows=await Promise.race([Promise.any([search,directory]),
     new Promise(resolve=>{timer=setTimeout(()=>resolve([]),2400)})]);
    const seen=new Set([root,...parents].map(affinityKey));
    for(const entry of branches.flat())seen.add(affinityKey({t:entry.title,artist:entry.artist}));
    const pool=[];
    for(const x of rows.slice(0,150)){
     const g=x.primaryGenreName,t=x.trackName;
     if(x.kind!=='song'||!g||!t||!x.artistName||!x.collectionName||!Number.isSafeInteger(x.collectionId))continue;
     const tags=genres.find(([re])=>re.test(clean(g)))?.[1]||[];
     const v=item({id:String(x.collectionId),artist:x.artistName,title:x.collectionName,
      year:parseInt(x.releaseDate)||0,tags:[g.toLowerCase(),...tags],storeGenre:g,
      cover:artUrl(x),tracks:[t]},t);
     const key=affinityKey(v);
     if(!seen.has(key)){seen.add(key);pool.push(v)}
    }
    if(!pool.length)return branches;
    const result=branches.map(b=>b.slice()),available=new Set(pool);
    const choices=sparse.map(i=>pool.filter(v=>allowsSong(parents[i],v))
     .map(v=>({v,score:linkedScore(parents[i],v)})).filter(row=>row.score>0)
     .sort((a,b)=>b.score-a.score));
    for(let round=0;round<perBranch&&available.size;round++){
     for(const [k,i] of sparse.entries()){
      const branch=result[i];
      if(branch.length>round)continue;
      const row=choices[k].find(row=>available.has(row.v));
      if(!row)continue;
      available.delete(row.v);
      branch.push({...cover(row.v),percent:percent(parents[i],row),lead:!branch.length});
     }
    }
    return result;
   }catch{return branches}
   finally{clearTimeout(timer);clearTimeout(backup)}
  };
 }
 function galaxyBonds(parents,active){
  const links=[],degree=parents.map(()=>0);
  for(const i of active)for(const j of active){
   if(i>=j||!allowsSong(parents[i],parents[j])||!allowsSong(parents[j],parents[i]))continue;
   const score=linkedScore(parents[i],parents[j]);
   if(score>=minOrbitAffinity)links.push({i,j,score});
  }
  return links.sort((a,b)=>b.score-a.score).filter(({i,j})=>{
   if(degree[i]>=2||degree[j]>=2)return false;
   degree[i]++;degree[j]++;
   return true;
  }).map(({i,j})=>({i,j}));
 }
 function galaxy(v,edges,layout,records=edges){
  if(!v?.t)return null;
  const center={...cover(v),album:v.a.title},seen=new Set([affinityKey(v)]);
  // El líder de la miniatura se refiere al orden original de la primera
  // órbita. Ordenar una copia para no tocar el mapa ni la cola de audio.
  const lead=layout&&edges[layout.lead-1];
  const rows=edges.filter(p=>p.v.t&&!p.number&&!p.depth).sort((a,b)=>
   Number(a.linked===false)-Number(b.linked===false)||Number(b===lead)-Number(a===lead)||compareGroupMatches(a,b));
  const items=[],parents=[],active=[];
  let acoustic=true;
  for(const p of rows){
   const key=affinityKey(p.v);
   if(seen.has(key))continue;
   seen.add(key);
   parents.push(p.v);
   const entry=cover(p.v);
   entry.linked=p.linked!==false;
   if(entry.linked){
    entry.lead=layout?p===lead:!items.length&&p.score>0;
    entry.percent=percent(v,p);
    if(p.score>0&&(p.linked===true||entry.percent>0))active.push(items.length);
    acoustic&&=acousticScore(p);
   }
   items.push(entry);
   if(items.length===8)break;
  }
  const linked=items.filter(p=>p.linked),n=linked.length;
  const branches=galaxyBranches(v,parents,active,records),bonds=galaxyBonds(parents,active);
  const year=releaseYear(v.a,v.t);
  const stats=n?[n+(n===1?tr(' conexión',' connection'):tr(' conexiones',' connections')),artists([center,...linked])]:
   [year&&String(year),v.bpm&&v.bpm+' BPM'].filter(Boolean);
  const heading=n&&acoustic?tr('Afinidad acústica','Acoustic affinity'):tr('Afinidad musical','Musical affinity');
  return {kind:'galaxy',expand:expandedBranches(v,parents,active,branches),title:center.title,subtitle:center.artist,center,items,branches,bonds,highlights:linked.slice(0,3),heading,stats};
 }

 function orbit(kind,groups,ranked,systems,links,current){
  const n=groups.length;
  if(!n)return null;
  // Tomar el orden de la pestaña activa, incluso para álbumes guardados
  // sin canciones en el ranking. Los totales incluyen toda la órbita.
  function groupCover(group){
   const entry=cover(group.v);
   if(kind==='artists'||kind==='genres'){
    entry.title=kind==='genres'?musicTerm(group.name):group.name;
    entry.artist=mixCount(group.members.length);
    if(kind==='artists'){
     const photo=artistPortraits.source(group.name);
     if(photo){delete entry.seedId;entry.art=[photo,...entry.art].slice(0,2)}
    }
   }
   return entry;
  }
  const first=groups.slice(0,8),items=first.map(groupCover);
  const songs=kind==='songs',parents=first.map(group=>group.v);
  const choices=first.map((group,i)=>{
   if(!songs)return group.members;
   const system=systems?.get(i);
   // La historia muestra una sola generación. Verificar el vínculo con
   // la raíz antes de proyectar sobre ella una afinidad de otra rama.
   if(!system)return [];
   return system.near.concat(system.outer.filter(row=>!row.layer||row.from===group||
    allowsSong(group.v,row.v)&&linkedScore(group.v,row.v)>=minOrbitAffinity));
  });
  const branches=songs?branchesFor(parents,choices,groups.map(g=>g.v),[...parents.keys()]):branchesFor(parents,choices);
  const bonds=songs?(links||orbitBonds(first)).filter(({i,j})=>i<first.length&&j<first.length)
   .map(({i,j})=>({i,j})):[];
  // Al cambiar de vista puede seguir sonando la galaxia de fondo.
  // No exponer su pista si no está en la colección ni entre sus lunas.
  const playing=row=>keyOf(row.v)===keyOf(current);
  const member=current?.t&&(ranked.some(playing)||choices.some(rows=>rows.some(playing)));
  const song=member?current:ranked[0]?.v;
  const soundtrack=song?{title:song.title,artist:song.artist,album:song.a.title}:null;
  const heading={songs:tr('Mis canciones','My songs'),albums:tr('Mis álbumes','My albums'),
   artists:tr('Mis artistas','My artists'),genres:tr('Mis géneros','My genres')}[kind];
  const total=kind==='songs'?mixCount(n):kind==='artists'?artistCount(n):
   kind==='albums'?n+(n===1?tr(' álbum',' album'):tr(' álbumes',' albums')):
    n+(n===1?tr(' género',' genre'):tr(' géneros',' genres'));
  const stats=[total,kind==='artists'||kind==='genres'?mixCount(ranked.length):artists(groups.map(g=>g.v))];
  return {kind:'orbit',title:tr('Mi Órbita','My Orbit'),subtitle:stats.join(' · '),center:null,items,branches,bonds,soundtrack,
   highlights:items.slice(0,3),heading,stats};
 }
 return {galaxy,orbit};
})();
