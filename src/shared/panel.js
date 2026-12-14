let panelVersion=0,oldFocus;
const overlay=$('backdrop'),panel=$('panel');
function dismiss(){
 cancelClick();
 ++panelVersion;
 if(overlay.hidden)return;
 overlay.hidden=true;delete overlay.dataset.reader;panel.replaceChildren();
 app.inert=false;document.querySelector('header').inert=false;
 if(oldFocus?.isConnected&&oldFocus.id!=='query')oldFocus.focus({preventScroll:true});oldFocus=null;
 resumeLanguage();
}
function showPanel(title,icon,body,preserve=false){
 // El minirreproductor flota por encima de los paneles y sigue visible.
 const floating=streaming===youtubePlayback&&youtubePlayback.floating;
 if(icon==='lyrics')overlay.dataset.reader='lyrics';
 else{
  delete overlay.dataset.reader;
  if(streaming===youtubePlayback&&!floating)youtubePlayback.pause();
 }
 panel.setAttribute('aria-modal',String(icon!=='lyrics'&&!floating));
 closeSearch(false);cancelClick();
 const scroll=preserve?$('details')?.scrollTop:0;
 if(overlay.hidden)oldFocus=document.activeElement;
 app.inert=true;document.querySelector('header').inert=true;
 panel.innerHTML='<div class="panelHead"><h2 id="panelTitle">'+ic(icon)+esc(title)+'</h2><button class="icon" aria-label="'+tr('Cerrar','Close')+'" id="cross">'+ic('x')+'</button></div><div class="scroll" id="details">'+body+'</div>';
 overlay.hidden=false;$('cross').onclick=dismiss;$('cross').focus({preventScroll:true});$('details').scrollTop=scroll||0;
 loadArt(panel);syncPlayer();return ++panelVersion;
}
overlay.addEventListener('click',ev=>{if(ev.target===overlay)dismiss()});
function anchor(url,label){return safeUrl(url)?'<a class="smallLink" href="'+safeUrl(url)+'" target="_blank" rel="noreferrer noopener">'+esc(label)+'</a>':''}
