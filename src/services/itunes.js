const genres=[
 [/\b(christmas|holiday|navidad)\b/,['navidad','música navideña']],
 [/bachata/,['bachata','guitarras','tropical','romántico']],
 [/merengue|salsa|tropical|caribe/,['tropical','percusión']],
 [/reggaeton|regueton|urbano|latin urban/,['reguetón','urbano','pop latino']],
 [/rock latino|latin rock|rock en espanol|rock y alternativo|rock en tu idioma/,['rock latino','rock alternativo','guitarras']],
 // Una categoría regional no identifica instrumentos ni subgéneros.
 [/pop latino|latin pop|pop in spanish|pop en espanol/,['pop']],
 [/latino|latin|espanol|mexican/,[]],
 [/metal|deathcore|djent|post hardcore/,['metal','guitarras','distorsión']],
 [/indie|alternative|alternativa/,['rock alternativo','indie rock','indie pop','guitarras']],
 [/singer|songwriter|cantautor|country|folk/,['acústico','guitarras','piano']],
 [/rock|punk|blues/,['rock alternativo','guitarras','indie rock']],
 [/dance|electronic|house|techno|trance/,['electrónica','sintetizadores','dance pop']],
 [/r b|soul|funk/,['r&b','funk','bajo']],
 [/hip hop|rap|trap/,['hip hop','urbano','bajo']],
 [/classical|piano|jazz|instrumental/,['piano','acústico']],
 [/pop/,['pop','synth pop','dance pop']]
];
function storeStyles(label){
 return genres.find(([re])=>re.test(clean(label)))?.[1]||[];
}
function fromStore(x){
 if(!Number.isSafeInteger(x.collectionId)||!x.collectionName||!x.artistName)return null;
 const id=String(x.collectionId),artist=x.collectionArtistName||x.artistName,g=x.primaryGenreName||'';
 let a=byId.get(id)||albums.find(a=>clean(a.artist)===clean(artist)&&clean(a.title)===clean(x.collectionName));
 if(!a){
  const tags=storeStyles(g);
  a=addAlbum({id,artist,title:x.collectionName,origin:'apple',storeGenre:g,year:0,tags:[g||'otros',...tags],cover:artUrl(x),url:'https://music.apple.com/us/album/'+id,complete:false});
 }
 if (id==='1775741745' && x.trackId===1775741899) x={...x,trackName:'Last Christmas'};
 rememberSample(a,x);
 if(!a.storeArtist && Number.isSafeInteger(x.artistId))a.storeArtist=x.artistId;
 // iTunes envía las canciones antes del álbum en la búsqueda, y al revés
 // en el lookup. La fecha de una pista nunca debe fechar toda la edición.
 const collectionDate=x.kind==='song'?x.collectionReleaseDate:x.releaseDate;
 const year=catalogYear(collectionDate);
 if(a.id===id&&a.origin==='apple'&&year){
  a.collectionReleaseDate=collectionDate;
  if(a.year!==year){a.year=year;neighborsCache.clear()}
 }
 if(a.id===id&&x.kind==='song'&&x.trackName&&catalogYear(x.releaseDate)){
  const key=clean(x.trackName);
  if(a.releaseDates?.[key]!==x.releaseDate)neighborsCache.clear();
  (a.releaseDates??=Object.create(null))[key]=x.releaseDate;
 }
 if(a.i==null&&a.origin==='apple'&&x.trackName&&x.kind==='song'){
  if(a.complete&&!a.tracks.includes(x.trackName))return a;
  if(!a.tracks.includes(x.trackName)){a.tracks.push(x.trackName);neighborsCache.clear()}
  (a.artists||={})[clean(x.trackName)]=x.artistName;
  // Una recopilación puede tener un género distinto para cada pista.
  const key=clean(x.trackName);
  if(g&&clean(g)!==clean(a.storeGenres?.[key]||a.storeGenre)){
   if(clean(g)===clean(a.storeGenre))delete a.storeGenres[key];
   else (a.storeGenres??=Object.create(null))[key]=g;
   neighborsCache.clear();
  }
  if(Number.isSafeInteger(x.artistId)&&x.artistId>0)(a.storeArtists||={})[clean(x.trackName)]=x.artistId;
  if(Number.isSafeInteger(x.trackId))(a.storeIds||={})[clean(x.trackName)]=x.trackId;
 }
 return a;
}
function artUrl(x){return (x.artworkUrl100||'').replace('100x100bb','400x400bb')}
