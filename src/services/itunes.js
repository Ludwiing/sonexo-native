const genres=[
 [/\b(christmas|holiday|navidad)\b/,['navidad','música navideña']],
 [/bachata/,['bachata','guitarras','tropical','romántico']],
 [/merengue|salsa|tropical|caribe/,['tropical','percusión','merengue','salsa']],
 [/reggaeton|regueton|urbano|latin urban/,['reguetón','urbano','pop latino']],
 [/rock latino|latin rock|rock en espanol|rock y alternativo|rock en tu idioma/,['rock latino','rock alternativo','guitarras']],
 [/latino|latin|espanol|mexican/,['pop latino','guitarras','tropical']],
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
function fromStore(x){
 if(!Number.isSafeInteger(x.collectionId)||!x.collectionName||!x.artistName)return null;
 const id=String(x.collectionId),artist=x.collectionArtistName||x.artistName,g=x.primaryGenreName||'';
 let a=byId.get(id)||albums.find(a=>clean(a.artist)===clean(artist)&&clean(a.title)===clean(x.collectionName));
 if(!a){
  const tags=genres.find(([re])=>re.test(clean(g)))?.[1]||[];
  a=addAlbum({id,artist,title:x.collectionName,origin:'apple',storeGenre:g,year:parseInt(x.releaseDate)||0,tags:[g||'otros',...tags],cover:artUrl(x),url:'https://music.apple.com/us/album/'+id,complete:false});
 }
 if (id==='1775741745' && x.trackId===1775741899) x={...x,trackName:'Last Christmas'};
 rememberSample(a,x);
 if(!a.storeArtist && Number.isSafeInteger(x.artistId))a.storeArtist=x.artistId;
 if(x.kind==='song'&&x.trackName&&x.releaseDate){
  (a.releaseDates??=Object.create(null))[clean(x.trackName)]=x.releaseDate;
 }
 if(a.i==null&&a.origin==='apple'&&x.trackName&&x.kind==='song'){
  if(a.complete&&!a.tracks.includes(x.trackName))return a;
  if(!a.tracks.includes(x.trackName)){a.tracks.push(x.trackName);neighborsCache.clear()}
  (a.artists||={})[clean(x.trackName)]=x.artistName;
  // Una recopilación puede tener un género distinto para cada pista.
  if(g&&clean(g)!==clean(a.storeGenre)){
   (a.storeGenres??=Object.create(null))[clean(x.trackName)]=g;
  }
  if(Number.isSafeInteger(x.artistId)&&x.artistId>0)(a.storeArtists||={})[clean(x.trackName)]=x.artistId;
  if(Number.isSafeInteger(x.trackId))(a.storeIds||={})[clean(x.trackName)]=x.trackId;
 }
 return a;
}
function artUrl(x){return (x.artworkUrl100||'').replace('100x100bb','400x400bb')}
