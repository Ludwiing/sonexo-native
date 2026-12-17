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
  // Conservar los contadores recurrentes mientras se acumulan escuchas.
  // La aparición en el mapa se decide por separado en orbitRanking.
  let occasional=0;
  row.orbit=rest.filter(r=>r.liked||r.plays+r.searches>=3||++occasional<=160);
 }
 row.orbitIds=[...(row.orbitIds||[]).slice(-63),id];
 return true;
}

function savedLibraryRows(entries,bookmarks){
 const songs=orbitRanking(entries.filter(r=>r.liked),bookmarks);
 const marked=new Map(songs.filter(r=>r.bookmark).map(r=>[r.bookmark,r]));
 return bookmarks.map(v=>v.t?marked.get(v):{v,bookmark:v}).filter(Boolean)
  .concat(songs.filter(r=>!r.bookmark));
}

// Los recuentos crecen de forma logarítmica. Un «Me gusta» tiene peso
// inmediato y una escucha cuenta más que elegir un resultado.
function orbitRanking(entries,bookmarks=[]){
 // Los marcadores de canciones participan sin modificar los Me gusta
 // ni crear entradas de actividad. Los álbumes quedan en Guardados.
 const library=new Map(entries.map(r=>[r.key,r]));
 for(const v of bookmarks){
  if(!v?.t)continue;
  const track=galaxies.encodeTrack(v);
  const key=orbitEntry(entries,keyOf(v),track)?.key||keyOf(v);
  if(library.get(key)?.bookmark)continue;
  const row=library.get(key)||{key,track,liked:false,plays:0,searches:0};
  library.set(key,{...row,bookmark:v});
 }
 const ranked=[];
 for(const record of library.values()){
  const {track,liked,plays=0,searches=0,bookmark}=record;
  // Las búsquedas influyen en el orden, pero solo las escuchas dan
  // entrada automática a una canción sin corazón ni marcador.
  if(!liked&&!bookmark&&plays<21)continue;
  if(!bookmark&&!galaxies.validTrack(track))continue;
  const score=(liked?6:bookmark?3:0)+2*Math.log2(1+plays)+Math.log2(1+searches);
  ranked.push({...record,v:bookmark||galaxies.decodeTrack(track),score});
 }
 return ranked.sort((a,b)=>b.score-a.score);
}

// La puntuación separa los gustos más marcados. Reservar también espacio
// por posición mantiene órbitas distintas incluso al empatar en puntos.
function orbitRadii(rows){
 if(rows.length<2)return rows.map(()=>.88);
 const top=rows[0].score,range=top-rows.at(-1).score;
 return rows.map(({score},i)=>{
  const loss=range?(top-score)/range:i/(rows.length-1);
  const base=i<8?.70+.38*i/Math.min(7,rows.length-1):1.42+.36*(Math.sqrt(i)-Math.sqrt(8));
  return base+.16*loss;
 });
}

// Los lazos azules miden el parecido musical, independientemente del
// puesto personal. En la vista general se priorizan los más fuertes.
const minOrbitAffinity=3.2;
function orbitBonds(rows,focus=-1){
 const saved=rows.map((row,i)=>row.imported||row.liked||row.bookmark?i:-1).filter(i=>i>=0);
 // Las guardadas conservan sus lazos aunque el filtro de idioma cambie.
 const candidates=[],profiles=[];
 const profile=i=>profiles[i]??=prepareSong(rows[i].v);
 function compare(i,j){
  const score=songScore(profile(i),profile(j),false);
  if(score>=minOrbitAffinity)candidates.push({i,j,score});
 }
 if(focus>=0){
  if(saved.includes(focus))for(const i of saved)if(i!==focus)compare(Math.min(i,focus),Math.max(i,focus));
  return candidates;
 }
 // Limitar el trabajo al abrir colecciones grandes. Al enfocar una
 // canción se comprueban siempre todas sus relaciones, aun las lejanas.
 for(let a=0;a<saved.length;a++){
  for(let b=a+1;b<saved.length&&(a<8||b-a<=48);b++)compare(saved[a],saved[b]);
 }
 const degree=new Uint8Array(rows.length);
 return candidates.sort((a,b)=>b.score-a.score).filter(({i,j})=>{
  if(degree[i]>=2||degree[j]>=2)return false;
  degree[i]++;degree[j]++;
  return true;
 });
}

