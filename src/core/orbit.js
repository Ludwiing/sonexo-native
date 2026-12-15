// Una colaboración puede mostrar solo el artista principal en el álbum
// y varios nombres al reconstruir la ficha. Conservar la misma grabación.
function orbitEntry(entries,key,track){
 const match=r=>r.key===key||track.length===8&&r.track.length===8&&(
  (Number.isSafeInteger(track[6])&&track[6]>0&&track[6]===r.track[6])||
  (track[0]===r.track[0]&&track[1]===r.track[1]&&track[2]===r.track[2]));
 return entries.find(r=>r.liked&&match(r))||entries.find(match);
}

// El perfil conserva contadores por grabación. La consulta escrita y las
// marcas de tiempo de las reproducciones nunca se envían al servidor.
export function applyOrbit(row,event){
 const {key,track,kind,liked,id}=event||{};
 if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))return false;
 if(row.orbitIds?.includes(id))return true;
 const entries=row.orbit||[];
 if(kind==='clear'){
  row.orbit=entries.filter(r=>r.liked).map(r=>({...r,plays:0,searches:0}));
 }else{
  if(!['like','play','search'].includes(kind)||typeof key!=='string'||!key||key.length>600||
    (kind==='like'&&typeof liked!=='boolean')||!Array.isArray(track)||![2,8].includes(track.length)||
    typeof track[0]!=='string'||typeof track[1]!=='string'||JSON.stringify(track).length>1600)return false;
  const old=orbitEntry(entries,key,track);
  const record={key:old?.key||key,track,liked:old?.liked||false,plays:old?.plays||0,searches:old?.searches||0};
  if(kind==='like')record.liked=liked;
  else if(kind==='play')record.plays++;
  else record.searches++;
  const rest=entries.filter(r=>r!==old);
  if(record.liked||record.plays||record.searches)rest.unshift(record);
  // Limitar únicamente el ruido de consultas o escuchas aisladas.
  let occasional=0;
  row.orbit=rest.filter(r=>r.liked||r.plays+r.searches>=3||++occasional<=160);
 }
 row.orbitIds=[...(row.orbitIds||[]).slice(-63),id];
 return true;
}

// Los recuentos crecen de forma logarítmica. Un «Me gusta» tiene peso
// inmediato y una escucha cuenta más que elegir un resultado.
function orbitRanking(entries){
 const ranked=[];
 for(const record of entries){
  const {track,liked,plays,searches}=record;
  if(!liked&&plays+searches<3||!galaxies.validTrack(track))continue;
  const score=(liked?6:0)+2*Math.log2(1+plays)+Math.log2(1+searches);
  ranked.push({...record,v:galaxies.decodeTrack(track),score});
 }
 return ranked.sort((a,b)=>b.score-a.score);
}

// Cada salto sortea entre las tres mejores conexiones que quedan.
// Sin evidencia musical se vuelve a las preferencias del oyente.
function orbitPath(ranked,random=Math.random){
 const rest=ranked.slice(),order=[];
 while(rest.length){
  const last=order.at(-1);
  const links=last?rest.map((row,i)=>({i,score:linkedScore(last,row.v)}))
   .filter(r=>r.score>0).sort((a,b)=>b.score-a.score).slice(0,3):[];
  const choices=links.length?links:rest.slice(0,3).map(({score},i)=>({i,score}));
  let draw=random()*choices.reduce((sum,r)=>sum+r.score**2,0);
  const pick=choices.find(r=>(draw-=r.score**2)<=0)||choices.at(-1);
  order.push(rest.splice(pick.i,1)[0].v);
 }
 return order;
}
