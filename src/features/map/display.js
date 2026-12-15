// Conservar el documento activo mantiene el mapa, el audio y los iframes
// en la misma sesión. La duplicación inalámbrica pertenece al sistema.
const displayMode=(()=>{
 const viewport=document.querySelector('meta[name="viewport"]');
 const original=viewport.content;
 let active=false,ownsFullscreen=false,wake=null;
 async function keepAwake(){
  if(!active||document.hidden||wake||!navigator.wakeLock)return;
  try{
   const lock=await navigator.wakeLock.request('screen');
   if(!active||document.hidden||wake){await lock.release();return}
   wake=lock;
   lock.addEventListener('release',()=>{if(wake===lock)wake=null});
  }catch{} // Ahorro de batería o permisos del sistema.
 }
 document.addEventListener('visibilitychange',keepAwake);
 function leave(){
  active=false;
  viewport.content=original;
  document.documentElement.classList.remove('displayMode');
  wake?.release().catch(()=>{});
  wake=null;
  if(ownsFullscreen&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  ownsFullscreen=false;
 }
 document.addEventListener('fullscreenchange',()=>{
  if(ownsFullscreen&&!document.fullscreenElement)leave();
 });
 function fitDesktop(){
  if(!active||!navigator.maxTouchPoints)return;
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
    notify(tr('No se pudo abrir en pantalla completa. La vista de escritorio sigue activa.',
     'Full screen was unavailable. Desktop view is still active.'));
   }
  }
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
  const route=(name,body)=>'<section><h3>'+name+'</h3><p>'+body+'</p></section>';
  const cast=route('Google Cast',google),airplay=route('AirPlay',air);
  const extended=window.getScreenDetails&&document.fullscreenEnabled;
  const version=showPanel(tr('Transmitir pantalla','Cast screen'),'cast',
   '<div class="displayOptions"><p>'+tr('Duplica Sonexo completo en tu TV y activa la vista de escritorio. En el móvil, gira la pantalla en horizontal.',
   'Mirror all of Sonexo to your TV and enable desktop view. On your phone, rotate to landscape.')+'</p>'+
   '<button id="displayToggle">'+ic(active?'shrink':'full')+(active?tr('Salir de la vista de escritorio','Exit desktop view'):tr('Activar vista de escritorio','Enable desktop view'))+'</button>'+
   (apple?airplay+cast:cast+airplay)+
   (extended?'<button id="displaySelect">'+ic('cast')+tr('Elegir monitor conectado','Choose connected display')+'</button><div id="displayList" role="status"></div>':'')+
   '<small>'+tr('La duplicación puede mostrar notificaciones. Para detenerla, usa el mismo menú de Chrome o del sistema.',
    'Mirroring may show notifications. Stop mirroring from the same Chrome or system menu.')+'</small></div>');
  $('displayToggle').onclick=()=>{if(active){dismiss();leave()}else enter()};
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
