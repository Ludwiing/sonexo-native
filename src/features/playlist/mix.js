// Las pistas de la lista son referencias musicales. Los archivos de audio no se guardan.
function makeMix(seed,initial=[],max=15){
 const included=new Set([affinityKey(seed)]),tracks=[];
 if(!seed.t)for(const title of seed.a.tracks)included.add(affinityKey(item(seed.a,title)));
 const include=m=>{
  const v=m.v,key=affinityKey(v);
  if(tracks.length>=max||!v.t||v.a.id===seed.a.id||m.linked===false||included.has(key)||!allowsSong(seed,v))return;
  included.add(key);tracks.push(v);
 };
 // Conserva los vínculos de la vista actual antes de completar con el catálogo.
 const byScore=(m,n)=>(n.score||0)-(m.score||0);
 const picks=initial.filter(p=>p.v.t&&!p.number);
 if(picks.length)picks.slice().sort(byScore).forEach(include);
 else if(!seed.t&&seed.a.tracks.length){
  const suggestions=songBranches(albumTracks(seed.a),seed.a);
  [...suggestions.values()].sort(byScore).forEach(include);
 }
 if(tracks.length<max&&seed.t)related(seed,max*2).forEach(include);
 if(tracks.length<max){
  const extra=[];
  for(const a of albums){
   if(a.id===seed.a.id)continue;
   for(const title of a.tracks){
    if(/^(intro|outro|skit)\b/i.test(title))continue;
    const m=match(seed,item(a,title));
    if(m.linked)extra.push(m);
   }
  }
  const counts=new Map();
  for(const v of tracks)counts.set(v.artist,(counts.get(v.artist)||0)+1);
  for(const m of extra.sort(byScore)){
   if(tracks.length===max)break;
   const n=counts.get(m.v.artist)||0;
   if(n>=2||included.has(affinityKey(m.v)))continue;
   include(m);counts.set(m.v.artist,n+1);
  }
 }
 return {title:tr('Similares a ','Similar to ')+seed.title,seed,tracks};
}
function mixCount(n){
 return n+' '+(n===1?tr('canción','song'):tr('canciones','songs'));
}
function exportData(list){
 return {title:list.title.trim()||tr('Mi playlist de Sonexo','My Sonexo playlist'),tracks:list.tracks.map(v=>({
  title:v.title,artist:v.artist,album:v.a.title,appleId:samples.get(v.id)?.appleId||v.a.storeIds?.[clean(v.t)]||''
 }))};
}
function mixText(data){
 return data.tracks.map(t=>[t.artist,t.title].map(x=>x.replace(/[\r\n]+/g,' ').trim()).join(' - ')).join('\n');
}
function storeMix(list){
 if(list.collectionId){
  const rows=read('playlists'),row=rows.find(r=>r.id===list.collectionId);
  if(row){
   const tracks=list.tracks.map(galaxies.encodeTrack);
   if(row.title===list.title&&JSON.stringify(row.tracks)===JSON.stringify(tracks))return;
   save('playlists',rows.map(r=>r===row?{...r,title:list.title,tracks}:r));
  }
  return;
 }
 // Guardar la referencia permite recalcular al cambiar los criterios, incluso
 // si la playlist se vuelve a abrir con otra canción en el centro del mapa.
 save('lastMix',{title:list.title,seed:list.seed?pack(list.seed):null,tracks:list.tracks.map(pack)});
}
function savedMix(){
 const data=read('lastMix',null);
 if(!data?.tracks?.length)return null;
 const tracks=data.tracks.map(restore).filter(v=>v?.t);
 // Las listas anteriores no conservaban el origen y se pueden seguir usando.
 return tracks.length?{title:data.title,seed:data.seed?restore(data.seed):null,tracks}:null;
}
