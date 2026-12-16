// El elemento <video> lo controla YouTube. Usar solo las interfaces públicas
// del navegador y del visor, sin leer el DOM del iframe ni extraer el audio.
function createPictureInPicture({active,openWindow,windowActive,externalUrl,openExternal}){
 const button=$('youtubePip'),dialog=$('pipGuide'),screen=$('pipScreen');
 const supportsWindow=()=>typeof window.documentPictureInPicture?.requestWindow==='function';
 // Algunas versiones de Firefox de escritorio carecen de Document PiP.
 // Abrir una ventana normal solo cuando el oyente pulsa el botón.
 function desktopFirefox(){
  const ua=window.navigator?.userAgent||'';
  return /Firefox\//.test(ua)&&
   !/Android|Mobile|Tablet/i.test(ua)&&!isIOS();
 }
 function desktopChromium(){
  const ua=window.navigator?.userAgent||'';
  return /(?:Chrome|Chromium|Edg)\//.test(ua)&&!/Android|Mobile|Tablet/i.test(ua)&&!isIOS();
 }
 const canOpenPopup=()=>(desktopFirefox()||desktopChromium())&&typeof window.open==='function';
 const supportsPopup=()=>!supportsWindow()&&canOpenPopup();
 function isIOS(){
  const nav=window.navigator;
  return /iPhone|iPad|iPod/.test(nav?.userAgent||'')||
   (nav?.platform==='MacIntel'&&nav.maxTouchPoints>1);
 }
 function guide(run,denied=false,popupFailed=false){
  if(!run?.id||active()!==run)return;
  const frame=run.frame,link=$('pipContinue'),cancel=$('pipCancel');
  const valid=()=>active()===run&&run.frame===frame&&!run.ended;
  const offerPopup=denied&&!popupFailed&&canOpenPopup();
  const ios=isIOS()&&!!run.present&&!denied;
  $('pipTitle').textContent=tr('Imagen en imagen','Picture-in-Picture');
  $('pipInfo').textContent=ios?
   (run.fullscreen?
    tr('Mientras suena el video, usa el botón de imagen en imagen de iOS si aparece.',
       'While the video plays, use the iOS Picture in Picture button if available.'):
    tr('En pantalla completa, toca ▶ si hace falta. Si iOS muestra el botón de imagen en imagen, úsalo antes de salir.',
       'Open the video in full screen. Tap ▶ if needed, then use the iOS Picture in Picture button if available.'))+
    tr(' Para música en la app de YouTube necesitas Premium.',' Music in the YouTube app requires Premium.'):
   denied&&isIOS()?tr('No se pudo abrir el video a pantalla completa. Volvimos al reproductor integrado. También puedes continuar en YouTube.',
                      'Full screen was unavailable. The inline player has been restored. You can also continue on YouTube.'):
   offerPopup?tr('El navegador no pudo abrir la ventana siempre visible. Puedes usar una ventana normal y dejarla visible al cambiar de pestaña.',
                  'Your browser could not open an always-on-top window. You can use a regular window and keep it visible while switching tabs.'):
   denied?tr('El navegador no permitió abrir la ventana. Revisa los permisos de Sonexo o continúa en YouTube.',
             'Your browser blocked this window. Check permissions for Sonexo or continue on YouTube.'):
    tr('Usa el control de imagen en imagen del video si está disponible o continúa en YouTube.',
       'Use the video’s Picture in Picture control if available or continue on YouTube.');
  screen.hidden=!ios&&!offerPopup;
  screen.textContent=offerPopup?tr('Abrir miniventana','Open mini window'):run.fullscreen?tr('Volver al video integrado','Return to inline video'):
   tr('Abrir a pantalla completa','Open in full screen');
  screen.onclick=()=>{
   dialog.close();
   if(!valid())return;
   if(offerPopup)return openWindow(false,true);
   if(ios)run.present(!run.fullscreen);
  };
  link.textContent=tr('Continuar en YouTube ↗','Continue on YouTube ↗');
  link.href=externalUrl(run).href;
  link.onclick=event=>{
   if(valid())openExternal(link);
   else event.preventDefault();
   dialog.close();
  };
  cancel.textContent=tr('Cancelar','Cancel');
  cancel.onclick=()=>dialog.close();
  if(!dialog.open)dialog.showModal();
 }
 function bind(enabled){
  if(!enabled){
   if(dialog.open)dialog.close();
   screen.onclick=$('pipContinue').onclick=null;
  }
  button.hidden=!enabled;
  const supported=supportsWindow()||supportsPopup();
  if(enabled)button.setAttribute?.('aria-haspopup',supported?'false':'dialog');
  if(!supported)return;
  button.setAttribute('aria-pressed',String(windowActive()));
  if(!supportsWindow())return;
  try{
   window.navigator?.mediaSession?.setActionHandler('enterpictureinpicture',enabled?event=>{
    const reason=event?.reason??event?.enterPictureInPictureReason;
    if(!windowActive())return openWindow(reason==='contentoccluded'||document.hidden);
   }:null);
  }catch{} // La acción automática es opcional.
 }
 button.onclick=()=>supportsWindow()||supportsPopup()?openWindow(false):guide(active());
 return {bind,guide,supportsWindow,supportsPopup,desktopFirefox,desktopChromium,isIOS};
}
