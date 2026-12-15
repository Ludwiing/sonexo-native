// Los puestos verificados y las canciones por fecha se mantienen separados.
// Así, una lista de diez lanzamientos nunca desplaza un informe de Spotify.
const {artistHits,artistTreeSongs,refreshArtistHits}=(()=>{
 const saved=new WeakMap();
 const source=id=>id?'https://kworb.net/spotify/artist/'+id+'_songs.html':genreStreamsSource;
 function reportFor(name){
  if(typeof streamSources==='undefined'||!streamSources)return null;
  const key=Object.hasOwn(streamSources,name)?name:Object.keys(streamSources).find(k=>clean(k)===clean(name));
  return key&&streamSources[key];
 }
 function credits(name,artist,title){
  if(typeof artist!=='string'||!artist)return false;
  if(clean(name)===clean(artist))return true;
  const guest=title.match(/[([](?:feat(?:uring)?\.?|ft\.?|with)\s+([^\])]+)/i)?.[1];
  return [artist,guest].some(s=>s?.split(/\s+(?:&|x|and|feat\.?|ft\.?)\s+|,\s+/i).some(part=>clean(part)===clean(name)));
 }
 function ranked(node,rows,date,url){
  if(!streamDate(date)||!Array.isArray(rows))return [];
  // El informe puede incluir varias versiones. Guardar la de mayor
  // recuento sin sumar reproducciones de ediciones diferentes.
  const picks=new Map();
  for(const row of rows){
   if(!row||typeof row.title!=='string'||!row.title.trim()||!Number.isSafeInteger(row.streams)||row.streams<=0||
      typeof row.artist!=='string'||clean(row.artist)!==clean(node.name))continue;
   const t=row.title.replace(/\s+[-–]\s+(?:alternate take|rerecorded(?: in stereo)?)$/i,'');
   const key=recordingKey({artist:node.name,t});
   if(key&&row.streams>(picks.get(key)?.streams||0))picks.set(key,row);
  }
  const hits=[...picks.values()].sort((a,b)=>b.streams-a.streams).slice(0,10);
  if(!hits.length)return [];
  const local=new Map(),releases=new Set();
  for(const v of node.tracks){
   if(!v.t||!credits(node.name,v.artist,v.t)||v.a.origin==='kworb')continue;
   const key=streamIdentity(node.name,v.t);
   if(!local.has(key)||!local.get(key).a.cover&&v.a.cover)local.set(key,v);
   releases.add(v.a);
  }
  // Ficha provisional sin disco, portada, año o tempo. Solo se heredan
  // los rasgos comunes a los discos conocidos, nunca los de otra canción.
  const shared=read=>{
   const groups=Array.from(releases,read);
   return (groups[0]||[]).filter(tag=>groups.every(group=>group.includes(tag)));
  };
  const tags=shared(a=>a.tags||[]),profileGenres=shared(musicalGenres);
  return hits.map(({title,streams})=>{
   const key=streamIdentity(node.name,title);
   const v=local.get(key)||item({id:'kworb-'+key,artist:node.name,title:'',origin:'kworb',
    tags,profileGenres,tracks:[title]},title);
   return {v,streams,date,source:url};
  });
 }
 function artistHits(node){
  if(!node?.name)return [];
  const prior=saved.get(node);
  if(prior)return prior.hits;
  const report=reportFor(node.name);
  if(!Array.isArray(report?.top))return [];
  const rows=report.top.map(pair=>({artist:node.name,title:pair?.[0],streams:pair?.[1]}));
  return ranked(node,rows,report.topDate||report.date,source(report.id));
 }
 function storeTrack(x,name){
  const album=fromStore(x);
  if(!album)return;
  const key=streamIdentity(name,x.trackName);
  const title=album.tracks.find(t=>streamIdentity(name,t)===key);
  if(!title)return;
  const v=item(album,title);
  if(!credits(name,v.artist,title))return;
  if(!album.cover&&x.artworkUrl100)album.cover=artUrl(x);
  return v;
 }
 function artistTreeSongs(node){
  const hits=artistHits(node);
  if(hits.length===10)return hits;
  const identity=t=>recordingKey({artist:node.name,t});
  const seen=new Set(hits.map(row=>identity(row.v.t)));
  const candidates=[],today=new Date().toISOString().slice(0,10);
  function offer(t,date,v,x){
   if(!t?.trim()||/^(intro|skit|outro)\b/i.test(t))return;
   const key=identity(t);
   if(!key||seen.has(key))return;
   const day=String(date||'').slice(0,10);
   const released=(streamDate(day)||/^\d{4}$/.test(day))?day:'';
   if(released>today)return;
   candidates.push({key,released,v,x});
  }
  for(const v of node.tracks){
   if(v.t&&v.a.origin!=='kworb'&&credits(node.name,v.artist,v.t))
    offer(v.t,v.a.releaseDates?.[clean(v.t)]||v.a.year,v);
  }
  for(const x of saved.get(node)?.catalog||[])offer(x.trackName,x.releaseDate,null,x);
  // Importar solo las ediciones elegidas, sin llenar el mapa de resultados
  // de búsqueda ni repetir un tema en directo o en otra edición.
  candidates.sort((a,b)=>b.released.localeCompare(a.released));
  const rows=hits.slice();
  for(const candidate of candidates){
   const {key,released}=candidate;
   if(seen.has(key))continue;
   const v=candidate.v||storeTrack(candidate.x,node.name);
   if(!v)continue;
   rows.push({v,released});
   seen.add(key);
   if(rows.length===10)break;
  }
  return rows;
 }
 async function refreshArtistHits(node,dead=()=>false){
  if(dead()||!node?.name)return [];
  const report=reportFor(node.name),id=report?.id;
  const endpoint=streamsEndpoint()+(id?'?artist='+encodeURIComponent(id):'');
  const [chart,store]=await Promise.allSettled([
   jsonGet(endpoint,8500),
   apple('search',{term:node.name,attribute:'artistTerm',entity:'song',limit:100})
  ]);
  if(dead())return [];
  const data=chart.value,results=Array.isArray(store.value)?store.value:[];
  const previous=artistHits(node);
  const fresh=data?.source===source(id)&&data.date>=(previous[0]?.date||report?.topDate||report?.date||'')?
   ranked(node,data.tracks,data.date,data.source):[];
  // Un informe parcial o inválido no desplaza un top completo guardado.
  const hits=fresh.length>=previous.length?fresh:previous;
  const editions=new Map(),catalog=[];
  const knownIds=new Set(node.tracks.filter(v=>clean(v.a.artist)===clean(node.name)&&v.a.storeArtist).map(v=>v.a.storeArtist));
  for(const x of results){
   if(x?.kind!=='song'||typeof x.trackName!=='string'||!x.collectionName||!credits(node.name,x.artistName,x.trackName))continue;
   if(knownIds.size&&x.artistId&&clean(x.artistName)===clean(node.name)&&!knownIds.has(x.artistId))continue;
   if(hits.length<10)catalog.push(x);
   const key=streamIdentity(node.name,x.trackName);
   if(!editions.has(key)||!editions.get(key).artworkUrl100&&x.artworkUrl100)editions.set(key,x);
  }
  const rows=hits.map(row=>{
   const {v}=row;
   if(v.a.origin!=='kworb'&&v.a.cover)return row;
   const x=editions.get(streamIdentity(node.name,v.t));
   if(!x)return row;
   if(v.a.origin!=='kworb'&&clean(v.a.title)!==clean(x.collectionName))return row;
   const track=storeTrack(x,node.name);
   return track?{...row,v:track}:row;
  });
  saved.set(node,{hits:rows,catalog});
  return rows;
 }
 return {artistHits,artistTreeSongs,refreshArtistHits};
})();
