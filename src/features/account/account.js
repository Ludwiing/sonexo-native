// Apple Music abierto en un iframe y MusicKit autorizado para Sonexo tienen
// sesiones independientes. Solo la segunda permite controlar el mapa.
const providers = {apple: applePlayback, spotify: spotifyPlayback, youtube: youtubePlayback};
const names = {apple: 'Apple Music', spotify: 'Spotify', youtube: 'YouTube'};
let serviceName = '', pendingService = null, appleRestoreError = '';
function currentService() {
  const provider = providers[serviceName];
  return provider?.connected ? provider : null;
}
function appleSessionProblem() {
  return appleRestoreError || (serviceName === 'apple' && !applePlayback.connected ?
    'La sesión de Apple Music ha caducado. Vuelve a conectar tu cuenta.' : '');
}
const brandImage = document.querySelector('.logo img');
const defaultLogo = brandImage.src;
function selectService(name) {
  serviceName = name;
  appleRestoreError = '';
  save('playService', name);
  const button = $('musicAccount');
  const green = name === 'spotify';
  document.documentElement.dataset.music = name;
  const logo = green ? brandImage.dataset.spotify : defaultLogo;
  brandImage.src = logo;
  document.querySelector('link[rel="icon"]').href = logo;
  button.innerHTML = ic(name==='youtube'?'youtube':name ? (green ? 'spotify' : 'music') : 'account');
  button.title = name==='youtube'?'Tu música · YouTube':name ? 'Conectado a ' + names[name] : 'Tu música · Elegir servicio';
  button.setAttribute('aria-label',button.title);
  button.classList.toggle('connected', Boolean(name));
  // Las portadas y botones ya montados también deben reflejar la sesión.
  for (const play of document.querySelectorAll('[data-play-title]')) {
    const label = playbackLabel(play.dataset.playTitle, play.dataset.playKind === 'song');
    play.setAttribute('aria-label',label);
    if (play.getAttribute('aria-pressed') !== 'true') play.title = label;
  }
  $('prevAudio').setAttribute('aria-label',name ? 'Canción anterior' : 'Fragmento anterior');
  syncPlayer();
}
function restoreService() {
  if (pendingService) return pendingService;
  const returned = new URL(location.href).searchParams.get('state')?.startsWith('sx-play-');
  const name = returned ? 'spotify' : read('playService','');
  if (services.appleServer && name !== 'apple' && typeof refreshAppleService === 'function')
    refreshAppleService().catch(()=>{});
  if (!Object.hasOwn(providers,name)) return;
  pendingService = (async () => {
    let reason = '';
    try {
      if (await providers[name].resume()) {
        selectService(name);
        if (returned) notify('Spotify conectado. Pulsa reproducir para escuchar.');
        return;
      }
    } catch (e) { reason=e.message; }
    if (name === 'apple') {
      // Conservar la elección si hubo un corte de red o falta la configuración.
      appleRestoreError=reason || 'No se pudo recuperar tu sesión de Apple Music. Vuelve a conectar tu cuenta.';
      notify(appleRestoreError,4700);
    } else {
      selectService('');
      if (reason) notify(reason,4700);
    }
  })().finally(()=>{pendingService=null});
  return pendingService;
}

