// OAuth y dispositivo local de Spotify. La autorización de playlists es independiente.
const spotifyPlayback = (() => {
 // Only the deployment selects the OAuth client. Discard legacy per-tab overrides.
 remove('sonexo.playback.client');
 const linkedProfile=()=>typeof profileSession!=='undefined'&&profileSession.spotifyPlayback;
 const managed=!!linkedProfile();
 const client = managed?'profile':services.spotifyId;
 if(managed)remove('sonexo.playback.session');
 const validClient = value => typeof value==='string' && /^[a-z0-9]{32}$/i.test(value);
 let returnTo = null;
 const accounts = 'https://accounts.spotify.com';
 const scopes = ['streaming', 'user-modify-playback-state'];
 const pendingKey = 'sonexo.playback.pkce', sessionKey = 'sonexo.playback.session';
 // Los enlaces /g… no son retornos registrados. La selección viaja solo en esta pestaña.
 const redirect = () => location.origin + '/';
 const profile = () => typeof profileSession==='undefined'?'':profileSession.name||'';
 const validTrack = id => typeof id==='string' && /^[A-Za-z0-9]{22}$/.test(id);
 const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
 const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
 const expired = () => tr('La sesión de Spotify venció. Vuelve a conectarte.','Your Spotify session expired. Connect again.');
 const premium = () => tr('La reproducción completa requiere Spotify Premium.','Playing full songs requires Spotify Premium.');
 const unavailable = () => tr('No se pudo iniciar Spotify en este navegador.','Could not start Spotify in this browser.');
 let session, refresh, sdk, device, current, deviceError, generation = 0, retryAt = 0;
 function read(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
 }
 function save(key, value) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); }
  catch { throw Error(tr('Activa el almacenamiento de sesión para conectar Spotify.','Enable session storage to connect Spotify.')); }
 }
 function remove(key) {
  try { sessionStorage.removeItem(key); } catch {}
 }
 async function profileRequest(action,params){
  try{return await profileSession.spotify(action,params)}
  catch(error){
   if(error.reason==='expired'||error.status===401)throw Error(expired());
   if(error.status===429)throw Error(tr('Espera un minuto antes de volver a conectar Spotify.','Wait a minute before reconnecting Spotify.'));
   if(error.reason==='denied')throw Error(tr('Spotify no autoriza esta cuenta. Revisa los usuarios permitidos en Spotify for Developers.','Spotify denied this account. Check the allowed users in Spotify for Developers.'));
   if(error.reason==='scope')throw Error(tr('Autoriza la reproducción en Spotify.','Allow Spotify playback.'));
   if(error.status===409||error.status===403)throw Error(tr('Vuelve a abrir tu perfil de Sonexo e inténtalo de nuevo.','Reopen your Sonexo profile and try again.'));
   throw Error(tr('No se pudo confirmar la vinculación con Spotify. Vuelve a intentarlo.','Could not confirm your Spotify link. Try again.'));
  }
 }
 async function connect(selection) {
  if(managed){
   const {state,url}=await profileRequest('spotifyBegin');
   if(!url?.startsWith(accounts+'/authorize?')||!state?.startsWith('sx-play-'))throw Error(unavailable());
   save(pendingKey,{state,client,profile:profile(),uri:redirect(),at:Date.now(),selection});
   location.assign(url);
   return;
  }
  if (!validClient(client) || (location.protocol !== 'https:' &&
      !(location.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(location.hostname)))) {
   throw Error(tr('La conexión con Spotify no está disponible aquí.','Spotify sign-in is unavailable here.'));
  }
  const verifier = random(), state = 'sx-play-' + random(), uri = redirect();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const query = new URLSearchParams({
   client_id: client, redirect_uri: uri, response_type: 'code', scope: scopes.join(' '),
   state, code_challenge_method: 'S256', code_challenge: encode(new Uint8Array(digest))
  });
  save(pendingKey, {state, verifier, uri, client, profile:profile(), at: Date.now(), selection});
  location.assign(accounts + '/authorize?' + query);
 }
 async function request(url, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
   return await fetch(url, {...init, signal: controller.signal, credentials:'omit', redirect:'error', referrerPolicy:'no-referrer'});
  } catch {
   throw Error(tr('No se pudo conectar con Spotify. Comprueba tu conexión.','Could not reach Spotify. Check your connection.'));
  } finally { clearTimeout(timer); }
 }
 async function exchange(params) {
  const epoch = generation;
  if(managed){
   const data=params.code?await profileRequest('spotifyLink',{code:params.code,state:params.state}):
    await profileRequest('spotifyToken',{rejectedUntil:session?.rejectedUntil});
   if(epoch!==generation||!data.access||!(data.until>Date.now()))throw Error(expired());
   session={access:data.access,until:data.until};
   return session.access;
  }
  const response = await request(accounts + '/api/token', {
   method:'POST', body:new URLSearchParams({client_id:client, ...params}),
   headers:{'Content-Type':'application/x-www-form-urlencoded'}
  });
  const data = await response.json().catch(() => ({}));
  if (generation !== epoch) throw Error(expired());
  if (response.status === 403) throw Error(tr('Spotify no ha autorizado la conexión con Sonexo.','Spotify has not authorized this connection to Sonexo.'));
  if (response.status === 400 || response.status === 401) {
   session = null;
   remove(sessionKey);
   throw Error(expired());
  }
  if (!response.ok || !data.access_token || !(data.expires_in > 0)) throw Error(tr('No se pudo validar la sesión de Spotify.','Could not verify your Spotify session.'));
  if ((data.scope != null || params.code) && !scopes.every(s => data.scope?.split(' ').includes(s))) {
   throw Error(tr('Autoriza el acceso a la reproducción de Spotify.','Allow Sonexo to control Spotify playback.'));
  }
  const next = {client, profile:profile(), access: data.access_token, until: Date.now() + 1000 * data.expires_in,
   refresh: data.refresh_token || params.refresh_token};
  save(sessionKey, next);
  session = next;
  return next.access;
 }
 async function access() {
  if (session?.access && session.until > Date.now() + 30000) return session.access;
  if (managed?!linkedProfile()?.linked:!session?.refresh) throw Error(expired());
  if (!refresh) {
   const job = exchange({grant_type:'refresh_token',refresh_token:session?.refresh});
   refresh = job;
   try { return await job; } finally { if (refresh === job) refresh = null; }
  }
  return refresh;
 }
 async function resume() {
  const url = new URL(location.href), params = url.searchParams;
  const state = params.get('state'), code = params.get('code'), denied = params.has('error');
  if (state?.startsWith('sx-play-') && (code || denied)) {
   for (const k of ['code','state','error','error_description']) params.delete(k);
   history.replaceState(history.state, '', url.pathname + url.search + url.hash);
   const pending = read(pendingKey);
   if (!pending || state !== pending.state || !client || pending.client !== client || pending.profile!==profile() ||
       pending.uri !== redirect() || url.origin+url.pathname!==pending.uri) {
    throw Error(tr('La autorización de Spotify no corresponde a esta sesión.','This Spotify authorization belongs to another session.'));
   }
   remove(pendingKey);
   if (!Number.isFinite(pending.at) || pending.at>Date.now() || Date.now() - pending.at >= 900000) throw Error(expired());
   returnTo=pending.selection;
   if (denied) throw Error(tr('Se canceló la conexión con Spotify.','Spotify connection canceled.'));
   try {
    await exchange(managed?{code,state}:{grant_type:'authorization_code',code,redirect_uri:pending.uri,code_verifier:pending.verifier});
    // Wait for a usable browser device before switching away from the previous source.
    await prepare();
    return true;
   } catch (error) {
    session = null;
    remove(sessionKey);
    throw error;
   }
  } else {
   // A linked account can be selected on any signed-in device. Request
   // a short-lived token and load the SDK only when playback is needed.
   if(managed)return !!linkedProfile()?.linked;
   const saved = read(sessionKey);
   if (!saved) return false;
   if (!client || saved.client !== client || saved.profile!==profile() || !saved.access) {
    remove(sessionKey);
    return false;
   }
   session = saved;
   await access();
  }
  // Precargar el dispositivo permite llamar a activateElement durante el primer toque de iOS.
  prepare().catch(() => {});
  return true;
 }
 function rateLimit(){
  const wait = Math.max(1,Math.ceil((retryAt-Date.now())/1000));
  return Error(tr('Spotify alcanzó el límite de solicitudes. Reintenta en ','Spotify reached its request limit. Try again in ')+wait+' s.');
 }
 async function api(path, init = {}, retry = true, owner = null) {
  if (retryAt>Date.now()) throw rateLimit();
  const epoch=generation;
  const bearer = await access();
  if (epoch!==generation || owner && owner !== current) throw Error(expired());
  const response = await request('https://api.spotify.com/v1' + path,
   {...init,headers:{...init.headers,Authorization:'Bearer ' + bearer}});
  if (epoch!==generation || owner && owner !== current) throw Error(expired());
  if (response.status === 401 && session && retry) {
   if (session.access === bearer) {session.rejectedUntil=session.until;session.until=0}
   return api(path, init, false, owner);
  }
  if (response.status === 401) {
   if(session?.access===bearer){session=null;remove(sessionKey)}
   throw Error(expired());
  }
  if (response.status === 403) {
   const message=await response.text().catch(()=>'');
   if(/not be registered|not registered|allowlist/i.test(message))
    throw Error(tr('Spotify aún no permite conectar esta cuenta a Sonexo.','Spotify does not yet allow this account to connect to Sonexo.'));
   if(/premium/i.test(message))throw Error(premium());
   throw Error(tr('Spotify no autorizó la reproducción en Sonexo.','Spotify did not authorize playback in Sonexo.'));
  }
  if (response.status === 429) {
   const wait=Number(response.headers.get('Retry-After'));
   retryAt=Date.now()+1000*(Number.isFinite(wait)&&wait>0?wait:30);
   throw rateLimit();
  }
  if (!response.ok) throw Object.assign(Error(tr('Spotify no pudo reproducir esta canción.','Spotify could not play this song.')),{status:response.status});
  return response;
 }
 const norm = s => String(s || '').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 // Las pistas abiertas por enlace usan únicamente la ficha de la Web API.
 async function trackById(id) {
  if(!validTrack(id))throw Error(tr('Enlace de Spotify no válido.','Invalid Spotify link.'));
  const song=await (await api('/tracks/'+id)).json();
  const artist=song.artists?.map(a=>a.name).filter(Boolean).join(', ');
  if(!song.name || !artist || song.is_local || song.is_playable===false || song.restrictions?.reason ||
     !validTrack(song.id) || song.id!==id && song.linked_from?.id!==id)
   throw Error(tr('Esta canción no está disponible para tu cuenta de Spotify.','This track is unavailable for your Spotify account.'));
  const album=song.album||{},cover=album.images?.find(img=>/^https:\/\/i\.scdn\.co\/image\/[a-z0-9]+$/i.test(img.url))?.url;
  return {spotifyTrack:song.id,title:song.name,artist,cover,
   explicit:!!song.explicit,url:'https://open.spotify.com/track/'+song.id};
 }
 async function resolve(v,owner) {
  const id=v.spotifyTrack || (typeof spotifyEmbed!=='undefined' && spotifyEmbed.identify(v));
  if(validTrack(id))return 'spotify:track:'+id;
  // Varias tiendas incluyen los invitados en el título y otras en el crédito.
  // Conservar el nombre del invitado y no borrar descriptores de otra versión.
  const split = value => {
   const parts=String(value||'').match(/^(.*?)\s*[([](?:feat(?:uring)?|ft)\.?\s+(.+?)[)\]]$/i);
   return parts ? [norm(parts[1]),norm(parts[2])] : [norm(value),''];
  };
  const [title,guest]=split(v.title);
  const artist = norm(v.artist), album = norm(v.a?.title);
  const lead=norm(String(v.artist||'').split(/\s+(?:&|feat\.?|ft\.?)\s+|,\s+/i)[0]);
  if (!title || !artist) throw Error(tr('Faltan el título o el artista.','The song title or artist is missing.'));
  const q = new URLSearchParams({q:'track:' + title + ' artist:' + lead,type:'track',limit:10});
  const data = await (await api('/search?' + q,{},true,owner)).json();
  const matches = (data.tracks?.items || []).filter(track => {
   if (!track || track.is_local || track.is_playable === false || track.restrictions?.reason ||
     !/^spotify:track:[a-zA-Z0-9]+$/.test(track.uri)) return false;
   const [song,credit]=split(track.name);
   if(song!==title)return false;
   const names = (track.artists || []).map(a => norm(a.name));
   const by=names[0]===artist || names.join(' ')===artist;
   const credits=norm([artist,guest].filter(Boolean).join(' '));
   if(by && credit===guest)return true;
   if(names[0]!==lead)return false;
   if(credit)return norm([names[0],credit].join(' '))===credits;
   return names.join(' ')===credits;
  });
  const exact = album && matches.filter(t => norm(t.album?.name) === album);
  const editions=exact?.length?exact:matches;
  if (new Set(editions.map(t => t.external_ids?.isrc || t.uri)).size === 1) return editions[0].uri;
  throw Error(tr('No se encontró una coincidencia segura en Spotify.','No reliable match found on Spotify.'));
 }
 function loadSDK() {
  if (window.Spotify?.Player) return Promise.resolve();
  if (!sdk) sdk = new Promise((ok, fail) => {
   const script = document.createElement('script');
   function finish() {
    clearTimeout(timer);
    delete window.onSpotifyWebPlaybackSDKReady;
    if (window.Spotify?.Player) ok();
    else { script.remove(); sdk = null; fail(Error(unavailable())); }
   }
   const timer = setTimeout(finish, 12000);
   window.onSpotifyWebPlaybackSDKReady = finish;
   script.onerror = finish;
   script.src = 'https://sdk.scdn.co/spotify-player.js';
   document.head.append(script);
  });
  return sdk;
 }
 function closeDevice(message) {
  const old = device;
  device = null;
  if (!old) return;
  clearTimeout(old.timer);
  old.reject(Error(message));
  try { old.player?.disconnect(); } catch {}
 }
 function prepare() {
  if (device) return device.ready;
  const target = device = {};
  target.ready = new Promise((ok, fail) => {
   target.reject = fail;
   function abort(message) {
    if (device !== target) return;
    closeDevice(message);
    failTrack(message);
   }
   target.timer = setTimeout(() => abort(unavailable()), 18000);
   loadSDK().then(() => {
    if (device !== target) return;
    const player = target.player = new window.Spotify.Player({
     name:'Sonexo',getOAuthToken:cb => access().then(value => { if (target === device) cb(value); }).catch(e => abort(e.message))
    });
    player.addListener('ready', ({device_id}) => {
     if (device !== target) return;
     clearTimeout(target.timer);
     target.id = device_id;
     ok(target);
    });
    player.addListener('not_ready', () => abort(tr('El dispositivo de Spotify se desconectó.','The Spotify device disconnected.')));
    player.addListener('account_error', () => { if (device === target) { deviceError = premium; abort(deviceError()); } });
    player.addListener('authentication_error', () => {
     if(device!==target)return;
     generation++;session=refresh=null;remove(sessionKey);
     abort(expired());
    });
    player.addListener('initialization_error', () => { if (device === target) { deviceError = unavailable; abort(deviceError()); } });
    player.addListener('playback_error', () => { if (device === target) failTrack(tr('Spotify no pudo reproducir esta canción.','Spotify could not play this song.')); });
    player.addListener('autoplay_failed', () => {
     const t=current;
     if(device!==target || !t?.sent)return;
     if(!t.callbacks.blocked)return failTrack(tr('Pulsa reproducir para activar el audio en este navegador.','Press play to enable audio in this browser.'));
     // Tras OAuth algunos navegadores exigen un nuevo gesto sobre esta página.
     clearTimeout(t.deadline);
     clearInterval(t.interval);
     t.blocked=true;t.playing=false;
     t.done(false);
     t.callbacks.blocked();
    });
    player.addListener('player_state_changed', state => { if (device === target) update(state); });
    return player.connect();
   }).then(success => { if (success === false) abort(unavailable()); }).catch(() => abort(unavailable()));
  });
  return target.ready;
 }
 const position = track => track.at + (track.playing ? Date.now() - track.time : 0);
 // Guardar el nivel real del dispositivo al empezar cada fundido. El SDK
 // responde de forma asíncrona: no encolar ajustes de cuadros ya superados.
 function getVolume() {
  return device?.originalVolume ?? device?.player?.getVolume?.();
 }
 function setVolume(value) {
  const d = device;
  if (!current || !d?.player?.setVolume || !Number.isFinite(value)) return false;
  d.originalVolume = Math.min(1, Math.max(0, value));
  return setLoopGain(d.gain ?? 1);
 }
 function setLoopGain(factor) {
  const d = device;
  if ((!current && factor !== 1) || !d?.player?.getVolume || !d.player.setVolume || !Number.isFinite(factor)) return false;
  d.gain = Math.min(1, Math.max(0, factor));
  if (d.adjusting || (d.gain === 1 && d.originalVolume == null)) return d.adjusting;
  // Las variaciones manuales y el fundido comparten una sola escritura en vuelo.
  d.adjusting = Promise.resolve().then(async () => {
   try {
    while (device === d) {
     if (d.originalVolume == null) {
      const value = await d.player.getVolume();
      if (device !== d || !Number.isFinite(value)) return false;
      if (d.originalVolume == null) {
       if (d.gain === 1) return true;
       d.originalVolume = Math.min(1, Math.max(0, value));
      }
     }
     const gain = d.gain, base = d.originalVolume;
     await d.player.setVolume(base * gain);
     if (base !== d.originalVolume || gain !== d.gain) continue;
     if (gain === 1) d.originalVolume = null;
     return true;
    }
    return false;
   } catch {
    d.originalVolume = null;
    return false;
   } finally { d.adjusting = null; }
  });
  return d.adjusting;
 }
 function tick(track) {
  if (current === track && track.duration) track.callbacks.progress?.(Math.min(1, position(track) / track.duration), track.duration / 1000);
 }
 function update(state) {
  const t = current;
  if (!t || !t.sent) return;
  if (!state) {
   if(t.started)failTrack(tr('Spotify cambió de dispositivo. Pulsa ▶ para volver a Sonexo.','Spotify switched devices. Press ▶ to return to Sonexo.'));
   return;
  }
  const track = state.track_window?.current_track;
  const same = track?.uri === t.uri || track?.linked_from?.uri === t.uri;
  const nearEnd = t.started && t.duration > 0 && position(t) >= t.duration - 1800;
  // El SDK no emite "ended". Al terminar vuelve a cero en pausa o pasa a otra pista.
  if (nearEnd && (!same || (state.paused && (state.position === 0 || state.position >= t.duration - 100)))) {
   finish();
   if (!state.paused) silence();
   t.callbacks.progress?.(1, t.duration / 1000);
   t.callbacks.ended?.();
   return;
  }
  if (!same && t.started && track && !state.loading) {
   failTrack(tr('La pista cambió en Spotify. Pulsa ▶ para volver a la selección de Sonexo.','Spotify changed tracks. Press ▶ to return to the Sonexo selection.'));
   return;
  }
  if (!same || state.loading) return;
  t.at = state.position || 0;
  t.time = Date.now();
  t.duration = state.duration || track.duration_ms || t.duration;
  if (!state.paused) t.blocked=false;
  if (!state.paused && !t.started) {
   clearTimeout(t.deadline);
   t.started = true;
   t.done(true);
  }
  if (t.playing !== !state.paused) {
   t.playing = !state.paused;
   // El SDK informa incluso de los saltos en pausa. Interpolar únicamente
   // entre dos avisos de reproducción y mantener un solo reloj por pista.
   if (t.playing) {
    t.interval = setInterval(() => tick(t), 500);
    t.callbacks.playing?.();
   } else {
    clearInterval(t.interval);
    t.interval = null;
    t.callbacks.pause?.();
   }
  }
  tick(t);
 }
 function finish() {
  setLoopGain(1);
  const t = current;
  current = null;
  if (!t) return;
  clearTimeout(t.deadline);
  clearInterval(t.interval);
  if (!t.started) t.done(false);
 }
 function silence() {
  try { device?.player?.pause().catch(() => {}); } catch {}
 }
 function stop() {
  const t = current;
  finish();
  if (!t?.sent)return;
  silence();
  // Una orden PUT en tránsito podría arrancar después de la pausa. Retirar
  // ese destino sin tocar el dispositivo activo de la cuenta del usuario.
  if(!t.started&&!t.blocked)closeDevice(unavailable());
 }
 function failTrack(message) {
  const t = current;
  if (!t) return;
  if (!t.started) t.reject(Error(message));
  stop();
  if (t.started) t.callbacks.error?.(message);
 }
 async function play(v, callbacks = {}) {
  if (!session&&!(managed&&linkedProfile()?.linked)) throw Error(tr('Conecta Spotify primero.','Connect Spotify first.'));
  if (deviceError) throw Error(deviceError());
  if (retryAt>Date.now())throw rateLimit();
  stop();
  const t = current = {callbacks, at:0, time:Date.now(), duration:0, playing:false};
  const started = new Promise((ok, fail) => { t.done = ok; t.reject = fail; });
  // El primer intento ocurre en el mismo gesto del usuario, sin esperar la búsqueda.
  const player = device?.player;
  const activate = async p => {
   try { await p.activateElement?.(); } catch { throw Error(tr('Activa el audio en el navegador para escuchar Spotify.','Enable audio in your browser to listen to Spotify.')); }
  };
  Promise.all([prepare(),resolve(v,t),player && activate(player)]).then(async ([local,uri]) => {
   if (current !== t) return;
   if (!player) await activate(local.player);
   if (current !== t) return;
   if(!local.id)throw Error(unavailable());
   t.uri = uri;
   t.sent = true;
   t.deadline = setTimeout(() => { if (current === t) failTrack(tr('Spotify tardó demasiado en iniciar el audio.','Spotify took too long to start playback.')); }, 15000);
   const start=()=>api('/me/player/play?device_id=' + encodeURIComponent(local.id),{
    method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({uris:[uri]})
   }, true, t);
   try { await start(); }
   catch(error) {
    // El evento ready puede llegar antes de que Connect publique el dispositivo.
    // Reintentar una sola vez, siempre en el destino solicitado.
    if(error.status!==404 || current!==t || t.started)throw error;
    await new Promise(resolve=>setTimeout(resolve,500));
    if(current===t && !t.started && device===local)await start();
   }
  }).catch(e => { if (current === t) failTrack(e.message); });
  return started;
 }
 function resumeAudio(){
  const t=current;
  if(!t?.blocked)return control('resume');
  // play llama a activateElement de inmediato y conserva la URI ya resuelta.
  return play({spotifyTrack:t.uri.slice('spotify:track:'.length)},t.callbacks)
   .catch(error=>t.callbacks.error?.(error.message));
 }
 async function control(method, ...args) {
  const t = current;
  if (!t?.started || !device?.player) return;
  try { await device.player[method](...args); }
  catch { if (current === t) failTrack(tr('No se pudo controlar la reproducción de Spotify.','Could not control Spotify playback.')); }
 }
 function disconnect() {
  generation++;
  stop();
  closeDevice(tr('Spotify desconectado.','Spotify disconnected.'));
  session = refresh = deviceError = null;
  remove(sessionKey);
  remove(pendingKey);
  returnTo=null;
 }
 async function unlink(){
  disconnect();
  if(managed)await profileRequest('spotifyUnlink');
 }
 return {
  service:'spotify',connect,resume,play,stop,disconnect,unlink,managed,
  get account(){return linkedProfile()?.label},
  setLoopGain,getVolume,setVolume,trackById,
  allowPreviewFallback:false,
  takeSelection(){const result=returnTo;returnTo=null;return result},
  pause:() => control('pause'),
  resumeAudio,
  seek:fraction => control('seek',Math.round((current?.duration || 0) * Math.min(1,Math.max(0,Number(fraction) || 0)))),
  get connected(){ return managed?!!linkedProfile()?.linked:Boolean(session && (session.refresh || session.until > Date.now())); },
  get url(){ return current?.uri ? 'https://open.spotify.com/track/' + current.uri.split(':')[2] : ''; }
 };
})();
