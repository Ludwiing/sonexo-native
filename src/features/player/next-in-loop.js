// El origen puede volver a aparecer al consultar el catálogo, incluso con otro ID.
function nextInLoop(seed,visited,missing,direct=[]){
 const excluded=new Set([keyOf(seed)]);
 for(const row of direct)if(row.origin)excluded.add(keyOf(row.v));
 function strongest(links){
  let best;
  for(const m of links){
   if(!m.v.t||m.origin||m.linked===false||!(m.score>0)||best&&m.score<=best.score)continue;
   const key=keyOf(m.v);
   if(!excluded.has(key)&&!visited.has(key)&&!missing.has(key))best=m;
  }
  return best?.v;
 }
 // Nunca se recicla una canción para prolongar una rama agotada.
 return strongest(direct)??strongest(related(seed,Math.max(32,albums.length)));
}
