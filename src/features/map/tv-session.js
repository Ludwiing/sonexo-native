// La TV dibuja su propia vista de escritorio. Solo el emisor puede enviar
// el mapa y los datos musicales. La captura completa exige otro gesto.
const tvSession=(()=>{
 const receiver=location.pathname==='/tv';
 const cast=$('playerCast');
 let pair,pending,timer,refresh,screen,video,bar,lock,lastSong,lastState;
 const host='sonexo.app/tv';
 const unavailable=()=>tr('Este navegador no permite vincular por código. Usa la duplicación del sistema.',
  'This browser cannot pair by code. Use system screen mirroring.');
 function message(error){
  if(error?.name==='NotFoundError')return tr('Comprueba el código en la TV o solicita otro.','Check the code on the TV or request a new one.');
  if(error?.name==='TimeoutError')return receiver?tr('El código venció.','The code expired.'):
   tr('No se pudo conectar. Verifica que ambos dispositivos estén en la misma red y genera otro código.',
    'Could not connect. Check that both devices are on the same network and generate another code.');
  return tr('No se pudo vincular. Prueba con un código nuevo o usa la duplicación del sistema.',
   'Pairing failed. Try a new code or use system screen mirroring.');
 }
 async function wake(){
  if(!pair||lock||document.hidden||!navigator.wakeLock)return;
  try{
   const held=await navigator.wakeLock.request('screen');
   if(!pair||lock||document.hidden)return held.release();
   lock=held;
   held.addEventListener('release',()=>{if(lock===held)lock=null});
  }catch{}
 }
 function disconnect(){
  const old=pair;
  pair=null;
  pending?.abort();pending=null;
  clearInterval(timer);
  lock?.release().catch(()=>{});lock=null;
  old?.tab.close();
  old?.link.close();
  document.documentElement.classList.remove('tvLinked');
  cast.setAttribute('aria-pressed','false');
  lastSong=lastState=null;
  refresh=null;
  if(receiver){
   tvMap.reset();
   if($('tvSound'))$('tvSound').hidden=true;
   if(video)video.hidden=true;
   if(bar)bar.hidden=true;
  }
 }
 function ended(){
  if(!pair)return;
  disconnect();
  const text=tr('TV desconectada','TV disconnected');
  if(receiver)standby(text);
  else{
   if($('tvUnlink'))displayMode.open();
   notify(text);
  }
 }
 window.addEventListener('pagehide',disconnect);
 // La duplicación ya envía la pestaña completa. Suspender solo los
 // mensajes de cámara mientras estén ocultos o se esté enviando video.
 function scheduleSync(){
  clearInterval(timer);timer=null;
  const connection=pair;
  if(receiver||!connection||document.hidden||connection.tab.active)return;
  const {relay}=connection.link;
  if(relay)sync(connection);
  timer=setInterval(()=>sync(connection),relay?2800:125);
 }
 document.addEventListener('visibilitychange',()=>{wake();scheduleSync()});
 // La vista de música nunca transmite paneles de cuenta ni el historial.
 function music(){
  const song=currentSample?.t?galaxies.encodeTrack(currentSample):null;
  if(song?.length===8){song[0]='tv';song[6]=0}
  return song&&galaxies.validTrack(song)?{song,playing:isRunning(),fraction:Math.round(playbackFraction*1000)/1000,loop:!!loopOn}:null;
 }
 function showMusic(state){
  if(!state){
   if(lastSong){lastSong=null;syncPlayer()}
   return;
  }
  if(!galaxies.validTrack(state.song)||!Number.isFinite(state.fraction)||
     state.song.length===8&&(state.song[0]!=='tv'||state.song[6]!==0))return;
  const id=JSON.stringify(state.song);
  if(lastSong!==id||$('player').classList.contains('servicesOnly')||$('player').hidden){
   const track=galaxies.decodeTrack(state.song);
   showPlayer(track.title,track.a);
   setPlayerNote(track.artist);
   lastSong=id;
  }
  $('player').classList.add('withSong');
  $('player').classList.remove('servicesOnly');
  $('playerStart').hidden=true;
  $('toggleAudio').innerHTML=ic(state.playing?'pause':'play');
  $('playerLoop').setAttribute('aria-pressed',String(state.loop===true));
  updateSeek(limit(state.fraction,0,1)*100);
 }
 function sync(connection){
  const {channel}=connection.link;
  if(channel.readyState!=='open'||channel.bufferedAmount>65536||connection.tab.active||document.hidden)return;
  const view=tvMap.snapshot();
  const full=connection.link.relay||connection.scene!==view?.map||performance.now()-connection.last>5000;
  // Durante la animación solo cambian la cámara y el reloj.
  const state=view?{...view,music:music()}:null;
  if(state&&!full)delete state.map;
  const data=JSON.stringify(state);
  if(data===lastState&&!full||data.length>50000)return;
  if(connection.send({state})){
   lastState=data;
   connection.scene=view?.map;
   if(full)connection.last=performance.now();
  }
 }
 function connected(link){
  const {channel,peer}=link;
  const connection=pair={link,last:0};
  function send(payload){
   if(pair!==connection||channel.readyState!=='open')return false;
   try{channel.send(JSON.stringify(payload));return true}catch{return false}
  }
  connection.send=send;
  const tab=connection.tab=link.relay?{active:false,close(){}}:tvTab.create({receiver,peer,video,send:tab=>send({tab}),changed(active,error,hasAudio){
   if(pair!==connection)return;
   if(receiver){
    video.hidden=!active;
    if(active){screen.hidden=true;bar.hidden=false}
    const sound=$('tvSound');
    sound.hidden=!active||!hasAudio;
    if(!sound.hidden)sound.focus();
   }
   else{
    lastState=null;connection.scene=null;
    scheduleSync();
    refresh?.();
    if(error)notify(error,5000);
   }
  }});
  channel.onmessage=event=>{
   if(pair!==connection||typeof event.data!=='string'||event.data.length>65536)return;
   try{
    const data=JSON.parse(event.data);
    if(data.end===true){ended();return}
    if(data.tab){tab.receive?.(data.tab);return}
    if(!receiver||tab.active||!Object.hasOwn(data,'state'))return;
    const state=data.state;
    if(state){
     if(!state.map)state.map=connection.scene;
     if(tvMap.apply(state)){
      connection.scene=state.map;
      screen.hidden=true;
      bar.hidden=false;
      showMusic(state.music);
      return;
     }
    }
    standby(tr('Selecciona una canción o un álbum en el móvil.','Select a song or album on your phone.'),true);
   }catch{} // Ignorar paquetes incompletos de clientes antiguos.
  };
  channel.addEventListener('close',()=>{if(pair===connection)ended()});
  peer?.addEventListener('connectionstatechange',()=>{
   if(pair===connection&&['failed','closed'].includes(peer.connectionState))ended();
  });
  document.documentElement.classList.add('tvLinked');
  cast.setAttribute('aria-pressed','true');
  wake();
  scheduleSync();
 }
 function unlink(){
  pair?.send({end:true});
  ended();
 }
 function card(){
  const heading='<h3>'+ic('cast')+tr('Sonexo en TV','Sonexo on TV')+'</h3>';
  if(!tvLink.available())return '<p>'+unavailable()+'</p>';
  if(pair)return '<section class="tvCard">'+heading+'<p class="connected">'+tr('TV vinculada','TV paired')+'</p>'+
   (pair.link.relay?'<small>'+tr('Modo de compatibilidad. El mapa se actualiza cada pocos segundos. Para ver la app completa, duplica la pantalla del dispositivo.',
    'Compatibility mode. The map refreshes every few seconds. Mirror your device screen to see the entire app.')+'</small>':tvTab.available()?'<label id="tvAudioChoice"><input type="checkbox" id="tvAudio"> '+tr('Incluir audio de la pestaña','Include tab audio')+'</label>'+
   '<button id="tvShare"></button><small>'+tr('Elige esta pestaña. Todo su contenido será visible en la TV. Si compartes el audio, actívalo también en la TV.',
    'Select this tab. Its entire contents will be visible on your TV. If you share audio, enable it on your TV too.')+'</small>':'')+
   '<button id="tvUnlink">'+tr('Desconectar TV','Disconnect TV')+'</button></section>';
  return '<form class="tvCard" id="tvPair">'+heading+
   '<p>'+tr('En el navegador de la TV, abre ','In the TV browser, open ')+'<strong>'+host+'</strong>'+tr(' en la misma red Wi-Fi.',' on the same Wi-Fi network.')+'</p>'+
   '<label for="tvPin">'+tr('Código de la TV','TV code')+'</label>'+
   '<input id="tvPin" type="text" inputmode="numeric" enterkeyhint="go" autocomplete="off" maxlength="14" placeholder="000 000 0000" required>'+
   '<button id="tvConnect" type="submit">'+tr('Vincular TV','Pair TV')+'</button><p id="tvStatus" role="status"></p>'+
   '<small>'+tr('La TV muestra la galaxia y el progreso de la canción. Si falla la conexión directa, el mapa se envía cifrado a través de Sonexo.',
   'Your TV shows the galaxy and song progress. If direct connection fails, Sonexo relays the encrypted map.')+'</small></form>';
 }
 function bind(version){
  if($('tvUnlink')){
   $('tvUnlink').onclick=unlink;
   const button=$('tvShare');
   if(!button)return;
   const tab=pair.tab;
   refresh=()=>{
    if(panelVersion!==version)return;
    button.disabled=false;
    $('tvAudioChoice').hidden=tab.active;
    button.textContent=tab.active?tr('Volver al mapa de TV','Return to TV map'):tr('Mostrar la pestaña completa','Show entire tab');
   };
   refresh();
   button.onclick=async()=>{
    if(tab.active)return tab.stop();
    button.disabled=true;
    if(await tab.start({audio:$('tvAudio').checked})&&version===panelVersion)dismiss();
    button.disabled=false;
   };
   return;
  }
  const form=$('tvPair');
  if(!form)return;
  const pin=$('tvPin'),status=$('tvStatus'),button=$('tvConnect');
  const previous=panelCleanup;
  panelCleanup=()=>{pending?.abort();pending=null;previous?.()};
  form.onsubmit=async e=>{
   e.preventDefault();
   if(pending||pair)return;
   const code=pin.value.replace(/[\s-]/g,'');
   if(!/^\d{10}$/.test(code)){
    status.textContent=tr('Escribe los 10 dígitos de la TV.','Enter the 10 digits on your TV.');
    pin.focus();return;
   }
   const attempt=pending=new AbortController();
   button.disabled=pin.disabled=true;
   status.textContent=tr('Conectando con la TV…','Connecting to TV…');
   try{
    const link=await tvLink.connect({code,receiver:false,signal:attempt.signal});
    if(attempt!==pending||panelVersion!==version){link.close();return}
    pending=null;
    connected(link);
    if(!link.relay&&tvTab.available()&&!navigator.maxTouchPoints)displayMode.open();
    else{
     dismiss();
     notify(link.relay?tr('TV vinculada · Mapa en modo de compatibilidad','TV paired · Map in compatibility mode'):
      tr('TV vinculada · Pulsa el icono de TV para desconectar.','TV paired · Tap the TV icon to disconnect.'));
    }
   }catch(error){
    if(pending!==attempt)return;
    pending=null;
    status.textContent=message(error);
    button.disabled=pin.disabled=false;
   }
  };
 }
 // El receptor no abre cuentas, no reproduce una segunda pista y no
 // necesita teclado. Un mando de TV puede renovar el código con Aceptar.
 function standby(text,linked=false){
  screen.hidden=false;
  $('tvCode').hidden=true;
  $('tvInstructions').hidden=true;
  $('tvNotice').textContent=text;
  const next=$('tvAgain');
  next.hidden=!tvLink.available();
  next.textContent=linked?tr('Desconectar','Disconnect'):tr('Generar otro código','Get another code');
  next.onclick=linked?unlink:listen;
  if(!next.hidden)next.focus();
 }
 async function listen(){
  if(pending||pair)return;
  if(!tvLink.available())return standby(unavailable());
  const code=tvLink.code(),attempt=pending=new AbortController();
  $('tvAgain').hidden=true;
  $('tvInstructions').hidden=false;
  $('tvNotice').textContent=tr('Preparando el código…','Preparing code…');
  function ready(){
   if(pending!==attempt)return;
   $('tvNotice').textContent=tr('El código vence en 2 minutos.','Code expires in 2 minutes.');
   $('tvCode').textContent=code.slice(0,3)+' '+code.slice(3,6)+' '+code.slice(6);
   $('tvCode').hidden=false;
  }
  try{
   const link=await tvLink.connect({code,receiver:true,signal:attempt.signal,ready});
   if(pending!==attempt){link.close();return}
   pending=null;
   connected(link);
   standby(tr('Esperando la galaxia…','Waiting for the galaxy…'),true);
  }catch(error){
   if(attempt!==pending)return;
   pending=null;
   standby(message(error));
  }
 }
 function receive(){
  document.title='Sonexo TV';
  document.documentElement.classList.add('tvReceiver');
  for(const node of document.querySelectorAll('header,main,#transportDock'))node.inert=true;
  document.body.insertAdjacentHTML('beforeend',
   '<section id="tvScreen"><div class="tvWelcome">'+
    '<div class="tvLogo"><img src="/assets/sonexo-header.svg" alt="">sonexo <span>TV</span></div>'+
    '<div id="tvInstructions"><h1>'+tr('Vincula tu móvil','Pair your phone')+'</h1>'+
    '<p>'+tr('En la misma red Wi-Fi, abre Sonexo en tu móvil. Pulsa el icono de TV en el reproductor e ingresa este código.',
    'On the same Wi-Fi network, open Sonexo on your phone. Tap the TV icon in the player and enter this code.')+'</p></div>'+
    '<strong id="tvCode" dir="ltr" hidden></strong><p id="tvNotice" role="status"></p><button id="tvAgain" hidden></button>'+
   '</div></section><video id="tvFeed" muted playsinline hidden></video>'+
   '<button id="tvSound" hidden>'+ic('volume')+tr('Activar audio en TV','Enable TV sound')+'</button>'+
   '<div id="tvBar" hidden><button id="tvFull"></button><button id="tvEnd">'+ic('x')+tr('Desconectar','Disconnect')+'</button></div>');
  screen=$('tvScreen');video=$('tvFeed');bar=$('tvBar');
  $('tvEnd').onclick=unlink;
  const sound=$('tvSound');
  sound.onclick=async()=>{
   video.muted=false;
   try{await video.play();sound.hidden=true}
   catch{video.muted=true}
  };
  const full=$('tvFull');
  full.hidden=!document.fullscreenEnabled;
  full.textContent=tr('Pantalla completa','Full screen');
  full.onclick=()=>$('full').click();
  document.addEventListener('fullscreenchange',()=>{full.textContent=document.fullscreenElement?tr('Salir de pantalla completa','Exit full screen'):tr('Pantalla completa','Full screen')});
  let hide;
  function controls(){
   clearTimeout(hide);
   bar.classList.add('visible');
   hide=setTimeout(()=>bar.classList.remove('visible'),3000);
  }
  document.addEventListener('pointermove',controls);
  document.addEventListener('pointerdown',controls);
  document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&pair&&!document.fullscreenElement){e.stopImmediatePropagation();unlink();return}
   if(pair&&screen.hidden){
    controls();
    if(e.key==='Enter'&&sound.hidden&&!bar.contains(document.activeElement)){e.preventDefault();(full.hidden?$('tvEnd'):full).focus()}
   }
   if(!['Tab','Enter',' '].includes(e.key))e.stopImmediatePropagation();
  },true);
  window.addEventListener('pageshow',event=>{if(event.persisted)listen()});
  listen();
 }
 cast.onclick=()=>displayMode.open();
 return {card,bind,receive};
})();
