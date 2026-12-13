let streaming = null;
let previewRetry=false;
let previewPlan=null;
function cancelPreviewPlan(){
 previewPlan=null;
 previewMix.discard();
}
let fullProblem='';
let streamPlaying = false;
const isRunning = () => streaming ? streamPlaying : !audio.paused;

function credit(v) {
 const prefix = loopOn ? '∞ Affinity Loop · ' : queue.length > 1 ? (position+1)+'/'+queue.length+' · ' : '';
 const source = streaming ? names[serviceName] : 'Fragmento';
 $('by').textContent = prefix + v.artist + ' · ' + source;
}

function syncPlayer(){
 if(!loopOn)cancelPreviewPlan();
 const running=isRunning();
 app.classList.toggle('audible',running);
 const directApple=!streaming&&!loadingSample&&!fullProblem&&!previewRetry&&serviceName!=='youtube'&&currentSample?.t&&
  !services.appleServer&&!services.appleToken&&!services.spotifyId;
 const link=$('storeLink');
 if(directApple){
  const v=currentSample;
  const country=navigator.language?.match(/-([a-z]{2})$/i)?.[1].toLowerCase()||'us';
  const id=samples.get(v.id)?.appleId||v.a.storeIds?.[clean(v.t)];
  const known=/^[1-9]\d{0,14}$/.test(id);
  link.href='https://music.apple.com/'+country+'/'+(known?'song/'+id:'search?term='+encodeURIComponent(v.title+' '+v.artist));
  link.textContent='Apple Music ↗';
  link.title=(known?'Abrir la canción completa en Apple Music':'Buscar en Apple Music')+' · '+v.title;
  link.setAttribute('aria-label',link.title);
  link.hidden=false;
 }else if(!streaming)link.hidden=true;
 else if(link.textContent===names[serviceName]){
  link.title='Abrir en '+names[serviceName];link.setAttribute('aria-label',link.title);
 }
 $('listenMore').hidden=Boolean(streaming||directApple)||loadingSample;
 $('seek').setAttribute('aria-label',streaming?'Posición de la canción':'Posición del fragmento');
 for(const b of document.querySelectorAll('[data-sample]')){
  const playing=running&&(b.dataset.sample===currentSample?.id||b.dataset.sample===queueId);
  if(b.getAttribute('aria-pressed')!==String(playing)){
   b.innerHTML=ic(playing?'pause':'play');
   b.title=playing?'Pausar':b.getAttribute('aria-label');
   b.setAttribute('aria-pressed',String(playing));
  }
 }
 const mix=$('playMix');
 if(mix){
  const on=running&&queueId===mix.dataset.queue;
  mix.innerHTML=ic(on?'pause':'play')+(on?'Pausar':'Reproducir similares');
 }
 $('toggleAudio').innerHTML=ic(running?'pause':'play');
 $('toggleAudio').setAttribute('aria-label',running?'Pausar':'Reproducir');
 $('toggleAudio').disabled=loadingSample;
 $('prevAudio').disabled=position<=0;
 $('nextAudio').disabled=position>=queue.length-1;
 $('prevAudio').hidden=queue.length<2;syncLoop();loopMotion.sync();
}
function resetAudio(handoff){
 cancelPreviewPlan();
 ++sampleRequest;previewRetry=false;
 streaming?.stop();
 audio.onended=null;audio.onerror=null;audio.pause();
 loopMotion.resetTrack();
 streaming=null;streamPlaying=false;
 audio.removeAttribute('src');audio.load();$('seek').value=0;
 if(handoff){
  audio.onplay=audio.onpause=audio.onplaying=audio.ontimeupdate=null;
  previewMix.recycle(audio);
  handoff.el.volume=audio.volume;
  audio=handoff.el;bindPreview();
 }
}
function stopSample(){
 fullProblem='';
 resetLoop();
 resetAudio();loadingSample=false;queueId='';queue=[];position=-1;currentSample=null;
 $('player').hidden=true;syncPlayer();
}
async function resolvePreview(v,token){
 if(!samples.has(v.id)&&/^\d+$/.test(v.a.id)){
  const rows=await apple('lookup',{id:v.a.id,entity:'song',limit:200}).catch(()=>[]);
  for(const row of rows)if(String(row.collectionId)===v.a.id)rememberSample(v.a,row);
 }
 if(token!==sampleRequest)return;
 if(!samples.has(v.id)){
  const rows=await apple('search',{term:v.title+' '+v.artist,entity:'song',limit:15});
  const x=rows.find(x=>clean(x.trackName)===clean(v.title)&&clean(x.artistName)===clean(v.artist)&&x.previewUrl);
  if(x)rememberSample(v.a,x);
 }
 return samples.get(v.id);
}
// El ahorro de datos y las sesiones de reproducción completa no precargan audio.
function planNextPreview(remaining){
 if(!loopOn||loadingSample||streaming||remaining<0||remaining>6||!Number.isFinite(remaining))return;
 const next=loopCandidate();
 if(previewPlan&&previewPlan.id!==next?.id)cancelPreviewPlan();
 if(!next||!isRunning()||remaining===0)return next;
 if(navigator.onLine===false||navigator.connection?.saveData||currentService()){
  cancelPreviewPlan();return next;
 }
 if(!previewPlan){
  const plan=previewPlan={id:next.id,start:remaining,ready:false};
  const direct=samples.get(next.id);
  const prepare=sample=>{
   if(plan!==previewPlan||plan.ready)return;
   plan.ready=true;
   previewMix.prepare(next,sample||{...mobilePreview(next),server:true});
  };
  if(direct&&(navigator.maxTouchPoints||!services.appleToken))prepare(direct);
  else resolvePreview(next,sampleRequest).then(sample=>{
   if(plan===previewPlan&&!plan.ready)return navigator.maxTouchPoints?sample:longestPreview(sample);
  }).catch(()=>null).then(prepare);
 }else if(navigator.maxTouchPoints&&!previewPlan.ready&&remaining<=4&&previewPlan.start-remaining>=1.5){
  // No esperar el plazo completo de iTunes si la consulta móvil se atasca.
  previewPlan.ready=true;
  previewMix.prepare(next,{...mobilePreview(next),server:true});
 }
 return next;
}
function skipMissing(token,dir){
 if(token!==sampleRequest)return;
 if(loopOn&&dir===1&&navigator.onLine!==false){
  consecutiveMisses++;loopUnavailable.add(keyOf(currentSample));
  queue.splice(position,1);position--;
  advanceAudio();return;
 }
 if(queue[position+dir]&&navigator.onLine!==false){playAt(position+dir,dir);return}
 if(queue.length===1&&currentSample?.t){
  const v=currentSample;
  resetAudio();loadingSample=false;previewRetry=true;
  $('by').textContent=navigator.onLine===false?'Sin conexión · Reintentar':'Toca ▶ para reintentar';
  syncPlayer();
  $('listenMore').hidden=false;
  notify(navigator.onLine===false?'Sin conexión. Vuelve a intentarlo cuando tengas internet.':'No se pudo abrir la muestra de «'+v.title+'». Puedes reintentar o pulsar Escuchar más.',4200);
  return;
 }
 stopSample();notify('No hay más fragmentos disponibles en esta lista.',3400);
}
async function resumeAudio(token,dir=1){
 try{await audio.play()}
 catch(e){
  if(token!==sampleRequest||e.name==='AbortError')return;
  if(e.name==='NotAllowedError')notify('Pulsa reproducir para iniciar el fragmento.');
  else if(audio.onerror)audio.onerror();else skipMissing(token,dir);
 }
}
async function playAt(index,dir=1,previewOnly=false){
 if(!queue[index])return stopSample();
 fullProblem='';
 const handoff=loopOn&&!streaming&&!currentService()&&
  !(typeof pendingService!=='undefined'&&pendingService)&&
  !(typeof appleSessionProblem==='function'&&appleSessionProblem())&&previewMix.take(queue[index]);
 resetAudio(handoff);let token=sampleRequest;
 position=index;const v=currentSample=queue[index];loadingSample=true;
 $('player').hidden=false;$('now').textContent=v.title;
 $('storeLink').hidden=true;$('by').textContent='Preparando audio…';syncPlayer();
 function fullUnavailable(message){
  if(token!==sampleRequest)return;
  resetAudio();loadingSample=false;
  const source=names[serviceName]||'Apple Music';
  fullProblem=message||source+' no pudo reproducir la canción completa.';
  $('storeLink').hidden=true;$('by').textContent=source+' · Pulsa ▶ para reintentar';
  syncPlayer();
  if(overlay.hidden)accountPanel();
  else notify(fullProblem,5200);
 }
 try{
  // Si el oyente conectó una cuenta, la primera pulsación debe esperar
  // a que vuelva la sesión. Sin cuenta, el gesto táctil sigue siendo inmediato.
  if(!previewOnly&&typeof pendingService!=='undefined'&&pendingService){
   $('by').textContent='Recuperando tu sesión…';
   await pendingService;
   if(token!==sampleRequest)return;
  }
  const provider=previewOnly?null:currentService();
  if(!previewOnly&&!provider&&typeof appleSessionProblem==='function'&&appleSessionProblem())
   return fullUnavailable(appleSessionProblem());
  if(provider){
   if(serviceName==='youtube'&&!overlay.hidden)dismiss();
   streaming=provider;
   $('by').textContent='Conectando con '+names[serviceName]+'…';
   const valid=()=>token===sampleRequest && streaming===provider;
   const fallback=message=>{
    if(!valid())return;
    if(provider.allowPreviewFallback===false)return fullUnavailable(message);
    notify((message||'Canción no disponible.')+' Se intentará reproducir el fragmento.',4200);
    playAt(index,dir,true);
   };
   try{
    await provider.play(v,{
     ready(message){
      if(!valid()||streamPlaying)return;
      loadingSample=false;$('by').textContent=message;syncPlayer();
     },
     playing(){
      if(!valid())return;
      streamPlaying=true;loadingSample=false;
      $('storeLink').href=provider.url||v.a.url;
      $('storeLink').hidden=!validUrl($('storeLink').href);
      $('storeLink').textContent=names[serviceName];
      credit(v);syncPlayer();followPlayback();
     },
     pause(){if(valid()){streamPlaying=false;syncPlayer()}},
     progress(fraction,seconds){if(valid())setPlaybackPosition(fraction,seconds)},
     ended(){if(valid())playbackEnded()},
     error:fallback
    });
   }catch(error){fallback(error.message)}
   return;
  }
  // Para entradas de catálogo ya resueltas no hay que esperar otra petición.
  // En pantallas táctiles el primer play() debe ocurrir en el mismo gesto.
  $('by').textContent='Buscando fragmento…';
  const direct=samples.get(v.id),touch=!!navigator.maxTouchPoints;
  let retried=false;
  function open(sample,alreadyPlaying=false){
   const sourceToken=token;
   if(token!==sampleRequest)return;
   if(!sample)return skipMissing(token,dir);
   $('storeLink').href=sample.link;$('storeLink').textContent='Apple Music';
   $('storeLink').hidden=true;
   credit(v);
   if(!alreadyPlaying)audio.src=sample.url;
   audio.onerror=async()=>{
    if(sourceToken!==sampleRequest)return;
    if(retried){skipMissing(token,dir);return}
    retried=true;audio.onerror=null;cancelPreviewPlan();
    const retryToken=++sampleRequest;
    loadingSample=true;syncPlayer();
    try{
     let fallback;
     if(sample.server){
      samples.delete(v.id);
      fallback=await resolvePreview(v,retryToken);
     }else fallback=mobilePreview(v);
     if(retryToken!==sampleRequest)return;
     token=retryToken;open(fallback);
    }catch{skipMissing(retryToken,dir)}
   };
   audio.onended=()=>{if(sourceToken===sampleRequest)playbackEnded()};
   loadingSample=false;
   if(alreadyPlaying){
    followPlayback();syncPlayer();audio.ontimeupdate();return;
   }
   syncPlayer();
   return resumeAudio(token,dir);
  }
  if(handoff)return open(handoff.sample,true);
  if(direct&&(touch||!services.appleToken))return open(direct);
  if(touch)return open({...mobilePreview(v),server:true});
  let sample;
  try{sample=await longestPreview(await resolvePreview(v,token))}catch{}
  if(token!==sampleRequest)return;
  if(!sample){retried=true;sample=mobilePreview(v)}
  return open(sample);
 }catch{skipMissing(token,dir)}
}
function toggleAudio(){
 if(!currentSample||loadingSample)return;
 if(fullProblem){playAt(position);return}
 if(previewRetry){playAt(position,1,!currentService());return}
 if(streaming){streamPlaying?streaming.pause():streaming.resumeAudio();return}
 if(audio.paused)resumeAudio(sampleRequest);else audio.pause();
}
function playQueue(items,id,start=0){
 if(!items.length){notify('No hay canciones disponibles.');return}
 if(queueId===id&&currentSample&&start===0){toggleAudio();return}
 resetLoop();queue=items.slice();queueId=id;playAt(start);
}
async function playSample(v){
 if(!v)return;
 if(currentSample?.id===v.id||queueId===v.id){toggleAudio();return}
 if(v.t){playQueue([v],v.id);return}
 const a=v.a;stopSample();const token=sampleRequest;
 if(!a.complete){
  $('player').hidden=false;$('now').textContent=a.title;
  $('by').textContent='Cargando álbum…';$('storeLink').hidden=true;loadingSample=true;syncPlayer();
  try{await fetchTracks(a)}catch{}
  if(token!==sampleRequest)return;
 }
 if(!a.tracks.length){stopSample();notify('Este álbum no tiene pistas disponibles.');return}
 playQueue(a.tracks.map(t=>item(a,t)),v.id);
}
bindPreview();
function followPlayback(){
 if(!loopOn||!currentSample)return;
 const from=loopSeed;
 loopMotion.begin();
 confirmLoopPlayback(currentSample);
 if(cur.id!==currentSample.id&&overlay.hidden&&$('results').hidden)go(currentSample,true,null,false,from?.id===currentSample.id?null:from);
 loopMotion.sync();
};
$('playerLoop').onclick=()=>toggleLoop(currentSample);
function playbackEnded(){loopMotion.finish();advanceAudio()}
function setPlaybackPosition(fraction,seconds){
 $('seek').value=fraction*100;
 loopMotion.seek(fraction,seconds);
}
function bindPreview(){
 audio.onplay=syncPlayer;
 audio.onpause=()=>{
  if(!audio.ended)previewMix.pause();
  syncPlayer();
 };
 audio.onplaying=followPlayback;
 audio.ontimeupdate=()=>{
  if(streaming)return;
  setPlaybackPosition(audio.duration?audio.currentTime/audio.duration:0,audio.duration);
 };
}
$('storeLink').onclick=()=>{if(isRunning())toggleAudio()};
$('listenMore').onclick=()=>accountPanel(true);
$('seek').oninput=()=>{
 const f=$('seek').value/100;
 if(streaming)streaming.seek(f);
 else if(Number.isFinite(audio.duration)){
  cancelPreviewPlan();
  audio.currentTime=audio.duration*f;
 }
 loopMotion.seek(f);
};
$('toggleAudio').onclick=toggleAudio;
$('prevAudio').onclick=()=>playAt(position-1,-1);
$('nextAudio').onclick=advanceAudio;
$('closeAudio').onclick=stopSample;
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-sample]');if(!b)return;
 e.stopPropagation();cancelClick();
 const v=b.sampleItem??(b.dataset.sample===cur.id?cur:graph.records.find(p=>p.v.id===b.dataset.sample)?.v);
 if(v)playSample(v);
},true);
