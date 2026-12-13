function overlap(a,b){return a.filter(t=>b.includes(t))}
const defaultWeights={style:75,genre:55,tempo:42,lyrics:35,era:23,chords:24,progression:36,structure:22};
let weights={...defaultWeights,...read('weights',{})};
function traits(v){
 if(v.features)return v.features;
 const genre=musicalGenres(v.a).map(clean);
 const themes=lyricalThemes(v.a,v.t);
 const tags=v.a.tags.filter(t=>t&&t!=='otros'&&!genre.includes(clean(t)));
 return v.features={genre,themes,tags,who:clean(v.artist)};
}
const dice=(a,b,common)=>a.length&&b.length?2*common.length/(a.length+b.length):null;
// Una misma escala en la red y el comparador. Si faltan datos se excluye
// el criterio tanto del numerador como del denominador.
function match(v,w,details=false,words=null){
 if(!details&&v.t&&w.t&&keyOf(v)===keyOf(w))return {v:w,score:0,linked:false,reasons:[]};
 const a=traits(v),b=traits(w),same=a.who===b.who;
 const tags=overlap(a.tags,b.tags),specific=overlap(v.profile,w.profile);
 const styles=dice(a.tags,b.tags,tags),instrument=dice(v.profile,w.profile,specific);
 const style=styles==null?instrument:instrument==null?styles:styles*.53+instrument*.47;
 const genre=overlap(a.genre,b.genre),themes=overlap(a.themes,b.themes);
 const displayGenre=()=>musicalGenres(v.a).filter(tag=>genre.includes(clean(tag)));
 const lyric=words??dice(a.themes,b.themes,themes);
 const years=v.a.year&&w.a.year?Math.abs(v.a.year-w.a.year):null;
 const dt=v.bpm&&w.bpm?Math.abs(v.bpm-w.bpm):null;
 const musical=harmony.compare(v,w);
 const values={
  style:style==null?null:style*.9+(same?.1:0),
  genre:dice(a.genre,b.genre,genre),
  tempo:dt===null?null:Math.exp(-dt/15),
  era:years===null?null:Math.max(0,1-years/24),
  lyrics:lyric,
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
 const aligned=chordMatch||progressionMatch||formMatch||weights.style&&(tags.length||specific.length||same&&style!=null)
  ||weights.genre&&genre.length||weights.lyrics&&themes.length
  ||weights.tempo&&dt!==null&&dt<=10||weights.era&&years!==null&&years<=5&&!(weights.style||weights.lyrics||weights.genre);
 const reasons=[];
 if(aligned||details){
  if(progressionMatch)reasons.push(values.progression===1?'misma progresión':'progresión similar');
  if(chordMatch)reasons.push(values.chords===1?'misma secuencia de acordes':'acordes similares');
  if(formMatch)reasons.push(values.structure===1?'misma estructura':'estructura similar');
  if(weights.style)reasons.push(...specific);
  if(weights.genre)reasons.push(...displayGenre());
  if(weights.lyrics&&words==null)for(const t of themes)reasons.push('letra · '+t);
  if(weights.tempo&&dt!==null&&dt<=10)reasons.push(w.bpm+' BPM');
  if(weights.style){reasons.push(...tags);if(same)reasons.push('mismo artista')}
  if(weights.era&&years!==null&&years<=5)reasons.push('época cercana');
 }
 const result={v:w,score,reasons,linked:!!(score>0&&aligned)};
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
