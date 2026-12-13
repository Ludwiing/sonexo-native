// OAuth con PKCE para el navegador. Solo se guarda la operación pendiente durante
// el viaje a Spotify. El token queda en memoria y nunca se incluye en la URL.
const spotifyExport=(()=>{
 const key='sonexo.spotify.pending.v1',scope='playlist-modify-private';
 const accounts='https://accounts.spotify.com',api='https://api.spotify.com/v1';
 let token=null,busy=false;
 const connected=()=>Boolean(token&&Date.now()+10000<token.until);
 const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const random=()=>base64url(crypto.getRandomValues(new Uint8Array(32)));
 const validId=id=>/^[a-z0-9]{32}$/i.test(id);
 const callback=()=>location.origin+location.pathname;
 const validList=list=>typeof list?.title==='string'&&Array.isArray(list.tracks)&&list.tracks.length&&
  list.tracks.every(t=>typeof t?.artist==='string'&&t.artist.trim()&&typeof t.title==='string'&&t.title.trim());
 const normalize=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 class ExportError extends Error{}
 async function request(url,opts){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),15000);
  try{
   const res=await fetch(url,{...opts,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:ctrl.signal});
   if(res.status===429){
    const wait=Number(res.headers.get('Retry-After'));
    throw new ExportError('Spotify alcanzó el límite de solicitudes. '+(wait>0?'Reintenta en '+Math.ceil(wait)+' s.':'Inténtalo más tarde.'));
   }
   if(res.status===401){token=null;throw new ExportError('La sesión de Spotify venció. Vuelve a conectar tu cuenta.')}
   if(res.status===403)throw new ExportError('Spotify denegó el acceso. Comprueba los permisos y que la cuenta esté autorizada para esta aplicación.');
   if(!res.ok)throw new ExportError(url.startsWith(accounts)?'No se pudo iniciar sesión en Spotify. Inténtalo de nuevo.':'Spotify no pudo completar la solicitud (HTTP '+res.status+').');
   return await res.json();
  }finally{clearTimeout(timer)}
 }
 function spotify(path,data){
  const headers={Authorization:'Bearer '+token.value};
  if(!data)return request(api+path,{headers});
  return request(api+path,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(data)});
 }
 async function authorize(list,clientId){
  if(!validId(clientId))throw new ExportError('Para conectar Spotify falta un Client ID válido de Spotify for Developers.');
  if(location.protocol!=='https:'&&!(location.protocol==='http:'&&['127.0.0.1','[::1]'].includes(location.hostname))){
   throw new ExportError('Spotify requiere HTTPS o una dirección local como http://127.0.0.1:3000/.');
  }
  const verifier=random(),state='sonexo_'+random(),redirect=callback();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const params=new URLSearchParams({client_id:clientId,response_type:'code',redirect_uri:redirect,
   scope,state,code_challenge_method:'S256',code_challenge:base64url(new Uint8Array(digest))});
  try{sessionStorage.setItem(key,JSON.stringify({clientId,verifier,state,redirect,list,created:Date.now()}))}
  catch{throw new ExportError('Activa el almacenamiento de sesión del navegador para conectar Spotify.')}
  location.assign(accounts+'/authorize?'+params);
 }
 async function exchange(pending,code){
  const body=new URLSearchParams({client_id:pending.clientId,grant_type:'authorization_code',code,
   redirect_uri:pending.redirect,code_verifier:pending.verifier});
  const data=await request(accounts+'/api/token',{method:'POST',body,headers:{'Content-Type':'application/x-www-form-urlencoded'}});
  if(!data.access_token||!(data.expires_in>0)||!data.scope?.split(' ').includes(scope)){
   throw new ExportError('Se requiere el permiso de Spotify para crear listas privadas.');
  }
  token={value:data.access_token,until:Date.now()+data.expires_in*1000,clientId:pending.clientId};
 }
 async function findTrack(t){
  const title=normalize(t.title),artist=normalize(t.artist),album=normalize(t.album);
  if(!title||!artist)return null;
  const query=new URLSearchParams({q:'track:'+title+' artist:'+artist,type:'track',limit:10});
  const result=await spotify('/search?'+query);
  const matches=(result.tracks?.items||[]).filter(r=>{
   if(!r||r.is_local||r.is_playable===false||r.restrictions?.reason||!/^spotify:track:[a-zA-Z0-9]+$/.test(r.uri))return false;
   if(normalize(r.name)!==title||!r.artists?.length)return false;
   const names=r.artists.map(a=>normalize(a.name));
   return names[0]===artist||names.join(' ')===artist;
  });
  // Evitar versiones en vivo, remezclas y homónimos. Ante varias ediciones,
  // preferir la del álbum solicitado o saltar una coincidencia ambigua.
  const original=album&&matches.find(r=>normalize(r.album?.name)===album);
  if(original)return original.uri;
  if(new Set(matches.map(r=>r.external_ids?.isrc||r.uri)).size===1)return matches[0].uri;
  return null;
 }
 async function transfer(list,report){
  const uris=new Set(),seen=new Set();
  for(const [i,t] of list.tracks.entries()){
   const id=JSON.stringify([normalize(t.artist),normalize(t.title)]);
   if(seen.has(id))continue;
   seen.add(id);
   report({status:'progress',message:'Buscando en Spotify · '+(i+1)+' de '+list.tracks.length},list);
   const uri=await findTrack(t);
   if(uri)uris.add(uri);
  }
  if(!uris.size)throw new ExportError('No se encontraron coincidencias seguras en Spotify. No se creó ninguna lista.');
  report({status:'progress',message:'Creando tu playlist privada…'},list);
  let result;
  try{result=await spotify('/me/playlists',{name:list.title.trim().slice(0,100)||'Sonexo',public:false})}
  catch(e){
   if(e instanceof ExportError)throw e;
   throw new ExportError('No se pudo confirmar la creación. Revisa tu biblioteca en Spotify antes de volver a intentarlo.');
  }
  if(!/^[a-zA-Z0-9]+$/.test(result?.id||''))throw new ExportError('Spotify no devolvió un enlace válido. Revisa tu biblioteca.');
  const url='https://open.spotify.com/playlist/'+result.id;
  const tracks=[...uris];
  let added=0;
  try{
   while(added<tracks.length){
    const batch=tracks.slice(added,added+100);
    await spotify('/playlists/'+result.id+'/items',{uris:batch});
    added+=batch.length;
   }
  }catch(e){
   report({status:'error',url,message:'La lista se creó, pero solo se confirmó la carga de '+added+' de '+tracks.length+' canciones. Revísala antes de reintentar. '+(e instanceof ExportError?e.message:'')},list);
   return;
  }
  const skipped=list.tracks.length-added;
  report({status:'success',url,message:'Playlist privada creada en Spotify. '+added+' de '+list.tracks.length+' pistas añadidas.'+
   (skipped?' Se omitieron duplicados y coincidencias dudosas.':'')},list);
 }
 function fail(report,error,list){
  report({status:'error',message:error instanceof ExportError?error.message:'No se pudo conectar con Spotify. Comprueba tu conexión e inténtalo de nuevo.'},list);
 }
 async function start(list,clientId,report){
  if(busy)return;
  busy=true;
  try{
   if(!validList(list))throw new ExportError('Faltan canciones con título y artista para exportar.');
   const id=String(clientId||'').trim();
   if(connected()&&(!id||id===token.clientId))await transfer(list,report);
   else await authorize(list,id);
  }catch(e){fail(report,e,list)}
  finally{busy=false}
 }
 async function resume(report){
  const url=new URL(location.href),q=url.searchParams,state=q.get('state'),code=q.get('code'),error=q.get('error');
  if(busy||!state?.startsWith('sonexo_')||(!q.has('code')&&!q.has('error')))return null;
  busy=true;
  let list=null;
  try{
   for(const name of ['code','state','error','error_description'])q.delete(name);
   history.replaceState(history.state,'',url.pathname+url.search+url.hash);
   const pending=JSON.parse(sessionStorage.getItem(key)||'null');
   if(!pending||pending.state!==state||pending.redirect!==callback())throw new ExportError('Esta conexión de Spotify no pertenece a la sesión actual. Vuelve a iniciarla.');
   sessionStorage.removeItem(key);
   if(!validList(pending.list)||!validId(pending.clientId)||!pending.verifier)throw new ExportError('Vuelve a iniciar la exportación desde Sonexo.');
   list=pending.list;
   if(error||!code)throw new ExportError('Spotify no autorizó la conexión. Tu playlist sigue disponible en Sonexo.');
   if(!(Date.now()-pending.created<15*60*1000))throw new ExportError('La autorización caducó. Vuelve a conectar Spotify.');
   report({status:'progress',message:'Conectando con Spotify…'},list);
   await exchange(pending,code);
   await transfer(list,report);
  }catch(e){fail(report,e,list)}
  finally{busy=false}
  return list;
 }
 return {start,resume,connected};
})();