// Usar los mismos enlaces que dibuja la vista. Las posiciones del ranking
// pueden cambiar al registrar una escucha, las claves musicales no.
function orbitLoopRoute(groups,bonds,systems){
 const centers=groups.map(g=>keyOf(g.v)),songs=new Map(),neighbors=new Map(),outerKeys=new Set();
 function add(v){
  const key=keyOf(v);
  if(!songs.has(key)){songs.set(key,v);neighbors.set(key,[])}
  return key;
 }
 function connect(a,b,score){
  neighbors.get(a).push({key:b,score});
  neighbors.get(b).push({key:a,score});
 }
 for(const group of groups)add(group.v);
 for(const {i,j,score} of bonds)connect(centers[i],centers[j],score);
 for(const [i,{near,outer}] of systems){
  for(const row of near.concat(outer))connect(row.from?keyOf(row.from.v):centers[i],add(row.v),row.score);
  for(const row of outer)outerKeys.add(keyOf(row.v));
 }
 for(const links of neighbors.values())links.sort((a,b)=>b.score-a.score);
 function start(current){
  return current?.t&&songs.has(keyOf(current))?current:groups[0]?.v;
 }
 function next(seed,visited,missing){
  const origin=keyOf(seed),pending=[origin],seen=new Set(pending);
  const fresh=key=>key!==origin&&!visited.has(key)&&!missing.has(key);
  if(affinityOtherArtist)return bestOtherArtist(seed,songs.values(),v=>fresh(keyOf(v)));
  // Las canciones guardadas siguen visibles aunque el idioma las descarte.
  const playable=key=>fresh(key)&&(affinityLanguage==='any'||allowsSong(seed,songs.get(key)));
  let outer;
  // Desde una luna se puede regresar por su planeta y salir por otro
  // trazo sin tener que volver a reproducir el planeta intermedio.
  for(const key of pending){
   for(const edge of neighbors.get(key)||[]){
    if(seen.has(edge.key))continue;
    seen.add(edge.key);
    // Las ramas lejanas solo aparecen al alejar la cámara. Agotar primero
    // los lazos y las lunas que se ven a la escala inicial.
    if(outerKeys.has(edge.key)){
     if(playable(edge.key))outer??=songs.get(edge.key);
     else pending.push(edge.key);
     continue;
    }
    if(playable(edge.key))return songs.get(edge.key);
    pending.push(edge.key);
   }
  }
  // El sol conecta también grupos sin lazos azules entre sí.
  const other=centers.find(playable);
  if(other)return songs.get(other);
  for(const key of centers)for(const edge of neighbors.get(key)){
   if(!playable(edge.key))continue;
   if(!outerKeys.has(edge.key))return songs.get(edge.key);
   outer??=songs.get(edge.key);
  }
  if(outer)return outer;
  // También puede quedar una rama cuyo centro ya sonó o no está disponible.
  for(const key of outerKeys)if(playable(key))return songs.get(key);
 }
 return {start,next,centers:new Set(centers)};
}

// Todas las canciones pueden abrir la cola. Si hay alternativas, saltar
// la que abrió la cola anterior sin quitarla de las candidatas posteriores.
function orbitQueue(ranked,path,previous,random=Math.random){
 if(ranked.length<2)return ranked.map(row=>row.v);
 const rest=ranked.slice();
 const skip=previous?rest.findIndex(row=>keyOf(row.v)===previous):-1;
 let index=Math.floor(random()*(rest.length-(skip>=0?1:0)));
 if(skip>=0&&index>=skip)index++;
 const order=[rest.splice(index,1)[0].v];
 if(!path){
  // Ordenar tiempos exponenciales independientes equivale a sortear
  // sin reemplazo con peso proporcional a la puntuación personal.
  const picks=rest.map(({v,score})=>({v,time:-Math.log1p(-random())/score}));
  return order.concat(picks.sort((a,b)=>a.time-b.time).map(pick=>pick.v));
 }
 // Cada salto sortea entre las tres mejores conexiones que quedan.
 // Sin evidencia musical se vuelve a las preferencias del oyente.
 const profiles=new Map(ranked.map(({v})=>[v,prepareSong(v)]));
 while(rest.length){
  const from=profiles.get(order.at(-1)),links=[];
  // Mantener los tres primeros en orden estable, incluidos los empates.
  for(let i=0;i<rest.length;i++){
   const score=songScore(from,profiles.get(rest[i].v),false);
   if(!score||links.length===3&&score<=links[2].score)continue;
   let k=links.length;
   while(k>0&&links[k-1].score<score)k--;
   links.splice(k,0,{i,score});
   if(links.length>3)links.pop();
  }
  const choices=links.length?links:rest.slice(0,3).map(({score},i)=>({i,score}));
  let draw=random()*choices.reduce((sum,r)=>sum+r.score**2,0);
  const pick=choices.find(r=>(draw-=r.score**2)<=0)||choices.at(-1);
  order.push(rest.splice(pick.i,1)[0].v);
 }
 return order;
}

