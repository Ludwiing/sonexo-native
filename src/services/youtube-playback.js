// YouTube reproduce el video completo en su propio reproductor visible.
// Solo se intercambian identificadores y eventos, nunca el archivo de audio.
function youtubeId(link){
 try{
  const url=new URL(String(link).trim());
  if(url.protocol!=='https:'||url.username||url.password||url.port)return '';
  const host=url.hostname.replace(/^www\./,'');
  const parts=url.pathname.split('/');
  const value=host==='youtu.be'?parts[1]:
    ['youtube.com','music.youtube.com','m.youtube.com','youtube-nocookie.com'].includes(host)?
      (parts[1]==='watch'?url.searchParams.get('v'):['embed','shorts','live'].includes(parts[1])?parts[2]:''):'';
  return /^[\w-]{11}$/.test(value||'')?value:'';
 }catch{return ''}
}

const youtubePlayback=(()=>{
 const key=v=>clean(v.artist)+'|'+clean(v.title);
 const catalog=new Map(youtubePicks.map(([artist,title,id])=>[key({artist,title}),id]));
 const manual=new Map(),recent=new Map();
 const watch=id=>'https://www.youtube.com/watch?v='+id;
 const search=v=>'https://www.youtube.com/results?search_query='+encodeURIComponent(v.artist+' '+v.title+' official audio');
 const valid=id=>typeof id==='string'&&/^[\w-]{11}$/.test(id);
 for(const row of [].concat(read('youtubeVideos',[])).slice(-200))
  if(Array.isArray(row)&&typeof row[0]==='string'&&valid(row[1]))manual.set(row[0],row[1]);
 function assign(v,link){
  const id=youtubeId(link);
  if(!id||!v?.t)return false;
  manual.set(key(v),id);
  if(manual.size>200)manual.delete(manual.keys().next().value);
  save('youtubeVideos',Array.from(manual));
  return true;
 }
 const known=v=>manual.get(key(v))||catalog.get(key(v))||recent.get(key(v));
 async function find(v,signal){
  if(valid(known(v)))return known(v);
  const params=new URLSearchParams({artist:v.artist,title:v.title});
  const mbid=v.a.ids?.[clean(v.t)];
  if(mbid)params.set('mbid',mbid);
  try{
   const r=await fetch('/api/youtube?'+params,{signal,credentials:'omit',redirect:'error'});
   const id=r.ok&&(await r.json()).id;
   if(!signal.aborted&&valid(id)){recent.set(key(v),id);return id}
  }catch{}
 }
 let sdk,current;
 function load(){
  if(window.YT?.Player)return Promise.resolve(window.YT);
  if(sdk)return sdk;
  sdk=new Promise((resolve,reject)=>{
   const tag=document.createElement('script');
   const previous=window.onYouTubeIframeAPIReady;
   function clear(){
    clearTimeout(timer);
    if(window.onYouTubeIframeAPIReady===ready)window.onYouTubeIframeAPIReady=previous;
    tag.onerror=null;
   }
   function fail(){clear();tag.remove();reject(Error(tr('No se pudo cargar YouTube. Puedes abrir el video directamente.','Could not load YouTube. You can open the video directly.')))}
   function ready(){clear();resolve(window.YT);previous?.()}
   const timer=setTimeout(fail,12000);
   window.onYouTubeIframeAPIReady=ready;
   tag.referrerPolicy='strict-origin-when-cross-origin';
   tag.src='https://www.youtube.com/iframe_api';tag.onerror=fail;
   document.head.append(tag);
  }).catch(e=>{sdk=null;throw e});
  return sdk;
 }
 function stop(){
  const run=current;
  current=null;
  if(!run)return;
  clearInterval(run.timer);clearStall(run);clearTimeout(run.watchdog);clearTimeout(run.lookup);
  run.abort.abort();
  try{run.player?.destroy()}catch{}
  $('youtubeFrame').replaceChildren();
  $('youtubeDock').hidden=true;
 }
 function clearStall(run){
  if(!run)return;
  clearTimeout(run.stall);run.stall=null;
 }
 function pause(){clearStall(current);current?.player?.pauseVideo?.()}
 function visible(){return !document.hidden&&overlay.hidden&&!$('youtubeDock').hidden}
 function resumeAudio(){
  if(!visible()||!current?.player?.playVideo)return;
  current.monitor();
  current.player.playVideo();
 }
 function seek(f){
  const p=current?.player,d=p?.getDuration?.();
  if(d>0&&Number.isFinite(f))p.seekTo(limit(f,0,1)*d,true);
 }
 async function play(v,cb){
  stop();
  const run=current={abort:new AbortController()};
  const alive=()=>current===run;
  run.lookup=setTimeout(()=>run.abort.abort(),6800);
  const id=await find(v,run.abort.signal);
  clearTimeout(run.lookup);
  if(!alive())return;
  if(!id)throw Error(tr('No encontré un video confirmado. Búscalo en YouTube y pega su enlace para reproducirlo aquí.','No verified video found. Search YouTube and paste the link to play it here.'));
  run.id=id;
  const yt=await load();
  if(!alive())return;
  const dock=$('youtubeDock'),frame=document.createElement('iframe');
  frame.title=v.title+' · '+v.artist+tr(' en YouTube',' on YouTube');
  frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
  frame.referrerPolicy='strict-origin-when-cross-origin';
  frame.allowFullscreen=true;
  const opts=new URLSearchParams({enablejsapi:'1',playsinline:'1',origin:location.origin,controls:'1'});
  frame.src='https://www.youtube-nocookie.com/embed/'+id+'?'+opts;
  dock.hidden=false;
  $('youtubeFrame').replaceChildren(frame);
  $('youtubeOpen').href=watch(id);
  const fail=message=>{if(alive())cb.error(message)};
  const prompt=()=>{if(alive())cb.ready?.('Pulsa ▶ en el video de YouTube','Press ▶ on the YouTube video')};
  // El iframe puede estar listo y mostrar la duración aunque el video no
  // consiga arrancar. No reiniciar el plazo en cada evento de buffering.
  run.monitor=()=>{
   if(!visible()||run.stall!=null)return;
   run.stall=setTimeout(()=>{
    run.stall=null;
    if(alive()&&visible())fail(tr('El video no avanza. Puedes abrirlo directamente en YouTube, reintentar o elegir otro enlace.','The video stalled. Open it on YouTube, try again or choose a different link.'));
   },20000);
  };
  function progress(){
   if(!alive())return;
   const d=run.player.getDuration(),t=run.player.getCurrentTime();
   if(d>0&&Number.isFinite(t))cb.progress(limit(t/d,0,1),d);
  }
  run.watchdog=setTimeout(()=>fail(tr('YouTube no respondió. Puedes abrir el video o seleccionar otro enlace.','YouTube did not respond. You can open the video or select another link.')),14000);
  run.player=new yt.Player(frame,{events:{
   onReady(e){
    if(!alive())return;
    clearTimeout(run.watchdog);
    prompt();
    if(visible()){run.monitor();e.target.playVideo()}
   },
   onAutoplayBlocked(){clearStall(run);prompt()},
   onStateChange(e){
    if(!alive())return;
    clearInterval(run.timer);
    if(e.data===3)run.monitor();
    if(e.data===0||e.data===1||e.data===2)clearStall(run);
    if(e.data===1){
     if(!visible()){pause();return}
     cb.playing();progress();
     if(alive())run.timer=setInterval(progress,500);
    }else if(e.data===0){cb.ended()}
    else if(e.data===2||e.data===3){cb.pause()}
   },
   onError(e){
    fail(e.data===101||e.data===150?tr('El canal solo permite ver este video en YouTube. Puedes abrirlo allí o elegir otro.','The channel only allows playback on YouTube. Open it there or choose another video.'):
     tr('No se pudo reproducir este video aquí. Abre YouTube o elige otro enlace.','This video cannot play here. Open YouTube or choose another link.'));
   }
  }});
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
 $('youtubeOpen').onclick=pause;
 $('youtubeReplace').onclick=()=>{pause();accountPanel('video')};
 $('youtubeMove').onclick=()=>$('youtubeDock').classList.toggle('opposite');
 $('youtubeClose').onclick=()=>stopSample();
 return {
  play,stop,pause,resumeAudio,seek,assign,search,
  link(v){const id=known(v);return valid(id)?watch(id):''},
  connect:async()=>true,resume:async()=>true,disconnect:stop,connected:true,
  allowPreviewFallback:false,get url(){return current?.id?watch(current.id):''}
 };
})();
