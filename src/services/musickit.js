// El JWT web firmado es público, está restringido a la app y se guarda en memoria.
let musicKitRequest, musicKitExpiry=0;
async function refreshAppleService(){
 if(!services.appleServer)return Boolean(services.appleToken);
 if(services.appleToken&&musicKitExpiry>Date.now()/1000+300)return true;
 if(musicKitRequest)return musicKitRequest;
 musicKitRequest=(async()=>{
  try{
   const res=await fetch('/api/musickit',{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)});
   if(!res.ok)throw Error();
   const {token,expires}=await res.json();
   if(!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)||!Number.isFinite(expires)||expires<=Date.now()/1000)throw Error();
   services.appleToken=token;
   musicKitExpiry=expires;
  }catch{
   if(musicKitExpiry<=Date.now()/1000)services.appleToken='';
  }
  return Boolean(services.appleToken);
 })();
 try{return await musicKitRequest}finally{musicKitRequest=null}
}
