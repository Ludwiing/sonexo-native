// El origen puede volver a aparecer al consultar el catálogo, incluso con otro ID.
function nextInLoop(seed,visited,missing,direct=[]){
 const excluded=new Set([affinityKey(seed)]);
 for(const row of direct)if(row.origin)excluded.add(affinityKey(row.v));
 let fallback;
 function strongest(links){
  let best;
  for(const m of links){
   if(!m.v.t||m.origin||m.linked===false||!(m.score>0)||best&&m.score<=best.score)continue;
   const key=keyOf(m.v);
   if(excluded.has(affinityKey(m.v))||visited.has(key)||missing.has(key)||!allowsSong(seed,m.v))continue;
   const comparison=m.criteria?m:match(seed,m.v);
   if(comparison.linked===false)continue;
   if(qualifies(comparison))best=m;
   else if(!fallback||m.score>fallback.score)fallback=m;
  }
  return best?.v;
 }
 // Nunca se recicla una canción para prolongar una rama agotada.
 const local=strongest(direct);
 if(local)return local;
 const visibleFallback=fallback;
 return strongest(related(seed,Math.max(32,albums.length)))??visibleFallback?.v??fallback?.v;
}
