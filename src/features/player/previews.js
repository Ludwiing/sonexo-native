// Únicamente fragmentos publicados por la tienda. Se reutiliza el mismo audio
// durante toda la sesión y se descartan respuestas de una cola anterior.
const samples=new Map(),audio=new Audio();
audio.preload='none';
let currentSample=null,sampleRequest=0,queue=[],queueId='',position=-1,loadingSample=false;
function rememberSample(a,x){
 if(!x.trackName||!x.previewUrl||!/^https:\/\/([\w-]+\.)*(mzstatic\.com|apple\.com|itunes\.com)\//i.test(x.previewUrl))return;
 const title=Object.entries(a.storeIds||{}).find(([,id])=>String(id)===String(x.trackId))?.[0]||x.trackName;
 samples.set(idFor(a,title),{url:x.previewUrl,link:validUrl(x.trackViewUrl)?x.trackViewUrl:a.url,appleId:x.trackId?String(x.trackId):''});
}
function playbackLabel(title,isSong){
 const label=currentService()?(isSong?'Escuchar ':'Reproducir álbum · '):(isSong?'Escuchar fragmento de ':'Reproducir álbum por fragmentos · ');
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
