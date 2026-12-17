// Un toque cambia la fuente dentro del reproductor. Los enlaces conservan
// su URL para abrir una pestaña con el menú contextual o el teclado.
let serviceRequest=0;
async function playFromService(v,name,embedded=false){
 const request=++serviceRequest;
 if(!v)return;
 const service=providers[name];
 const same=currentSample?.id===v.id&&queue[position];
 if(same&&(streaming===service||name==='spotify'&&typeof spotifyEmbed!=='undefined'&&streaming===spotifyEmbed))return toggleAudio();
 if(pendingService&&name!=='youtube'){
  const token=sampleRequest;
  await pendingService;
  if(token!==sampleRequest)return;
 }
 if(name==='spotify'&&!embedded&&!service.connected&&(service.managed||services.spotifyId)){
  try{return await service.connect(spotifySelection(v))}catch(e){notify(e.message);return}
 }
 if(!v.t)return currentService()===service?playSample(v):playAlbum(v,name);
 // Mantener la cola actual hasta que haya una pista de Spotify para reproducir.
 if(name==='spotify'&&!service.connected&&!spotifyEmbed.identify(v)){
  const token=sampleRequest,version=panelVersion,selected=cur;
  notify(tr('Buscando en Spotify…','Looking for a Spotify match…'),1400);
  const track=await spotifyEmbed.lookup(v);
  if(request!==serviceRequest||token!==sampleRequest||version!==panelVersion||(!same&&selected!==cur))return;
  if(!track)return spotifyPanel(v);
 }
 if(!same&&queue[position]?.id!==v.id){
  resetLoop();queueId=v.id;queue=[v];position=0;
 }
 if(name==='youtube')return playAt(position,1,false,true);
 if(service.connected){
  if(currentService()!==service)selectService(name);
  return v.a?.origin==='soundcloud'||name==='spotify'?playAt(position,1,false,false,null,service):playAt(position);
 }
 if(name==='spotify')return playAt(position,1,false,false,null,spotifyEmbed);
 notify(tr('Apple Music sin vincular. Reproduciendo el fragmento.','Apple Music is not linked. Playing the preview.'));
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

// Un enlace identifica una edición concreta. Su ficha permanece en el panel
// de Spotify, sin importar metadatos al mapa, las listas o el perfil.
function spotifyPanel(v,id='',message=''){
 const api=spotifyPlayback,linked=api.connected;
 const song=id?'https://open.spotify.com/track/'+id:'';
 const target=song||(v&&musicDestinations(v).spotifyPage);
 const known=v&&spotifyEmbed.identify(v);
 const caption=tr('Enlace de una canción de Spotify','Spotify track link');
 const body='<div class="instructions accountPanel spotifyPanel">'+
  (!id&&v?'<h3 dir="auto">'+esc(v.title)+'</h3><p dir="auto">'+esc(v.artist)+'</p>':'')+
  (message?'<p class="playbackWarning" role="alert">'+esc(message)+'</p>':'')+
  '<div id="spotifyLinkPlayer"></div>'+
  (!linked&&(api.managed||services.spotifyId)?'<button id="spotifyAuthorize" class="provider spotify">'+ic('spotify')+
   '<span><b>'+(api.managed?tr('Vincular Spotify a mi perfil','Link Spotify to my profile'):tr('Iniciar sesión con Spotify','Sign in with Spotify'))+'</b><small>'+
   tr('Canciones completas con Premium','Full songs with Premium')+'</small></span>'+ic('next')+'</button>':
   !linked?'<div class="provider spotify" id="spotifyLinkState">'+ic('spotify')+'<span><b>'+
    tr('Vincular cuenta de Spotify','Link Spotify account')+'</b><small>'+
    tr('La vinculación con Sonexo está pausada. Puedes iniciar sesión en Spotify por separado.',
       'Linking to Sonexo is paused. You can still sign in on Spotify separately.')+'</small></span></div>'+
    anchor('https://accounts.spotify.com/login',tr('Iniciar sesión en Spotify ↗','Sign in on Spotify ↗')):'')+
  (known&&!linked&&!id?'<button class="provider spotify" id="spotifyWidget">'+ic('spotify')+
    '<span>'+tr('Usar el reproductor integrado','Use the embedded player')+'</span>'+ic('play')+'</button>':'')+
  (!known&&!linked&&!id&&v?.t&&!message?'<p class="note">'+tr('No encontramos una coincidencia exacta. Busca la canción en Spotify y pega su enlace aquí.',
   'No exact match found. Find the song on Spotify and paste its link here.')+'</p>':'')+
  (target?anchor(target,known||id?tr('Abrir en Spotify ↗','Open in Spotify ↗'):tr('Buscar en Spotify ↗','Search on Spotify ↗')):'')+
  '<form id="spotifyLinkForm"><label for="spotifyLink">'+caption+'</label><div>'+
  '<input id="spotifyLink" type="text" inputmode="url" autocapitalize="none" spellcheck="false" required autocomplete="off" placeholder="'+tr('Pega el enlace aquí','Paste your link here')+'">'+
  '<button class="icon" type="submit" aria-label="'+tr('Reproducir enlace','Play link')+'">'+ic('play')+'</button></div></form>'+
  (!linked?'<p class="note">'+tr('Spotify decide cuánto puedes escuchar en el reproductor integrado.',
   'Spotify controls how much you can hear in the embedded player.')+'</p>':'')+
  '<p id="spotifyStatus" role="status"></p></div>';
 const version=showPanel('Spotify','spotify',body);
 const status=$('spotifyStatus'),host=$('spotifyLinkPlayer');
 const active=()=>version===panelVersion;
 const selection=()=>id?{link:id}:spotifySelection(v);
 const authorize=$('spotifyAuthorize');
 if(authorize)authorize.onclick=async()=>{
  if(authorize.disabled)return;
  authorize.disabled=true;
  status.textContent=tr('Conectando con Spotify…','Connecting to Spotify…');
  try{await api.connect(selection())}catch(error){if(active()){authorize.disabled=false;status.textContent=error.message}}
 };
 if($('spotifyWidget'))$('spotifyWidget').onclick=()=>{dismiss();return playFromService(v,'spotify',true)};
 $('spotifyLinkForm').onsubmit=event=>{
  event.preventDefault();
  const track=spotifyEmbed.linkId($('spotifyLink').value);
  if(track)return spotifyPanel(null,track);
  status.textContent=tr('Pega un enlace de canción de open.spotify.com o una URI spotify:track.','Paste an open.spotify.com track link or a spotify:track URI.');
  $('spotifyLink').focus();
 };
 if(!id || spotifyEmbed.linkId(song)!==id)return;
 stopSample();
 if(typeof lyricTrack!=='undefined'&&lyricTrack)closeLyricReader();
 if(!linked){
  const frame=document.createElement('iframe');
  frame.title=tr('Reproductor de Spotify','Spotify player');
  frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
  frame.src='https://open.spotify.com/embed/track/'+id;
  host.append(frame);
  return;
 }
 // Se cierra con el panel. El SDK no puede dejar audio detrás de otra fuente.
 status.textContent=tr('Buscando en Spotify…','Searching Spotify…');
 panelCleanup=()=>api.stop();
 api.trackById(id).then(track=>{
  if(!active())return;
  host.innerHTML='<div class="spotifySong">'+(track.cover?'<a href="'+esc(track.url)+'" target="_blank" rel="noopener noreferrer"><img src="'+esc(track.cover)+'" alt=""></a>':'')+
   '<span><b dir="auto">'+esc(track.title)+'</b><small dir="auto">'+(track.explicit?tr('Explícito · ','Explicit · '):'')+esc(track.artist)+'</small></span>'+
   '<button class="icon" id="spotifyToggle"></button></div>'+
   '<input type="range" min="0" max="1000" value="0" disabled id="spotifySeek" aria-label="'+tr('Posición de la canción','Song position')+'">'+
   '<div class="spotifyTime"><span id="spotifyPosition"></span><span id="spotifyDuration"></span></div>';
  const toggle=$('spotifyToggle'),seek=$('spotifySeek');
  let playing=false,started=false;
  const clock=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
  function progress(f,seconds){
   if(seek.matches(':active')||!active())return;
   seek.value=Math.round(f*1000);
   $('spotifyPosition').textContent=clock(f*seconds);
   $('spotifyDuration').textContent=clock(seconds);
   seek.setAttribute('aria-valuetext',clock(f*seconds)+' / '+clock(seconds));
  }
  function state(on,note=''){
   playing=on;toggle.disabled=false;seek.disabled=!started;
   toggle.innerHTML=ic(on?'pause':'play');
   toggle.setAttribute('aria-label',on?tr('Pausar','Pause'):tr('Reproducir','Play'));
   status.textContent=note;
  }
  function failed(error){started=false;state(false,error)}
  async function play(){
   if(toggle.disabled)return;
   if(started)return playing?api.pause():api.resumeAudio();
   toggle.disabled=true;
   status.textContent=tr('Conectando con Spotify…','Connecting to Spotify…');
   try{
    await api.play(track,{
     playing(){started=true;state(true)},
     pause(){state(false)},
     blocked(){started=false;state(false,tr('Toca ▶ para escuchar.','Tap ▶ to listen.'))},
     progress,
     ended(){started=false;state(false)},
     error:failed
    });
   }catch(error){failed(error.message)}
  }
  seek.onchange=()=>api.seek(Number(seek.value)/1000);
  toggle.onclick=play;
  state(false);
  play();
 }).catch(error=>{if(active())status.textContent=error.message});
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
 const source=streaming?.service||(streaming?Object.keys(providers).find(k=>providers[k]===streaming):
  awaitingVideo?'youtube':currentSample&&!fullProblem&&!loadingSample?'preview':'');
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
 if(badge.dataset.service!==source){
  badge.dataset.service=source;
  badge.innerHTML=ic(icon)+'<span>'+name+'</span>';
 }
 badge.title=tr('Fuente de audio','Audio source')+' · '+name;
 badge.setAttribute('aria-label',badge.title);
}
