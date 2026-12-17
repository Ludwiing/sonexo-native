// Solo la cookie HttpOnly autentica. El indicador local evita hacer una
// consulta de sesión en cada visita de un invitado.
const profileSession=(()=>{
 const marker='sonexo.session',outbox='sonexo.orbit.pending',pending=new Map();
 const events=[];
 const signIn=location.hash.match(/^#signin=(ok|deleted|error|linked|conflict|unavailable)$/)?.[1];
 const synced=new Set(['theme','covers','language','weights','affinityPreset','affinityLanguage','affinityOtherArtist',
  'mapDimension','mapDrag','stillMap','youtubeAutoplay','youtubeVideos','saved','galaxies','lastMix','playlists','harmony']);
 let current,write,timer,orbitTimer,issue=0;
 async function request(action,params={}){
  const body=JSON.stringify({action,...params});
  const res=await fetch('/api/profile',{method:'POST',redirect:'error',credentials:'same-origin',
   referrerPolicy:'strict-origin',headers:{'Content-Type':'application/json'},body,
   keepalive:body.length<20000,signal:AbortSignal.timeout(12000)});
  if(!res.ok){
   const reason=action.startsWith('spotify')?(await res.json().catch(()=>null))?.error:null;
   throw Object.assign(Error(),{status:res.status,reason});
  }
  return res.json();
 }
 async function spotify(action,params={}){
  if(!current?.spotifyPlayback)throw Error();
  if(action!=='spotifyToken'&&!await flush())throw Error();
  try{
   const result=await request(action,{...params,name:current.name,batchKey:current.batchKey});
   if(typeof result.linked==='boolean')current.spotifyPlayback={linked:result.linked,label:result.label};
   return result;
  }catch(e){
   if(action==='spotifyToken'&&e.reason==='expired')current.spotifyPlayback={linked:false};
   throw e;
  }
 }
 function mark(on){
  try{if(on)localStorage.setItem(marker,'1');else localStorage.removeItem(marker)}catch{}
  try{sessionStorage.removeItem(outbox)}catch{}
 }
 function checkpoint(){
  try{
   if(events.length)sessionStorage.setItem(outbox,JSON.stringify({batchKey:current.batchKey,events}));
   else sessionStorage.removeItem(outbox);
  }catch{}
 }
 function recover(){
  try{
   const saved=JSON.parse(sessionStorage.getItem(outbox));
   if(current.batchKey&&saved?.batchKey===current.batchKey&&Array.isArray(saved.events)){
    for(const e of saved.events){
     if(!current.orbitIds.includes(e?.id)&&applyOrbit(current,e))events.push(e);
    }
   }
  }catch{}
  checkpoint();
  if(events.length)orbitTimer=setTimeout(flush,100);
 }
 async function init(){
  try{
   if(signIn){
    history.replaceState(null,'','/');
    if(signIn==='ok'||signIn==='deleted')mark(signIn==='ok');
   }
   if(signIn!=='ok'&&!localStorage.getItem(marker))return;
   current=await request('read');
   recover();
  }catch(e){if(e.status===401)mark(false);else issue=e.status||'network'}
 }
 function status(){
  const el=document.getElementById('syncNote');
  if(el)el.textContent=issue?tr('Sin sincronizar. Reintenta antes de salir.','Not synced. Try again before leaving.'):
   pending.size||events.length||write?tr('Guardando…','Saving…'):tr('Sincronizado','Synced');
 }
 async function flush(){
  clearTimeout(timer);clearTimeout(orbitTimer);
  while(write)await write;
  if(!current)return true;
  if(!pending.size&&!events.length)return !issue;
  const changes=Object.fromEntries(pending);
  const send=()=>request('update',{name:current.name,revision:current.revision,changes});
  write=(async()=>{
   try{
    while(events.length){
     const batch=events.slice(0,16);
     let response;
     for(const delay of [0,400,1200,3000]){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      try{
       response=await request('orbit',{events:batch,name:current.name,batchKey:current.batchKey});break;
      }catch(err){
       if(delay===3000||![409,503].includes(err.status))throw err;
      }
     }
     events.splice(0,batch.length);
     checkpoint();
     current.orbit=response.orbit;
     current.orbitIds=[];
     for(const pendingEvent of events)applyOrbit(current,pendingEvent);
    }
    issue=0;
    if(!Object.keys(changes).length)return;
    let result;
    try{result=await send()}
    catch(err){
     if(err.status!==409)throw err;
     // Reintentar cambios en claves diferentes. Nunca sobrescribir una lista
     // modificada en otro dispositivo con una copia desactualizada.
     const latest=await request('read');
     if(latest.name!==current.name||latest.batchKey!==current.batchKey||Object.keys(changes).some(k=>
        JSON.stringify(latest.preferences[k])!==JSON.stringify(current.preferences[k])))throw err;
     current={...latest,orbit:current.orbit};
     result=await send();
    }
    current.revision=result.revision;
    for(const [k,v] of Object.entries(changes)){
     current.preferences[k]=v;
     if(pending.get(k)===v)pending.delete(k);
    }
    issue=0;
   }catch(e){
    issue=e.status||503;
    if(typeof notify==='function')notify(issue===409?
     tr('Hay cambios en otro dispositivo. Recarga para consultarlos.','Changes on another device. Reload to see them.'):
     tr('No se guardaron los cambios en tu cuenta. Reintenta en Mi perfil.','Your changes were not saved. Retry in My profile.'),5000);
   }finally{write=null;status()}
  })();
  await write;
  if(!issue&&(pending.size||events.length))return flush();
  return !issue;
 }
 function record(data){
  if(!current)return false;
  const event={...data,id:crypto.randomUUID()};
  if(!applyOrbit(current,event))return false;
  events.push(event);
  checkpoint();status();
  clearTimeout(orbitTimer);
  if(document.hidden||events.length>=16)flush();
  else orbitTimer=setTimeout(flush,750);
  return true;
 }
 async function authorize(provider,{remove=false,host,onConfirm,link=false,password,onLinked,onError}={}){
  if(current&&!await flush())throw Error();
  const params=link?{provider,link,name:current.name,password}:{provider,remove};
  const {url,clientId,nonce}=await request('authorize',params);
  if(!host?.isConnected)return;
  if(url){onConfirm?.();return location.assign(url)}
  if(!clientId||!nonce||!await youtubeExport.prepare()||!window.google?.accounts?.id)throw Error();
  if(!host.isConnected)return;
  if(remove){
   const slot=document.createElement('div');
   slot.className='googleSignIn';
   host.replaceChildren(slot);host=slot;
  }
  renderGoogle(host,{clientId,nonce,onConfirm,link,onLinked,onError});
 }
 function renderGoogle(host,{clientId,nonce,onConfirm,link,onLinked,onError}){
  const google=window.google.accounts.id;
  google.initialize({client_id:clientId,nonce,auto_select:false,callback:async({credential})=>{
   if(!host.isConnected)return;
   try{
    onConfirm?.();
    const res=await fetch('/api/auth',{method:'POST',redirect:'error',credentials:'same-origin',
     headers:{'Content-Type':'application/json'},body:JSON.stringify({credential}),signal:AbortSignal.timeout(12000)});
    if(!res.ok)throw Object.assign(Error(),{status:res.status});
    const {result}=await res.json();
    if(link){
     if(result!=='linked')throw Error();
     current.googleLinked=true;
     if(host.isConnected)onLinked();
     return;
    }
    mark(result==='ok');location.reload();
   }catch(err){
    if(!host.isConnected)return;
    if(onError)return onError(err);
    const msg=$('authMsg');
    if(msg)msg.textContent=profileFailure(err.status,'google');
   }
  }});
  // Google dibuja a un ancho fijo. Recalcularlo solo al cambiar el espacio
  // disponible (por ejemplo, al girar el teléfono), sin reiniciar el acceso.
  let width=0;
  function draw(){
   if(!host.isConnected){observer?.disconnect();return}
   const next=Math.min(400,host.clientWidth);
   if(!next||width===next)return;
   width=next;
   host.replaceChildren();
   google.renderButton(host,{type:'standard',theme:'filled_black',size:'large',shape:'pill',
    text:'continue_with',width:String(width),locale:tr('es','en')});
  }
  const observer=window.ResizeObserver?new ResizeObserver(draw):null;
  draw();observer?.observe(host);
 }
 function set(key,data){
  pending.set(key,structuredClone(data));
  clearTimeout(timer);timer=setTimeout(flush,850);status();
 }
 async function change(action,args){
  if(action==='logout'&&!await flush())throw Error();
  await request(action,args);
  mark(action==='login'||action==='register');
  if(current){
   for(const key of ['heard','heardKeys','recent','recentSearches','lastVideo','playService','chartRotation','homeNext']){
    try{(key==='lastVideo'?localStorage:sessionStorage).removeItem(prefix()+key)}catch{}
   }
  }
  location.reload();
 }
 function prefix(){return 'sonexo.user.'+current.name+'.'}
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&(pending.size||events.length))flush()});
 window.addEventListener('pagehide',()=>{if(pending.size||events.length)flush()});
 window.addEventListener('online',()=>{if(pending.size||events.length)flush()});
 return {init,change,flush,set,status,prefix,record,authorize,signIn,spotify,
  get spotifyPlayback(){return current?.spotifyPlayback},
  providers:()=>request('providers'),
  get googleLinked(){return current?.provider==='google'||!!current?.googleLinked},
  get provider(){return current?.provider},get orbit(){return current?.orbit||[]},
  get name(){return current?.name},get issue(){return issue},
  sync:key=>synced.has(key),value:key=>pending.has(key)?pending.get(key):current.preferences[key]};
})();
if(location.pathname!=='/tv')await profileSession.init();
