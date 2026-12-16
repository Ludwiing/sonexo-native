// El servidor guarda solo la oferta y la respuesta cifradas. La sesión de
// Sonexo viaja directamente por el canal de datos, sin STUN ni TURN externos.
const tvLink=(()=>{
 function available(){
  return typeof RTCPeerConnection==='function'&&!!globalThis.crypto?.subtle&&
   typeof AbortController==='function'&&typeof TextEncoder==='function';
 }
 function code(){
  let digits='';
  while(digits.length<10){
   for(const byte of crypto.getRandomValues(new Uint8Array(16))){
    if(byte<250)digits+=byte%10; // Evita sesgar los primeros dígitos.
    if(digits.length===10)break;
   }
  }
  return digits;
 }
 async function keys(pin){
  const bytes=s=>new TextEncoder().encode(s),api=crypto.subtle;
  const source=await api.importKey('raw',bytes(pin),'PBKDF2',false,['deriveBits']);
  const seed=new Uint8Array(await api.deriveBits({
   name:'PBKDF2',hash:'SHA-256',salt:bytes('sonexo/tv/v1'),iterations:250000
  },source,256));
  const derive=async label=>new Uint8Array(await api.digest('SHA-256',new Uint8Array([...seed,...bytes(label)])));
  const id=async label=>Array.from(await derive(label),n=>n.toString(16).padStart(2,'0')).join('');
  const key=await api.importKey('raw',await derive('sdp'),'AES-GCM',false,['encrypt','decrypt']);
  async function seal(address,sdp){
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const body=await api.encrypt({name:'AES-GCM',iv,additionalData:bytes(address)},key,bytes(sdp));
   return btoa(String.fromCharCode(...iv,...new Uint8Array(body))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }
  async function unseal(address,data){
   if(!/^[A-Za-z0-9_-]{40,20000}$/.test(data))throw new Error('Invalid TV message');
   const raw=Uint8Array.from(atob(data.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
   const plain=await api.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:bytes(address)},key,raw.slice(12));
   return new TextDecoder().decode(plain);
  }
  return {id,seal,unseal};
 }
 async function exchange(action,key,data,signal){
  const response=await fetch('/api/galaxy?tv=1',{
   method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',
   cache:'no-store',body:JSON.stringify({action,key,data}),signal,keepalive:action==='remove'
  });
  if(response.status===409)throw new DOMException('TV code in use','InvalidStateError');
  if(!response.ok)throw new Error('TV pairing: '+response.status);
  if(action==='read')return (await response.json()).data;
 }
 // Esperar ICE completo antes de publicar cada descripción. La cancelación
 // libera la espera incluso cuando el navegador no emite más eventos.
 function wait(signal,target,event,ready,delay){
  return new Promise((resolve,reject)=>{
   let timer;
   function done(){
    clearTimeout(timer);
    target?.removeEventListener(event,check);
    signal.removeEventListener('abort',done);
    if(signal.aborted)reject(signal.reason||new DOMException('Cancelled','AbortError'));
    else resolve();
   }
   function check(){if(ready())done()}
   if(signal.aborted)return done();
   signal.addEventListener('abort',done);
   if(delay)timer=setTimeout(done,delay);
   if(target){target.addEventListener(event,check);check()}
  });
 }
 async function connect({code:pin,receiver,signal,ready}){
  if(!available())throw new DOMException('WebRTC unavailable','NotSupportedError');
  if(typeof pin!=='string'||!/^\d{10}$/.test(pin))throw new DOMException('Invalid code','NotFoundError');
  if(signal?.aborted)throw signal.reason||new DOMException('Cancelled','AbortError');
  const peer=new RTCPeerConnection({iceServers:[]});
  const controller=new AbortController(),pending=controller.signal;
  let channel,own,closed=false,opening;
  const timeout=setTimeout(()=>close(new DOMException('TV pairing timed out','TimeoutError')),receiver?120000:22000);
  function remove(){
   if(own)exchange('remove',own).catch(()=>{});
   own=null;
  }
  function close(reason){
   if(closed)return;
   closed=true;
   clearTimeout(timeout);
   clearTimeout(opening);
   signal?.removeEventListener('abort',cancel);
   controller.abort(reason);
   remove();
   channel?.close();
   peer.close();
  }
  function cancel(){close()}
  function bind(link){
   channel=link;
   channel.addEventListener('close',cancel,{once:true});
  }
  signal?.addEventListener('abort',cancel,{once:true});
  const pause=ms=>wait(pending,null,null,null,ms);
  async function publish(type,key){
   const local=type==='offer'?await peer.createOffer():await peer.createAnswer();
   await peer.setLocalDescription(local);
   // Si el navegador oculta sus rutas locales, el otro extremo aún puede
   // aportar candidatos. Enviar una sola descripción con lo ya reunido.
   await wait(pending,peer,'icegatheringstatechange',()=>peer.iceGatheringState==='complete',4500);
   const data=await secret.seal(key,peer.localDescription.sdp);
   await exchange('put',key,data,pending);
   own=key;
   return data;
  }
  let secret;
  try{
   secret=await keys(pin);
   const offerKey=await secret.id('offer');
   if(receiver){
    bind(peer.createDataChannel('sonexo-tv'));
    const offer=await publish('offer',offerKey);
    ready?.();
    // La respuesta queda ligada a esta oferta, aunque se repita el código.
    const answerKey=await secret.id('answer:'+offer);
    let answer;
    do{
     await pause(2500);
     answer=await exchange('read',answerKey,undefined,pending);
    }while(!answer);
    await peer.setRemoteDescription({type:'answer',sdp:await secret.unseal(answerKey,answer)});
   }else{
    let offer=await exchange('read',offerKey,undefined,pending);
    if(!offer){await pause(1200);offer=await exchange('read',offerKey,undefined,pending)}
    if(!offer)throw new DOMException('Unknown TV code','NotFoundError');
    peer.addEventListener('datachannel',e=>bind(e.channel),{once:true});
    await peer.setRemoteDescription({type:'offer',sdp:await secret.unseal(offerKey,offer)});
    await publish('answer',await secret.id('answer:'+offer));
   }
   const host=/^a=candidate:.* typ host\b/m;
   const routes=host.test(peer.localDescription.sdp)||host.test(peer.remoteDescription.sdp);
   opening=setTimeout(()=>close(new DOMException('No local ICE connection','NetworkError')),routes?14000:6500);
   if(!receiver)await wait(pending,peer,'datachannel',()=>!!channel);
   await wait(pending,channel,'open',()=>channel.readyState==='open');
   clearTimeout(timeout);
   clearTimeout(opening);
   remove();
   return {channel,peer,close:cancel};
  }catch(error){
   const failure=pending.aborted&&pending.reason||error;
   close();
   throw failure;
  }
 }
 return {available,code,connect};
})();
