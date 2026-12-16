// El origen puede volver a aparecer al consultar el catálogo, incluso con otro ID.
function nextInLoop(seed,visited,missing,direct=[]){
 const excluded=new Set([affinityKey(seed)]);
 for(const row of direct)if(row.origin)excluded.add(affinityKey(row.v));
 function available(v){
  const key=keyOf(v);
  return !excluded.has(affinityKey(v))&&!visited.has(key)&&!missing.has(key);
 }
 let fallback;
 function strongest(links){
  let best;
  for(const m of links){
   if(!m.v.t||m.origin||m.linked===false||!(m.score>0)||best&&m.score<=best.score)continue;
   if(!available(m.v)||!allowsSong(seed,m.v)||affinityOtherArtist&&!otherArtist(seed,m.v))continue;
   const comparison=m.criteria?m:match(seed,m.v);
   if(comparison.linked===false)continue;
   if(affinityOtherArtist||qualifies(comparison))best=m;
   else if(!fallback||m.score>fallback.score)fallback=m;
  }
  return best?.v;
 }
 // Nunca se recicla una canción para prolongar una rama agotada.
 const local=strongest(direct);
 if(local)return local;
 if(affinityOtherArtist){
  // El primer corte de related reserva una sola pista por álbum. En una
  // recopilación otra pista del mismo disco puede tener un artista válido.
  function* catalog(){
   for(const a of albums)for(const t of a.tracks){
    if(t&&!/^(intro|skit|outro)\b/i.test(t))yield branchItem(a,t);
   }
  }
  return bestOtherArtist(seed,catalog(),available);
 }
 const visibleFallback=fallback;
 return strongest(related(seed,Math.max(32,albums.length)))??visibleFallback?.v??fallback?.v;
}
