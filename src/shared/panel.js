let panelVersion=0,oldFocus,restoreVideo=null,panelCleanup=null;
const overlay=$('backdrop'),panel=$('panel');
function releasePanel(){
 panelCleanup?.();
 panelCleanup=null;
}
function dismiss(){
 cancelClick();
 ++panelVersion;
 if(overlay.hidden)return;
 overlay.hidden=true;if(restoreVideo!==null){
  if(youtubePlayback.floating)floatingVideo.set(restoreVideo);
  restoreVideo=null;
 }
 releasePanel();
 panel.replaceChildren();
 app.inert=false;document.querySelector('header').inert=false;
 if(oldFocus?.isConnected&&oldFocus.id!=='query')oldFocus.focus({preventScroll:true});oldFocus=null;
 resumeLanguage();
}
function syncPanelVideo(){
 // El minirreproductor flota por encima de los paneles y sigue visible.
 if(streaming===youtubePlayback&&(!youtubePlayback.floating||floatingVideo.inPlayer)&&!$('youtubeDock').hidden){
  restoreVideo=floatingVideo.inPlayer;
  floatingVideo.set(true,true);
 }
 panel.setAttribute('aria-modal',String(!youtubePlayback.floating));
}
function showPanel(title,icon,body,preserve=false){
 releasePanel();
 syncPanelVideo();
 closeSearch(false);cancelClick();
 const scroll=preserve?$('details')?.scrollTop:0;
 if(overlay.hidden)oldFocus=document.activeElement;
 app.inert=true;document.querySelector('header').inert=true;
 const mark=icon==='artists'?'<a class="artistProfile" target="_blank" rel="noopener noreferrer">'+picture(null,title)+'</a>':ic(icon);
 panel.innerHTML='<div class="panelHead"><h2 id="panelTitle">'+mark+esc(title)+'</h2><button class="icon" aria-label="'+tr('Cerrar','Close')+'" id="cross">'+ic('x')+'</button></div><div class="scroll" id="details">'+body+'</div>';
 overlay.hidden=false;$('cross').onclick=dismiss;$('cross').focus({preventScroll:true});$('details').scrollTop=scroll||0;
 loadArt(panel);syncPlayer();return ++panelVersion;
}
overlay.addEventListener('click',ev=>{if(ev.target===overlay)dismiss()});
function anchor(url,label){return safeUrl(url)?'<a class="smallLink" href="'+safeUrl(url)+'" target="_blank" rel="noreferrer noopener">'+esc(label)+'</a>':''}
