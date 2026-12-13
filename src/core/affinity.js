const defaultWeights={style:75,genre:55,tempo:42,lyrics:35,era:23,chords:24,progression:36,structure:22};
let weights={...defaultWeights,...read('weights',{})};
const criterionLabels={style:'Estilo e instrumentos',genre:'Género',lyrics:'Temas de la letra',tempo:'Ritmo y tempo',era:'Época',chords:'Secuencia de acordes',progression:'Progresión armónica',structure:'Estructura'};
// El porcentaje mide similitud. Para destacar una relación también se exige
// evidencia de dos dimensiones diferentes, aunque una sola alcance el 100 %.
function qualifies(row){
 return row?.criteria?.length>=2&&row.linked!==false&&row.score>0&&!row.number;
}
function traits(v){
 if(v.features)return v.features;
 const genre=musicalGenres(v.a).map(clean);
 const themes=lyricalThemes(v.a,v.t);
 const tags=v.a.tags.filter(t=>t&&t!=='otros'&&!genre.includes(clean(t)));
 return v.features={genre,themes,tags,who:clean(v.artist)};
}
function dice(a,b,common){
 if(!a.length||!b.length)return null;
 let count=0;
 for(const tag of a)if(b.includes(tag)){
  count++;
  if(common)common.push(tag);
 }
 return 2*count/(a.length+b.length);
}
// Una misma escala en la red y el comparador. Si faltan datos se excluye
// el criterio tanto del numerador como del denominador.
function match(v,w,details=false,words=null){
 return evaluateMatch(v,w,details,words,false);
}
// Para ordenar miles de candidatos solo se necesita la puntuación de
// los vínculos válidos. Reservar listas y explicaciones para los elegidos.
function linkedScore(v,w){
 return evaluateMatch(v,w,false,null,true);
}
function evaluateMatch(v,w,details,words,scoreOnly){
 if(!details&&v.t&&w.t&&keyOf(v)===keyOf(w))return scoreOnly?0:{v:w,score:0,linked:false,reasons:[],criteria:[]};
 const a=traits(v),b=traits(w),same=a.who===b.who;
 const tags=scoreOnly?null:[],specific=scoreOnly?null:[];
 const styles=dice(a.tags,b.tags,tags),instrument=dice(v.profile,w.profile,specific);
 const style=styles==null?instrument:instrument==null?styles:styles*.53+instrument*.47;
 const genre=scoreOnly?null:[],themes=scoreOnly?null:[];
 const themeSimilarity=dice(a.themes,b.themes,themes);
 const years=v.a.year&&w.a.year?Math.abs(v.a.year-w.a.year):null;
 const dt=v.bpm&&w.bpm?Math.abs(v.bpm-w.bpm):null;
 const musical=harmony.compare(v,w);
 const values={
  style:style==null?null:style*.9+(same?.1:0),
  genre:dice(a.genre,b.genre,genre),
  tempo:dt===null?null:Math.exp(-dt/15),
  era:years===null?null:Math.max(0,1-years/24),
  lyrics:words??themeSimilarity,
  chords:musical.chords,progression:musical.progression,structure:musical.structure
 };
 let sum=0,mass=0;
 for(const k in values){
  if(values[k]==null||!weights[k])continue;
  sum+=weights[k]*values[k];mass+=weights[k];
 }
 const score=mass?24*sum/mass:0;
 const chordMatch=weights.chords&&values.chords>=.5;
 const progressionMatch=weights.progression&&values.progression>=.5;
 const formMatch=weights.structure&&values.structure>=.6;
 const styleMatch=weights.style&&(styles>0||instrument>0);
 const genreMatch=weights.genre&&values.genre>0;
 const lyricsMatch=weights.lyrics&&(words==null?themeSimilarity>0:words>=.4);
 const tempoMatch=weights.tempo&&dt!==null&&dt<=10;
 const eraMatch=weights.era&&years!==null&&years<=5;
 const aligned=chordMatch||progressionMatch||formMatch||styleMatch||genreMatch||lyricsMatch||tempoMatch
  ||weights.style&&same&&style!=null||eraMatch&&!(weights.style||weights.lyrics||weights.genre);
 if(scoreOnly)return score>0&&aligned?score:0;
 const displayGenre=()=>musicalGenres(v.a).filter(tag=>genre.includes(clean(tag)));
 // Contar una sola vez cada control activo. Ni el artista ni los nombres
 // de proveedores son pruebas adicionales de similitud musical.
 const criteria=[];
 if(styleMatch)criteria.push('style');
 if(genreMatch)criteria.push('genre');
 if(lyricsMatch)criteria.push('lyrics');
 if(tempoMatch)criteria.push('tempo');
 if(eraMatch)criteria.push('era');
 if(chordMatch)criteria.push('chords');
 if(progressionMatch)criteria.push('progression');
 if(formMatch)criteria.push('structure');
 const reasons=[];
 if(aligned||details){
  if(progressionMatch)reasons.push(values.progression===1?'misma progresión':'progresión similar');
  if(chordMatch)reasons.push(values.chords===1?'misma secuencia de acordes':'acordes similares');
  if(formMatch)reasons.push(values.structure===1?'misma estructura':'estructura similar');
  if(weights.style)reasons.push(...specific);
  if(weights.genre)reasons.push(...displayGenre());
  if(weights.lyrics&&words==null)for(const t of themes)reasons.push('letra · '+t);
  if(tempoMatch)reasons.push(w.bpm+' BPM');
  if(weights.style){reasons.push(...tags);if(same)reasons.push('mismo artista')}
  if(eraMatch)reasons.push('época cercana');
 }
 const result={v:w,score,reasons,criteria,linked:!!(score>0&&aligned)};
 if(details)Object.assign(result,{values,mass,tags,specific,genre:displayGenre(),themes,percent:mass?Math.round(100*sum/mass):null});
 return result;
}
const neighborsCache=new Map();
function related(v,max=8){
 const k=[v.id,...Object.values(weights),albums.length].join('|');
 if(albums.length>100)return rankNeighbors(v,max);
 if(neighborsCache.size>500)neighborsCache.clear();
 if(!neighborsCache.has(k))neighborsCache.set(k,rankNeighbors(v,albums.length));
 return neighborsCache.get(k).slice(0,max);
}
function rankNeighbors(v,max){
 const choices=[];
 for(const a of albums){
  if(a===v.a || (clean(a.title)===clean(v.a.title)&&clean(a.artist)===clean(v.a.artist)))continue;
  if(!v.t)choices.push(match(v,item(a)));
  else{
   const tracks=a.tracks.filter(t=>!/^(intro|skit|outro)\b/i.test(t)).map(t=>match(v,item(a,t)));
   tracks.sort((a,b)=>Number(b.linked)-Number(a.linked)||b.score-a.score);
   if(tracks.length)choices.push(tracks[0]);
  }
 }
 const sorted=choices.filter(m=>m.linked).sort((a,b)=>b.score-a.score),seen=new Set(),r=[],rest=[];
 for(const m of sorted){
  let artist=clean(m.v.a.artist);
  if(seen.has(artist)){rest.push(m);continue}
  r.push(m);seen.add(artist);
 }
 if(v.t&&v.a.i==null&&r.length<4){
  const siblings=v.a.tracks.map(t=>item(v.a,t)).filter(u=>keyOf(u)!==keyOf(v)).slice(0,3).map(u=>({...match(v,u),reasons:['mismo álbum']}));
  rest.push(...siblings.filter(m=>m.linked));
 }
 const seenTitles=new Set([keyOf(v)]);
 return r.concat(rest).filter(({v:other})=>{
  const key=keyOf(other);
  if(seenTitles.has(key))return false;
  seenTitles.add(key);return true;
 }).slice(0,max);
}
