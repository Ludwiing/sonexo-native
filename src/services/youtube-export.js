// El permiso solo se solicita para guardar en la cuenta. El token vive durante
// esta operación y se envía exclusivamente a la API de Google.
const youtubeExport=(()=>{
 const scope='https://www.googleapis.com/auth/youtube.force-ssl';
 const valid=id=>typeof id==='string'&&/^[\w-]{11}$/.test(id);
 const count=(n,total)=>n+tr(' de ',' of ')+total;
 const oauth=()=>window.google?.accounts?.oauth2;
 let loading,busy=false;
 class ExportError extends Error{
  constructor(message,reason){super(message);this.reason=reason}
 }
 function prepare(){
  if(oauth()?.initTokenClient)return Promise.resolve(true);
  if(!loading)loading=new Promise(resolve=>{
   const tag=document.createElement('script');
   const timer=setTimeout(fail,12000);
   function fail(){clearTimeout(timer);tag.remove();loading=null;resolve(false)}
   tag.src='https://accounts.google.com/gsi/client';
   tag.async=true;
   tag.onerror=fail;
   tag.onload=()=>{
    if(!oauth()?.initTokenClient)return fail();
    clearTimeout(timer);resolve(true);
   };
   document.head.append(tag);
  });
  return loading;
 }
 // Abrir el selector dentro del gesto de usuario, en particular en Safari.
 function authorize(clientId){
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>fail(tr('La autorización expiró. Vuelve a intentarlo.','Authorization timed out. Try again.')),180000);
   function fail(message){clearTimeout(timer);reject(new ExportError(message))}
   const denied=tr('Google no autorizó la exportación. Tu playlist sigue en Sonexo.','Google did not authorize the export. Your playlist is still in Sonexo.');
   try{
    const google=oauth();
    google.initTokenClient({
     client_id:clientId,scope,include_granted_scopes:false,prompt:'select_account',
     callback:response=>{
      if(response?.error||!response?.access_token||!google.hasGrantedAllScopes(response,scope))return fail(denied);
      clearTimeout(timer);resolve(response.access_token);
     },
     error_callback:error=>fail(error?.type==='popup_failed_to_open'?
      tr('Permite ventanas emergentes para conectar Google.','Allow pop-ups to connect Google.'):denied)
    }).requestAccessToken();
   }catch{fail(denied)}
  });
 }
 async function request(token,method,params,body){
  const url='https://youtube.googleapis.com/youtube/v3/'+method+'?'+new URLSearchParams(params);
  const headers={Authorization:'Bearer '+token};
  if(body)headers['Content-Type']='application/json';
  const response=await fetch(url,{headers,method:body?'POST':'GET',body:JSON.stringify(body),
   signal:AbortSignal.timeout(15000),credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
  const result=await response.json();
  if(response.ok)return result;
  const reason=result?.error?.errors?.[0]?.reason;
  let message=tr('YouTube no pudo completar esta operación.','YouTube could not complete this action.');
  if(response.status===429||/quota|limitExceeded/i.test(reason)||result?.error?.status==='RESOURCE_EXHAUSTED')
   message=tr('YouTube alcanzó su límite de solicitudes. Usa Soundiiz o inténtalo más tarde.',
              'YouTube reached its request limit. Use Soundiiz or try again later.');
  else if(reason==='youtubeSignupRequired')
   message=tr('Crea tu canal de YouTube antes de guardar playlists.','Create your YouTube channel before saving playlists.');
  else if([401,403].includes(response.status))
   message=tr('Comprueba que Google haya autorizado a Sonexo para gestionar playlists de YouTube.',
              'Check that Google has allowed Sonexo to manage YouTube playlists.');
  throw new ExportError(message,reason);
 }
 async function findVideo(track,token){
  if(!token){
   // La cola temporal reutiliza la búsqueda pública y la caché del reproductor.
   await youtubePlayback.candidates(track);
   return youtubePlayback.playlistVideo(track);
  }
  const results=await request(token,'search',{part:'snippet',type:'video',order:'relevance',
   q:track.title+' '+track.artist,maxResults:5,fields:'items(id/videoId,snippet/liveBroadcastContent)'});
  const failed=youtubePlayback.failedIds(track);
  return results.items?.find(row=>valid(row.id?.videoId)&&!failed.includes(row.id.videoId)&&
   row.snippet?.liveBroadcastContent!=='upcoming')?.id.videoId;
 }
 // Resolver hasta tres canciones a la vez. Conservar la posición de entrada
 // aunque una consulta posterior termine antes que la primera.
 async function resolveVideos(tracks,token,progress,active){
  const ids=tracks.map(track=>youtubePlayback.playlistVideo(track));
  let done=ids.filter(Boolean).length;
  progress(done,tracks.length);
  for(let i=0;i<tracks.length&&active();){
   const jobs=[];
   while(i<tracks.length&&jobs.length<3){
    const index=i++;
    if(!ids[index])jobs.push(findVideo(tracks[index],token).then(id=>{ids[index]=id}));
   }
   if(!jobs.length)break;
   await Promise.all(jobs);
   done+=jobs.length;
   if(active())progress(done,tracks.length);
  }
  // Una sola comprobación por cada grupo de 50. Un enlace eliminado no
  // debe dejar al usuario con una playlist vacía.
  const unique=[...new Set(ids.filter(valid))],available=new Set();
  if(token)for(let i=0;i<unique.length&&active();i+=50){
   const videos=await request(token,'videos',{part:'status',id:unique.slice(i,i+50).join(','),
    fields:'items(id,status(privacyStatus,uploadStatus))'});
   for(const video of videos.items||[]){
    if(video.status?.uploadStatus==='processed'&&video.status.privacyStatus!=='private')available.add(video.id);
   }
  }
  const selected=new Map();
  ids.forEach((id,i)=>{
   if(valid(id)&&(!token||available.has(id))&&!selected.has(id))selected.set(id,i);
  });
  return selected;
 }
 async function queue(tracks,progress,active){
  const selected=await resolveVideos(tracks,null,progress,active);
  const ids=[...selected.keys()],included=new Set(selected.values());
  return {ids,skipped:tracks.filter((_,i)=>!included.has(i))};
 }
 async function start(list,clientId,report,active){
  if(busy)return report({status:'error',message:tr('Ya hay una exportación a YouTube en curso.','A YouTube export is already in progress.')});
  busy=true;
  const {tracks,title}=list;
  const added=new Set();
  let playlistId='',creating=false;
  const progress=message=>report({status:'progress',message});
  const missing=()=>tracks.filter((_,index)=>!added.has(index));
  const total=()=>count(added.size,tracks.length)+tr(' canciones añadidas.',' songs added.');
  try{
   if(!clientId||!tracks.length||!active())return;
   const grant=authorize(clientId);
   progress(tr('Autoriza la conexión en Google…','Authorize access with Google…'));
   const token=await grant;
   if(!active())return;
   const selected=await resolveVideos(tracks,token,(n,max)=>progress(tr('Buscando videos · ','Finding videos · ')+count(n,max)),active);
   if(!active())return;
   if(!selected.size)throw new ExportError(tr('No se encontraron videos disponibles. No se creó ninguna playlist.',
     'No available videos were found. No playlist was created.'));
   progress(tr('Creando playlist privada…','Creating private playlist…'));
   creating=true;
   const created=await request(token,'playlists',{part:'snippet,status',fields:'id'},
    {snippet:{title:title.trim().slice(0,100)||'Sonexo'},status:{privacyStatus:'private'}});
   if(typeof created?.id!=='string'||!/^[\w-]{1,128}$/.test(created.id))throw Error();
   playlistId=created.id;
   // Tras crearla, completar esta lista aunque se cierre el panel. Añadir en
   // serie y nunca repetir un POST cuya respuesta pudo perderse.
   for(const [videoId,index] of selected){
    progress(tr('Guardando en YouTube · ','Saving to YouTube · ')+count(added.size+1,selected.size));
    try{
     const item=await request(token,'playlistItems',{part:'snippet',fields:'id'},
      {snippet:{playlistId,resourceId:{kind:'youtube#video',videoId}}});
     if(!item?.id)throw Error();
     added.add(index);
    }catch(e){
     if(!['videoNotFound','videoAlreadyInPlaylist'].includes(e.reason))throw e;
    }
   }
   report({status:added.size?'success':'error',playlistId,skipped:missing(),
    message:tr('Playlist privada creada. ','Private playlist created. ')+total()});
  }catch(e){
   let message=e instanceof ExportError?e.message:tr('No se pudo conectar con YouTube.','Could not connect to YouTube.');
   if(playlistId)message=tr('Playlist privada creada. ','Private playlist created. ')+total()+' '+message+
    tr(' Revisa la playlist antes de volver a intentarlo.',' Check the playlist before trying again.');
   else if(creating&&!(e instanceof ExportError))message=tr('No se pudo confirmar la creación. Revisa tu biblioteca de YouTube antes de reintentar.',
    'Creation could not be confirmed. Check your YouTube library before trying again.');
   report({status:'error',playlistId,skipped:playlistId?missing():[],message});
  }finally{busy=false}
 }
 return {prepare,start,queue};
})();