// El tipo del mapa cambia la agrupación visual, nunca la cola de audio.
function orbitGroups(kind,ranked,bookmarks=[]){
 if(kind==='songs')return ranked.map(row=>({...row,kind,name:row.v.title}));
 const groups=new Map();
 function add(key,name,row,v,entity){
  if(!key)return;
  let group=groups.get(key);
  if(!group){
   group={kind,key,name,entity,v,members:[],score:0};
   groups.set(key,group);
  }
  if(row){
   group.members.push(row);
   group.score+=row.score;
  }else group.score=Math.max(group.score,3);
 }
 if(kind==='albums'){
  for(const row of ranked){
   const album=item(row.v.a);
   add(keyOf(album),album.title,row,album);
  }
  for(const v of bookmarks)if(v&&!v.t)add(keyOf(v),v.title,null,v);
 }else{
  const songs=ranked.map(r=>r.v),bySong=new Map(ranked.map(r=>[r.v,r]));
  const tags=new Map(songs.map(v=>[keyOf(v),v.a.trackGenres?.[clean(v.t)]||[]]));
  const net=kind==='artists'?artistNetwork(songs):genreNetwork(songs,tags);
  const covered=new Set();
  for(const node of net.list)for(const v of node.tracks){
   covered.add(v);
   add(node.key,node.name,bySong.get(v),v,node);
  }
  for(const v of songs)if(!covered.has(v)){
   const name=kind==='artists'?v.artist:v.a.storeGenres?.[clean(v.t)]||musicalGenres(v.a)[0];
   if(name)add(clean(name),name,bySong.get(v),v,{key:clean(name),name});
  }
 }
 return [...groups.values()].sort((a,b)=>b.score-a.score);
}

// Una órbita por canción, también para marcadores y escuchas sin corazón.
// El mapa puede pedir solo los centros cercanos a la cámara. Excluir siempre
// la colección completa, incluidas otras ediciones de cada título.
function orbitSongSystems(groups,indices=groups.keys(),{discover=false,previous}={}){
 const systems=new Map(),sources=[];
 if(!groups.length)return systems;
 const personal=new Set(groups.map(g=>g.key)),seen=new Set(groups.map(g=>affinityKey(g.v)));
 const pool=[];
 function scan(a,limit){
  for(let i=0;i<Math.min(limit,a.tracks.length);i++){
   const t=a.tracks[i];
   if(!t||/^(intro|skit|outro)\b/i.test(t))continue;
   const v=branchItem(a,t),title=affinityKey(v),key=keyOf(v);
   if(!seen.has(title)&&!personal.has(key))pool.push({v,title,key});
  }
 }
 // El mismo presupuesto de catálogo reciente que las redes de géneros.
 for(const a of SEED)scan(a,a.tracks.length);
 let budget=1600;
 for(let i=albums.length-1;i>=SEED.length&&budget>0;i--){
  scan(albums[i],budget);
  budget-=1+albums[i].tracks.length;
 }
 // Una ampliación asíncrona del catálogo puede completar la elipse,
 // pero no desalojar una luna que el usuario ya está viendo.
 for(const parent of indices){
  const near=previous?.get(parent)?.near.slice()||[],outer=[];
  for(const row of near)seen.add(affinityKey(row.v));
  systems.set(parent,{near,outer});
 }
 function choicesFor(from){
  const options=[],left=prepareSong(from.v);
  for(const song of pool){
   if(seen.has(song.title))continue;
   const score=songScore(left,song.prepared??=prepareSong(song.v));
   if(score>=minOrbitAffinity)options.push({song,score});
  }
  // Intercalar discos antes de repetir una portada. En empate, favorecer
  // otra publicación frente a otra pista del propio álbum.
  const sameAlbum=o=>o.song.v.a.id===from.v.a.id;
  options.sort((a,b)=>b.score-a.score||sameAlbum(a)-sameAlbum(b));
  const covers=new Set(),first=[],rest=[];
  const cutoff=(options[0]?.score||0)*.4;
  for(const o of options){
   const album=o.song.v.a.id;
   (covers.has(album)||o.score<cutoff?rest:first).push(o);
   covers.add(album);
  }
  return first.concat(rest);
 }
 for(const [parent,{near,outer}] of systems){
  const from=groups[parent],source={parent,from,near,outer,choices:choicesFor(from),next:0};
  sources.push(source);
  if(!near.length)take(source,near);
 }
 // Repartir por rondas evita que una canción agote las afinidades de otro
 // centro del mismo estilo antes de que este reciba su primera sugerencia.
 function take(source,target){
  const {choices,parent,from}=source;
  while(source.next<choices.length){
   const {song:{v,title,key},score}=choices[source.next++];
   if(seen.has(title))continue;
   seen.add(title);
   const row={key,kind:'songs',v,name:v.title,from,parent,score};
   if(target===source.near&&!target.length){
    const {starEligible,criteria}=match(from.v,v);
    Object.assign(row,{best:true,starEligible,criteria});
   }
   target.push(row);
   return row;
  }
 }
 // Hasta tres planetas adicionales por escuchas o por un vínculo del 80 %.
 for(let round=1;round<8;round++)for(const source of sources){
  const {near,from}=source;
  const count=5+(from.plays>=5)+(from.plays>=21)+(near[0]?.score>=24*.8);
  if(round<count&&near.length<=round)take(source,near);
 }
 // Las historias planas solo admiten vínculos directos con su portada.
 if(!discover){
  let remaining=120;
  for(let round=0;round<48&&remaining;round++){
   const before=remaining;
   for(const source of sources){
    if(take(source,source.outer))remaining--;
    if(!remaining)break;
   }
   if(before===remaining)break;
  }
  return systems;
 }
 // Solo las favoritas originan galaxias. En una colección sin corazones
 // se puede seguir descubriendo música desde los demás centros personales.
 const liked=groups.some(g=>g.liked);
 let frontier=sources.filter(s=>!liked||s.from.liked),remaining=120;
 // parent conserva el índice de la raíz. from identifica la canción que
 // realmente se comparó, tanto en la ficha como en el recorrido de audio.
 for(let layer=1;layer<=5&&frontier.length&&remaining>=2;layer++){
  const next=[];
  const forks=frontier.length<=5?2:1;
  const moons=frontier.length>15?2:3;
  for(let fork=0;fork<forks;fork++)for(const source of frontier){
   if(remaining<2)break;
   const {parent,outer}=source;
   const center=take(source,outer);
   if(!center)continue;
   center.layer=layer;
   const child={parent,from:center,outer,choices:choicesFor(center),next:0};
   const moon=take(child,outer);
   if(!moon){
    // No dibujar un sistema vacío ni retener la canción para otras ramas.
    outer.pop();
    seen.delete(affinityKey(center.v));
    continue;
   }
   Object.assign(moon,{layer,satellite:true});
   next.push(child);
   remaining-=2;
  }
  for(let n=1;n<moons&&remaining;n++)for(const child of next){
   const moon=take(child,child.outer);
   if(moon){
    Object.assign(moon,{layer,satellite:true});
    if(!--remaining)break;
   }
  }
  frontier=next;
 }
 return systems;
}

