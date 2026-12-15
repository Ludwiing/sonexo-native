// Catálogo disponible en esta sesión. No se examinan todos los títulos
// importados en una exploración larga cada vez que el usuario cambia de mapa.
function musicNetwork(kind,reference){
 const tracks=[],seen=new Set(),recordingGenres=new Map();
 // Incluir la edición seleccionada aunque proceda del historial y ya
 // no esté entre las últimas importaciones. Conservar su crédito exacto.
 if(reference?.t){
  const key=keyOf(reference);
  const tags=reference.a.trackGenres?.[clean(reference.t)];
  if(kind==='genres'&&Array.isArray(tags))recordingGenres.set(key,tags);
  seen.add(key);tracks.push(reference);
 }
 function scan(album,limit){
  for(let i=0;i<Math.min(album.tracks.length,limit);i++){
   const title=album.tracks[i];
   if(!title||/^(intro|skit|outro)\b/i.test(title))continue;
   const song=branchItem(album,title),key=keyOf(song);
   // Una etiqueta de MusicBrainz puede llegar en otra edición de la
   // misma pista. No duplicar la canción ni perder la asociación.
   const tags=album.trackGenres?.[clean(title)];
   if(kind==='genres'&&Array.isArray(tags))recordingGenres.set(key,[...(recordingGenres.get(key)||[]),...tags]);
   if(seen.has(key))continue;
   seen.add(key);tracks.push(song);
  }
 }
 for(const album of SEED)scan(album,album.tracks.length);
 let budget=1600;
 for(let i=albums.length-1;i>=SEED.length&&budget>0;i--){
  scan(albums[i],budget);
  budget-=1+albums[i].tracks.length;
 }
 return kind==='artists'?artistNetwork(tracks,reference):genreNetwork(tracks,recordingGenres,reference);
}

function artistNetwork(tracks,reference){
 const artists=new Map();
 let focus;
 for(const song of tracks){
  // Agrupar colaboraciones solo si la firma principal coincide con la
  // del álbum. Conservar intactos los créditos y el artista de cada pista.
  const albumArtist=song.a.artist,lead=song.artist.split(/\s+(?:&|x|feat\.?|ft\.?|and|y|con)\s+|,\s+/i)[0];
  const name=clean(lead)===clean(albumArtist)?albumArtist:song.artist;
  const key=clean(name);
  if(!key||key==='various artists'||key==='varios artistas')continue;
  if(!artists.has(key))artists.set(key,{key,name,search:key,tracks:[]});
  artists.get(key).tracks.push(song);
  if(song===reference)focus=artists.get(key);
 }
 // Muestrear hasta seis títulos distintos por intérprete. Alternar álbumes
 // y preferir las pistas que tienen más datos para comparar.
 const profiles=new Map();
 const evidence=v=>Number(!!v.bpm)+Number(!!v.profile.length)+Number(!!harmony.profiles(v).length);
 for(const node of artists.values()){
  const releases=new Map(),sample=[];
  for(const song of node.tracks){
   if(!releases.has(song.a))releases.set(song.a,[]);
   releases.get(song.a).push(song);
  }
  const discs=[...releases.values()].map(group=>group.sort((a,b)=>evidence(b)-evidence(a)));
  for(let i=0;sample.length<Math.min(6,node.tracks.length);i++){
   for(const disc of discs){
    if(disc[i])sample.push(disc[i]);
    if(sample.length===6)break;
   }
  }
  profiles.set(node,sample);
 }
 const list=[...artists.values()];
 function neighbors(origin){
  const from=artists.get(origin?.key??origin);
  if(!from)return [];
  // Filtrar solo las parejas que aportan afinidad. La búsqueda y las
  // discografías conservan todas las pistas, incluidas las de idioma incierto.
  const anchor=affinityLanguage==='same'&&reference?.t?reference:null;
  const eligible=node=>anchor?profiles.get(node).filter(v=>allowsSong(anchor,v)):profiles.get(node);
  const rows=[],left=eligible(from);
  if(!left.length)return [];
  for(const node of list){
   if(node===from)continue;
   const right=eligible(node);
   if(!right.length)continue;
   // Promediar la mejor pareja de cada pista en ambos sentidos evita que
   // un solo éxito decida el parecido entre dos discografías completas.
   const a=left.map(()=>0),b=right.map(()=>0);
   let best=0,ref,target;
   for(let i=0;i<left.length;i++)for(let j=0;j<right.length;j++){
    if(!anchor&&!allowsSong(left[i],right[j]))continue;
    const value=linkedScore(left[i],right[j]);
    if(value>best){best=value;ref=left[i];target=right[j]}
    a[i]=Math.max(a[i],value);b[j]=Math.max(b[j],value);
   }
   if(!best)continue;
   const mean=scores=>scores.reduce((sum,n)=>sum+n,0)/scores.length;
   const score=(mean(a)+mean(b))/2;
   const result=match(ref,target,true);
   // Mostrar la pista musical concreta del mejor par cuando se conoce.
   const tags=[weights.genre&&result.genre[0],weights.style&&(result.specific[0]||result.tags[0])].filter(Boolean);
   const label=tags.length?unique(tags).map(s=>musicTerm(s[0].toUpperCase()+s.slice(1))).join(' · '):
    result.criteria.slice(0,2).map(k=>criterionLabels[k]).join(' · ')||tr('Afinidad musical','Musical affinity');
   // La estrella aquí compara perfiles de intérpretes. Contar señales de
   // género y estilo válidas aunque la pista no tenga tempo ni acordes.
   const criteria=result.criteria,starEligible=score>=12&&criteria.filter(k=>k!=='era').length>=2;
   rows.push({node,score,label,criteria,starEligible});
  }
  return rows.sort((a,b)=>b.score-a.score||groupNames.compare(a.node.name,b.node.name));
 }
 return {list,roots:[],neighbors,focus};
}

