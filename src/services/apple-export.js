// MusicKit se carga únicamente al solicitar la integración de Apple Music.
// El JWT firmado para la web es distinto de la clave de firma privada.
const appleExport=(()=>{
 let loading,configured,busy=false;
 function sdk(){
  if(window.MusicKit)return Promise.resolve(window.MusicKit);
  if(loading)return loading;
  loading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   const ready=()=>{
    clearTimeout(timer);
    document.removeEventListener('musickitloaded',ready);
    script.onerror=null;
    if(window.MusicKit)resolve(window.MusicKit);
    else{script.remove();reject(Error('sdk'))}
   };
   const timer=setTimeout(ready,15000);
   document.addEventListener('musickitloaded',ready);
   script.onerror=ready;
   script.async=true;
   script.src='https://js-cdn.music.apple.com/musickit/v3/musickit.js';
   document.head.append(script);
  }).catch(e=>{loading=null;throw e});
  return loading;
 }
 function configure(token){
  if(configured?.token!==token){
   const pending=sdk().then(async kit=>{
    await kit.configure({developerToken:token,app:{name:'Sonexo',build:'1.0.0'}});
    return kit.getInstance();
   });
   configured={token,pending};
   pending.then(instance=>{
    if(configured?.pending===pending)configured.instance=instance;
   },()=>{if(configured?.pending===pending)configured=null});
  }
  return configured.pending;
 }
 // Precarga opcional para que authorize() se ejecute en el gesto del usuario en iOS.
 async function prepare(token){
  if(!token||busy)return false;
  try{await configure(token);return true}catch{return false}
 }
 function normalize(value){
  return String(value||'').normalize('NFD').toLowerCase().replace(/\p{M}/gu,'')
   .replace(/[’'‘]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 }
 function matchTrack(track,candidates){
  const title=normalize(track.title),artist=normalize(track.artist),album=normalize(track.album);
  const exact=candidates.find(song=>song.type==='songs'&&song.id===String(track.appleId)&&
   normalize(song.attributes?.artistName)===artist&&normalize(song.attributes?.name?.replace(/\s*\(Single Version\)$/i,''))===title);
  if(exact)return exact;
  const valid=candidates.filter(song=>song.type==='songs'&&/^\d+$/.test(song.id)&&
   normalize(song.attributes?.name)===title&&normalize(song.attributes?.artistName)===artist);
  return valid.find(song=>song.id===String(track.appleId))||
   valid.find(song=>album&&normalize(song.attributes.albumName)===album)||valid[0];
 }
 async function transfer(playlist,token,report){
  const tracks=[],seen=new Set();
  for(const track of playlist.tracks){
   const title=normalize(track.title),artist=normalize(track.artist);
   if(!title||!artist||seen.has(title+'|'+artist))continue;
   tracks.push(track);seen.add(title+'|'+artist);
  }
  if(!tracks.length)return report({status:'error',message:tr('La lista no tiene canciones con título y artista.','This playlist has no tracks with both a title and an artist.')});
  if(!token)return report({status:'error',message:tr('Falta configurar MusicKit en Sonexo para exportar a Apple Music.','MusicKit must be configured in Sonexo to export to Apple Music.')});
  report({status:'progress',message:tr('Conectando con Apple Music…','Connecting to Apple Music…')});
  let music;
  try{
   music=configured?.token===token&&configured.instance||await configure(token);
  }catch{
   return report({status:'error',message:tr('No se pudo iniciar MusicKit. Revisa la conexión y la configuración del servicio.','Could not start MusicKit. Check your connection and service settings.')});
  }
  let userToken;
  try{
   const result=await music.authorize();
   userToken=typeof result==='string'?result:music.musicUserToken;
   if(!userToken)throw Error('authorization');
  }catch{
   return report({status:'error',message:tr('No se completó la autorización de Apple Music. Permite la ventana de acceso y vuelve a intentarlo.','Apple Music authorization was not completed. Allow the sign-in window and try again.')});
  }
  // Usar el token de usuario solo para las rutas privadas, nunca en la URL.
  async function request(path,body){
   const headers={Authorization:'Bearer '+token};
   if(path.startsWith('me/'))headers['Music-User-Token']=userToken;
   if(body)headers['Content-Type']='application/json';
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
   try{
    const res=await fetch('https://api.music.apple.com/v1/'+path,{
     method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,
     credentials:'omit',redirect:'error',signal:controller.signal
    });
    if(!res.ok)throw Object.assign(Error('apple'),{status:res.status});
    return await res.json();
   }finally{clearTimeout(timer)}
  }
  let writing=false;
  try{
   const country=(await request('me/storefront')).data?.[0]?.id;
   if(!/^[a-z]{2}$/.test(country))throw Error('storefront');
   const catalog='catalog/'+country+'/';
   const ids=[...new Set(tracks.map(t=>String(t.appleId)).filter(id=>/^\d+$/.test(id)))];
   const byId=new Map();
   for(let offset=0;offset<ids.length;offset+=50){
    const batch=await request(catalog+'songs?ids='+ids.slice(offset,offset+50).join(','));
    for(const song of batch.data)byId.set(song.id,song);
   }
   // Si falta un ID en el catálogo del usuario, buscar esa edición por metadatos.
   async function findSong(track){
    const known=byId.get(String(track.appleId));
    if(known&&matchTrack(track,[known]))return known;
    const params=new URLSearchParams({types:'songs',limit:'15',term:track.title+' '+track.artist});
    const {results}=await request(catalog+'search?'+params);
    return matchTrack(track,results?.songs?.data||[]);
   }
   const found=new Set();
   for(let i=0;i<tracks.length;i+=3){
    report({status:'progress',message:tr('Buscando en Apple Music… ','Searching Apple Music… ')+i+tr(' de ',' of ')+tracks.length});
    const batch=await Promise.all(tracks.slice(i,i+3).map(findSong));
    for(const song of batch)if(song)found.add(song.id);
   }
   if(!found.size)return report({status:'error',message:tr('No se encontraron coincidencias de título y artista en tu catálogo de Apple Music.','No matches for these song titles and artists were found in your Apple Music catalog.')});
   const data=[...found].map(id=>({id,type:'songs'}));
   report({status:'progress',message:tr('Guardando la lista privada en Apple Music…','Saving your private playlist to Apple Music…')});
   writing=true;
   const result=await request('me/library/playlists',{
    attributes:{name:playlist.title.trim()||'Sonexo',isPublic:false},
    relationships:{tracks:{data}}
   });
   const created=result.data?.[0];
   if(!created?.id)throw Error('unconfirmed');
   const count=found.size===1?tr('1 canción','1 song'):found.size+tr(' canciones',' songs');
   const skipped=playlist.tracks.length-found.size;
   const suffix=skipped===1?tr(' Se omitió una canción duplicada o sin coincidencia.',' One song was skipped because it was a duplicate or had no match.'):skipped?tr(' Se omitieron ',' Skipped ')+skipped+tr(' de ',' of ')+playlist.tracks.length+tr(' por duplicidad o falta de coincidencia.',' due to duplicates or missing matches.'):'';
   const message=tr('Lista privada guardada en Apple Music con ','Private playlist saved to Apple Music with ')+count+'.'+suffix;
   const url=created.attributes?.url;
   report({status:'success',message,...(/^https:\/\/music\.apple\.com\//i.test(url)?{url}:{})});
  }catch(e){
   const message=({
    401:tr('El token de MusicKit no está vigente o no autoriza este sitio.','The MusicKit token has expired or does not authorize this site.'),
    403:tr('Revisa la suscripción y los permisos de Apple Music para acceder a tu biblioteca.','Check your Apple Music subscription and library permissions.'),
    429:tr('Apple Music ha limitado las consultas. Vuelve a intentarlo en unos minutos.','Apple Music has limited requests. Try again in a few minutes.')
   })[e.status]||(writing?tr('No se pudo confirmar el guardado. Revisa tu biblioteca antes de repetir la exportación.','Could not confirm the playlist was saved. Check your library before exporting again.'):tr('No se pudo consultar el catálogo de Apple Music. Inténtalo de nuevo.','Could not search the Apple Music catalog. Try again.'));
   report({status:'error',message});
  }
 }
 async function start(playlist,developerToken,report){
  if(busy)return report({status:'progress',message:tr('Ya se está exportando la lista a Apple Music.','This playlist is already being exported to Apple Music.')});
  busy=true;
  try{await transfer(playlist,developerToken,report)}finally{busy=false}
 }
 // Reutilizar la misma instancia y la misma selección de grabación al reproducir.
 function instance(token){return configured?.token===token&&configured.instance||configure(token)}
 return {start,prepare,instance,matchTrack};
})();
