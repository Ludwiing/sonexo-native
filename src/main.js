// Eventos globales y arranque de Sonexo.
$('saved').onclick=()=>collection('saved');$('history').onclick=()=>collection('history');
$('help').onclick=help;$('tune').onclick=settings;

document.addEventListener('keydown',ev=>{
 if(ev.target.id==='language'&&ev.key==='Escape')return;
 if(ev.key==='Escape'){cancelClick();if(!overlay.hidden)dismiss();else if(!results.hidden){closeSearch();query.blur()}else fit();return}
 if(!overlay.hidden){
  if(ev.key==='Tab'){
   const tabbables=panel.querySelectorAll('button:not([disabled]),input,select,summary,textarea,a[href]'),first=tabbables[0],last=tabbables[tabbables.length-1];
   if(document.activeElement===first&&ev.shiftKey){ev.preventDefault();last.focus()}
   else if(document.activeElement===last&&!ev.shiftKey){ev.preventDefault();first.focus()}
  }
  return;
 }
 if(ev.target.matches('input,textarea,select')||ev.metaKey||ev.ctrlKey||ev.altKey)return;
 if(ev.key==='/'){ev.preventDefault();openMusicSearch();query.select()}
 if(ev.key==='+'||ev.key==='=')zoomStep(1);
 if(ev.key==='-')zoomStep(-1);
 if(ev.key==='0')fit();
});
countVisit();
const chartReady=startChart();
restoreService();
resumeTransfer();
automaticVideo.start(chartReady);

// Solo páginas públicas del dominio principal. No medir devoluciones de OAuth,
// búsquedas ni cambios de canción. Una transición del mapa no es una visita.
function countVisit() {
 if (!['www.sonexo.app','sonexo.app'].includes(location.hostname) ||
     location.search || location.hash || navigator.globalPrivacyControl ||
     navigator.doNotTrack==='1' || window.va) return;
 window.va=function(){(window.vaq=window.vaq||[]).push(arguments)};
 window.va('beforeSend',event=>event.type==='pageview'?{...event,url:location.origin+'/'}:null);
 const tag=document.createElement('script');
 tag.defer=true;
 tag.src='/_vercel/insights/script.js';
 tag.referrerPolicy='no-referrer';
 document.head.append(tag);
}
