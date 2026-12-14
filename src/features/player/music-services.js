function bindMusicLinks(v){
 const {applePage,spotifyPage}=musicDestinations(v);
 function label(link,name){
  link.title=tr('Escuchar en ','Listen on ')+name+' · '+v.title+' · '+v.artist;
  link.setAttribute('aria-label',link.title);
 }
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
   cancelClick();
   if(currentService()===service){
    ev.preventDefault();
    // Conservar la cola al volver de un video puntual a la cuenta conectada.
    if((currentSample?.id===v.id||queueId===v.id)&&queue[position]&&streaming!==service)return playAt(position);
    return playSample(v);
   }
   // La apertura externa mantiene la preferencia y permite retomar el audio al volver.
   if(loadingSample||streaming?.buffering||!currentSample)stopSample();
   else if(isRunning())toggleAudio();
  };
 }
 bind($('playApple'),providers.apple,applePage());
 bind($('playSpotify'),providers.spotify,spotifyPage);
}

// Los accesos siguen al reproductor, aunque se explore otra rama del mapa.
function syncMusicServices(){
 const player=$('player'),target=currentSample||(!graph?.atlas&&cur);
 player.classList.toggle('servicesOnly',!currentSample&&!loadingSample);
 player.hidden=!target;
 if(!target)return;
 bindMusicLinks(target);
 const source=streaming?Object.keys(providers).find(k=>providers[k]===streaming):
  awaitingVideo?'youtube':currentSample&&!fullProblem&&!loadingSample?'preview':'';
 for(const [id,service] of [['playYouTube','youtube'],['playApple','apple'],['playSpotify','spotify']]){
  $(id).setAttribute('aria-current',String(source===service));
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
 const name=names[source]||tr('Fragmento','Preview');
 const icon={apple:'appleMusic',spotify:'spotify',youtube:'youtube',preview:'music'}[source];
 badge.dataset.service=source;
 badge.title=tr('Fuente de audio','Audio source')+' · '+name;
 badge.setAttribute('aria-label',badge.title);
 badge.innerHTML=ic(icon)+'<span>'+name+'</span>';
}
