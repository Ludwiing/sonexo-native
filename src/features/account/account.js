// Apple Music abierto en un iframe y MusicKit autorizado para Sonexo tienen
// sesiones independientes. Solo la segunda permite controlar el mapa.
const providers = {apple: applePlayback, spotify: spotifyPlayback, youtube: youtubePlayback};
const names = {apple: 'Apple Music', spotify: 'Spotify', youtube: 'YouTube', soundcloud: 'SoundCloud'};
let serviceName = '', pendingService = null, appleRestoreError = null, restoreChoice = '';
function playbackChoice(){ return serviceName || restoreChoice; }
function currentService() {
  const provider = providers[serviceName];
  return provider?.connected ? provider : null;
}
// Mantener la elección explícita si la autorización caduca o falla la red.
// El reproductor no debe reemplazar una suscripción por una muestra.
function appleSessionProblem() {
  const name=playbackChoice();
  if(!['spotify','apple'].includes(name)||currentService())return '';
  if(appleRestoreError)return appleRestoreError;
  if(name==='spotify'){
    return !services.spotifyId&&!spotifyPlayback.managed ? tr('Falta conectar Spotify en esta pestaña.','Connect Spotify in this tab.') :
      tr('Vuelve a conectar tu cuenta de Spotify Premium.','Reconnect your Spotify Premium account.');
  }
  if(!services.appleToken&&!services.appleServer)return tr('La conexión con MusicKit aún no está configurada.','MusicKit is not configured yet.');
  return tr('La sesión de Apple Music ha caducado. Vuelve a conectar tu cuenta.','Your Apple Music session has expired. Reconnect your account.');
}
function selectService(name) {
  serviceName = name;
  restoreChoice = '';
  appleRestoreError = null;
  save('playService', name);
  const button = $('musicAccount');
  const green = name === 'spotify';
  document.documentElement.dataset.music = name;
  appearance.syncBrand();
  button.innerHTML = ic(name==='youtube'?'youtube':name ? (green ? 'spotify' : 'music') : 'account');
  button.classList.toggle('connected', Boolean(name));
  syncServiceLabels();
  syncPlayer();
}
// Cambiar el idioma no guarda ni reinicia la sesión de reproducción.
function syncServiceLabels() {
  const name = serviceName, button = $('musicAccount');
  button.title = tr('Reproducción','Playback');
  button.setAttribute('aria-label',button.title);
  // Las portadas y botones ya montados también deben reflejar la sesión.
  for (const play of document.querySelectorAll('[data-play-title]')) {
    const label = playbackLabel(play.dataset.playTitle, play.dataset.playKind === 'song');
    play.setAttribute('aria-label',label);
    play.title = play.getAttribute('aria-pressed') === 'true' ? tr('Pausar','Pause') : label;
  }
  $('prevAudio').setAttribute('aria-label',name ? tr('Canción anterior','Previous song') : tr('Fragmento anterior','Previous preview'));
}
function spotifySelection(v){
  const selected=pack(v);
  const id=typeof spotifyEmbed!=='undefined'&&spotifyEmbed.identify(v);
  if(id)selected.spotifyTrack=id;
  return selected;
}
function restoreService() {
  if (pendingService) return pendingService;
  const returned = new URL(location.href).searchParams.get('state')?.startsWith('sx-play-');
  const preference=read('playService','');
  const name = returned ? 'spotify' : preference;
  if (services.appleServer && name !== 'apple' && typeof refreshAppleService === 'function')
    refreshAppleService().catch(()=>{});
  if (!Object.hasOwn(providers,name)) return;
  const initial=returned?renderId:null;
  pendingService = (async () => {
    let reason = '';
    try {
      if (await providers[name].resume()) {
        selectService(name);
        if(returned){
          // Recuperar la canción que motivó el acceso si aún no se ha navegado.
          const selected=spotifyPlayback.takeSelection?.();
          if(selected && initial===renderId && !currentSample && overlay.hidden && results.hidden) {
            if(selected.link)return spotifyPanel(null,selected.link);
            const song=restore(selected);
            if(song){
              go(song);
              if(!currentSample)playSample(selected.spotifyTrack?{...song,spotifyTrack:selected.spotifyTrack}:song);
            }
          }
          notify(tr('Spotify conectado.','Spotify connected.'));
        }
        return;
      }
    } catch (e) {
      reason=e.message;
      const selected=returned&&spotifyPlayback.takeSelection?.();
      if(selected && initial===renderId && !currentSample && overlay.hidden && results.hidden){
        const song=selected.link?null:restore(selected);
        if(song)go(song);
        if(song||selected.link)spotifyPanel(song,selected.link||'',reason);
      }
    }
    if (name === 'apple' || name==='spotify' && preference==='spotify') {
      restoreChoice=name;
      appleRestoreError=reason;
      notify(appleSessionProblem(),4700);
    } else {
      selectService('');
      if (reason) notify(reason,4700);
    }
  })().finally(()=>{pendingService=null});
  return pendingService;
}

