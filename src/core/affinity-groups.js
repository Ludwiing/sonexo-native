// Una coincidencia fuerte necesita señales distintas aunque una sola
// alcance el 100 %. El porcentaje de cada tema sigue siendo el del mapa.
function compareGroupMatches(a,b){
 return Number(qualifies(b))-Number(qualifies(a))||b.score-a.score;
}
const groupNames=new Intl.Collator('es',{sensitivity:'base',numeric:true});
function filterGroups(groups,query='',order='affinity'){
 const q=clean(query);
 const result=groups.filter(g=>g.key.includes(q));
 return result.sort((a,b)=>{
  const rank=order==='name'?0:compareGroupMatches(a.matches[0],b.matches[0]);
  return rank||groupNames.compare(a.name,b.name);
 });
}

function affinityGroups(seed,kind,extra=[]){
 if(!seed||!['artists','genres'].includes(kind))return [];
 const songs=!!seed.t,choices=new Map(),groups=new Map();
 // Reutilizar el reconocimiento de ediciones para excluir también los
 // remasters y ediciones de lujo del disco seleccionado.
 const identity=v=>songs?keyOf(v):recordingKey({...v,t:v.title})||keyOf(v);
 const center=identity(seed);
 function consider(v){
  if(!v||!!v.t!==songs||songs&&/^(intro|skit|outro)\b/i.test(v.t))return;
  const key=identity(v);
  if(key===center||!allowsSong(seed,v))return;
  // Volver a puntuar los resultados externos con los pesos vigentes. La
  // puntuación de ListenBrainz no está en la misma escala que la local.
  const row=match(seed,v);
  if(!row.linked)return;
  const prior=choices.get(key);
  if(!prior||compareGroupMatches(row,prior)<0)choices.set(key,row);
 }
 function scan(album,budget){
  if(!songs){consider(branchItem(album,''));return 1}
  const count=Math.min(album.tracks.length,budget);
  for(let i=0;i<count;i++)consider(branchItem(album,album.tracks[i]));
  return count+1;
 }
 // Incluir otras canciones del álbum y las ramas visibles aun si la
 // búsqueda que las incorporó ya quedó fuera de la ventana reciente.
 for(const a of SEED)scan(a,a.tracks.length);
 if(songs&&seed.a.i==null)scan(seed.a,1600);
 for(const row of extra)consider(row.v);
 let budget=1600;
 for(let i=albums.length-1;i>=SEED.length&&budget>0;i--){
  if(albums[i]!==seed.a)budget-=scan(albums[i],budget-1);
 }
 // Ordenar una vez. Una canción puede pertenecer a varios géneros.
 for(const row of [...choices.values()].sort(compareGroupMatches)){
  const labels=kind==='genres'?musicalGenres(row.v.a,row.v.t):[row.v.artist];
  for(const label of labels){
   const key=clean(label);
   if(!key)continue;
   if(!groups.has(key)){
    const name=kind==='genres'?label.charAt(0).toUpperCase()+label.slice(1):label;
    groups.set(key,{key,name,matches:[]});
   }
   const list=groups.get(key).matches;
   if(list.at(-1)!==row)list.push(row);
  }
 }
 return filterGroups([...groups.values()]);
}
