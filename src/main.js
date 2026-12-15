indexRelatedReleases();
// Eventos globales y arranque de Sonexo.
$('history').onclick=()=>collection('history');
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
startChart(()=>restoredPlayback=playbackReload.restore());
const shortGalaxy=/^\/g[A-Za-z0-9_-]{12}$/.test(location.pathname);
// Los retornos de autorización pueden limpiar la URL al recuperar la sesión.
const autoplayHome=!restoredPlayback&&!shortGalaxy&&!location.hash&&!profileSession.signIn&&
 !/[?&](?:code|state|error|access_token)=/.test(location.search);
if(!restoredPlayback&&!shortGalaxy&&!galaxies.fromUrl())openGuideExample();
window.addEventListener('hashchange',()=>{if(galaxies.fromUrl())followServiceSelection(cur)});
restoreService();
resumeTransfer();
automaticVideo.start();
if(restoredPlayback)playbackReload.resume(restoredPlayback);
else if(shortGalaxy)galaxies.fromShortLink();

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

// Medir solo la portada. La URL puede cambiar mientras se cargan los scripts
// o antes de que Speed Insights envíe las métricas al salir de la pestaña.
function countVisit() {
 if (!['https://www.sonexo.app','https://sonexo.app'].includes(location.origin)) return;
 // La sesión ya retiró #signin de la dirección antes de arrancar el mapa.
 if(profileSession.signIn)return;
 const home=location.origin+'/';
 const allowed=()=>location.pathname==='/' && !location.search && !location.hash &&
  !navigator.globalPrivacyControl && navigator.doNotTrack!=='1' && window.doNotTrack!=='1';
 if(!allowed())return;

 function load(name,src,filter){
  if(window[name])return;
  const queue=name+'q';
  window[name]=(...args)=>(window[queue]??=[]).push(args);
  window[name]('beforeSend',event=>allowed()?filter(event):null);
  const tag=document.createElement('script');
  tag.defer=true;
  tag.src=src;
  tag.referrerPolicy='no-referrer';
  if(name==='si'){
   tag.dataset.route='/';
   tag.dataset.softNavs='false';
  }
  document.head.append(tag);
 }
 load('va','/_vercel/insights/script.js',event=>
  event.type==='pageview'?{type:'pageview',url:home}:null);
 load('si','/_vercel/speed-insights/script.js',event=>
  event.type==='vital'?{type:'vital',url:home,route:'/'}:null);
}

if(typeof myOrbit!=='undefined')myOrbit.ready();
if(autoplayHome)automaticVideo.playHome();
