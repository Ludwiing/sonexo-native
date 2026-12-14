// Solo la cookie HttpOnly autentica. El indicador local evita hacer una
// consulta de sesión en cada visita de un invitado.
const profileSession=(()=>{
 const marker='sonexo.session',pending=new Map();
 const synced=new Set(['theme','covers','language','weights','affinityPreset','affinityLanguage',
  'mapDimension','mapDrag','stillMap','youtubeAutoplay','youtubeVideos','saved','galaxies','lastMix','playlists','harmony']);
 let current,write,timer,issue=0;
 async function request(action,params={}){
  const body=JSON.stringify({action,...params});
  const res=await fetch('/api/profile',{method:'POST',redirect:'error',credentials:'same-origin',
   referrerPolicy:'strict-origin',headers:{'Content-Type':'application/json'},body,
   keepalive:body.length<20000,signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Object.assign(Error(),{status:res.status});
  return res.json();
 }
 function mark(on){
  try{if(on)localStorage.setItem(marker,'1');else localStorage.removeItem(marker)}catch{}
 }
 async function init(){
  try{
   if(!localStorage.getItem(marker))return;
   current=await request('read');
  }catch(e){if(e.status===401)mark(false);else issue=503}
 }
 function status(){
  const el=document.getElementById('syncNote');
  if(el)el.textContent=issue?tr('Sin sincronizar. Reintenta antes de salir.','Not synced. Try again before leaving.'):
   pending.size||write?tr('Guardando…','Saving…'):tr('Sincronizado','Synced');
 }
 async function flush(){
  clearTimeout(timer);
  while(write)await write;
  if(!current)return true;
  if(!pending.size)return !issue;
  const changes=Object.fromEntries(pending);
  const send=()=>request('update',{name:current.name,revision:current.revision,changes});
  write=(async()=>{
   try{
    let result;
    try{result=await send()}
    catch(err){
     if(err.status!==409)throw err;
     // Reintentar cambios en claves diferentes. Nunca sobrescribir una lista
     // modificada en otro dispositivo con una copia desactualizada.
     const latest=await request('read');
     if(latest.name!==current.name||Object.keys(changes).some(k=>
        JSON.stringify(latest.preferences[k])!==JSON.stringify(current.preferences[k])))throw err;
     current=latest;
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
  if(!issue&&pending.size)return flush();
  return !issue;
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
   for(const key of ['heard','heardKeys','recent','lastVideo','playService','chartRotation']){
    try{(key==='lastVideo'?localStorage:sessionStorage).removeItem(prefix()+key)}catch{}
   }
  }
  location.reload();
 }
 function prefix(){return 'sonexo.user.'+current.name+'.'}
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&pending.size)flush()});
 window.addEventListener('online',()=>{if(pending.size)flush()});
 return {init,change,flush,set,status,prefix,
  get name(){return current?.name},get issue(){return issue},
  sync:key=>synced.has(key),value:key=>pending.has(key)?pending.get(key):current.preferences[key]};
})();
await profileSession.init();
