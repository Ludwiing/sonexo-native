// Un toque cambia la fuente dentro del reproductor. Los enlaces conservan
// su URL para abrir una pestaña con el menú contextual o el teclado.
async function playFromService(v,name){
 if(!v)return;
 if(!v.t){
  if(currentService()===providers[name])return playSample(v);
  const a=v.a;
  stopSample();
  const token=sampleRequest;
  if(!a.complete){
   showPlayer(a.title,a);loadingSample=true;
   setPlayerNote('Cargando álbum…','Loading album…');syncPlayer();
   try{await fetchTracks(a)}catch{}
   if(token!==sampleRequest)return;
  }
  if(!a.tracks.length){stopSample();return notify(tr('Álbum sin pistas disponibles.','No tracks available.'))}
  queueId=v.id;queue=a.tracks.map(t=>item(a,t));position=0;
  v=queue[0];
 }
 const service=providers[name];
 const same=currentSample?.id===v.id&&queue[position];
 if(same&&(streaming===service||name==='spotify'&&typeof spotifyEmbed!=='undefined'&&streaming===spotifyEmbed))return toggleAudio();
 if(pendingService&&name!=='youtube'){
  const token=sampleRequest;
  await pendingService;
  if(token!==sampleRequest)return;
 }
 if(name==='spotify'&&!service.connected&&services.spotifyId){
  try{return await service.connect(pack(v))}catch(e){notify(e.message);return}
 }
 if(!same&&queue[position]?.id!==v.id){
  resetLoop();queueId=v.id;queue=[v];position=0;
 }
 if(name==='youtube')return playAt(position,1,false,true);
 if(service.connected){
  if(currentService()!==service)selectService(name);
  return v.a?.origin==='soundcloud'?playAt(position,1,false,false,null,service):playAt(position);
 }
 if(name==='spotify'&&spotifyEmbed.identify(v))return playAt(position,1,false,false,null,spotifyEmbed);
 if(name==='spotify')notify(tr('Esta canción no está disponible en el reproductor de Spotify. Probando Apple Music.',
   'This song is unavailable in the Spotify player. Trying Apple Music.'),4500);
 else notify(tr('Apple Music sin vincular. Reproduciendo el fragmento.','Apple Music is not linked. Playing the preview.'));
 if(same&&!streaming&&!previewRetry&&!awaitingVideo&&!fullProblem&&!loadingSample&&audio.src){
  if(audio.paused)toggleAudio();
  return;
 }
 return playAt(position,1,true);
}
function bindMusicLinks(v){
 const {applePage,spotifyPage}=musicDestinations(v);
 function label(link,name){
  link.title=tr('Escuchar en ','Listen on ')+name+' · '+v.title+' · '+v.artist;
  link.setAttribute('aria-label',link.title);
 }
 const cloud=$('playSoundCloud');
 cloud.title=tr('Biblioteca de SoundCloud','SoundCloud library');
 cloud.setAttribute('aria-label',cloud.title);
 cloud.onclick=()=>soundcloudLibrary.open(v);
 const youtube=$('playYouTube');
 youtube.href=youtubePlayback.search(v);
 label(youtube,names.youtube);
 function bind(link,service,url){
  label(link,service===providers.apple?names.apple:names.spotify);
  link.href=url;
  link.onclick=ev=>{
   // Puede haberse resuelto el ID de Apple al cargar el fragmento desde el mapa.
   if(service===providers.apple)link.href=musicDestinations(v).applePage();
   if(ev.defaultPrevented||ev.button>0||ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.altKey)return;
   ev.preventDefault();cancelClick();
   return playFromService(v,service===providers.apple?'apple':'spotify');
  };
 }
 bind($('playApple'),providers.apple,applePage());
 bind($('playSpotify'),providers.spotify,spotifyPage);
}

// Resaltar el destino de Play sin iniciar el proveedor ni marcar audio activo.
function idleSource(){
 return autoVideoOn()?'youtube':playbackSource()||'apple';
}

// Los accesos siguen al reproductor, aunque se explore otra rama del mapa.
function syncMusicServices(){
 const player=$('player'),target=currentSample||(!graph?.atlas&&cur);
 player.classList.toggle('servicesOnly',!currentSample&&!loadingSample);
 player.hidden=!target;
 if(!target)return;
 bindMusicLinks(target);
 const source=streaming?.service==='soundcloud'?'soundcloud':streaming&&typeof spotifyEmbed!=='undefined'&&streaming===spotifyEmbed?'spotify':streaming?Object.keys(providers).find(k=>providers[k]===streaming):
  awaitingVideo?'youtube':currentSample&&!fullProblem&&!loadingSample?'preview':'';
 const selected=!currentSample&&!loadingSample&&target.t?idleSource():source;
 for(const [id,service] of [['playYouTube','youtube'],['playApple','apple'],['playSpotify','spotify'],['playSoundCloud','soundcloud']]){
  $(id).setAttribute('aria-current',String(selected===service||selected==='preview'&&service==='apple'));
 }
 const video=$('playYouTube'),playing=source==='youtube'&&isRunning();
 video.setAttribute('aria-pressed',String(playing));
 if(playing){
  video.title=tr('Pausar video de YouTube','Pause YouTube video');
  video.setAttribute('aria-label',video.title);
 }
 const badge=$('activeSource');
 if(!badge)return;
 badge.hidden=!source;
 if(!source)return;
 const name=names[source]||'Apple Music';
 const icon={soundcloud:'soundcloud',apple:'appleMusic',spotify:'spotify',youtube:'youtube',preview:'appleMusic'}[source];
 badge.dataset.service=source;
 badge.title=tr('Fuente de audio','Audio source')+' · '+name;
 badge.setAttribute('aria-label',badge.title);
 badge.innerHTML=ic(icon)+'<span>'+name+'</span>';
}