function accountPanel() {
  const connected=currentService(), problem=fullProblem||appleSessionProblem();
  const restoring=!!pendingService;
  const gettingToken=!restoring && services.appleServer && !services.appleToken && typeof refreshAppleService==='function';
  const preparing=services.appleToken && !connected && !restoring ? appleExport.prepare(services.appleToken) : null;
  const choices = ['youtube','apple','spotify'].map(name => {
    if(name==='youtube')return '<button class="provider youtube" data-service="youtube">'+ic('youtube')+
      '<span><b>YouTube</b><small>Reproducir videos completos en el mapa</small></span>'+ic('next')+'</button>';
    const available = name === 'apple' ? services.appleToken : services.spotifyId;
    if (!available) return '';
    const desc = name === 'apple' ? 'Autorizar la reproducción completa en el mapa' : 'Conectar con Spotify Premium';
    return '<button class="provider '+name+'" data-service="'+name+'">'+
      ic(name === 'apple'?'music':'spotify')+'<span><b>'+names[name]+'</b><small>'+desc+'</small></span>'+
      ic('next')+'</button>';
  }).join('');
  const v=currentSample || cur;
  const youtube=serviceName==='youtube';
  const ytUrl=youtube&&v.t?youtubePlayback.link(v):'';
  const videoChoice=youtube&&v.t?'<form id="youtubeForm">'+
    '<div class="actions">'+(ytUrl?anchor(ytUrl,'Abrir video ↗'):'')+
    anchor(youtubePlayback.search(v),'Buscar en YouTube ↗')+'</div>'+
    '<label for="videoAddress">Usar otro video de esta canción</label>'+
    '<input type="url" id="videoAddress" required autocomplete="off" placeholder="https://youtu.be/…">'+
    '<small class="note">Sonexo recordará el enlace en este dispositivo.</small>'+
    '<button class="primary" type="submit">'+ic('play')+'Reproducir video</button></form>':'';
  const term=encodeURIComponent(v.title+' '+v.artist);
  const country=applePlayback.region || navigator.language?.match(/-([a-z]{2})$/i)?.[1].toLowerCase() || 'us';
  const appleBase='https://music.apple.com/'+country+'/';
  const id=samples.get(v.id)?.appleId || v.a.storeIds?.[clean(v.t)];
  let appleId=/^\d+$/.test(id) ? String(id) : '';
  const applePage=()=>appleId ? appleBase+'song/'+appleId :
    (!v.t && /^\d+$/.test(v.a.id) ? appleBase+'album/'+v.a.id : appleBase+'search?term='+term);
  const openApple='<a id="openApple" class="'+(connected&&!problem?'smallLink':'primary')+'" href="'+safeUrl(applePage())+'" target="_blank" rel="noopener noreferrer">'+ic('music')+'Abrir en Apple Music ↗</a>';
  const retry=problem && currentSample ? '<div class="playbackOptions">'+
    (connected ? '<button class="chip" id="retryMusic">Reintentar</button>':'')+
    '<button class="chip" id="choosePreview">'+ic('play')+'Escuchar fragmento</button></div>' : '';
  const body='<div class="instructions accountPanel">'+
    '<h3>'+esc(v.title)+'</h3><p>'+esc(v.artist)+'</p>'+
    (problem ? '<p class="playbackWarning" role="alert">'+esc(problem)+'</p>'+retry : '')+
    (connected ? '<h3>'+names[serviceName]+(youtube?' seleccionado':' conectado')+'</h3>'+
      (problem?'':youtube?'<p>Verás el video en Sonexo cuando el canal permita reproducirlo aquí. También puedes elegirlo con un enlace.</p>':'<p>La reproducción usa tu cuenta en el mapa, las playlists y Affinity Loop.</p>')+
      videoChoice+'<button class="smallLink" id="disconnectMusic">'+(youtube?'Dejar de usar YouTube':'Desconectar')+'</button>' :
      (restoring || gettingToken ? '<p role="status" id="accountLoading">'+(restoring?'Recuperando tu sesión…':'Preparando Apple Music…')+'</p>' :
      (choices ? '<h3>Escuchar canciones completas en Sonexo</h3>'+choices : ''))+
      (!services.appleToken && !gettingToken && !restoring ? '<p>También puedes abrir la canción completa en Apple Music con tu suscripción.</p>' : ''))+
    '<div class="externalMusic">'+openApple+anchor('https://open.spotify.com/search/'+term,'Spotify ↗')+'</div>'+
    (v.t && !connected && !services.appleToken && !restoring && !gettingToken ?
      '<button class="smallLink" id="moreListening">Mostrar reproductor de Apple</button><div id="officialPlayer"></div>'+
      '<p class="note">La sesión de este reproductor solo funciona dentro de ese recuadro. La conexión directa con el mapa aún no está activa.</p>' : '')+
    (appleSessionProblem() ? '<button class="smallLink" id="forgetApple">Usar solo fragmentos en Sonexo</button>' : '')+
    '<p id="connectionStatus" role="status"></p></div>';
  const version=showPanel('Tu música','account',body);
  const status=$('connectionStatus');
  if(videoChoice){
    $('youtubeForm').onsubmit=e=>{
      e.preventDefault();
      if(!youtubePlayback.assign(v,$('videoAddress').value)){
        status.textContent='Usa el enlace de un video de YouTube o YouTube Music.';
        $('videoAddress').focus();return;
      }
      dismiss();
      if(currentSample===v&&queue[position])playAt(position);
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
      if (!ready) status.textContent='No se pudo preparar Apple Music. Pulsa para volver a intentarlo.';
    });
  }
  if (restoring || gettingToken) {
    const wait=restoring ? pendingService : refreshAppleService();
    wait.catch(()=>false).then(ready=>{
      if (version!==panelVersion) return;
      if (restoring || ready && services.appleToken) accountPanel();
      else $('accountLoading').textContent='No se pudo conectar con Apple Music. Puedes abrir la canción en la app o volver a intentarlo.';
    });
  }
  function busy(value) {
    for (const button of panel.querySelectorAll('[data-service],#disconnectMusic,#forgetApple,#choosePreview')) {
      button.toggleAttribute('aria-busy',value);
      button.disabled=value;
    }
  }
  for (const button of panel.querySelectorAll('[data-service]')) {
    button.onclick=async () => {
      if (button.disabled) return;
      const name=button.dataset.service;
      busy(true);
      status.textContent='Conectando con '+names[name]+'…';
      try {
        if (await providers[name].connect()) {
          if(name==='youtube'){
            if(version!==panelVersion)return;
            dismiss();selectService(name);
            if(currentSample&&queue[position])playAt(position);
            else playSample(v);
            return;
          }
          const replace=currentSample && queue[position] && (fullProblem||isRunning());
          // Una muestra pausada también debe ceder el control a la cuenta.
          const pausedTrack=!replace && currentSample && queue[position] && !streaming;
          if (pausedTrack) {
            resetAudio();loadingSample=false;previewRetry=true;
            $('by').textContent=names[name]+' · Pulsa ▶ para empezar';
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
    try { await connected.disconnect(); }
    catch { notify('Se cerró la sesión local. Comprueba la cuenta en tu servicio.'); }
    selectService('');
    if (version===panelVersion) accountPanel();
  };
  if ($('forgetApple')) $('forgetApple').onclick=()=>{
    stopSample(); selectService(''); accountPanel();
  };
  if ($('retryMusic')) $('retryMusic').onclick=()=>{dismiss();playAt(position)};
  if ($('choosePreview')) $('choosePreview').onclick=()=>{dismiss();playAt(position,1,true)};
  $('openApple').onclick=()=>{if(isRunning())toggleAudio()};
  // El enlace funciona de inmediato con una búsqueda. Al conocer la grabación,
  // pasar al enlace de esa pista sin abrir ventanas fuera del gesto del usuario.
  let resolving;
  if (v.t && !appleId && !gettingToken && !restoring) {
    resolving=resolvePreview(v,sampleRequest).then(sample=>{
      if (version!==panelVersion || !/^\d+$/.test(sample?.appleId)) return;
      appleId=String(sample.appleId);
      $('openApple').href=applePage();
    }).catch(()=>{});
  }
  if (!$('moreListening')) return;
  $('moreListening').onclick=async () => {
    const button=$('moreListening');
    if (!appleId) {
      button.disabled=true;
      button.textContent='Buscando en Apple Music…';
      await resolving;
      if (version!==panelVersion) return;
      if (!appleId) {button.textContent='Utiliza el enlace de Apple Music para buscar la canción.';return}
    }
    if (isRunning()) toggleAudio();
    const frame=document.createElement('iframe');
    frame.title='Reproductor oficial de Apple Music';
    frame.allow='autoplay; encrypted-media; fullscreen';
    frame.src='https://embed.music.apple.com/'+country+'/song/'+appleId;
    $('officialPlayer').replaceChildren(frame);
    button.hidden=true;
  };
}
$('musicAccount').onclick=accountPanel;
