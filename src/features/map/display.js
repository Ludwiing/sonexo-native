// Conservar el documento activo mantiene el mapa, el audio y los iframes
// en la misma sesión. La duplicación inalámbrica pertenece al sistema.
const displayMode=(()=>{
 const viewport=document.querySelector('meta[name="viewport"]');
 const original=viewport.content;
 // iPadOS puede identificarse como un Mac. Una ventana estrecha o una pantalla táctil por sí solas no indican un móvil.
 const ipad=(navigator.platform==='MacIntel'||/Macintosh/.test(navigator.userAgent))&&navigator.maxTouchPoints>1;
 const phoneOrTablet=ipad||navigator.userAgentData?.mobile||/iPhone|iPod|iPad|Tablet|Windows Phone/i.test(navigator.userAgent)||
  (/Android/i.test(navigator.userAgent)&&!/Android TV|GoogleTV|SmartTV|AFT[A-Z]/i.test(navigator.userAgent));
 let active=false,ownsFullscreen=false,wake=null;
 async function keepAwake(){
  if((!active&&!mirror)||document.hidden||wake||!navigator.wakeLock)return;
  try{
   const lock=await navigator.wakeLock.request('screen');
   if((!active&&!mirror)||document.hidden||wake){await lock.release();return}
   wake=lock;
   lock.addEventListener('release',()=>{if(wake===lock)wake=null});
  }catch{} // Ahorro de batería o permisos del sistema.
 }
 document.addEventListener('visibilitychange',keepAwake);
 function leave(){
  active=false;
  viewport.content=original;
  document.documentElement.classList.remove('displayMode');
  if(!mirror){wake?.release().catch(()=>{});wake=null;}
  if(ownsFullscreen&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  ownsFullscreen=false;
 }
 document.addEventListener('fullscreenchange',()=>{
  if(ownsFullscreen&&!document.fullscreenElement)leave();
 });
 function fitDesktop(){
  if(!active||!phoneOrTablet)return;
  const view=window.visualViewport;
  const width=Math.round(view?view.width*view.scale:innerWidth);
  if(!width)return;
  const content=width>=1440?original:'width=1440,initial-scale='+(width/1440)+',viewport-fit=cover';
  if(viewport.content!==content)viewport.content=content;
 }
 window.addEventListener('resize',fitDesktop);
 async function enter(screen){
  dismiss();
  active=true;
  document.documentElement.classList.add('displayMode');
  // En móviles, la pantalla completa puede imponer la escala 1:1.
  fitDesktop();
  keepAwake();
  if((screen||!navigator.maxTouchPoints)&&document.fullscreenEnabled&&(!document.fullscreenElement||screen)){
   try{
    await document.documentElement.requestFullscreen(screen?{screen}:{navigationUI:'hide'});
    ownsFullscreen=active&&!!document.fullscreenElement;
   }catch{
    if(!phoneOrTablet){
     leave();
     notify(tr('No se pudo abrir el monitor seleccionado.','Could not open the selected display.'));
     return;
    }
    notify(tr('No se pudo abrir en pantalla completa. La vista de escritorio sigue activa.',
     'Full screen was unavailable. Desktop view is still active.'));
   }
  }
 }
 // Una segunda ventana reproduce los píxeles de la pestaña. El sonido sigue
 // en la salida del sistema y la captura nunca se envía a un servidor.
 let mirror=null;
 function stopMirror(){
  const session=mirror;
  if(!session)return;
  mirror=null;
  session.stream.getTracks().forEach(track=>track.stop());
  if(session.win&&!session.win.closed)session.win.close();
  document.documentElement.classList.remove('mirroring');
  if(!active){
   wake?.release().catch(()=>{});
   wake=null;
  }
  if(session.refresh)session.refresh();
 }
 window.addEventListener('pagehide',stopMirror);
 function mirrorControls(version){
  const button=$('mirrorTab'),status=$('mirrorStatus');
  function refresh(){
   if(version!==panelVersion)return;
   $('mirrorLaunch').hidden=true;
   button.disabled=false;
   button.textContent=mirror?tr('Detener duplicación','Stop mirroring'):tr('Duplicar en otra ventana','Mirror in another window');
   status.textContent=mirror?tr('Ventana espejo activa. El audio sigue en la salida del sistema.',
    'Mirror window active. Audio stays on the system output.'):
    tr('Elige la pestaña de Sonexo y mueve la ventana espejo a la pantalla extendida. El audio sigue en la salida del sistema.',
    'Choose the Sonexo tab and move the mirror window to your extended display. Audio stays on the system output.');
   if(mirror)mirror.refresh=refresh;
  }
  refresh();
  button.onclick=async()=>{
   if(mirror){stopMirror();return}
   button.disabled=true;
   let stream;
   try{
    stream=await navigator.mediaDevices.getDisplayMedia({
     video:{displaySurface:'browser',frameRate:{ideal:30,max:60}},audio:false,
     preferCurrentTab:true,selfBrowserSurface:'include',surfaceSwitching:'exclude',monitorTypeSurfaces:'exclude'
    });
   }catch{
    refresh();
    status.textContent=tr('No se inició la captura. Puedes usar la duplicación del sistema.',
     'Capture did not start. You can use system mirroring.');
    return;
   }
   const track=stream.getVideoTracks()[0];
   if(version!==panelVersion||mirror||!track||track.readyState==='ended'||track.getSettings().displaySurface!=='browser'){
    stream.getTracks().forEach(t=>t.stop());
    refresh();
    status.textContent=tr('Selecciona únicamente la pestaña de Sonexo. Si no aparece, usa la duplicación del sistema.',
     'Select only the Sonexo tab. If unavailable, use system mirroring.');
    return;
   }
   const session=mirror={stream,refresh};
   track.addEventListener('ended',()=>{if(mirror===session)stopMirror()});
   refresh();
   // Un nuevo gesto permite abrir la ventana sin eludir el bloqueo de ventanas emergentes.
   const launch=$('mirrorLaunch');
   launch.hidden=false;
   status.textContent=tr('Pestaña seleccionada. Abre la ventana espejo o detén la captura.',
    'Tab selected. Open the mirror window or stop capture.');
   const previousCleanup=panelCleanup;
   panelCleanup=()=>{
    if(mirror===session&&!session.win)stopMirror();
    previousCleanup?.();
   };
   launch.onclick=()=>{
    if(mirror!==session)return;
    const win=window.open('','_blank','popup,width=1080,height=608');
    if(!win){
     stopMirror();
     status.textContent=tr('Permite ventanas emergentes para Sonexo e inténtalo de nuevo.',
      'Allow pop-ups for Sonexo and try again.');
     return;
    }
    session.win=win;
    win.opener=null;
    const doc=win.document;
    doc.title='Sonexo · '+tr('Pantalla espejo','Mirror display');
    doc.body.style.cssText='margin:0;background:#050509;overflow:hidden';
    const video=doc.createElement('video');
    video.style.cssText='display:block;width:100vw;height:100vh;object-fit:contain;cursor:pointer';
    video.autoplay=video.muted=video.playsInline=true;
    video.srcObject=stream;
    doc.body.append(video);
    win.addEventListener('pagehide',()=>{if(mirror===session)stopMirror()});
    if(doc.fullscreenEnabled){
     video.title=tr('Clic para alternar pantalla completa','Click to toggle full screen');
     video.onclick=()=>{(doc.fullscreenElement?doc.exitFullscreen():video.requestFullscreen()).catch(()=>{})};
    }
    document.documentElement.classList.add('mirroring');
    keepAwake();
    dismiss();
   };
  };
 }
 function open(){
  const apple=/iPhone|iPad|Macintosh/.test(navigator.userAgent);
  const android=/Android/.test(navigator.userAgent);
  const google=android?tr('En Google Home, elige el dispositivo y pulsa Transmitir pantalla.',
    'In Google Home, choose your device and tap Cast my screen.'):
   apple&&navigator.maxTouchPoints?tr('Para transmitir toda la pestaña con Google Cast, abre Sonexo en Chrome en una computadora.',
    'To cast the entire tab with Google Cast, open Sonexo in Chrome on a computer.'):
   tr('En Chrome, abre ⋮ → Transmitir, guardar y compartir → Transmitir. En Fuentes elige Transmitir pestaña y selecciona tu TV.',
    'In Chrome, open ⋮ → Cast, save, and share → Cast. Under Sources choose Cast tab and select your TV.');
  const air=tr('En iPhone, iPad o Mac, abre el Centro de control → Duplicar pantalla y selecciona tu TV.',
   'On iPhone, iPad or Mac, open Control Center → Screen Mirroring and select your TV.');
  const windows=/Windows/.test(navigator.userAgent);
  const route=(name,body)=>'<details><summary>'+name+'</summary><p>'+body+'</p></details>';
  const cast=route('Google Cast',google),airplay=route('AirPlay',air);
  const miracast=route('Windows · Miracast',tr('Pulsa Windows + K y elige la pantalla inalámbrica. Luego pulsa Windows + P y selecciona Duplicar.',
   'Press Windows + K and choose your wireless display. Then press Windows + P and select Duplicate.'));
  const mobile=route('Android · Smart View',tr('Abre los ajustes rápidos. Busca Smart View, Transmitir o Pantalla inalámbrica y elige tu TV. Los nombres y protocolos varían según el fabricante.',
   'Open Quick Settings. Look for Smart View, Cast or Wireless Display and select your TV. Names and protocols vary by manufacturer.'));
  const system=route(tr('Otras pantallas · HDMI / USB-C','Other displays · HDMI / USB-C'),
   tr('Conecta una pantalla compatible y elige Duplicar en los ajustes de pantalla del dispositivo. Para usar una ventana espejo, elige Extender.',
    'Connect a compatible display and choose Mirror in your device’s display settings. To use a mirror window, choose Extend.'));
  const routes=[...new Set([apple?airplay:android?mobile:windows?miracast:system,cast,airplay,mobile,miracast,system])];
  const canMirror=!!navigator.mediaDevices?.getDisplayMedia;
  const extended=window.getScreenDetails&&document.fullscreenEnabled;
  const pairing=typeof tvSession!=='undefined'?tvSession.card():'';
  const systemFirst=(apple||android||windows)&&!document.documentElement.classList.contains?.('tvLinked');
  const desktopView=phoneOrTablet?
   '<p>'+tr('Para ver la app en formato de escritorio, gira el dispositivo en horizontal y activa esta vista.',
    'For a desktop layout, turn your device sideways and enable this view.')+'</p>'+
   '<button id="displayToggle">'+ic(active?'shrink':'full')+(active?tr('Salir de la vista de escritorio','Exit desktop view'):tr('Activar vista de escritorio','Enable desktop view'))+'</button>':'';
  const native='<h3>'+tr('Duplicar toda la pantalla','Mirror your entire screen')+'</h3>'+
   routes[0].replace('<details>','<details open>')+desktopView;
  const version=showPanel(tr('Transmitir pantalla','Cast screen'),'cast',
   '<div class="displayOptions">'+(systemFirst?native+pairing:pairing+native)+
   routes.slice(1).join('')+
   (canMirror?'<div class="mirrorControls"><button id="mirrorLaunch" hidden>'+tr('Abrir ventana espejo','Open mirror window')+'</button><button id="mirrorTab"></button><p id="mirrorStatus" role="status"></p></div>':'')+
   (extended?'<button id="displaySelect">'+ic('cast')+tr('Elegir monitor conectado','Choose connected display')+'</button><div id="displayList" role="status"></div>':'')+
   '<small>'+tr('La duplicación puede mostrar notificaciones. Para detenerla, usa el mismo menú de Chrome o del sistema.',
    'Mirroring may show notifications. Stop mirroring from the same Chrome or system menu.')+'</small></div>');
  if(phoneOrTablet)$('displayToggle').onclick=()=>{if(active){dismiss();leave()}else enter()};
  if(canMirror)mirrorControls(version);
  if(typeof tvSession!=='undefined')tvSession.bind(version);
  if(!extended)return;
  const list=$('displayList');
  $('displaySelect').onclick=async()=>{
   try{
    const details=await window.getScreenDetails();
    if(version!==panelVersion)return;
    list.replaceChildren();
    details.screens.forEach((screen,i)=>{
     if(screen===details.currentScreen)return;
     const choice=document.createElement('button');
     choice.textContent=(screen.label||tr('Pantalla ','Screen ')+(i+1))+' · '+screen.width+' × '+screen.height;
     choice.onclick=()=>enter(screen);
     list.append(choice);
    });
    if(!list.childElementCount)list.textContent=tr('No hay otro monitor extendido. Para duplicar, sigue los pasos anteriores.',
     'No extended display found. To mirror, follow the steps above.');
   }catch{
    list.textContent=tr('No se pudo acceder a los monitores. Revisa los permisos del navegador.',
     'Could not access displays. Check your browser permissions.');
   }
  };
 }
 return {open};
})();
