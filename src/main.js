indexRelatedReleases();
// Eventos globales y arranque de Sonexo.
$('saved').onclick=()=>collection('saved');$('history').onclick=()=>collection('history');
$('help').onclick=help;$('tune').onclick=settings;

document.addEventListener('keydown',ev=>{
 if(ev.target.id==='language'&&ev.key==='Escape')return;
 if(ev.key==='Escape'){cancelClick();if(!overlay.hidden)dismiss();else if(!results.hidden){closeSearch();query.blur()}else if(!$('lyricDock').hidden)closeLyricReader();else fit();return}
 if(!overlay.hidden){
  if(ev.key==='Tab'&&!youtubePlayback.floating){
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
let restoredPlayback;
const chartReady=startChart(()=>restoredPlayback=playbackReload.restore());
const shortGalaxy=/^\/g[A-Za-z0-9_-]{12}$/.test(location.pathname);
if(!restoredPlayback&&!shortGalaxy&&!galaxies.fromUrl())openGuideExample();
window.addEventListener('hashchange',()=>{if(galaxies.fromUrl())followServiceSelection(cur)});
restoreService();
resumeTransfer();
if(restoredPlayback){
 automaticVideo.start(chartReady,false);
 playbackReload.resume(restoredPlayback);
}else if(shortGalaxy)galaxies.fromShortLink().then(loaded=>automaticVideo.start(Promise.resolve(),loaded));
else automaticVideo.start(chartReady);

// Leer el enlace antes de que los servicios retiren los parámetros de OAuth.
// Solo las búsquedas de las guías pueden iniciarse desde un fragmento.
function openGuideExample(){
 if(location.search||!location.hash)return;
 const example=new Map([
  ['#ejemplo=obsesion',['Obsesión Aventura']],
  ['#ejemplo=blinding-lights',['Blinding Lights The Weeknd']],
  ['#ejemplo=bachata-rosa',['Bachata Rosa Juan Luis Guerra']],
  ['#ejemplo=ojitos-lindos',['Ojitos Lindos Bad Bunny']],
  ['#ejemplo=aventura',['Aventura','artists']],
  ['#ejemplo=the-weeknd',['The Weeknd','artists']],
  ['#ejemplo=bachata',['Bachata','genres']]
 ]).get(location.hash);
 if(!example)return;
 const [term,kind]=example;
 if(kind)enterNetwork(kind,'');
 query.value=term;
 openMusicSearch();
}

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
