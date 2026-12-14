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
 const key=v=>clean(v.artist)+'|'+clean(v.title.replace(/[’‘]/g,"'"));
 const catalog=new Map(youtubePicks.map(([artist,title,id])=>[key({artist,title}),id]));
 const backup=new Map(youtubePicks.filter(row=>row[3]).map(([artist,title,,id])=>[key({artist,title}),id]));
 const manual=new Map(),recent=new Map(),failures=new Map(),lookups=new Map();
 const watch=id=>'https://www.youtube.com/watch?v='+id;
 const search=v=>'https://www.youtube.com/results?search_query='+encodeURIComponent(v.artist+' '+v.title+' official audio');
 const valid=id=>typeof id==='string'&&/^[\w-]{11}$/.test(id);
 for(const row of [].concat(read('youtubeVideos',[])).slice(-200))
  if(Array.isArray(row)&&typeof row[0]==='string'&&valid(row[1]))manual.set(row[0],row[1]);
 function assign(v,link){
  const id=youtubeId(link);
  if(!id||!v?.t)return false;
  failures.get(key(v))?.delete(id);
  manual.set(key(v),id);
  if(manual.size>200)manual.delete(manual.keys().next().value);
  save('youtubeVideos',Array.from(manual));
  return true;
 }
 let sdk,current,preparation,choice,handoff,lastIssue;
 function cached(v){
  const row=recent.get(key(v));
  if(row&&row.expires>Date.now())return row;
 }
 function idsOf(v){
  const k=key(v);
  return [...new Set([manual.get(k),...(cached(v)?.ids||[]),catalog.get(k),backup.get(k)].filter(valid))];
 }
 function failedIds(v){
  if(!v?.t)return [];
  const entries=failures.get(key(v));
  return entries?[...entries.keys()].filter(id=>entries.get(id)>Date.now()):[];
 }
 function rememberFailure(v,id,ttl=180000){
  const k=key(v);
  if(!failures.has(k)){
   if(failures.size>=100)failures.delete(failures.keys().next().value);
   failures.set(k,new Map());
  }
  const entries=failures.get(k);
  if(entries.size>=10)entries.delete(entries.keys().next().value);
  entries.set(id,Date.now()+ttl);
 }
 // La lista y el bucle comparten la misma consulta con el reproductor.
 // Una cancelación solo aborta la red cuando ya nadie espera su resultado.
 function release(owner){
  const job=owner?.lookup;
  if(!job||!job.users.delete(owner)||job.users.size||lookups.get(job.key)!==job)return;
  lookups.delete(job.key);clearTimeout(job.timer);job.abort.abort();
 }
 async function fetchVideos(v,job){
  const signal=job.abort.signal;
  const field=text=>String(text).replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,200);
  const params=new URLSearchParams({artist:field(v.artist),title:field(v.title),details:'1'});
  if(job.exclude.length)params.set('exclude',job.exclude.join(','));
  const mbid=v.a?.ids?.[clean(v.t)];
  if(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(mbid||''))params.set('mbid',mbid);
  const endpoint=location.hostname?.endsWith('.chatgpt.site')?'https://sonexo-music.vercel.app/api/youtube':'/api/youtube';
  job.timer=setTimeout(()=>job.abort.abort(),6800);
  try{
   const r=await fetch(endpoint+'?'+params,{signal,credentials:'omit',redirect:'error'});
   if(!r.ok||signal.aborted)return 'lookup';
   const row=await r.json();
   if(signal.aborted)return;
   const ids=[...new Set([row?.id,...(Array.isArray(row?.alternatives)?row.alternatives:[])].filter(valid))].slice(0,5);
   const prior=cached(v);
   const details=new Map(prior?.details);
   const label=s=>typeof s==='string'?s.trim().slice(0,160):'';
   if(Array.isArray(row?.candidates))for(const item of row.candidates.slice(0,5)){
    if(ids.includes(item?.id))details.set(item.id,{title:label(item.title),channel:label(item.channel)});
   }
   if(recent.size>=100)recent.delete(recent.keys().next().value);
   // Conservar también los enlaces anteriores para abrirlos fuera del visor.
   const merged=[...new Set([...ids,...(prior?.ids||[])])].slice(0,10);
   recent.set(job.key,{ids:merged,details,expanded:!!job.exclude.length,expires:Date.now()+(merged.length?900000:15000)});
  }catch{return 'lookup'}finally{
   clearTimeout(job.timer);
   if(lookups.get(job.key)===job)lookups.delete(job.key);
   job.users.clear();
  }
 }
 function find(v,owner,exclude=[]){
  if(cached(v)&&(!exclude.length||cached(v).expanded))return;
  const k=key(v);
  let job=lookups.get(k);
  if(!job){
   job={key:k,exclude,abort:new AbortController(),users:new Set()};
   lookups.set(k,job);
   job.promise=fetchVideos(v,job);
  }
  owner.lookup=job;job.users.add(owner);
  return job.promise;
 }
 async function candidates(v){
  if(!v?.t)return [];
  await find(v,{});
  const details=cached(v)?.details;
  return idsOf(v).map(id=>{
   const info=details?.get(id);
   return {id,title:info?.title||v.title,channel:info?.channel||'',url:watch(id)};
  });
 }
 function choose(v,id,standard=false){
  if(!v?.t||!idsOf(v).includes(id))return false;
  failures.get(key(v))?.delete(id);
  choice={key:key(v),id,standard};
  return true;
 }
 function retry(v){
  const issue=lastIssue;
  if(!v?.t||issue?.key!==key(v))return false;
  if(issue.id&&!['embed','missing','video'].includes(issue.reason)){
   return choose(v,issue.id,true);
  }
  // Una búsqueda manual vuelve a consultar el catálogo, incluso tras un vacío.
  recent.delete(issue.key);
  return true;
 }
 function cancelPreparation(){
  release(preparation);preparation=null;
 }
 function prepare(v){
  if(v?.t&&preparation?.key===key(v))return preparation.promise;
  cancelPreparation();
  if(!v?.t||document.hidden||window.navigator?.connection?.saveData||window.navigator?.onLine===false)return Promise.resolve(false);
  const plan=preparation={key:key(v)};
  // Nunca se crea un segundo iframe ni se pide contenido audiovisual.
  plan.promise=(async()=>{
   if(!idsOf(v).length)await find(v,plan);
   if(preparation!==plan||document.hidden||!idsOf(v).length)return false;
   await load();
   return preparation===plan;
  })().catch(()=>false).finally(()=>{if(preparation===plan)preparation=null});
  return plan.promise;
 }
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
 function clearPending(run){
  run.observer?.disconnect();run.panelObserver?.disconnect();
  run.panelObserver=run.observer=run.pending=null;
 }
 function clearWatch(run){
  clearInterval(run.timer);clearStall(run);clearTimeout(run.watchdog);clearTimeout(run.kick);
  clearPending(run);
 }
 function removePlayer(run){
  if(run.slot)run.slot.events=null;
  try{run.player?.destroy()}catch{}
  run.player=run.frame=run.slot=null;
  soundControl(false);
  $('youtubeFrame').replaceChildren();
  $('youtubeDock').hidden=true;
 }
 function discardHandoff(){
  if(handoff)removePlayer(handoff);
  handoff=null;
 }
 function stop(next){
  if(!next?.t||preparation?.key!==key(next))cancelPreparation();
  discardHandoff();
  const run=current;
  current=null;
  if(!run)return;
  clearWatch(run);release(run);
  // Conservar el reproductor que el usuario ya autorizó. Si el nuevo ID
  // está resuelto, loadVideoById ocurre en el mismo gesto de selección.
  if(next?.t&&run.ready&&run.player?.loadVideoById&&visible(run)&&!!choice?.standard===run.standard){
   run.slot.events=null;
   if(!run.ended&&!idsOf(next).length)run.player.pauseVideo();
   const saved=handoff={next:key(next),slot:run.slot,player:run.player,frame:run.frame,
    silent:run.silent};
   queueMicrotask(()=>{if(handoff===saved)discardHandoff()});
  }else removePlayer(run);
 }
 function clearStall(run){
  if(!run)return;
  clearTimeout(run.stall);run.stall=null;
 }
 function soundControl(show){
  $('youtubeSound').hidden=!show;
  $('youtubeOpen').hidden=show;
 }
 function pause(){
  if(!current)return;
  clearTimeout(current.kick);clearStall(current);
  current.paused=true;
  current.player?.pauseVideo?.();
 }
 function visible(run=current){
  if(!run?.frame||document.hidden||!overlay.hidden||$('youtubeDock').hidden)return false;
  const rect=run.frame.getBoundingClientRect?.();
  if(!rect)return true;
  const w=Math.min(rect.right,window.innerWidth)-Math.max(rect.left,0);
  const h=Math.min(rect.bottom,window.innerHeight)-Math.max(rect.top,0);
  return w>0&&h>0&&w*h>rect.width*rect.height*.5;
 }
 function tryStart(run){
  if(!run?.pending||current!==run||!visible(run))return;
  const start=run.pending;
  clearPending(run);start();
 }
 function whenVisible(run,start){
  run.pending=start;
  tryStart(run);
  if(!run.pending)return;
  const check=()=>tryStart(run);
  if(window.MutationObserver){
   run.panelObserver=new window.MutationObserver(check);
   run.panelObserver.observe(overlay,{attributes:true,attributeFilter:['hidden']});
  }
  if(window.IntersectionObserver){
   run.observer=new window.IntersectionObserver(check,{threshold:[.5,.501,1]});
   run.observer.observe(run.frame);
  }
 }
 function resumeAudio(){
  if(!visible())return;
  if(current.pending)return tryStart(current);
  if(!current.player?.playVideo)return;
  current.resume?.();
 }
 function enableSound(){
  const run=current;
  if(!visible(run)||!run.silent)return;
  run.player.unMute?.();
  if(run.player.getVolume?.()===0)run.player.setVolume?.(55);
  if(run.player.getPlayerState?.()!==1)run.resume();
 }
 function seek(f){
  const p=current?.player,d=p?.getDuration?.();
  if(d>0&&Number.isFinite(f))p.seekTo(limit(f,0,1)*d,true);
 }
 async function play(v,cb){
  if(current)stop(v);
  const k=key(v),selected=choice?.key===k?choice.id:null;
  const standard=!!(selected&&choice.standard);
  lastIssue=null;
  choice=null;
  if(handoff&&(handoff.next!==k||!visible(handoff)||!window.YT?.Player))discardHandoff();
  const reuse=handoff;handoff=null;
  // El nuevo intento es dueño del visor desde antes de la consulta.
  // Cerrar o cambiar de canción durante la búsqueda también lo libera.
  const run=current={tried:new Set(),standard,searched:!!cached(v)&&(cached(v).expanded||!catalog.has(k))};
  if(reuse)Object.assign(run,{slot:reuse.slot,frame:reuse.frame,player:reuse.player});
  soundControl(false);
  const failed=failedIds(v);
  function queue(){
   const ids=idsOf(v);
   // Un reintento explícito puede recuperar la única edición disponible.
   const fresh=ids.filter(id=>!failed.includes(id));
   const ordered=fresh.length||selected?fresh:ids;
   return selected?[selected,...ordered]:ordered;
  }
  function take(){
   const id=queue().find(id=>!run.tried.has(id));
   if(id)run.tried.add(id);
   return id;
  }
  async function lookup(){
   run.searched=true;
   run.lookupIssue=await find(v,run,[...new Set([...run.tried,...failed])].slice(0,5));
  }
  const pending=!queue().length?lookup():null;
  cancelPreparation();
  if(pending)await pending;
  if(current!==run)return;
  const first=take();
  if(!first){
   lastIssue={key:k,reason:run.lookupIssue||'noMatch'};
   stop();
   throw Error(tr('No encontré un video confirmado. Búscalo en YouTube y pega su enlace para reproducirlo aquí.','No verified video found. Search YouTube and paste the link to play it here.'));
  }
  let yt=window.YT;
  if(!yt?.Player){
   try{yt=await load()}catch(e){
    if(current!==run)return;
    lastIssue={key:k,reason:'sdk',id:first,standard};
    stop();throw e;
   }
  }
  if(current!==run)return;
  function fail(message,reason,id=run.id){
   if(current!==run)return;
   lastIssue={key:k,id,reason,code:run.code,standard};
   stop();cb.error(message,reason,run.code);
  }
  function mount(id,previous){
   run.id=id;
   run.code=undefined;
   run.started=run.blocked=run.ended=run.paused=run.retried=run.asked=run.deferredBlock=false;
   run.ready=!!previous;
   run.silent=!!previous?.silent;
   run.lastTime=null;
   run.advanced=false;
   soundControl(run.silent);
   // Solo el iframe vigente puede cambiar la cola o el estado de Sonexo.
   const alive=()=>current===run&&run.id===id;
   const frame=run.frame=previous?.frame||document.createElement('iframe');
   frame.title=v.title+' · '+v.artist+tr(' en YouTube',' on YouTube');
   if(!previous){
    frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.referrerPolicy='strict-origin-when-cross-origin';
    frame.allowFullscreen=true;
    $('youtubeFrame').replaceChildren(frame);
   }
   $('youtubeDock').hidden=false;
   $('youtubeOpen').href=watch(id);
   const canRetry=()=>!run.searched||queue().some(option=>!run.tried.has(option));
   async function alternate(message,reason){
    if(!alive())return;
    run.id='';
    clearWatch(run);removePlayer(run);
    cb.pause();
    if(current!==run)return;
    let next=take();
    if(!next&&!run.searched){
     cb.ready?.('Buscando otra versión disponible…','Finding another available video…');
     await lookup();
     if(current!==run)return;
     next=take();
    }
    if(!next)return fail(message,reason,id);
    mount(next);
   }
   const buffering=()=>{if(alive())cb.ready?.('Cargando video de YouTube…','Loading YouTube video…')};
   // Solo un gesto del usuario pide que se vuelva a activar el sonido.
   // Si el navegador bloquea el audio, se intenta iniciar una vez en
   // silencio y se ofrece un botón independiente de los controles nativos.
   const requestTap=()=>{
    clearWatch(run);
    run.blocked=true;
    cb.blocked?.();
    if(alive())cb.ready?.('Pulsa ▶ en el video de YouTube','Press ▶ on the YouTube video');
   };
   function blocked(){
    if(!alive()||run.paused||run.ended||run.blocked)return;
    clearTimeout(run.kick);clearStall(run);
    if(!run.ready){run.deferredBlock=true;return}
    if(!run.asked&&!run.started&&!run.silent&&visible(run)&&run.player.mute&&run.player.unMute){
     run.silent=true;
     run.player.mute();
     soundControl(true);
     run.monitor();
     run.player.playVideo();
    }else requestTap();
   }
   run.resume=()=>{
    if(!alive()||!run.ready)return;
    clearTimeout(run.kick);clearStall(run);
    const restart=!run.started&&(run.blocked||run.paused||run.player.getPlayerState?.()===-1);
    run.blocked=run.paused=false;
    run.asked=true;
    if(run.silent)run.player.unMute?.();
    if(!run.started)buffering();
    run.monitor();
    if(restart&&run.player.loadVideoById)run.player.loadVideoById(id);
    else run.player.playVideo();
   };
   // Un evento de carga o de pausa inicial no confirma reproducción.
   // La espera solo se cancela si el reloj avanza o el usuario pausa.
   run.monitor=()=>{
    if(!alive()||run.paused||run.blocked||!visible()||run.stall!=null)return;
    run.stall=setTimeout(()=>{
     run.stall=null;
     if(!alive()||run.paused||run.blocked||!visible())return;
     const message=tr('El video no avanza. Puedes abrirlo directamente en YouTube, reintentar o elegir otro enlace.','The video stalled. Open it on YouTube, try again or choose a different link.');
     if(!run.advanced){
      rememberFailure(v,id,30000);
      if(canRetry())return alternate(message,'stall');
     }
     fail(message,'stall');
    },run.advanced?20000:12000);
   };
   function progress(){
    if(!alive())return;
    const d=run.player.getDuration(),t=run.player.getCurrentTime();
    const muted=run.player.isMuted?.()??run.silent;
    const silent=muted||run.player.getVolume?.()===0;
    if(run.silent!==silent){
     run.silent=silent;soundControl(silent);
    }
    // El SDK puede informar PLAYING sin decodificar ni un segundo.
    // Vigilar también duraciones desconocidas y bloqueos a mitad de tema.
    if(run.lastTime!==null){
     if(Number.isFinite(t)&&t>run.lastTime+.01){
      run.advanced=true;clearStall(run);
     }else run.monitor();
    }
    run.lastTime=Number.isFinite(t)?t:0;
    if(d>0&&Number.isFinite(t))cb.progress(limit(t/d,0,1),d);
   }
   const timedOut=()=>{
    if(alive()&&!run.blocked&&!run.started)fail(tr('YouTube no respondió. Puedes abrir el video o seleccionar otro enlace.','YouTube did not respond. You can open the video or select another link.'),'timeout');
   };
   const events={
    onReady(e){
     if(!alive()||run.ready)return;
     run.ready=true;
     clearTimeout(run.watchdog);
     if(run.paused){
      cb.ready?.('Pulsa ▶ para continuar en YouTube','Press ▶ to resume YouTube');
      return;
     }
     if(run.started)return;
     if(run.deferredBlock){run.deferredBlock=false;blocked();return}
     buffering();
     if(alive())whenVisible(run,()=>{
      run.monitor();
      // autoplay=1 ya puede estar arrancando. No enviar dos órdenes
      // simultáneas, sobre todo al cargar un iframe en Safari.
      if(!e.target.getPlayerState){e.target.playVideo();return}
      run.kick=setTimeout(()=>{
       if(!alive()||run.blocked||run.started||run.paused||run.silent||!visible(run))return;
       if([-1,2,5].includes(e.target.getPlayerState()))e.target.playVideo();
      },800);
     });
    },
    onAutoplayBlocked:blocked,
    onStateChange(e){
     if(!alive())return;
     if(run.blocked&&e.data!==1){
      // Tras un toque dentro del iframe, el primer evento puede ser
      // buffering. No confundirlo con eventos tardíos del intento fallido.
      if(e.data!==3||document.activeElement!==frame||!visible(run))return;
      run.blocked=false;run.asked=true;run.paused=false;
     }
     if(e.data===0&&(!run.started||run.ended))return;
     if(e.data===1&&!run.started){
      const actual=youtubeId(e.target?.getVideoUrl?.());
      if(actual&&actual!==id)return;
     }
     clearInterval(run.timer);
     if(e.data===3&&document.activeElement===frame&&visible(run))run.paused=false;
     if(e.data===3&&!run.paused)run.monitor();
     if(e.data===2&&!run.started&&!run.paused&&visible(run)){
      // Algunos visores responden 3 → 2 antes del primer fotograma.
      // Reintentar una vez. No dejar «Cargando» sin reloj de recuperación.
      if(!run.retried){
       run.retried=true;
       clearTimeout(run.kick);run.monitor();
       run.player.playVideo();
      }else requestTap();
      return;
     }
     if(e.data===0||e.data===2||(e.data===1&&!run.started))clearStall(run);
     if(e.data===1){
      if(!visible()){pause();return}
      clearTimeout(run.watchdog);
      clearTimeout(run.kick);
      run.started=true;run.paused=run.blocked=run.ended=false;
      failures.get(k)?.delete(id);
      const list=cached(v);
      if(!selected&&list?.ids.includes(id))list.ids=[id,...list.ids.filter(i=>i!==id)];
      cb.playing();progress();
      if(alive())run.timer=setInterval(progress,500);
     }else if(e.data===0){run.ended=true;cb.ended()}
     else if(e.data===2||e.data===3){
      if(e.data===2)run.paused=true;
      cb.pause();
      if(e.data===3&&!run.paused)buffering();
     }
    },
    onError(e){
     if(!alive())return;
     // loadVideoById puede entregar un último error de la pista anterior.
     const actual=youtubeId(e.target?.getVideoUrl?.());
     if(reuse&&actual&&actual!==id)return;
     run.code=[2,5,100,101,150,153].includes(e.data)?e.data:undefined;
     if(e.data===153)return fail(tr('YouTube necesita identificar la página. Prueba abrir Sonexo en tu navegador.','YouTube needs to identify this page. Try opening Sonexo in your browser.'),'identity');
     const message=e.data===101||e.data===150?tr('El canal solo permite ver este video en YouTube. Puedes abrirlo allí o elegir otro.','The channel only allows playback on YouTube. Open it there or choose another video.'):
      tr('No se pudo reproducir este video aquí. Abre YouTube o elige otro enlace.','This video cannot play here. Open YouTube or choose another link.');
     const reason=[101,150].includes(e.data)?'embed':e.data===5?'html5':e.data===100?'missing':'video';
     if([2,5,100,101,150].includes(e.data)){
      rememberFailure(v,id,e.data===5?30000:180000);
      if(canRetry())return alternate(message,reason);
     }
     fail(message,reason);
    }
   };
   if(previous){
    run.slot=previous.slot;run.slot.events=events;
    run.player=previous.player;
    previous=null;
    try{
     buffering();
     if(alive())whenVisible(run,()=>{run.monitor();run.player.loadVideoById(id)});
     return;
    }catch{
     if(!alive())return;
     clearWatch(run);removePlayer(run);
     return mount(id);
    }
   }
   whenVisible(run,()=>{
    try{
     const opts=new URLSearchParams({enablejsapi:'1',playsinline:'1',autoplay:'1',origin:location.origin,controls:'1'});
     const host=standard?'https://www.youtube.com':'https://www.youtube-nocookie.com';
     frame.src=host+'/embed/'+id+'?'+opts;
     run.watchdog=setTimeout(timedOut,14000);
     run.slot={events};
     run.player=new yt.Player(frame,{host,events:dispatch(run.slot)});
    }catch{timedOut()}
   });
  }
  mount(first,reuse);
 }
 // Desvincular la pista anterior sin recrear el iframe, incluso con listas largas.
 function dispatch(slot){
  return Object.fromEntries(Object.keys(slot.events).map(type=>[type,event=>slot.events?.[type](event)]));
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();else tryStart(current)});
 $('youtubeOpen').onclick=pause;
 $('youtubeSound').onclick=enableSound;
 $('youtubeReplace').onclick=()=>{pause();accountPanel('video')};
 $('youtubeMove').onclick=()=>$('youtubeDock').classList.toggle('opposite');
 $('youtubeClose').onclick=()=>stopSample();
 return {
  play,stop,pause,resumeAudio,seek,assign,search,prepare,cancelPreparation,candidates,choose,retry,failedIds,
  issue(v){return v?.t&&lastIssue?.key===key(v)?lastIssue:null},
  link(v){const id=idsOf(v)[0];return valid(id)?watch(id):''},
  connect:async()=>true,resume:async()=>true,disconnect:stop,connected:true,
  get buffering(){return current?.stall!=null},
  allowPreviewFallback:false,get url(){return current?.id?watch(current.id):''}
 };
})();
