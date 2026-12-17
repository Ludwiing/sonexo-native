const defaultWeights={style:95,genre:90,tempo:60,lyrics:20,era:8,chords:30,progression:75,structure:18};
function initialWeights(){
 const previous={style:75,genre:55,tempo:42,lyrics:35,era:23,chords:24,progression:36,structure:22};
 const saved=read('weights',{});
 const keys=Object.keys(previous);
 if(Object.keys(saved).length===keys.length&&keys.every(k=>saved[k]===previous[k])){
  save('weights',defaultWeights);
  return {...defaultWeights};
 }
 return {...defaultWeights,...saved};
}
let weights=initialWeights();
// Este filtro decide qué canciones se pueden recomendar. No añade puntos
// al comparar dos obras ni altera el idioma de la interfaz o la búsqueda.
const songFilters=['any','same','es','en','es-en'];
function validSongFilter(value){return songFilters.includes(value)?value:'any'}
let affinityLanguage=validSongFilter(read('affinityLanguage','any'));
// Solo restringir los saltos automáticos. Conservar las portadas, las
// búsquedas y los porcentajes de la comparación manual.
let affinityOtherArtist=read('affinityOtherArtist',false)===true;
function otherArtist(seed,v){
 const from=primaryArtistKey(seed),to=primaryArtistKey(v);
 return !!(from&&to&&from!==to);
}
// Comparar con la pista que suena, incluso cuando una luna pertenece a
// otro planeta. Una sola pasada, sin ordenar ni guardar una matriz.
function bestOtherArtist(seed,songs,available){
 const left=prepareSong(seed);
 let best,highest=0;
 for(const v of songs){
  if(!otherArtist(seed,v)||!available(v))continue;
  const score=songScore(left,prepareSong(v));
  if(score>highest){highest=score;best=v}
 }
 return best;
}
function allowsSong(seed,v){
 if(!genreCompatible(seed,v))return false;
 if(affinityLanguage==='any')return true;
 // Para un álbum mixto basta una pista válida. Su ficha y su lista de
 // canciones siguen completas aunque se filtren las recomendaciones.
 if(!v.t)return !!v.a?.tracks?.some(t=>t&&allowsSong(seed,branchItem(v.a,t)));
 const lang=songLanguage(v,true);
 if(!lang||lang==='zxx')return false;
 if(affinityLanguage==='same'){
  if(seed.t)return songLanguage(seed,true)===lang;
  return !!seed.a?.tracks?.some(t=>t&&songLanguage(branchItem(seed.a,t),true)===lang);
 }
 return affinityLanguage==='es-en'?lang==='es'||lang==='en':lang===affinityLanguage;
}
const criterionLabels={
 get style(){return tr('Estilo e instrumentos','Style and instruments')},
 get genre(){return tr('Género','Genre')},
 get lyrics(){return tr('Letra','Lyrics')},
 get tempo(){return tr('Ritmo y tempo','Rhythm and tempo')},
 get era(){return tr('Época','Era')},
 get chords(){return tr('Secuencia de acordes','Chord sequence')},
 get progression(){return tr('Progresión armónica','Chord progression')},
 get structure(){return tr('Estructura','Structure')},
};
// El umbral se evalúa en match(), antes de incorporar puntuaciones externas.
// El proveedor puede usar otra escala, por ejemplo de 0 a 1.
function qualifies(row){
 return row?.starEligible===true&&row.criteria.length>=2&&row.linked!==false&&row.score>0&&!row.number;
}
// El metal y el rock comparten guitarras y a veces una categoría superior.
// En modo de alta afinidad de género un parentesco tan amplio no basta.
// Al bajar el control se vuelve a permitir explorar entre géneros.
const genericInstruments=new Set(['guitarras','guitarra','bajo','piano','percusión','sintetizadores']);
// Una etiqueta general de rock alternativo no equivale a compartir una
// escena concreta. Usar también las etiquetas de Apple y MusicBrainz.
const genreProfiles=new WeakMap();
function genreProfile(v){
 const a=v.a,recording=v.t&&(a.storeGenres||a.trackGenres)&&traits(v);
 const source=recording||a;
 if(!genreProfiles.has(source)){
  const labels=recording?[...recording.genre,...recording.tags.map(clean)]:[...musicalGenres(a),...(a.tags||[])].map(clean);
  const metal=labels.some(t=>/\b(?:metal(?:core)?|deathcore|djent|post hardcore|deathmetal|blackmetal|hardcore punk)\b/.test(t));
  const latinRock=labels.some(t=>/\b(?:rock latino|latin rock|rock en espanol|rock y alternativo|rock en tu idioma)\b/.test(t));
  genreProfiles.set(source,metal?'metal':latinRock?'latin-rock':'');
 }
 return genreProfiles.get(source);
}
function genreCompatible(v,w){
 return weights.genre<70||!v?.a||!w?.a||genreProfile(v)===genreProfile(w);
}
// El catálogo de Apple y el árbol de géneros usan nombres distintos
// para la misma familia. Conservar la etiqueta original en la ficha.
function affinityGenre(label){
 const key=clean(label);
 if(key==='tropical music'||/^salsa (?:(?:and|y) )?tropical$/.test(key))return 'musica tropical';
 if(key==='latin pop'||key==='pop in spanish'||key==='pop en espanol')return 'pop latino';
 if(key==='latin'||key==='latino'||key==='latin music')return 'musica latina';
 return key==='urbano latino'||key==='latin urban'?'musica urbana':key;
}
function traits(v){
 const a=v.a,title=v.t&&(a.storeGenres||a.trackGenres)?clean(v.t):'';
 const store=a.storeGenres?.[title],recording=a.trackGenres?.[title];
 if(v.features&&v.features.store===store&&v.features.recording===recording)return v.features;
 const labels=musicalGenres(a,v.t),genre=unique(labels.map(affinityGenre));
 const themes=lyricalThemes(a,v.t);
 // Las copias del historial pueden incluir etiquetas inferidas con reglas
 // antiguas. Recalcularlas desde la categoría publicada para esta pista.
 const inferred=a.origin==='apple'&&!a.profileGenres&&!!a.storeGenre;
 const styles=inferred?(typeof storeStyles==='function'?storeStyles(labels[0]):[]):a.tags;
 // En un disco mixto, los géneros de otras pistas tampoco cuentan como estilo.
 const excluded=v.t?[...genre,...musicalGenres(a).map(affinityGenre)]:genre;
 const tags=styles.filter(t=>t&&t!=='otros'&&!excluded.includes(affinityGenre(t)));
 const regional=genre.length===1&&genre[0]==='musica latina';
 return v.features={genre,themes,tags,regional,inferred,store,recording,who:clean(v.artist)};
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
 return evaluateMatch(v,w,'full',details,words);
}
// Para ordenar miles de candidatos solo se necesita la puntuación de
// los vínculos válidos. Reservar listas y explicaciones para los elegidos.
function linkedScore(v,w){
 return evaluateMatch(v,w,'score');
}
// Preparar una vez por tanda síncrona, sin guardar una matriz de parejas.
// Cada nueva tanda recoge los filtros, letras y fechas de ese momento.
function prepareSong(v){
 return {v,title:affinityKey(v),genre:weights.genre>=70?genreProfile(v):'',
  traits:traits(v),year:releaseYear(v.a,v.t),
  lyrics:weights.lyrics&&typeof lyricVector==='function'?lyricVector(v):null};
}
function songScore(left,right,filter=true){
 if(left.title===right.title||left.genre!==right.genre||
    filter&&affinityLanguage!=='any'&&!allowsSong(left.v,right.v))return 0;
 return evaluateMatch(left.v,right.v,'score',false,null,left,right);
}
function evaluateMatch(v,w,mode,details=false,words=null,left=null,right=null){
 const scoreOnly=mode==='score',ranking=mode==='rank',brief=scoreOnly||ranking;
 if(!left&&!details&&v.t&&w.t&&affinityKey(v)===affinityKey(w))return brief?0:{v:w,score:0,linked:false,reasons:[],criteria:[],starEligible:false};
 const a=left?left.traits:traits(v),b=right?right.traits:traits(w),same=a.who===b.who;
 const tags=brief?null:[],specific=brief?null:[];
 const styles=dice(a.tags,b.tags,tags),instrument=dice(v.profile,w.profile,specific);
 // Si solo una pista tiene ficha instrumental, el estilo de todo el álbum
 // aporta menos evidencia que una comparación entre dos fichas de pista.
 const partial=!!v.profile.length!==!!w.profile.length;
 const style=styles==null?instrument:instrument==null?styles*(partial?.65:1):styles*.53+instrument*.47;
 const genre=brief?null:[],themes=brief?null:[];
 const themeSimilarity=dice(a.themes,b.themes,themes);
 // Los textos manuales tienen prioridad. El perfil descargado sustituye
 // las etiquetas únicamente si hay análisis de las dos grabaciones.
 const measured=left?(left.lyrics&&right.lyrics?compareLyricVectors(left.lyrics,right.lyrics):null):
  words==null&&v.t&&w.t&&(details||weights.lyrics)&&typeof compareLyrics==='function'
  ?compareLyrics(v,w):null;
 words??=measured;
 const yearV=left?left.year:releaseYear(v.a,v.t),yearW=right?right.year:releaseYear(w.a,w.t);
 const years=yearV&&yearW?Math.abs(yearV-yearW):null;
 const dt=v.bpm&&w.bpm?Math.abs(v.bpm-w.bpm):null;
 const musical=harmony.compare(v,w);
 let styleValue=style==null?null:style*.9+(same?.1:0);
 const genreValue=dice(a.genre,b.genre,genre);
 const lyricValue=words??themeSimilarity;
 // Una etiqueta genérica inferida de la tienda no basta por sí sola para
 // conectar géneros diferentes. El comparador conserva su aporte reducido.
 const inferred=a.inferred||b.inferred;
 const genericStyle=weights.genre>=70&&genreValue===0&&styles>0&&!(instrument>0)&&!same&&
    !a.tags.some(t=>b.tags.includes(t)&&!genericInstruments.has(t)&&!(inferred&&t==='tropical'));
 if(genericStyle)styleValue*=.25;
 const chordMatch=weights.chords&&musical.chords>=.5;
 const progressionMatch=weights.progression&&musical.progression>=.5;
 const formMatch=weights.structure&&musical.structure>=.6;
 const styleMatch=weights.style&&(styles>0||instrument>0)&&!(inferred&&genericStyle);
 const genreMatch=weights.genre&&genreValue>0;
 const lyricsMatch=weights.lyrics&&(words==null?themeSimilarity>0:words>=.4);
 const tempoMatch=weights.tempo&&dt!==null&&dt<=10;
 const eraMatch=weights.era&&years!==null&&years<=5;
 // Con el filtro de género alto, «Latin» por sí solo no vincula artistas.
 const regionalOnly=weights.genre>=70&&!same&&(a.regional||b.regional);
 const aligned=(left!==null||genreCompatible(v,w))&&(chordMatch||progressionMatch||formMatch||styleMatch||genreMatch&&!regionalOnly||lyricsMatch||tempoMatch
  ||weights.style&&same&&style!=null||eraMatch&&!(weights.style||weights.lyrics||weights.genre));
 // Descartar vínculos imposibles antes de calcular los pesos. El objeto
 // con los ocho valores solo se necesita al abrir la comparación detallada.
 if(brief&&!aligned)return 0;
 const tempoValue=dt===null?null:Math.exp(-dt/15);
 const eraValue=years===null?null:Math.max(0,1-years/24);
 let sum=0,mass=0;
 function weigh(weight,value){
  if(weight&&value!=null){sum+=weight*value;mass+=weight}
 }
 weigh(weights.style,styleValue);
 weigh(weights.genre,genreValue);
 weigh(weights.tempo,tempoValue);
 weigh(weights.era,eraValue);
 weigh(weights.lyrics,lyricValue);
 weigh(weights.chords,musical.chords);
 weigh(weights.progression,musical.progression);
 weigh(weights.structure,musical.structure);
 const score=mass?24*sum/mass:0;
 if(scoreOnly)return score>0?score:0;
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
 // Dos coincidencias musicales activas, al menos una sólida. El año puede
 // ordenar resultados, pero nunca convierte por sí solo un parecido en estrella.
 const musicalCount=criteria.length-(eraMatch?1:0);
 const harmonic=chordMatch||progressionMatch;
 const strong=harmonic||styleMatch&&styleValue>=.4||genreMatch&&genreValue>=.5;
 // Al comparar pistas no basta con heredar el estilo y el género del álbum.
 // Respetar también a quien solo habilitó esos dos controles en los ajustes.
 const needsTrack=v.t&&w.t&&(weights.tempo||weights.lyrics||weights.chords||weights.progression||weights.structure);
 const trackSignal=harmonic||tempoMatch||styleMatch&&instrument>0||lyricsMatch&&lyricValue>=.25||formMatch&&musical.structure>=.8;
 // Dos lanzamientos externos pueden carecer de fichas de grabación. Si
 // coinciden de forma sólida en dos dimensiones, señalar que la evidencia
 // viene del catálogo. Nunca contar la época como segundo criterio musical.
 const catalogOnly=!!(needsTrack&&!trackSignal&&v.a.i==null&&w.a.i==null&&v.a.id!==w.a.id&&
  !v.profile.length&&!w.profile.length&&dt===null&&musical.chords==null&&musical.progression==null&&musical.structure==null&&
  styleMatch&&genreMatch&&styleValue>=.75&&genreValue>=.75&&score>=24*.8);
 const starEligible=!!(aligned&&score>=24*.5&&musicalCount>=2&&strong&&(!needsTrack||trackSignal||catalogOnly));
 // Solo las recomendaciones elegidas necesitan sus explicaciones.
 if(ranking)return score>0?{v:w,score,starEligible,linked:true}:null;
 const displayGenre=()=>musicalGenres(v.a,v.t).filter(tag=>genre.includes(affinityGenre(tag)));
 const reasons=[];
 if(aligned||details){
  if(progressionMatch)reasons.push(musical.progression===1?'misma progresión':'progresión similar');
  if(chordMatch)reasons.push(musical.chords===1?'misma secuencia de acordes':'acordes similares');
  if(formMatch)reasons.push(musical.structure===1?'misma estructura':'estructura similar');
  if(weights.style)reasons.push(...specific);
  if(weights.genre)reasons.push(...displayGenre());
  if(weights.lyrics&&words==null)for(const t of themes)reasons.push('letra · '+t);
  if(tempoMatch)reasons.push(w.bpm+' BPM');
  if(weights.style){reasons.push(...tags);if(same)reasons.push('mismo artista')}
  if(eraMatch)reasons.push('época cercana');
 }
 const result={v:w,score,reasons,criteria,starEligible,linked:!!(score>0&&aligned)};
 if(catalogOnly)result.catalogOnly=true;
 if(measured!=null)result.lyricScore=measured;
 if(details)Object.assign(result,{values:{style:styleValue,genre:genreValue,tempo:tempoValue,era:eraValue,
  lyrics:lyricValue,chords:musical.chords,progression:musical.progression,structure:musical.structure},mass,tags,specific,genre:displayGenre(),themes,percent:mass?Math.round(100*sum/mass):null});
 return result;
}
const neighborsCache=new Map();
function related(v,max=8){
 const k=[v.id,affinityLanguage,...Object.values(weights),albums.length,typeof lyricRevision==='function'?lyricRevision():0].join('|');
 // Las pistas de un álbum externo se pueden completar tras su primera vista.
 if(albums.length>100||!v.t&&affinityLanguage!=='any')return rankNeighbors(v,max);
 if(neighborsCache.size>500)neighborsCache.clear();
 if(!neighborsCache.has(k))neighborsCache.set(k,rankNeighbors(v,Math.max(8,albums.length)));
 return neighborsCache.get(k).slice(0,max);
}
function rankNeighbors(v,max,eligible=null){
 const choices=[],reserve=[];
 // Elegir antes de recortar por álbum, para que una coincidencia con menos
 // datos no esconda a otra canción del mismo disco que sí cumple la regla.
 const bestFirst=(a,b)=>Number(b.linked)-Number(a.linked)||Number(b.starEligible)-Number(a.starEligible)||b.score-a.score;
 for(const a of albums){
  if(a===v.a || (clean(a.title)===clean(v.a.title)&&clean(a.artist)===clean(v.a.artist)))continue;
  if(!v.t){
   const album=item(a);
   if(allowsSong(v,album))choices.push(match(v,album));
  }
  else{
   const tracks=[];
   for(const t of a.tracks){
    if(/^(intro|skit|outro)\b/i.test(t))continue;
    const u=branchItem(a,t);
    if((eligible&&!eligible(u))||!allowsSong(v,u))continue;
    const candidate=evaluateMatch(v,u,'rank');
    if(candidate)tracks.push(candidate);
   }
   tracks.sort(bestFirst);
   if(tracks.length)choices.push(tracks[0]);
   if(tracks.length>1)reserve.push(tracks);
  }
 }
 const sorted=choices.filter(m=>m.linked).sort(bestFirst),seen=new Set(),r=[],rest=[];
 const seenTitles=new Set([affinityKey(v)]);
 for(const m of sorted){
  const key=affinityKey(m.v);
  if(seenTitles.has(key))continue;
  seenTitles.add(key);
  const artist=clean(m.v.a.artist);
  if(seen.has(artist)){rest.push(m);continue}
  r.push(m);seen.add(artist);
 }
 const extra=[];
 function append(row){
  const key=affinityKey(row.v);
  if(seenTitles.has(key))return false;
  seenTitles.add(key);extra.push(row);return true;
 }
 // Tras diversificar artistas, comparar las alternativas de otros discos
 // con las de los mismos artistas antes de llenar el mapa con vínculos débiles.
 const target=Math.min(8,max);
 for(let i=1;r.length+extra.length<target&&reserve.length;i++){
  const round=reserve.map(tracks=>tracks[i]).filter(Boolean);
  if(!round.length)break;
  for(const m of round.sort(bestFirst))if(append(m)&&r.length+extra.length>=target)break;
 }
 if(v.t&&(v.a.i==null||genreProfile(v))&&r.length<4&&r.length+rest.length+extra.length<target){
  let count=0;
  for(const t of v.a.tracks){
   const u=item(v.a,t);
   if((eligible&&!eligible(u))||!allowsSong(v,u))continue;
   const m=match(v,u);
   if(m.linked&&append({...m,reasons:['mismo álbum']})&&++count===3)break;
  }
 }
 const selected=r.concat(rest.concat(extra).sort(bestFirst)).slice(0,max);
 return v.t?selected.map(row=>row.reasons?row:match(v,row.v)):selected;
}
