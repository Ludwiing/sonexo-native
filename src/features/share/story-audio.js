// Los recortes autorizados pertenecen al perfil en este navegador. No se
// guardan en las preferencias sincronizadas ni en los enlaces de galaxias.
const storyAudio=(()=>{
 const scope=()=>JSON.stringify(typeof profileSession!=='undefined'&&profileSession.name?
  profileSession.prefix():'sonexo.v1.')+':';
 function key(song){
  const normalize=s=>typeof s==='string'?s.normalize().trim().replace(/\s+/g,' ').toLowerCase():'';
  const artist=normalize(song?.artist),title=normalize(song?.title);
  return artist&&title?scope()+JSON.stringify([artist,title,normalize(song.album)]):'';
 }
 // Copiar únicamente el tramo elegido. El grabador aplicará sus fundidos
 // una sola vez, igual que al usar el archivo por primera vez.
 function cut(buffer,startSeconds=0){
  if(!Number.isFinite(startSeconds)||startSeconds<0||!buffer?.length)return null;
  const rate=buffer.sampleRate,channels=Math.min(2,buffer.numberOfChannels);
  const start=Math.floor(startSeconds*rate),frames=Math.min(15*rate,buffer.length-start);
  if(!(frames>0&&channels>0))return null;
  const samples=Array.from({length:channels},(_,i)=>buffer.getChannelData(i));
  const size=frames*channels*2,data=new DataView(new ArrayBuffer(44+size));
  function tag(at,text){
   for(let i=0;i<text.length;i++)data.setUint8(at+i,text.charCodeAt(i));
  }
  tag(0,'RIFF');data.setUint32(4,36+size,true);tag(8,'WAVEfmt ');
  data.setUint32(16,16,true);data.setUint16(20,1,true);data.setUint16(22,channels,true);
  data.setUint32(24,rate,true);data.setUint32(28,rate*channels*2,true);
  data.setUint16(32,channels*2,true);data.setUint16(34,16,true);
  tag(36,'data');data.setUint32(40,size,true);
  let offset=44;
  for(let i=start;i<start+frames;i++)for(let c=0;c<channels;c++){
   const sample=Math.max(-1,Math.min(1,samples[c][i]));
   data.setInt16(offset,Math.round(sample*(sample<0?32768:32767)),true);
   offset+=2;
  }
  return new Blob([data.buffer],{type:'audio/wav'});
 }
 // El modo privado, una actualización bloqueada o la falta de cuota no
 // deben impedir la exportación. Esperar el commit antes de confirmar.
 function access(id,mode,op){
  return new Promise(resolve=>{
   const allowed=()=>typeof id==='string'&&id.startsWith(scope());
   if(!allowed())return resolve(null);
   let tx,done=false;
   const timer=setTimeout(()=>{
    try{tx?.abort()}catch{}
    finish(null);
   },1600);
   function finish(value){
    done=true;
    clearTimeout(timer);
    resolve(value);
   }
   try{
    const open=indexedDB.open('sonexo.story-audio',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('clips');
    open.onblocked=open.onerror=()=>finish(null);
    open.onsuccess=()=>{
     const db=open.result;
     try{
      if(done||!allowed())return finish(null);
      tx=db.transaction('clips',mode);
      tx.onabort=()=>finish(null);
      const request=op(tx.objectStore('clips'));
      tx.oncomplete=()=>finish(allowed()?(mode==='readonly'?request.result:true):null);
     }catch{finish(null)}
     finally{db.close()}
    };
   }catch{finish(null)}
  });
 }
 const valid=blob=>blob instanceof Blob&&blob.type==='audio/wav'&&blob.size>44;
 async function get(id){
  const blob=await access(id,'readonly',store=>store.get(id));
  return valid(blob)?blob:null;
 }
 async function set(id,blob){
  return valid(blob)&&!!await access(id,'readwrite',store=>store.put(blob,id));
 }
 async function remove(id){
  return !!await access(id,'readwrite',store=>store.delete(id));
 }
 // El catálogo para historias solo sirve grabaciones autorizadas para
 // video. Las muestras del reproductor no son una fuente de exportación.
 async function preview(song,signal){
  if(!song?.artist||!song.title)return null;
  const query=new URLSearchParams({artist:song.artist,title:song.title,album:song.album||''});
  const res=await fetch('/api/story-audio?'+query,{
   credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal
  });
  if(res.status===204)return null;
  if(res.status!==200||!res.headers.get('content-type')?.startsWith('audio/'))throw Error('Audio unavailable');
  const credit=res.headers.get('X-Sonexo-Credit');
  if(credit&&credit!=='incompetech')throw Error('Unknown attribution');
  const blob=await res.blob();
  if(!blob.size)throw Error('Empty audio');
  return {blob,credit};
 }
 return {key,cut,get,set,remove,preview};
})();