function orbitDiscover(kind,groups,cap=8){
 const seen=new Set(groups.map(g=>g.key)),extra=[];
 const entities=kind==='genres'||kind==='artists';
 const net=entities&&musicNetwork(kind);
 const sources=groups.slice(0,8);
 for(const [parent,g] of sources.entries()){
  const choices=entities?net.neighbors(g.entity):related(g.v,14);
  const quota=Math.ceil(cap/sources.length);
  let count=0;
  for(const choice of choices){
   const {node,v}=choice;
   if(!node&&(!choice.linked||v.t))continue;
   const key=node?node.key:keyOf(v);
   if(seen.has(key))continue;
   seen.add(key);
   extra.push({key,kind,entity:node,v:node?node.tracks[0]:v,name:node?node.name:v.title,from:g,parent});
   if(extra.length>=cap)return extra;
   if(++count>=quota)break;
  }
 }
 return extra;
}

// Centrar en el espacio libre entre los controles, pero dibujar y admitir
// gestos en toda la ventana, incluso si el reproductor ocupa un lateral.
function orbitViewport({left,top,width:w,height:h},panX,panY,screenWidth,screenHeight){
 const x=left+w/2+panX,y=top+h/2+panY;
 return {w,h,left:-x,right:screenWidth-x,top:-y,bottom:screenHeight-y};
}

// Proyectar los centros, no las imágenes. Las portadas siempre miran a la
// cámara y cada línea termina en el centro ya proyectado de su portada.
function orbitProject(angle,radius,rx,ry,camera,depth=0){
 if(camera.onDisk){
  const orbit=orbitSample(angle,depth);
  const q=camera.onDisk(orbit,rx*radius,ry*radius);
  return {x:q.x,y:q.y,depth:q.z,gain:(1+.31*q.z)*(1-.28*camera.edge),orbit,rx:rx*radius,ry:ry*radius,offset:0};
 }
 const [a,b,c,d]=camera,x=Math.cos(angle)*rx*radius,y=Math.sin(angle)*ry*radius;
 return {x:a*x+c*y,y:b*x+d*y,depth:0,gain:1};
}