// El mapa y el panel comparten destinos. Renderizar los accesos no hace búsquedas.
function musicDestinations(v) {
  const term=encodeURIComponent(v.title+' '+v.artist);
  const country=applePlayback.region || navigator.language?.match(/-([a-z]{2})$/i)?.[1].toLowerCase() || 'us';
  const base='https://music.apple.com/'+country+'/';
  const id=v.t && (samples.get(v.id)?.appleId || v.a.storeIds?.[clean(v.t)]);
  const appleId=/^[1-9]\d*$/.test(id) ? String(id) : '';
  const applePage=(song=appleId)=>song ? base+'song/'+song :
    (!v.t && /^[1-9]\d*$/.test(v.a.id) ? base+'album/'+v.a.id : base+'search?term='+term);
  const known=typeof spotifyEmbed!=='undefined'&&spotifyEmbed.identify(v);
  const spotifyPage=typeof streaming!=='undefined'&&streaming?.service==='spotify'&&currentSample?.id===v.id&&streaming.url ||
    (known?'https://open.spotify.com/track/'+known:'https://open.spotify.com/search/'+term);
  return {country,appleId,applePage,spotifyPage};
}
function accountPanel(action) {
  const videoMode=action==='video';
  const auto=typeof automaticVideo!=='undefined'?automaticVideo:null;
  const connected=videoMode?youtubePlayback:currentService();
  const problem=videoMode?fullProblem:(singleVideo?'':fullProblem)||appleSessionProblem();
  const restoring=!videoMode&&!!pendingService;
  const gettingToken=action!=='noApple' && !connected && !restoring && services.appleServer && !services.appleToken && typeof refreshAppleService==='function';
  const preparing=services.appleToken && !connected && !restoring ? appleExport.prepare(services.appleToken) : null;
  const spotifyChoice=!restoring?
    '<button class="provider spotify" id="spotifyChoice">'+ic('spotify')+'<span><b>Spotify</b><small>'+
      (connected===spotifyPlayback?tr('Reproducir un enlace de canción','Play a track link'):
       spotifyPlayback.connected?tr('Usar mi cuenta','Use my account'):
       spotifyPlayback.managed?tr('Vincular a mi perfil · Premium','Link to my profile · Premium'):services.spotifyId?tr('Iniciar sesión con Spotify · Premium','Sign in with Spotify · Premium'):
      tr('Reproductor integrado · Vinculación pausada','Embedded player · Linking paused'))+'</small></span>'+ic('next')+'</button>':'';
  const choices = '<button class="provider youtube" data-service="youtube">'+ic('youtube')+
      '<span><b>YouTube</b><small>'+tr('Reproducir videos completos en el mapa','Play full videos on the map')+'</small></span>'+ic('next')+'</button>'+
    (services.appleToken?'<button class="provider apple" data-service="apple">'+
      ic('music')+'<span><b>Apple Music</b><small>'+tr('Autorizar la reproducción completa en el mapa','Allow full songs to play on the map')+'</small></span>'+
      ic('next')+'</button>':'');
  const v=currentSample || cur;
  const youtube=videoMode||serviceName==='youtube';
  const quickVideo=!youtube&&v.t&&(connected||restoring||gettingToken)?
    '<button id="playYouTubeOnce" class="provider youtube">'+ic('youtube')+'<span><b>YouTube</b><small>'+
    tr('Reproducir solo esta canción completa','Play this full song only')+'</small></span>'+ic('play')+'</button>':'';
  const ytUrl=v.t?(youtubePlayback.url||youtubePlayback.link(v)):'';
  const musicUrl=v.t&&youtubePlayback.musicLink?.(v);
  const youtubeAccess='<div class="youtubeAccess">'+
    '<a id="youtubeSignIn" href="https://www.youtube.com/signin" target="_blank" rel="noopener noreferrer">'+
    ic('youtube')+tr('Iniciar sesión en YouTube ↗','Sign in to YouTube ↗')+'</a>'+
    '<p class="note">'+tr('Con Premium, abre el video en la app de YouTube para escuchar con la pantalla bloqueada. YouTube gestiona tu sesión.',
     'With Premium, open the video in the YouTube app to listen with your screen locked. YouTube manages your sign-in.')+'</p>'+
    (musicUrl?'<a id="youtubeMusic" href="'+safeUrl(musicUrl)+'" target="_blank" rel="noopener noreferrer">'+
     tr('Abrir en YouTube Music ↗','Open in YouTube Music ↗')+'</a>':'')+
    (v.t?'<a id="youtubeContinue" href="'+safeUrl(ytUrl||youtubePlayback.search(v))+'" target="_blank" rel="noopener noreferrer">'+
     (ytUrl?tr('Continuar en YouTube ↗','Continue on YouTube ↗'):tr('Buscar en YouTube ↗','Search YouTube ↗'))+'</a>':'')+'</div>';
  const videoChoice=videoMode&&v.t?'<details class="playbackExtra"><summary>'+tr('Pegar enlace de YouTube','Paste a YouTube link')+'</summary><form id="youtubeForm">'+
    '<div class="actions">'+anchor(youtubePlayback.search(v),tr('Buscar en YouTube ↗','Search YouTube ↗'))+'</div>'+
    '<label for="videoAddress">'+tr('Usar otro video de esta canción','Use another video for this song')+'</label>'+
    '<input type="url" id="videoAddress" required autocomplete="off" placeholder="https://youtu.be/…">'+
    '<small class="note">'+tr('Sonexo recordará el enlace en este dispositivo.','Sonexo will remember this link on this device.')+'</small>'+
    '<button class="primary" type="submit">'+ic('play')+tr('Reproducir video','Play video')+'</button></form></details>'+
    '<div id="videoChoices" aria-live="polite">'+tr('Buscando videos…','Finding videos…')+'</div>':'';
  let {country,appleId,applePage,spotifyPage}=musicDestinations(v);
  const openApple='<a id="openApple" class="'+(connected&&!problem?'smallLink':'primary')+'" href="'+safeUrl(applePage())+'" target="_blank" rel="noopener noreferrer">'+ic('music')+tr('Abrir en Apple Music ↗','Open in Apple Music ↗')+'</a>';
  const retry=problem && currentSample ? '<div class="playbackOptions">'+
    (connected ? '<button class="chip" id="retryMusic">'+tr('Reintentar','Try again')+'</button>':'')+
    '<button class="chip" id="choosePreview">'+ic('play')+tr('Escuchar fragmento','Play preview')+'</button></div>' : '';
  const resume=youtubePlayback.lastVideo?.();
  const track=v.t?'<div class="playbackTrack"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></div>':'';
  const preferences=!videoMode&&auto?.markup();
  const selected=connected?'<div class="playbackSource"><b>'+esc(names[serviceName]||'YouTube')+'</b>'+
    '<button class="smallLink" id="disconnectMusic">'+(youtube?tr('Dejar de usar YouTube','Stop using YouTube'):
     connected===spotifyPlayback&&spotifyPlayback.managed?tr('Dejar de usar Spotify','Stop using Spotify'):tr('Desconectar','Disconnect'))+'</button></div>':'';
  const loading=restoring||gettingToken?'<p role="status" id="accountLoading">'+
    (restoring?tr('Recuperando tu sesión…','Restoring your session…'):tr('Preparando Apple Music…','Preparing Apple Music…'))+'</p>':'';
  const profileLink=spotifyPlayback.managed&&spotifyPlayback.connected?
   '<div class="playbackSource"><span>'+tr('Spotify vinculado · ','Linked Spotify · ')+esc(spotifyPlayback.account||'Spotify')+
   '</span><button class="smallLink" id="unlinkSpotify">'+tr('Desvincular','Unlink')+'</button></div>':'';
  const statusLine='<p id="connectionStatus" role="status"></p>';
  const body=videoMode?'<div class="instructions accountPanel videoSelection">'+track+videoChoice+statusLine+'</div>':
    '<div class="instructions accountPanel playbackPanel">'+
    (track?'<div class="playbackCurrent">'+track+
      (youtube||preferences?'<button class="smallLink" id="changeTrackVideo">'+tr('Otro video','Change video')+ic('next')+'</button>':'')+'</div>':'')+
    (problem ? '<p class="playbackWarning" role="alert">'+esc(problem)+'</p>'+retry : '')+
    (preferences?'<div class="playbackGroup">'+preferences+'</div>':'')+
    '<h3>'+tr('Servicios de música','Music services')+'</h3><div class="playbackGroup">'+
    (selected||loading||choices)+quickVideo+spotifyChoice+profileLink+
    '<button class="provider" id="scAccount">'+ic('soundcloud')+'<span><b>SoundCloud</b><small>'+
    tr('Biblioteca local · Añadir enlace','Local library · Add link')+'</small></span>'+ic('next')+'</button></div>'+
    (appleSessionProblem()?'<button class="smallLink" id="forgetApple">'+tr('Usar solo fragmentos en Sonexo','Use previews only in Sonexo')+'</button>':'')+
    '<details class="playbackExtra"><summary>'+tr('Enlaces y cuentas externas','External links and accounts')+'</summary>'+
    (resume&&(!resume.id||!ytUrl.includes(resume.id))?'<a class="smallLink" id="resumeInYT" href="'+esc(resume.url)+'" target="_blank" rel="noopener noreferrer">'+
      tr('Retomar en YouTube · ','Resume on YouTube · ')+esc(resume.title)+' · '+Math.floor(resume.time/60)+':'+String(resume.time%60).padStart(2,'0')+' ↗</a>':'')+
    youtubeAccess+'<div class="externalMusic">'+openApple+anchor(spotifyPage,'Spotify ↗')+'</div>'+
    (v.t && !connected && !services.appleToken && !restoring && !gettingToken ?
      '<button class="smallLink" id="moreListening">'+tr('Mostrar reproductor de Apple','Show Apple Music player')+'</button><div id="officialPlayer"></div>'+
      '<p class="note">'+tr('La sesión de este reproductor solo funciona dentro de ese recuadro. La conexión directa con el mapa aún no está activa.','Signing in here only works inside this player. The map is not yet connected to Apple Music.')+'</p>' : '')+
    '</details>'+statusLine+'</div>';
  const version=showPanel(videoMode?'YouTube':tr('Reproducción','Playback'),videoMode?'youtube':'music',body,{reopen:videoMode?null:accountPanel});
  if(!videoMode)$('scAccount').onclick=()=>soundcloudLibrary.open(v);
  if($('changeTrackVideo'))$('changeTrackVideo').onclick=()=>accountPanel('video');
  const status=$('connectionStatus');
  auto?.bind(v);
  if(!videoMode)$('youtubeSignIn').onclick=e=>youtubePlayback.openExternal(e.currentTarget,true);
  if(!videoMode&&musicUrl)$('youtubeMusic').onclick=e=>{
    if(streaming===youtubePlayback)youtubePlayback.openExternal(e.currentTarget,false,true);
    else if(isRunning())toggleAudio();
  };
  if(!videoMode&&v.t)$('youtubeContinue').onclick=e=>{
    if(streaming===youtubePlayback)youtubePlayback.openExternal(e.currentTarget);
    else if(ytUrl&&isRunning())toggleAudio();
  };
  if(videoChoice&&typeof showVideoOptions==='function')showVideoOptions(v,version);
  if(quickVideo)$('playYouTubeOnce').onclick=()=>{dismiss();playOnYouTube(v)};
  if(videoChoice){
    $('youtubeForm').onsubmit=e=>{
      e.preventDefault();
      if(!youtubePlayback.assign(v,$('videoAddress').value)){
        status.textContent=tr('Usa el enlace de un video de YouTube o YouTube Music.','Use a YouTube or YouTube Music video link.');
        $('videoAddress').focus();return;
      }
      dismiss();
      if(currentSample===v&&queue[position])playAt(position,1,false,videoMode);
      else if(videoMode)playOnYouTube(v);
      else playSample(v);
    };
  }
  const appleButton=panel.querySelector('[data-service="apple"]');
  if (preparing && appleButton) {
    // Mantener authorize() en el propio toque en iPhone y iPad.
    appleButton.disabled=true;
    appleButton.setAttribute('aria-busy','true');
    preparing.then(ready=>{
      if (version!==panelVersion) return;
      appleButton.removeAttribute('aria-busy');
      appleButton.disabled=false;
      if (!ready) status.textContent=tr('No se pudo preparar Apple Music. Pulsa para volver a intentarlo.','Could not set up Apple Music. Tap to try again.');
    });
  }
  if (restoring || gettingToken) {
    const wait=restoring ? pendingService : refreshAppleService();
    wait.catch(()=>false).then(ready=>{
      if (version!==panelVersion) return;
      if (restoring || ready && services.appleToken) accountPanel();
      else {
        // Un fallo de MusicKit no debe ocultar las otras formas de reproducción.
        accountPanel('noApple');
        $('connectionStatus').textContent=tr('No se pudo conectar con Apple Music. Vuelve a abrir el panel para reintentar.','Could not connect to Apple Music. Reopen this panel to retry.');
      }
    });
  }
  function busy(value) {
    for (const button of panel.querySelectorAll('[data-service],#spotifyChoice,#disconnectMusic,#forgetApple,#choosePreview')) {
      button.toggleAttribute('aria-busy',value);
      button.disabled=value;
    }
  }
  if(!videoMode&&profileLink)$('unlinkSpotify').onclick=async()=>{
    busy(true);
    $('unlinkSpotify').disabled=true;
    if(playbackChoice()==='spotify'||streaming===spotifyPlayback){stopSample();selectService('')}
    try{
      await spotifyPlayback.unlink();
      if(version===panelVersion)accountPanel();
      notify(tr('Spotify desvinculado de tu perfil.','Spotify unlinked from your profile.'));
    }catch(e){
      if(version!==panelVersion)return;
      busy(false);$('unlinkSpotify').disabled=false;status.textContent=e.message;
    }
  };
  if($('spotifyChoice'))$('spotifyChoice').onclick=()=>{
    if(!services.spotifyId&&!spotifyPlayback.managed||connected===spotifyPlayback)return spotifyPanel(v);
    if(!spotifyPlayback.connected){
      busy(true);
      status.textContent=tr('Conectando con Spotify…','Connecting to Spotify…');
      return spotifyPlayback.connect(spotifySelection(v)).catch(error=>{
        if(version===panelVersion){busy(false);status.textContent=error.message}
      });
    }
    dismiss();
    return playFromService(v,'spotify');
  };
  for (const button of panel.querySelectorAll('[data-service]')) {
    button.onclick=async () => {
      if (button.disabled) return;
      const name=button.dataset.service;
      busy(true);
      status.textContent=tr('Conectando con ','Connecting to ')+names[name]+'…';
      try {
        if (await providers[name].connect()) {
          if(name==='youtube'){
            if(version!==panelVersion)return;
            auto?.set(true);dismiss();selectService(name);
            if(currentSample&&queue[position])playAt(position);
            else playSample(v);
            return;
          }
          const replace=currentSample && queue[position] && (fullProblem||isRunning());
          // Una muestra pausada también debe ceder el control a la cuenta.
          const pausedTrack=!replace && currentSample && queue[position] && !streaming;
          if (pausedTrack) {
            resetAudio();loadingSample=false;previewRetry=true;
            setPlayerNote(names[name]+' · Pulsa ▶ para empezar',names[name]+' · Press ▶ to start');
          } else if (!replace) stopSample();
          selectService(name);
          if (replace) {
            if (version===panelVersion) dismiss();
            playAt(position);
          } else if (version===panelVersion) accountPanel();
        }
      } catch(e) { if (version===panelVersion) status.textContent=e.message; else notify(e.message); }
      finally { if (version===panelVersion) busy(false); }
    };
  }
  if ($('disconnectMusic')) $('disconnectMusic').onclick=async () => {
    busy(true); stopSample();
    if(youtube)auto?.set(false);
    try { await connected.disconnect(); }
    catch { notify(tr('Se cerró la sesión local. Comprueba la cuenta en tu servicio.','Signed out on this device. Check your account with the music service.')); }
    selectService('');
    if (version===panelVersion) accountPanel();
  };
  if ($('forgetApple')) $('forgetApple').onclick=()=>{
    auto?.set(false);stopSample(); if(playbackChoice()==='spotify')spotifyPlayback.disconnect(); selectService(''); accountPanel();
  };
  if ($('retryMusic')) $('retryMusic').onclick=()=>{dismiss();playAt(position,1,false,videoMode)};
  if ($('choosePreview')) $('choosePreview').onclick=()=>{dismiss();playAt(position,1,true)};
  if(videoMode)return;
  $('openApple').onclick=()=>{if(isRunning())toggleAudio()};
  // El enlace funciona de inmediato con una búsqueda. Al conocer la grabación,
  // pasar al enlace de esa pista sin abrir ventanas fuera del gesto del usuario.
  let resolving;
  if (!videoMode && v.t && !appleId && !gettingToken && !restoring && playbackChoice()!=='spotify') {
    resolving=resolvePreview(v,sampleRequest).then(sample=>{
      if (version!==panelVersion || !/^\d+$/.test(sample?.appleId)) return;
      appleId=String(sample.appleId);
      $('openApple').href=applePage(appleId);
    }).catch(()=>{});
  }
  if (!$('moreListening')) return;
  $('moreListening').onclick=async () => {
    const button=$('moreListening');
    if (!appleId) {
      button.disabled=true;
      button.textContent=tr('Buscando en Apple Music…','Searching Apple Music…');
      await resolving;
      if (version!==panelVersion) return;
      if (!appleId) {button.textContent=tr('Utiliza el enlace de Apple Music para buscar la canción.','Use the Apple Music link to search for this song.');return}
    }
    if (isRunning()) toggleAudio();
    const frame=document.createElement('iframe');
    frame.title=tr('Reproductor oficial de Apple Music','Official Apple Music player');
    frame.allow='autoplay; encrypted-media; fullscreen';
    frame.src='https://embed.music.apple.com/'+country+'/song/'+appleId;
    $('officialPlayer').replaceChildren(frame);
    button.hidden=true;
  };
}
$('musicAccount').onclick=accountPanel;