function genreNetwork(tracks,recordingGenres,reference){
 // Árbol editorial de navegación. Un disco puede pertenecer a varias
 // familias. Un enlace lateral nunca copia sus canciones a otro género.
 const list=[],roots=[],aliases=new Map(),links=new Map(),parents=new Map();
 function connect(left,right,label,score){
  const row=links.get(left),old=row.get(right);
  if(!old||score>old.score)row.set(right,{node:right,score,label});
 }
 function register(parent,es,en=es,...other){
  const labels=unique([es,en,...other].map(clean));
  const node={key:labels[0],name:tr(es,en),tag:en,search:labels.join(' '),tracks:[]};
  // Un catálogo externo puede etiquetar por artista o por disco. Tampoco
  // debe contradecir una clasificación editorial al ampliar la lista.
  node.accepts=track=>{
   const genres=editorialGenres(track.a,track.t);
   return !genres||genres.some(tag=>aliases.get(clean(tag))===node);
  };
  list.push(node);links.set(node,new Map());
  for(const key of labels)aliases.set(key,node);
  if(!parent)roots.push(node);
  else{
   const group=aliases.get(clean(parent));
   parents.set(node,group);
   connect(group,node,tr('Subgénero','Subgenre'),22);
   connect(node,group,tr('Familia','Parent genre'),20);
  }
 }
 function children(parent,...items){
  for(const item of items)register(parent,...(typeof item==='string'?[item]:item));
 }
 children(null,'Pop','Rock',['Música latina','Latin music','Latin','Latino'],
  ['Electrónica','Electronic','Electronica'],['R&B','R&B','R&B/Soul','Rhythm and blues'],
  ['Hip hop','Hip hop','Hip-Hop/Rap','Rap'],'Jazz','Country','Folk','Reggae','Blues',
  ['Música clásica','Classical','Classical music'],'Flamenco',
  ['Música navideña','Christmas music','Christmas','Holiday','Christmas: Pop','Christmas: Classic']);
 children('Pop',['Synth pop','Synth pop','Synthpop'],'Indie pop','Dance pop','Electropop',
  ['Pop psicodélico','Psychedelic pop'],'K-pop','J-pop');
 children('Indie pop','Dream pop','Chamber pop');
 children('Rock',['Rock alternativo','Alternative rock'],'Punk','Metal','Pop rock',
  'Blues rock',['Rock psicodélico','Psychedelic rock'],'Art rock',['Rock and roll','Rock and roll','Rock & Roll']);
 children('Rock alternativo','Indie rock','Britpop','Shoegaze','Grunge','Post-rock','Post-grunge');
 children('Indie rock','Lo-fi','Garage rock revival');
 children('Britpop','Post-Britpop');
 children('Rock and roll','Rockabilly');
 children('Punk','Hardcore punk','Pop punk','Post-punk');
 children('Hardcore punk','Post-hardcore');
 children('Post-punk','New wave','Post-punk revival');
 children('Metal','Heavy metal','Post-metal');
 children('Música latina',['Música tropical','Tropical music','Tropical','Salsa and Tropical'],
  ['Música urbana','Latin urban','Urbano latino','Urbano'],['Pop latino','Latin pop','Pop in Spanish','Pop en español'],
  ['Rock latino','Latin rock','Rock en español'],['Regional mexicano','Regional Mexican']);
 children('Música tropical','Bachata','Merengue','Salsa','Cumbia','Son cubano');
 children('Bachata',['Bachata urbana','Urban bachata'],['Bachata romántica','Romantic bachata']);
 children('Música urbana',['Reguetón','Reggaeton','Reggaetón'],['Dembow dominicano','Dominican dembow','Dembow'],['Trap latino','Latin trap']);
 children('Pop latino',['Pop tropical','Tropical pop']);
 children('Regional mexicano','Corridos','Banda','Mariachi');
 children('Electrónica','House','Techno','Trance','Ambient','Drum and bass','Dubstep');
 children('House','Deep house','French house','Tech house');
 children('R&B','Soul','Funk','Disco',['R&B alternativo','Alternative R&B']);
 children('Soul','Neo soul');
 children('Disco','Post-disco','Nu disco');
 children('Hip hop','Trap','Boom bap',['Hip hop alternativo','Alternative hip hop']);
 children('Reggae','Dancehall','Dub');
 children('Country','Country pop','Country rock','Honky tonk','Bluegrass');
 children('Folk','Indie folk','Folk rock');
 children('Jazz','Bebop','Jazz fusion',['Jazz latino','Latin jazz']);
 children('Música clásica',['Barroco','Baroque'],['Romanticismo','Romantic era'],['Minimalismo','Minimalism']);

 function link(source,...targets){
  const a=aliases.get(clean(source));
  for(const target of targets){
   const b=aliases.get(clean(target));
   connect(a,b,tr('Género afín','Related genre'),15);
   connect(b,a,tr('Género afín','Related genre'),15);
  }
 }
 link('Pop','Pop rock','Pop latino','Música navideña');
 link('Synth pop','New wave','Electropop','Electrónica');
 link('Dance pop','Disco','House','Electropop');
 link('Indie pop','Indie rock','Pop psicodélico');
 link('Dream pop','Shoegaze','Ambient');
 link('Rock','Post-punk');
 link('Rock alternativo','Post-punk','New wave');
 link('Punk','New wave');
 link('Post-rock','Ambient','Post-metal','Art rock','Shoegaze');
 link('Post-punk','Indie rock');
 link('Blues','Blues rock','R&B','Jazz');
 link('Rock psicodélico','Pop psicodélico');
 link('Flamenco','Pop latino','Música latina');
 link('Música tropical','Pop tropical','Jazz latino');
 link('Reguetón','Dancehall','Dembow','Trap latino','Pop latino');
 link('Bachata urbana','R&B','Pop latino');
 link('Jazz latino','Salsa','Son cubano');
 link('Hip hop','R&B','Funk');
 link('Trap','Trap latino');
 link('Disco','Funk','House');
 link('Country','Folk','Rockabilly');
 link('Country rock','Rock','Folk rock');
 link('Folk rock','Rock');
 link('Electrónica','Pop','Post-disco');
 link('Minimalismo','Ambient');
 for(const [origin,derived] of [['Rock','Post-rock'],['Punk','Post-punk'],['Hardcore punk','Post-hardcore'],
  ['Metal','Post-metal'],['Britpop','Post-Britpop'],['Disco','Post-disco'],['Grunge','Post-grunge']]){
  const a=aliases.get(clean(origin)),b=aliases.get(clean(derived));
  connect(a,b,tr('Derivado','Derivative'),24);
  connect(b,a,tr('Origen','Origin'),24);
 }

 // Las etiquetas de iTunes se expanden para el comparador. Aquí se usa
 // únicamente su categoría original, sin inferir subgéneros de esas pistas.
 // Respetar el primer género reconocido y afinarlo si su propio
 // subgénero también está documentado, sin saltar a otra familia.
 function preferred(tags){
  let first;
  for(const tag of tags){
   const candidate=aliases.get(clean(tag));
   if(!candidate)continue;
   if(!first){first=candidate;continue}
   for(let p=parents.get(candidate);p;p=parents.get(p)){
    if(p===first){first=candidate;break}
   }
  }
  return first;
 }
 // Conservar la categoría publicada aunque no forme parte del árbol
 // editorial. Solo se añade a esta vista, sin cambiar el índice inicial.
 if(reference?.t){
  const album=reference.a;
  const category=album.storeGenres?.[clean(reference.t)]||album.storeGenre;
  if(album.origin==='apple'&&clean(category)&&!aliases.has(clean(category)))register(null,category);
 }
 const memberships=new Map();
 function include(groups,tags){
  for(const tag of tags){
   for(let node=aliases.get(clean(tag));node;node=parents.get(node))groups.add(node);
  }
  return groups;
 }
 let focus;
 for(const track of tracks){
  const album=track.a;
  const curated=editorialGenres(album,track.t);
  const override=album.storeGenres?.[clean(track.t)];
  if(!curated&&!override&&!memberships.has(album)){
   const tags=album.i!=null?album.tags:[];
   memberships.set(album,include(new Set(),[...musicalGenres(album),...tags]));
  }
  const groups=curated||override?new Set():new Set(memberships.get(album));
  const labels=recordingGenres.get(keyOf(track))||[];
  const specific=curated||(override?[override,...labels]:labels);
  if(track===reference){
   focus=preferred(specific)||preferred(track.profile)||preferred(musicalGenres(album))||
    (album.i!=null?preferred(album.tags):undefined);
  }
  include(groups,curated||[...track.profile,...specific]);
  for(const node of groups)node.tracks.push(track);
 }
 function neighbors(origin){
  const node=aliases.get(clean(origin?.key??origin));
  if(!node)return [];
  return [...links.get(node).values()].sort((a,b)=>b.score-a.score||
   Number(!!b.node.tracks.length)-Number(!!a.node.tracks.length));
 }
 return {list,roots,neighbors,focus};
}
