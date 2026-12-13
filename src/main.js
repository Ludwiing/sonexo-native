// Eventos globales y arranque de Sonexo.
$('saved').onclick=()=>collection('saved');$('history').onclick=()=>collection('history');
$('help').onclick=help;$('tune').onclick=settings;

document.addEventListener('keydown',ev=>{
 if(ev.key==='Escape'){cancelClick();if(!overlay.hidden)dismiss();else if(!results.hidden){closeSearch();query.blur()}else fit();return}
 if(!overlay.hidden){
  if(ev.key==='Tab'){
   const tabbables=panel.querySelectorAll('button:not([disabled]),input,summary,textarea,a[href]'),first=tabbables[0],last=tabbables[tabbables.length-1];
   if(document.activeElement===first&&ev.shiftKey){ev.preventDefault();last.focus()}
   else if(document.activeElement===last&&!ev.shiftKey){ev.preventDefault();first.focus()}
  }
  return;
 }
 if(ev.target.matches('input,textarea,select')||ev.metaKey||ev.ctrlKey||ev.altKey)return;
 if(ev.key==='/'){ev.preventDefault();query.focus();query.select()}
 if(ev.key==='+'||ev.key==='=')zoomStep(1);
 if(ev.key==='-')zoomStep(-1);
 if(ev.key==='0')fit();
});
startChart();
restoreService();
resumeTransfer();
