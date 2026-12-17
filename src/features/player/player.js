let streaming = null;
// El acceso directo a YouTube sustituye una pista, sin cambiar la cuenta
// que se utiliza para las siguientes ni la preferencia del dispositivo.
let singleVideo=false,awaitingVideo=false,preparedVideo='';
const autoVideoOn=()=>typeof automaticVideo!=='undefined'&&automaticVideo.enabled();
function cancelVideoPlan(){
 if(!preparedVideo)return;
 preparedVideo='';
 youtubePlayback.cancelPreparation?.();
}
function planNextVideo(fraction,seconds){
 if(streaming!==youtubePlayback||!streamPlaying||document.hidden||
    navigator.onLine===false||navigator.connection?.saveData||(!autoVideoOn()&&currentService()!==youtubePlayback))return;
 if(!(fraction>0&&fraction<1)||fraction<.4&&(!(seconds>0)||seconds*(1-fraction)>35))return;
 const next=loopOn?loopCandidate():queue[position+1];
 if(!next?.t||next.a?.origin==='soundcloud'){cancelVideoPlan();return}
 if(next.id===preparedVideo)return;
 cancelVideoPlan();
 preparedVideo=next.id;
 // Resolver la pista una vez. El reproductor activo sigue siendo el único.
 Promise.resolve(youtubePlayback.prepare?.(next)).catch(()=>{});
}
const playbackSource=()=>streaming?.service||(singleVideo?'youtube':typeof playbackChoice==='function'?playbackChoice():serviceName);
function videoFailureText(issue){
 let text;
 switch(issue?.reason){
  case 'noMatch':text=tr('Sonexo no encontró un enlace para esta canción.','Sonexo couldn’t find a link for this song.');break;
  case 'lookup':text=tr('No se pudo consultar el catálogo de videos.','Could not reach the video catalog.');break;
  case 'embed':text=tr('El canal no permite reproducir este video aquí.','This channel only allows playback on YouTube.');break;
  case 'identity':text=tr('YouTube no pudo identificar esta página.','YouTube could not identify this page.');break;
  case 'html5':text=tr('El navegador no pudo reproducir este formato.','The browser could not play this video format.');break;
  case 'missing':text=tr('El video es privado o ya no está disponible.','This video is private or no longer available.');break;
  case 'stall':text=tr('El video de YouTube no avanza.','The YouTube video stalled.');break;
  case 'sdk':case 'timeout':text=tr('El visor de YouTube no respondió.','The YouTube player did not respond.');break;
  default:text=tr('Video no disponible.','Video unavailable.');
 }
 return issue?.code?'YouTube '+issue.code+' · '+text:text;
}
let previewRetry=false,previewIssue=null;
let previewPlan=null;
function cancelPreviewPlan(){
 previewPlan=null;
 previewMix.discard();
}
let fullProblem='';
let streamPlaying = false;
const isRunning = () => streaming ? streamPlaying : !audio.paused;

// Conservar solo la leyenda actual en ambos idiomas. Un cambio de idioma
// no reemplaza el audio, el iframe ni la reproducción en curso.
let playerNote;
const compactCredits=typeof window!=='undefined'&&window.matchMedia?.('(max-width:680px), (max-height:500px)');
function setPlayerNote(es,en=es,shortEs=es,shortEn=en){
 playerNote=[es,en,shortEs,shortEn];
 $('by').textContent=compactCredits?.matches?tr(shortEs,shortEn):tr(es,en);
}
compactCredits?.addEventListener?.('change',()=>{if(playerNote)setPlayerNote(...playerNote)});
function refreshPlayerLanguage(){
 // Un error anterior puede contener texto del servicio en otro idioma.
 if(fullProblem)fullProblem=(names[playbackSource()]||'Apple Music')+tr(' no pudo reproducir la canción completa. Pulsa ▶ para reintentar.',' could not play the full song. Press ▶ to retry.');
 if(appleRestoreError)appleRestoreError='';
 if(playerNote)setPlayerNote(...playerNote);
 if(typeof videoList!=='undefined')videoList.translate();
 if(typeof floatingVideo!=='undefined')floatingVideo.labels();
 const frame=$('youtubeFrame').querySelector('iframe');
 if(frame&&currentSample)frame.title=currentSample.title+' · '+currentSample.artist+tr(' en YouTube',' on YouTube');
 syncPlayer();
}
function credit(v) {
 if(awaitingVideo)return setPlayerNote('YouTube · Elige un video','YouTube · Choose a video');
 const prefix = loopOn ? '∞ Affinity Loop · ' : queue.length > 1 ? (position+1)+'/'+queue.length+' · ' : '';
 const artist=prefix+v.artist;
 // El botón de Loop ya indica su estado. En el teléfono priorizar al artista.
 const short=v.artist+(!loopOn&&queue.length>1?' · '+(position+1)+'/'+queue.length:'');
 if(streaming){
  const full=artist+' · '+names[playbackSource()];
  setPlayerNote(full,full,short,short);
 }else setPlayerNote('Fragmento · Apple Music · '+artist,'Preview · Apple Music · '+artist,
  short+' · Fragmento',short+' · Preview');
}

