// Ofertas y respuestas cifradas. Se intenta el enlace directo en la red
// local antes de usar el canal alternativo para mapas.
const tvLink=(()=>{
 function available(){
  return !!globalThis.crypto?.subtle&&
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
   if(!/^[A-Za-z0-9_-]{40,48000}$/.test(data))throw new Error('Invalid TV message');
   const raw=Uint8Array.from(atob(data.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
   const plain=await api.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:bytes(address)},key,raw.slice(12));
   return new TextDecoder().decode(plain);
  }
  return {id,seal,unseal};
 }
 async function exchange(action,key,data,signal){
  const response=await fetch('/api/galaxy?tv=1',{
   method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',
   cache:'no-store',body:JSON.stringify({action,key,data}),signal,keepalive:action==='remove'||action==='clear'
  });
  if(response.status===409)throw new DOMException('TV code in use','InvalidStateError');
  if(!response.ok)throw new Error('TV pairing: '+response.status);
  if(action==='read'||action==='poll')return (await response.json()).data;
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
 // Algunos televisores no exponen rutas de red locales. En ese caso,
 // intercambiar solo el último mapa cifrado, nunca audio ni capturas.
 async function relay(secret,nonce,receiver,signal){
  const a=await secret.id('screen:'+nonce),b=await secret.id('remote:'+nonce);
  const [outgoing,incoming]=receiver?[a,b]:[b,a];
  const channel=new EventTarget(),controller=new AbortController();
  const pending=controller.signal;
  let last=Date.now(),stamp=0,sequence=0,seen=0,previous='',writing=false;
  channel.readyState='connecting';
  channel.bufferedAmount=0;
  async function send(text){
   const data=await secret.seal(outgoing,JSON.stringify([++sequence,text]));
   if(data.length>48000)throw Error('TV map too large');
   if(!pending.aborted)await exchange('frame',outgoing,data,pending);
  }
  function close(){
   if(pending.aborted)return;
   controller.abort();
   signal?.removeEventListener('abort',close);
   channel.readyState='closed';
   exchange('clear',outgoing).catch(()=>{});
   channel.dispatchEvent(new Event('close'));
  }
  if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
  signal?.addEventListener('abort',close,{once:true});
  async function read(){
   const payload=await exchange('poll',incoming,undefined,pending);
   if(!payload&&seen){close();return false}
   if(!payload||payload===previous)return false;
   const [n,text]=JSON.parse(await secret.unseal(incoming,payload));
   if(!Number.isSafeInteger(n)||n<=seen||typeof text!=='string')return false;
   previous=payload;seen=n;last=Date.now();
   if(!receiver&&text!=='ready')return false;
   if(receiver&&text!=='ready'){
    if(channel.onmessage)channel.onmessage({data:text});
    else setTimeout(()=>channel.onmessage?.({data:text}),0);
   }
   return true;
  }
  async function cycle(){
   try{
    while(!pending.aborted){
     await wait(pending,null,null,null,receiver?1750:4000);
     try{
      if(receiver&&Date.now()-stamp>8000){await send('ready');stamp=Date.now()}
      await read();
     }catch{} // Una pérdida aislada se recupera con el siguiente mapa.
     if(Date.now()-last>25000)break;
    }
   }catch{}finally{close()}
  }
  // Al cerrar, retirar nuestro mensaje. Un buzón vacío tras la vinculación
  // también puede indicar que el dispositivo ya se desconectó.
  channel.send=text=>{
   if(receiver||writing||pending.aborted||Date.now()-stamp<2200)return;
   writing=true;stamp=Date.now();
   send(text).catch(()=>{}).finally(()=>{writing=false});
  };
  const deadline=setTimeout(close,18000);
  try{
   await send('ready');
   while(!await read())await wait(pending,null,null,null,900);
   channel.readyState='open';
   cycle();
   return {channel,close,relay:true};
  }catch(error){close();throw error}
  finally{clearTimeout(deadline)}
 }
 async function connect({code:pin,receiver,signal,ready}){
  if(!available())throw new DOMException('Web Crypto unavailable','NotSupportedError');
  if(typeof pin!=='string'||!/^\d{10}$/.test(pin))throw new DOMException('Invalid code','NotFoundError');
  if(signal?.aborted)throw signal.reason||new DOMException('Cancelled','AbortError');
  let peer;
  try{peer=new RTCPeerConnection({iceServers:[]})}catch{}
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
   peer?.close();
  }
  function cancel(){close()}
  function bind(link){
   channel=link;
   channel.addEventListener('close',()=>close(new DOMException('Channel closed','NetworkError')),{once:true});
  }
  signal?.addEventListener('abort',cancel,{once:true});
  const pause=ms=>wait(pending,null,null,null,ms);
  async function describe(type){
   if(!peer)return 'map';
   const local=type==='offer'?await peer.createOffer():await peer.createAnswer();
   await peer.setLocalDescription(local);
   // Si el navegador oculta sus rutas locales, el otro extremo aún puede
   // aportar candidatos. Enviar una sola descripción con lo ya reunido.
   await wait(pending,peer,'icegatheringstatechange',()=>peer.iceGatheringState==='complete',4500);
   return peer.localDescription.sdp;
  }
  async function publish(type,key){
   const description=await describe(type).catch(()=>{peer?.close();peer=null;return 'map'});
   if(pending.aborted)throw pending.reason;
   const data=await secret.seal(key,description);
   await exchange('put',key,data,pending);
   own=key;
   return data;
  }
  let secret,offer,answer;
  async function fallback(){
   const saved=own;
   own=null;
   close();
   try{return await relay(secret,offer+':'+answer,receiver,signal)}
   finally{if(saved)exchange('remove',saved).catch(()=>{})}
  }
  try{
   secret=await keys(pin);
   const offerKey=await secret.id('offer');
   if(pending.aborted)throw pending.reason;
   if(receiver){
    if(peer)try{bind(peer.createDataChannel('sonexo-tv'))}catch{peer.close();peer=null}
    offer=await publish('offer',offerKey);
    ready?.();
    // La respuesta queda ligada a esta oferta, aunque se repita el código.
    const answerKey=await secret.id('answer:'+offer);
    do{
     await pause(2500);
     answer=await exchange('read',answerKey,undefined,pending);
    }while(!answer);
    const sdp=await secret.unseal(answerKey,answer);
    if(sdp==='map'||!peer)return fallback();
    await peer.setRemoteDescription({type:'answer',sdp});
   }else{
    offer=await exchange('read',offerKey,undefined,pending);
    if(!offer){await pause(1200);offer=await exchange('read',offerKey,undefined,pending)}
    if(!offer)throw new DOMException('Unknown TV code','NotFoundError');
    const sdp=await secret.unseal(offerKey,offer);
    if(sdp==='map'||!peer){
     peer?.close();peer=null;
    }else{
     peer.addEventListener('datachannel',e=>bind(e.channel),{once:true});
     await peer.setRemoteDescription({type:'offer',sdp});
    }
    answer=await publish('answer',await secret.id('answer:'+offer));
   }
   // Mantener la respuesta hasta que la TV la lea, también si solo
   // dispone de la vista de mapas.
   if(!peer||!peer.localDescription)return fallback();
   const host=/^a=candidate:.* typ host\b/m;
   const routes=host.test(peer.localDescription.sdp)||host.test(peer.remoteDescription.sdp);
   if(!routes)return fallback();
   opening=setTimeout(()=>close(new DOMException('No local ICE connection','NetworkError')),10000);
   if(!receiver)await wait(pending,peer,'datachannel',()=>!!channel);
   await wait(pending,channel,'open',()=>channel.readyState==='open');
   clearTimeout(timeout);
   clearTimeout(opening);
   remove();
   return {channel,peer,close:cancel};
  }catch(error){
   const failure=pending.aborted&&pending.reason||error;
   close();
   if(failure.name==='NetworkError'&&answer&&!signal?.aborted)return fallback();
   throw failure;
  }
 }
 return {available,code,connect};
})();
