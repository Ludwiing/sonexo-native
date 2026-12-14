// Únicamente fragmentos publicados por la tienda.
const samples=new Map();
let audio=new Audio();
audio.preload='none';
let currentSample=null,sampleRequest=0,queue=[],queueId='',position=-1,loadingSample=false;
function rememberSample(a,x){
 if(!x.trackName||!x.previewUrl||!/^https:\/\/([\w-]+\.)*(mzstatic\.com|apple\.com|itunes\.com)\//i.test(x.previewUrl))return;
 const title=Object.entries(a.storeIds||{}).find(([,id])=>String(id)===String(x.trackId))?.[0]||x.trackName;
 samples.set(idFor(a,title),{url:x.previewUrl,link:validUrl(x.trackViewUrl)?x.trackViewUrl:a.url,appleId:x.trackId?String(x.trackId):''});
}
function playbackLabel(title,isSong){
 const label=currentService()||(typeof automaticVideo!=='undefined'&&automaticVideo.enabled())?(isSong?tr('Escuchar ','Play '):tr('Reproducir álbum · ','Play album · ')):(isSong?tr('Escuchar fragmento de ','Preview '):tr('Reproducir álbum por fragmentos · ','Play album previews · '));
 return label+title;
}
function sampleButton(v,kind=''){
 const label=esc(playbackLabel(v.title,!!v.t));
 return '<button class="sample icon '+kind+'" data-sample="'+esc(v.id)+'" data-play-title="'+esc(v.title)+'" data-play-kind="'+(v.t?'song':'album')+'" title="'+label+'" aria-label="'+label+'">'+ic('play')+'</button>';
}

// El catálogo puede ofrecer otra muestra autorizada para la misma pista.
// Mide la duración publicada sin modificar el audio ni repetir los fragmentos.
const previewChoice = new Map();
async function longestPreview(sample) {
 if (!services.appleToken || !/^\d+$/.test(sample?.appleId)) return sample;
 if (previewChoice.has(sample.appleId)) return previewChoice.get(sample.appleId);
 const duration = url => new Promise(resolve => {
   const el = new Audio();
   const done = value => {
     clearTimeout(timer);
     el.onloadedmetadata = el.onerror = null;
     el.removeAttribute('src');
     el.load();
     resolve(value);
   };
   const timer = setTimeout(()=>done(0), 1200);
   el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : 0);
   el.onerror = () => done(0);
   el.preload = 'metadata';
   el.src = url;
 });
 try {
   const result = await fetch('https://api.music.apple.com/v1/catalog/us/songs/'+sample.appleId,{
     headers:{Authorization:'Bearer '+services.appleToken}, credentials:'omit',
     signal:AbortSignal.timeout(1500), redirect:'error'
   });
   if (!result.ok) return sample;
   const options = (await result.json()).data?.[0]?.attributes?.previews || [];
   const urls = unique([sample.url,...options.map(p=>p.url).filter(url=>
     /^https:\/\/([\w-]+\.)*(mzstatic\.com|apple\.com|itunes\.com)\//i.test(url))]).slice(0,3);
   if (urls.length > 1) {
     const lengths = await Promise.all(urls.map(duration));
     if (lengths[0]) sample = {...sample, url:urls[lengths.indexOf(Math.max(...lengths))]};
   }
   previewChoice.set(sample.appleId,sample);
 } catch {}
 return sample;
}

// Pedir audio directamente con el toque evita agotar la activación del
// usuario durante las búsquedas asíncronas. Safari puede seguir el 307.
function mobilePreview(v){
 const endpoint=location.hostname.endsWith('.chatgpt.site')?'https://sonexo-music.vercel.app/api/preview':'/api/preview';
 const params=new URLSearchParams({artist:v.artist,title:v.title,album:v.a.title,play:'1'});
 const id=v.a.storeIds?.[clean(v.t)];
 if(id||/^\d+$/.test(v.a.id))params.set('appleId',id||v.a.id);
 const country=navigator.language?.match(/-([a-z]{2})$/i)?.[1];
 if(country)params.set('country',country.toUpperCase());
 return {url:endpoint+'?'+params,link:id?'https://music.apple.com/us/song/'+id:v.a.url};
}

// Un segundo elemento prepara solo la próxima muestra pública y se convierte
// en el reproductor principal al terminar la actual. Así no se vuelve a pedir
// el audio ni se pierde el comienzo de la canción en cada salto.
const previewMix=(()=>{
 let staged=null, spare=null, blocked=false;
 function detach(el){
  el.onplaying=el.onwaiting=el.onended=el.onerror=null;
 }
 function discard(){
  if(!staged)return;
  const {el}=staged;
  staged=null;
  detach(el);
  el.pause();el.removeAttribute('src');el.load();
  spare=el;
 }
 function prepare(v,sample){
  if(!sample||!loopOn||streaming||currentService()||
     navigator.onLine===false||navigator.connection?.saveData||loopCandidate()?.id!==v.id)return;
  if(staged?.id===v.id)return;
  discard();
  const el=spare||new Audio();
  // Con volumen físico o reproducción simultánea bloqueada, el segundo
  // elemento solo precarga. El salto usará el audio autorizado al tocar ▶.
  if(!blocked){
   try{
    el.volume=0;
    blocked=el.volume!==0||!Number.isFinite(audio.volume);
   }catch{blocked=true}
  }
  spare=null;
  const stage=staged={el,id:v.id,sample,requested:false,ready:false,window:0};
  el.onerror=el.onended=()=>{if(staged===stage)discard()};
  el.onwaiting=()=>{
   if(staged!==stage||!stage.requested)return;
   stage.ready=false;stage.window=0;el.volume=0;
   loopMotion.project();
  };
  el.onplaying=()=>{
   if(staged!==stage||!stage.requested||el.paused)return;
   if(!stage.window)stage.window=Math.max(.001,audio.duration-audio.currentTime);
   stage.ready=true;
  };
  el.preload='auto';el.src=sample.url;
 }
 function pause(){
  if(!staged?.requested)return;
  staged.requested=false;
  staged.el.pause();
 }
 async function start(stage){
  const request=stage.requested={};
  try{await stage.el.play()}
  catch(e){
   if(staged!==stage||stage.requested!==request)return;
   if(e.name==='NotAllowedError')blocked=true;
   discard();
  }
 }
 function gains(remaining,window,volume){
  const stage=staged;
  if(!stage||blocked)return 1;
  const {el}=stage;
  if(el.muted!==audio.muted)el.muted=audio.muted;
  if(!stage.requested&&!audio.paused&&remaining>0&&remaining<=window)start(stage);
  // La salida no se atenúa mientras la entrada no esté sonando. Si la
  // descarga tarda, la rampa se comprime en el tiempo que aún queda.
  if(!stage.ready||(el.paused&&!audio.paused))return 1;
  const angle=Math.PI*.5*loopEase(1-remaining/stage.window);
  try{el.volume=volume*Math.sin(angle)}
  catch{blocked=true;discard();return 1}
  return Math.cos(angle);
 }
 function take(v){
  if(!staged?.ready||staged.id!==v.id||staged.el.paused||staged.el.ended)return;
  const result=staged;
  staged=null;
  detach(result.el);
  return result;
 }
 return {prepare,discard,pause,gains,take,recycle(el){spare=el}};
})();
