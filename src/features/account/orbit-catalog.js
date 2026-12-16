// Compartir el catálogo del mapa y del buscador. Solo viaja el nombre
// público del artista, sin identificadores de perfil ni estadísticas.
const expandOrbitCatalog=(()=>{
 const retryAt=new Map();
 const lanes=[Promise.resolve(),Promise.resolve()];
 return async function expandOrbitCatalog(groups,systems,dead){
  if(dead()||navigator.onLine===false||navigator.connection?.saveData)return false;
  const artists=new Map(),neighbors=[];
  function include(v){
   const artist=v.a.artist?.trim(),key=clean(artist);
   if(!key||artist.length<2||artist.length>140||artists.has(key)||artists.size>=4)return;
   artists.set(key,{artist,id:v.a.storeArtist});
  }
  // Cuando varios centros comparten grupo, completar con sus mejores
  // conexiones para ofrecer también otros discos e intérpretes.
  const liked=groups.some(g=>g.liked);
  const sparse=[...systems].sort(([,a],[,b])=>a.near.length-b.near.length||a.outer.length-b.outer.length);
  for(const [parent,{near,outer}] of sparse){
   const expands=!liked||groups[parent].liked;
   if(near.length>=5&&(!expands||outer.length>=Math.min(36,Math.floor(120/systems.size))))continue;
   include(groups[parent].v);
   if(near.length)neighbors.push(near[0].v);
  }
  for(const v of neighbors)include(v);
  const selected=[...artists].filter(([key])=>!(retryAt.get(key)>Date.now()));
  if(!selected.length)return false;

  // Dos consultas simultáneas, incluso si cambia la vista mientras se
  // espera. catalogRows comparte la petición y los resultados en memoria.
  const results=await Promise.all(selected.map(([key,{artist}],i)=>{
   const lane=i%2;
   return lanes[lane]=lanes[lane].then(async()=>{
    if(dead()||navigator.onLine===false||retryAt.get(key)>Date.now())return;
    try{return await catalogRows({artist})}
    catch{return []}
   });
  }));
  if(dead())return false;
  // Incorporar cada tanda en orden estable, sin redibujar por respuestas
  // repetidas, álbumes ya completos o simples cambios de metadatos.
  const count=()=>albums.reduce((sum,a)=>sum+a.tracks.length,0);
  const before=count();
  // Sólo incorporar el género si coinciden título e intérprete.
  const imports=new Map(groups.filter(g=>g.imported&&g.v.a.origin==='youtube')
   .map(({v})=>[clean(v.artist)+'|'+clean(v.t),v]));
  let enriched=false;
  for(const [i,[key,{id}]] of selected.entries()){
   const rows=results[i];
   if(!rows)continue;
   retryAt.set(key,Date.now()+(rows.length?300000:60000));
   if(retryAt.size>120)retryAt.delete(retryAt.keys().next().value);
   for(const r of rows){
    if(r?.kind!=='song'||!r.trackName||clean(r.collectionArtistName||r.artistName)!==key)continue;
    if(id&&r.artistId&&clean(r.artistName)===key&&r.artistId!==id)continue;
    fromStore(r);
    const v=imports.get(clean(r.artistName)+'|'+clean(r.trackName));
    if(v&&r.primaryGenreName&&!v.a.storeGenres){
     v.a.storeGenres=Object.assign(Object.create(null),{[clean(v.t)]:r.primaryGenreName});
     v.a.tags=storeStyles(r.primaryGenreName);
     enriched=true;
    }
   }
  }
  return enriched||count()>before;
 };
})();