function syncPlayer({startingPreview=false}={}){
 if(!loopOn){
  cancelPreviewPlan();
  if(preparedVideo!==queue[position+1]?.id)cancelVideoPlan();
 }
 const running=isRunning();
 app.classList.toggle('audible',running);
 const directApple=!previewIssue&&!awaitingVideo&&!streaming&&!loadingSample&&!fullProblem&&!previewRetry&&playbackSource()!=='youtube'&&currentSample?.t&&
  !services.appleServer&&!services.appleToken&&!services.spotifyId;
 const link=$('storeLink');
 if(directApple){
  const v=currentSample;
  const country=navigator.language?.match(/-([a-z]{2})$/i)?.[1].toLowerCase()||'us';
  const id=samples.get(v.id)?.appleId||v.a.storeIds?.[clean(v.t)];
  const known=/^[1-9]\d{0,14}$/.test(id);
  link.href='https://music.apple.com/'+country+'/'+(known?'song/'+id:'search?term='+encodeURIComponent(v.title+' '+v.artist));
  link.textContent='Apple Music ↗';
  link.title=(known?tr('Abrir la canción completa en Apple Music','Open the full song in Apple Music'):tr('Buscar en Apple Music','Search Apple Music'))+' · '+v.title;
  link.setAttribute('aria-label',link.title);
  link.hidden=false;
 }else if(!streaming)link.hidden=true;
 else if(link.textContent===names[playbackSource()]){
  link.title=tr('Abrir en ','Open in ')+names[playbackSource()];link.setAttribute('aria-label',link.title);
 }
 const more=$('listenMore');
 more.hidden=Boolean(streaming||directApple)||loadingSample;
 more.textContent=awaitingVideo||previewIssue?'Videos':tr('Escuchar más','Listen more');
 more.setAttribute('aria-label',awaitingVideo||previewIssue?tr('Elegir otro video de YouTube','Choose another YouTube video'):tr('Escuchar más y conectar mi cuenta','Listen more and connect my account'));
 $('seek').disabled=!currentSample||awaitingVideo;
 if(currentSample||loadingSample||cur?.id!==minimizedSong)minimizedSong=null;
 const compact=!!minimizedSong;
 $('player').classList.toggle('minimized',compact);
 $('closeAudio').setAttribute('aria-label',compact?tr('Expandir reproductor','Expand player'):
  currentSample||loadingSample?tr('Cerrar reproductor','Close player'):tr('Minimizar reproductor','Minimize player'));
 const closeIcon=compact?'plus':'x';
 if($('closeAudio').dataset.ic!==closeIcon){
  $('closeAudio').dataset.ic=closeIcon;
  $('closeAudio').innerHTML=ic(closeIcon);
 }
 $('seek').setAttribute('aria-label',streaming?tr('Posición de la canción','Song position'):tr('Posición del fragmento','Preview position'));
 for(const b of document.querySelectorAll('[data-sample]')){
  const selected=b.dataset.sample===currentSample?.id||b.dataset.sample===queueId;
  const row=b.previousElementSibling;
  if(row?.hasAttribute('data-track'))row.classList.toggle('sel',currentSample?selected:b.dataset.sample===cur?.id);
  const playing=running&&selected;
  const busy=loadingSample&&selected;
  if(b.disabled!==busy){
   b.disabled=busy;
   b.setAttribute('aria-busy',String(busy));
  }
  if(b.id==='playAlbum'){
   const label=busy?tr('Cargando…','Loading…'):playing?tr('Pausar álbum','Pause album'):
    selected?tr('Reanudar álbum','Resume album'):tr('Reproducir álbum','Play album');
   if(b.textContent!==label)b.innerHTML=ic(playing?'pause':'play')+label;
   b.setAttribute('aria-pressed',String(playing));
   continue;
  }
  if(b.getAttribute('aria-pressed')!==String(playing)){
   b.innerHTML=ic(playing?'pause':'play');
   if(!playing)b.title=b.getAttribute('aria-label');
   b.setAttribute('aria-pressed',String(playing));
  }
  if(playing)b.title=tr('Pausar','Pause');
 }
 syncMusicServices();
 if(typeof playerTools!=='undefined')playerTools.sync();
 if(typeof myOrbit!=='undefined')myOrbit.sync();
 if(typeof syncLyricButtons==='function')syncLyricButtons();
 const mix=$('playMix');
 if(mix){
  const on=running&&queueId===mix.dataset.queue;
  mix.innerHTML=ic(on?'pause':'play')+(on?tr('Pausar','Pause'):mix.dataset.personal?tr('Reproducir playlist','Play playlist'):tr('Reproducir similares','Play similar songs'));
 }
 $('toggleAudio').innerHTML=ic(running?'pause':'play');
 $('toggleAudio').setAttribute('aria-label',loadingSample?tr('Cargando…','Loading…'):awaitingVideo?tr('Elegir video','Choose video'):running?tr('Pausar','Pause'):tr('Reproducir','Play'));
 $('toggleAudio').setAttribute('aria-busy',String(loadingSample));
 $('toggleAudio').disabled=loadingSample;
 $('prevAudio').disabled=position<=0;
 $('nextAudio').disabled=position>=queue.length-1;
 $('prevAudio').hidden=queue.length<2;syncLoop();loopMotion.sync();nextSongPeek.sync();
 if(typeof idleOrbit!=='undefined')idleOrbit.sync();
 if(typeof audioSessionControls!=='undefined')audioSessionControls.sync(startingPreview);
}
let seeking=false,playbackFraction=0,resumeFraction=0;
function resetAudio(handoff,nextVideo){
 nextSongPeek.close();
 seeking=false;resumeFraction=0;
 if(typeof idleOrbit!=='undefined')idleOrbit.cancelSeek();
 cancelPreviewPlan();
 if(awaitingVideo){awaitingVideo=false;videoList.closeOffer()}
 ++sampleRequest;previewRetry=false;
 if(!nextVideo||nextVideo.id!==preparedVideo)cancelVideoPlan();
 else preparedVideo='';
 streaming?.stop(nextVideo);
 audio.onended=audio.onerror=audio.onplaying=null;
 if(!audio.paused)audio.pause();
 loopMotion.resetTrack();
 streaming=null;streamPlaying=false;
 if(audio.src){audio.removeAttribute('src');audio.load()}
 updateSeek(0);
 if(handoff){
  audio.onplay=audio.onpause=audio.ontimeupdate=null;
  previewMix.recycle(audio);
  handoff.el.volume=audio.volume;
  audio=handoff.el;bindPreview();
 }
}
function stopSample(){
 fullProblem='';singleVideo=false;previewIssue=null;
 resetLoop();
 resetAudio();loadingSample=false;queueId='';queue=[];position=-1;currentSample=null;
 playerNote=null;$('player').hidden=true;syncPlayer();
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
 if(navigator.onLine===false||navigator.connection?.saveData||currentService()||autoVideoOn()){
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
 const album=currentSample&&queueId===idFor(currentSample.a,'');
 if(previewIssue&&currentSample&&!(loopOn&&dir===1&&navigator.onLine!==false)&&
    !((album||queueId?.startsWith('orbit:'))&&queue[position+dir]&&navigator.onLine!==false)){
  const issue=previewIssue;
  resetAudio();loadingSample=false;awaitingVideo=true;
  credit(currentSample);syncPlayer();
  notify(tr('Tampoco hay un fragmento de Apple Music disponible. Prueba otro video.',
   'No Apple Music preview available either. Try another video.'),4800);
  return videoList.offer(currentSample,issue);
 }
 if(loopOn&&dir===1&&navigator.onLine!==false){
  if(previewIssue)notify(tr('Sin video ni fragmento. Continuando con la siguiente canción.',
   'No video or preview. Moving to the next song.'),3600);
  consecutiveMisses++;loopUnavailable.add(keyOf(currentSample));
  queue.splice(position,1);position--;
  advanceAudio();return;
 }
 if(queue[position+dir]&&navigator.onLine!==false){
  if(album)notify(tr('Pista no disponible. Se omite «','Track unavailable. Skipping “')+currentSample.title+tr('».','”.'));
  playAt(position+dir,dir);return;
 }
 if(queue.length===1&&currentSample?.t){
  const v=currentSample;
  resetAudio();loadingSample=false;previewRetry=true;
  if(navigator.onLine===false)setPlayerNote('Sin conexión · Reintentar','Offline · Retry');
  else setPlayerNote('Toca ▶ para reintentar','Tap ▶ to retry');
  syncPlayer();
  $('listenMore').hidden=false;
  notify(navigator.onLine===false?tr('Sin conexión. Vuelve a intentarlo cuando tengas internet.','Offline. Try again when you are connected.'):tr('No se pudo abrir la muestra de «','Could not play a preview of “')+v.title+tr('». Puedes reintentar o pulsar Escuchar más.','”. Try again or select Listen more.'),4200);
  return;
 }
 stopSample();notify(tr('No hay más fragmentos disponibles en esta lista.','There are no more previews in this playlist.'),3400);
}
async function resumeAudio(token,dir=1){
 // Solicitar la sesión dentro del gesto, antes de iniciar el audio nativo.
 syncPlayer({startingPreview:true});
 try{await audio.play()}
 catch(e){
  if(token!==sampleRequest)return;
  if(e.name==='AbortError'){syncPlayer();return}
  if(e.name==='NotAllowedError'){
   setPlayerNote('Toca ▶ para iniciar el fragmento','Tap ▶ to start the preview');syncPlayer();
   notify(tr('Pulsa reproducir para iniciar el fragmento.','Press play to start the preview.'));
  }
  else if(audio.onerror)audio.onerror();else skipMissing(token,dir);
 }
}
function playOnYouTube(v){
 if(!v?.t)return;
 if(currentSample?.id===v.id&&queue[position]){
  if(streaming===youtubePlayback||awaitingVideo){toggleAudio();return}
  return playAt(position,1,false,true);
 }
 resetLoop();queue=[v];queueId=v.id;
 return playAt(0,1,false,true);
}
function showPlayer(title,album){
 $('player').hidden=false;
 $('now').textContent=title;
 const cover=$('playerArt');
 if(cover.dataset.album!==album.id){
  cover.dataset.album=album.id;
  cover.innerHTML=picture(album);
  loadArt(cover);
 }
}
async function playAt(index,dir=1,previewOnly=false,video=false,issue=null,directProvider=null,startFraction=null,listenId=null){
 if(!queue[index])return stopSample();
 // También se puede llegar a la canción reservada al navegar a mano.
 if(queuedNext?.id===queue[index].id)queuedNext=null;
 fullProblem='';previewIssue=issue;
 // La cola de un disco abierto en el widget no debe cambiar a YouTube
 // automático al llegar al final de la primera pista.
 // Al omitir un candidato, la cola ya no contiene la pista descartada.
 if(!directProvider&&!video&&!previewOnly&&index!==position&&streaming?.service==='spotify'&&
    (loopOn||queue[position]===currentSample))directProvider=streaming;
 if(!directProvider&&!video&&!previewOnly&&queue[index].a?.origin==='soundcloud')directProvider=soundcloudPlayback;
 // Una cola que ya suena con fragmentos puede avanzar sin abrir un video
 // oculto. Volver a aplicar la preferencia al avanzar con la app visible.
 if(document.hidden&&!streaming&&audio.src&&!directProvider&&!video&&!previewOnly&&
    (autoVideoOn()||currentService()===youtubePlayback))previewOnly=true;
 if(!directProvider&&!previewOnly&&autoVideoOn())video=true;
 const nextVideo=!directProvider&&!previewOnly&&(video||currentService()===youtubePlayback)?queue[index]:undefined;
 const handoff=!directProvider&&!video&&loopOn&&!streaming&&!currentService()&&
  !(typeof pendingService!=='undefined'&&pendingService)&&
  !(typeof appleSessionProblem==='function'&&appleSessionProblem())&&previewMix.take(queue[index]);
 loadingSample=true;
 resetAudio(handoff,nextVideo);let token=sampleRequest;
 // Un cambio automático de fuente puede crear otra petición de audio
 // durante la misma escucha. Mantener su identidad para Mi Órbita.
 listenId??=token;
 const started=()=>followPlayback(startFraction!==null,listenId);
 resumeFraction=startFraction??0;
 singleVideo=video;
 position=index;const v=currentSample=queue[index];
 showPlayer(v.title,v.a);
 $('storeLink').hidden=true;setPlayerNote('Preparando audio…','Preparing audio…');syncPlayer();
 function fullUnavailable(message){
  if(token!==sampleRequest)return;
  resetAudio();loadingSample=false;
  const source=names[playbackSource()]||'Apple Music';
  fullProblem=message||source+tr(' no pudo reproducir la canción completa.',' could not play the full song.');
  $('storeLink').hidden=true;setPlayerNote(source+' · Pulsa ▶ para reintentar',source+' · Press ▶ to retry');
  syncPlayer();
  if(overlay.hidden)accountPanel(video?'video':undefined);
  else notify(fullProblem,5200);
 }
 try{
  // Si el oyente conectó una cuenta, la primera pulsación debe esperar
  // a que vuelva la sesión. Sin cuenta, el gesto táctil sigue siendo inmediato.
  if(!directProvider&&!video&&!previewOnly&&typeof pendingService!=='undefined'&&pendingService){
   setPlayerNote('Recuperando tu sesión…','Restoring your session…');
   await pendingService;
   if(token!==sampleRequest)return;
  }
  const provider=directProvider||(previewOnly?null:video?youtubePlayback:currentService());
  if(!previewOnly&&!provider&&typeof appleSessionProblem==='function'&&appleSessionProblem()){
   if(playbackSource()!=='apple')return fullUnavailable(appleSessionProblem());
   notify(tr('Apple Music sin vincular. Reproduciendo el fragmento.','Apple Music is not linked. Playing the preview.'));
  }
  if(provider){
   streaming=provider;
   if(provider.service==='spotify'&&typeof lyricTrack!=='undefined'&&lyricTrack)closeLyricReader();
   if(provider===youtubePlayback&&typeof audioSessionControls!=='undefined')audioSessionControls.sync();
   syncMusicServices();
   setPlayerNote('Conectando con '+names[playbackSource()]+'…','Connecting to '+names[playbackSource()]+'…');
   const valid=()=>token===sampleRequest && streaming===provider;
   const preview=issue=>playAt(index,dir,true,false,issue,null,startFraction,listenId);
   const fallback=(message,reason,code)=>{
    if(!valid())return;
    if(typeof spotifyEmbed!=='undefined'&&provider===spotifyEmbed){
     if(loopOn&&dir===1&&reason==='noMatch'&&navigator.onLine!==false)return skipMissing(token,dir);
     stopSample();
     return spotifyPanel(v,'',message||tr('No se pudo iniciar Spotify.','Could not start Spotify.'));
    }
    if(provider.service==='soundcloud'){
     stopSample();
     return soundcloudLibrary.open(v,v.a.url,tr('No se pudo reproducir en SoundCloud. Comprueba el enlace o elige otra canción.',
      'SoundCloud playback failed. Check the link or choose another track.'));
    }
    if(provider===youtubePlayback){
     const issue=provider.issue?.(v)||{reason,code};
     notify(tr('YouTube no pudo reproducir esta canción. Probando el fragmento de Apple Music.',
      'YouTube could not play this song. Trying the Apple Music preview.'),5200);
     return preview(issue);
    }
    if(provider.allowPreviewFallback===false&&playbackSource()!=='apple')return fullUnavailable(message);
    notify((message||tr('Canción no disponible.','Song unavailable.'))+tr(' Se intentará reproducir el fragmento.',' Trying a preview instead.'),4200);
    return preview();
   };
   try{
    await provider.play(v,{
     options(rows,id){
      if(valid()&&provider===youtubePlayback)videoList.show(v,rows,id);
     },
     blocked(){
      if(!valid())return;
      loadingSample=false;streamPlaying=false;
      const name=names[playbackSource()];
      setPlayerNote('Toca ▶ para iniciar '+name,'Tap ▶ to start '+name);syncPlayer();
     },
     ready(message,english){
      if(!valid()||streamPlaying)return;
      loadingSample=false;setPlayerNote(message,english);syncPlayer();
     },
     playing(){
      if(!valid())return;
      streamPlaying=true;loadingSample=false;
      $('storeLink').href=provider.url||v.a.url;
      $('storeLink').hidden=!validUrl($('storeLink').href);
      $('storeLink').textContent=names[playbackSource()];
      credit(v);syncPlayer();started();
     },
     pause(){
      if(!valid())return;
      if(provider!==youtubePlayback)loadingSample=false;
      streamPlaying=false;syncPlayer();
     },
     volume(value){if(valid()&&typeof playerTools!=='undefined')playerTools.volumeChanged(value)},
     progress(fraction,seconds){if(valid())setPlaybackPosition(fraction,seconds)},
     ended(){if(valid())playbackEnded()},
     error:fallback
    });
   }catch(error){fallback(error.message)}
   return;
  }
  // Para entradas de catálogo ya resueltas no hay que esperar otra petición.
  // En pantallas táctiles el primer play() debe ocurrir en el mismo gesto.
  setPlayerNote('Buscando fragmento…','Finding a preview…');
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
   // Igual que los servicios conectados, restaurar un fragmento tras
   // una recarga conserva la escucha anterior, incluso en el segundo cero.
   audio.onplaying=()=>{if(sourceToken===sampleRequest)started()};
   audio.onended=()=>{if(sourceToken===sampleRequest)playbackEnded()};
   loadingSample=false;
   if(alreadyPlaying){
    started();syncPlayer();audio.ontimeupdate();return;
   }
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
 if(awaitingVideo){videoList.focusOffer();return}
 if(fullProblem){playAt(position,1,false,singleVideo);return}
 if(previewRetry){playAt(position,1,!currentService());return}
 if(streaming){streamPlaying?streaming.pause():streaming.resumeAudio();return}
 if(audio.paused)resumeAudio(sampleRequest);else audio.pause();
}
// Al confirmar una canción en el mapa, conservar la salida activa.
// En reposo, navegar solo cambia la ficha. Play inicia la sesión.
function followServiceSelection(v){
 if(!v?.t||!currentSample||v.id===currentSample.id)return;
 if(v.a?.origin==='soundcloud'){
  if(autoVideoOn()||streamPlaying)playSample(v);
  return;
 }
 const autoplay=autoVideoOn();
 if(!autoplay&&(!streaming||(!streamPlaying&&!loadingSample&&!streaming.buffering)))return;
 if(!autoplay&&singleVideo&&typeof automaticVideo!=='undefined')return;
 const video=autoplay||singleVideo;
 if(!video&&streaming!==currentService())return;
 if(personalLoop&&!myOrbit.active){
  resetLoop();queue=[v];queueId=v.id;
  return playAt(0,1,false,video);
 }
 const index=queue.findIndex(song=>song.id===v.id);
 if(index>=0&&!loopOn)return playAt(index,1,false,video);
 if(loopOn){
  // Un salto manual durante el loop conserva la memoria del recorrido.
  queue=queue.slice(0,position+1);
  queue.push(v);
  if(queue.length>80)queue.shift();
  loopPlan=null;
  return playAt(queue.length-1,1,false,video);
 }
 queue=[v];queueId=v.id;
 return playAt(0,1,false,video);
}
function playQueue(items,id,start=0){
 if(!items.length){notify(tr('No hay canciones disponibles.','No songs available.'));return}
 if(queueId===id&&currentSample&&start===0){toggleAudio();return}
 resetLoop();queue=items.slice();queueId=id;playAt(start);
}
function playSample(v){
 if(!v)return;
 if(currentSample?.id===v.id||queueId===v.id){toggleAudio();return}
 if(!v.t)return playAlbum(v);
 // Saltar a otra pista del disco conserva las que siguen.
 if(queueId===idFor(v.a,'')){
  const index=queue.findIndex(song=>song.id===v.id);
  if(index>=0)return playAt(index);
 }
 playQueue([v],v.id);
}
async function playAlbum(v,service){
 const a=v.a;stopSample();const token=sampleRequest;
 if(!a.complete){
  showPlayer(a.title,a);
  setPlayerNote('Cargando álbum…','Loading album…');$('storeLink').hidden=true;loadingSample=true;syncPlayer();
  try{await fetchTracks(a)}catch{}
  if(token!==sampleRequest)return;
  if(!a.complete){stopSample();notify(tr('No se pudo cargar el álbum completo.','Could not load the full album.'));return}
 }
 if(!a.tracks.length){stopSample();notify(tr('Este álbum no tiene pistas disponibles.','There are no available tracks on this album.'));return}
 queue=a.tracks.map(t=>item(a,t));queueId=v.id;position=0;
 return service?playFromService(queue[0],service):playAt(0);
}
bindPreview();
function followPlayback(restored,listenId){
 // Spotify solo aporta audio al reproductor. El perfil y la letra son independientes.
 if(streaming?.service!=='spotify'){
  if(typeof lyricTrack!=='undefined'&&lyricTrack&&lyricTrack.id!==currentSample?.id)
   openLyricReader(currentSample,true);
  if(typeof myOrbit!=='undefined')myOrbit.played(currentSample,listenId,restored);
  rememberRecording(currentSample);
  if(typeof rememberListen==='function')rememberListen(currentSample);
 }
 if(!loopOn&&!queueId?.startsWith('orbit:')&&streaming?.service==='soundcloud'&&!restored&&
    !(typeof myOrbit!=='undefined'&&myOrbit.active)&&cur.id!==currentSample.id&&overlay.hidden&&$('results').hidden)go(currentSample);
 if(!loopOn||!currentSample)return;
 const from=loopSeed;
 loopMotion.begin();
 confirmLoopPlayback(currentSample);
 if(personalLoop)myOrbit.sync();
 else if(cur.id!==currentSample.id&&overlay.hidden&&$('results').hidden)go(currentSample,true,null,false,from?.id===currentSample.id?null:from);
 loopMotion.sync();nextSongPeek.sync();
};
// Consultar el destino automático sin avanzar, reservar ni iniciar otro audio.
const nextSongPeek=(()=>{
 const button=$('peekNext'),info=$('nextSongInfo');
 let timer;
 function origin(){
  if(queuedNext)return tr('Elegida por ti','Your pick');
  if(personalLoop||queueId.startsWith('orbit:'))return tr('Mi Órbita','My Orbit');
  if(loopOn)return 'Affinity Loop';
  if(queueId===idFor(currentSample.a,''))return tr('Mismo álbum','Same album');
  return queueId==='sc-library'?'SoundCloud':'Playlist';
 }
 function relationship(from,to){
  const m=match(from,to,true);
  if(!Number.isFinite(m.percent))return [tr('Sin datos de afinidad','No affinity data'),''];
  const affinity=m.percent+tr('% de afinidad con «','% affinity with “')+from.title+tr('»','”');
  // Priorizar rasgos de la grabación sobre las etiquetas generales del disco.
  const has=key=>m.criteria.includes(key);
  const shared=[];
  if(has('progression')||has('chords')||has('structure'))shared.push(musicTerm(m.reasons[0]));
  if(has('tempo'))shared.push(from.bpm===to.bpm?from.bpm+' BPM':tr('tempo similar','similar tempo'));
  if(has('lyrics'))shared.push(m.lyricScore!=null?tr('letras similares','similar lyrics'):
   tr('letras sobre ','lyrics about ')+musicTerm(m.themes[0]));
  if(has('style'))shared.push(musicTerm(m.specific[0]||m.tags[0]));
  if(has('genre'))shared.push(musicTerm(m.genre[0]));
  if(has('era'))shared.push(tr('época cercana','similar era'));
  const reasons=[...new Set(shared.filter(Boolean))].slice(0,2);
  return [affinity,reasons.length?tr('En común · ','In common · ')+reasons.join(' · '):''];
 }
 function close(){
  if(info.hidden)return;
  clearTimeout(timer);
  info.hidden=true;
  button.setAttribute('aria-expanded','false');
 }
 function sync(){
  button.hidden=!currentSample||(!loopOn&&queue.length<2);
  button.disabled=loopOn?!queuedNext&&loopSeed?.id!==currentSample?.id:!queue[position+1];
  if(button.hidden||button.disabled)return close();
  if(info.hidden)return;
  const next=loopOn?loopCandidate():queue[position+1];
  const [affinity,shared]=next?relationship(currentSample,next):['',''];
  // Evitar que el lector de pantalla repita la ficha al sincronizar la barra.
  const set=(el,text)=>{if(el.textContent!==text)el.textContent=text};
  set($('nextSongLabel'),tr('Siguiente','Up next'));
  set($('nextSongOrigin'),next?origin():'');
  set($('nextSongTitle'),next?.title||tr('Fin de la cola','End of queue'));
  set($('nextSongArtist'),next?.artist||'');
  set($('nextSongAffinity'),affinity);
  set($('nextSongShared'),shared);
 }
 button.onclick=()=>{
  if(!info.hidden)return close();
  // El visor acoplado y la barra comparten un único contenedor en escritorio.
  const bar=$('player').getBoundingClientRect();
  const bounds=bar.width?bar:$('transportDock').getBoundingClientRect();
  info.style.setProperty('--peek-right',innerWidth-bounds.right+6+'px');
  info.style.setProperty('--peek-bottom',innerHeight-bounds.top+7+'px');
  info.hidden=false;
  button.setAttribute('aria-expanded','true');
  sync();
  timer=setTimeout(close,4500);
 };
 return {sync,close};
})();
$('playerLoop').onclick=()=>toggleLoop(currentSample||cur);
$('queuedNext').onclick=()=>toggleQueuedNext(queuedNext);
function playbackEnded(){
 if(streaming?.service!=='spotify'){
  loopMotion.finish();
  if(!personalLoop&&typeof finishOrbitZoom==='function')finishOrbitZoom(currentSample);
 }
 advanceAudio();
}
// El rango nativo ya redondea y limita el porcentaje. Solo repintar el
// tramo recorrido si cambió, incluso al arrastrar o saltar de canción.
function updateSeek(value){
 playbackFraction=value/100;
 const seek=$('seek');
 seek.value=value;
 const played=seek.value+'%';
 if(seek.style&&seek.style.getPropertyValue('--played')!==played)seek.style.setProperty('--played',played);
}
function setPlaybackPosition(fraction,seconds){
 // Un aviso del proveedor puede traer la posición anterior al arrastre.
 if(seeking)return;
 // Los SDK solo aceptan el salto una vez conocida la duración.
 if(resumeFraction&&seconds>0&&Number.isFinite(seconds)){
  fraction=resumeFraction;resumeFraction=0;
  if(streaming?.service!=='spotify'&&typeof idleOrbit!=='undefined')idleOrbit.seek(fraction);
  if(streaming)streaming.seek(fraction);
  else audio.currentTime=seconds*fraction;
 }
 updateSeek(fraction*100);
 if(streaming?.service==='spotify')return;
 if(streaming===youtubePlayback)planNextVideo(fraction,seconds);
 loopMotion.seek(fraction,seconds);
}
function bindPreview(){
 audio.onplay=syncPlayer;
 audio.onpause=()=>{
  // Al terminar, `pause` precede a `ended`. Este último avanza o cierra la cola.
  if(audio.ended)return;
  previewMix.pause();
  syncPlayer();
 };
 audio.ontimeupdate=()=>{
  if(streaming)return;
  setPlaybackPosition(audio.duration?audio.currentTime/audio.duration:0,audio.duration);
 };
}
$('storeLink').onclick=()=>{
 if(streaming===youtubePlayback)return youtubePlayback.openExternal($('storeLink'));
 if(isRunning())toggleAudio();
};
$('listenMore').onclick=()=>accountPanel(singleVideo||awaitingVideo||previewIssue?'video':undefined);
const seekBar=$('seek');
seekBar.onpointerdown=()=>{seeking=true};
seekBar.onchange=seekBar.onpointerup=seekBar.onpointercancel=seekBar.onlostpointercapture=seekBar.onblur=()=>{
 seeking=false;
};
// Una pestaña oculta puede perder la suelta de la barra y dejar la
// cámara esperando una búsqueda que ya terminó.
document.addEventListener('visibilitychange',()=>{if(document.hidden)seeking=false});
seekBar.oninput=()=>{
 resumeFraction=0;
 updateSeek(seekBar.value);
 const f=seekBar.value/100;
 if(streaming?.service!=='spotify'&&typeof idleOrbit!=='undefined')idleOrbit.seek(f);
 if(streaming)streaming.seek(f);
 else if(Number.isFinite(audio.duration)){
  cancelPreviewPlan();
  audio.currentTime=audio.duration*f;
 }
 if(streaming?.service!=='spotify')loopMotion.seek(f);
};
$('toggleAudio').onclick=toggleAudio;
$('prevAudio').onclick=()=>playAt(position-1,-1);
$('nextAudio').onclick=()=>advanceAudio(true);
let minimizedSong=null;
$('closeAudio').onclick=()=>{
 if(currentSample||loadingSample)return stopSample();
 minimizedSong=minimizedSong?null:cur?.id;
 syncPlayer();
};
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-sample],#playYouTube');if(!b)return;
 e.stopPropagation();cancelClick();
 if(b.id==='playYouTube'){
  const v=currentSample||cur;
  if(!v||e.button>0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();
  return v.t?playOnYouTube(v):playFromService(v,'youtube');
 }
 const v=b.sampleItem??(b.dataset.sample===cur.id?cur:graph.records.find(p=>p.v.id===b.dataset.sample)?.v);
 if(v)playSample(v);
},true);
