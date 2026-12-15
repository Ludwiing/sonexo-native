// Una mezcla cambia la selección, nunca la puntuación del vínculo. Se evalúan
// pistas individuales para poder descubrir más de una canción de cada álbum.
function shuffleAffinity(seed,current,seen,limit=8,random=Math.random,extra=[]){
 if(!seed?.t||!(limit>0))return [];
 const excluded=new Set([affinityKey(seed)]),visible=new Map(),candidates=new Map();
 for(const row of current){
  const key=affinityKey(row.v);
  if(row.origin)excluded.add(key);
  else visible.set(key,keyOf(row.v));
 }
 function consider(v){
  if(!v?.t||/^(intro|skit|outro)\b/i.test(v.t)||v.a.id===seed.a.id)return;
  const title=affinityKey(v);
  if(excluded.has(title)||!allowsSong(seed,v))return;
  const score=linkedScore(seed,v);
  if(score>0&&score>(candidates.get(title)?.score??0))
   candidates.set(title,{v,key:keyOf(v),title,score,artist:clean(v.artist)});
 }
 // Las filas externas aportan grabaciones, no puntuaciones de otra escala.
 for(const row of extra)consider(row.v);
 for(const row of current)consider(row.v);
 // Catálogo incorporado más las últimas búsquedas. Acotar tanto los discos
 // vacíos como las pistas evita que el coste crezca con toda la sesión.
 function scan(a,budget){
  if(a.id===seed.a.id||clean(a.artist)===clean(seed.a.artist)&&clean(a.title)===clean(seed.a.title))return 0;
  const count=Math.min(a.tracks.length,budget);
  for(let i=0;i<count;i++)consider(branchItem(a,a.tracks[i]));
  return count;
 }
 for(const a of SEED)scan(a,a.tracks.length);
 let budget=1600;
 for(let i=albums.length-1;i>=SEED.length&&budget>0;i--)budget-=1+scan(albums[i],budget);

 const strongest=(a,b)=>b.score-a.score;
 const choices=[...candidates.values()].filter(c=>!visible.has(c.title)).sort(strongest);
 if(!choices.length)return [];
 // La referencia es el último puesto de la primera tanda, no una única
 // coincidencia excepcional. Mantener la mezcla entre vecinos comparables.
 const floor=choices[Math.min(limit,choices.length)-1].score*.7;
 const pool=choices.slice(0,limit*8).filter(c=>c.score>=floor);
 const fresh=pool.filter(c=>!seen.has(c.key));
 const selected=[],artists=new Map();
 function pick(rows){
  // Sorteo sin reemplazo. Una repetición de artista pierde prioridad, sin
  // eliminar los géneros en los que solo hay uno o dos artistas disponibles.
  while(rows.length&&selected.length<limit){
   let best=Infinity,index=0;
   for(let i=0;i<rows.length;i++){
    const {score,artist}=rows[i],uses=artists.get(artist)||0;
    const rank=-Math.log1p(-random())*(1+2*uses)**2/score**3;
    if(rank<best){index=i;best=rank}
   }
   const [next]=rows.splice(index,1);
   artists.set(next.artist,(artists.get(next.artist)||0)+1);
   selected.push(next);
  }
 }
 pick(fresh);
 if(selected.length<limit&&selected.length<pool.length){
  pick(pool.filter(c=>seen.has(c.key)));
  seen.clear();
 }
 // Si solo hay unas pocas alternativas, conservar parte de la vista evita
 // dejar una sola rama en el mapa. El origen se añade fuera de esta función.
 if(selected.length<limit)pick([...candidates.values()].filter(c=>visible.has(c.title)));
 for(const key of visible.values())seen.add(key);
 for(const c of selected)seen.add(c.key);
 return selected.sort(strongest).map(c=>match(seed,c.v));
}
