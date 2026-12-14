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
 // No compartir enlaces personales ni errores entre ediciones distintas.
 const catalog=v=>catalogVideos(videoIdentity(v.artist,v.title));
 const manual=new Map(),recent=new Map(),failures=new Map(),lookups=new Map();
 const watch=id=>'https://www.youtube.com/watch?v='+id;
 const search=v=>'https://www.youtube.com/results?search_query='+encodeURIComponent((v.title+' '+v.artist).replace(/["“”]/g,' ').replace(/\s+/g,' ').trim());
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
  return [...new Set([manual.get(k),...(cached(v)?.ids||[]),...catalog(v)].filter(valid))];
 }
 // Una elección guardada sigue teniendo prioridad. Cuando el servicio está
 // configurado, consultar el orden actual incluso para temas del catálogo.
 function needsSearch(v){
  if(cached(v)||manual.has(key(v)))return false;
  return (typeof services!=='undefined'&&services.youtubeSearch)||!catalog(v).length;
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
  const params=new URLSearchParams({artist:field(v.artist),title:field(v.title),details:'1',search:'1'});
  const artistId=v.a?.storeArtists?.[clean(v.t)]??(clean(v.a?.artist||'')===clean(v.artist)?v.a?.storeArtist:null);
  if(Number.isSafeInteger(artistId)&&artistId>0&&artistId<1e15)params.set('artistId',artistId);
  if(job.more)params.set('more','1');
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
   // También admitir una respuesta antigua con versiones alternativas
   // cuando es lo único que devolvió la consulta para esta canción.
   const ids=valid(row?.id)?[...new Set([row.id,...(Array.isArray(row.alternatives)?row.alternatives:[])].filter(valid))].slice(0,10):[];
   const prior=cached(v);
   const details=new Map(prior?.details);
   const label=s=>typeof s==='string'?s.trim().slice(0,160):'';
   if(Array.isArray(row?.candidates))for(const item of row.candidates.slice(0,10)){
    if(ids.includes(item?.id))details.set(item.id,{title:label(item.title),channel:label(item.channel)});
   }
   const suggestions=new Set();
   if(Array.isArray(row?.suggestions))for(const item of row.suggestions.slice(0,10)){
    if(!valid(item?.id)||ids.includes(item.id)||suggestions.has(item.id))continue;
    suggestions.add(item.id);
    details.set(item.id,{title:label(item.title),channel:label(item.channel)});
   }
   ids.push(...suggestions);
   if(recent.size>=100)recent.delete(recent.keys().next().value);
   // Conservar también los enlaces anteriores para abrirlos fuera del visor.
   const playing=current?.key===job.key&&!current.recovering&&job.exclude.includes(current.id)?[current.id]:[];
   const merged=[...new Set([...playing,...ids,...(prior?.ids||[])])].slice(0,10);
   for(const id of details.keys())if(!merged.includes(id))details.delete(id);
   recent.set(job.key,{ids:merged,details,expanded:!!job.exclude.length,
    expires:Date.now()+(merged.length?900000:15000)});
  }catch{return 'lookup'}finally{
   clearTimeout(job.timer);
   if(lookups.get(job.key)===job)lookups.delete(job.key);
   job.users.clear();
  }
 }
 function find(v,owner,exclude=[],refresh=false,more=false){
  if(!refresh&&cached(v)&&(!exclude.length||cached(v).expanded))return;
  const k=key(v);
  let job=lookups.get(k);
  if(!job){
   job={key:k,exclude,more,abort:new AbortController(),users:new Set()};
   lookups.set(k,job);
   job.promise=fetchVideos(v,job);
  }
  owner.lookup=job;job.users.add(owner);
  return job.promise;
 }
 // Versiones públicas adicionales. Los directos y covers son opciones
 // manuales, nunca sustitutos automáticos de la grabación original.
 const versions=new Map([
  ['ew04Md9YUvk',[
   ['Dc_8I11vyZk','Thornhill · Arkangel (HD)'],['r_vAOuw9nts','Arkangel · Sub esp + Lyrics'],
   ['dJPbtVCqTXI','Arkangel · Guitar cover'],['n8BnD-iccw0','Thornhill · Arkangel (Guitar Cover)'],
   ['lrrfSQA0aXk','Arkangel · Rivolta Mondata VII Baritone cover']]],
  ['Yf_Lwe6p-Cg',[
   ['1uTOCOJbrIY','Everything She Wants'],['nPM7ySR26lA','Wham! · Top of the Pops, 1985'],
   ['C8xt5BGegj8','Wham! · Everything She Wants']]],
  ['vf4ZXBzbAio',[
   ['HseSJqCjlR8','Darlene Love · Official Lyric Video'],['4EvZOXEoJ84','Darlene Love · Official Audio'],
   ['ZzUgaMbe_0Q','Cher & Darlene Love · Official Audio'],['Slxnm9wP86k','Cher & Darlene Love · Christmas']]],
  ['lvOqPo8T-Uo',[['7ahaPxzaIOs','Verano · English lyrics'],['A2ehxJd5Pi8','Verano · En vivo en Isabella Panamá'],
   ['zxsw8j3hHFA','Verano · 0:00–3:04']]]
 ]);
 function options(v,expanded=false){
  const row=cached(v),details=row?.details;
  const ids=idsOf(v);
  const rows=ids.map(id=>{
   const info=details?.get(id),fallback=catalogVideoInfo.get(id);
   return {id,title:info?.title||fallback?.title||v.title,channel:info?.channel||fallback?.channel||'',url:watch(id)};
  });
  for(const original of ids)for(const [id,title] of versions.get(original)||[]){
   if((expanded||current?.id===id)&&!ids.includes(id))rows.push({id,title,channel:'',url:watch(id)});
  }
  const active=rows.findIndex(row=>row.id===current?.id);
  if(active>=10)rows.unshift(...rows.splice(active,1));
  return rows.slice(0,10);
 }
 async function candidates(v,owner={},refresh=false,expand=false){
  if(!v?.t)return [];
  const issue=lastIssue?.key===key(v)?lastIssue:null;
  const rows=options(v,true),failed=failedIds(v);
  if(!refresh&&cached(v)?.ids.length>=3&&rows.some(row=>!failed.includes(row.id)))return rows;
  if(!refresh&&rows.length>=5&&(typeof services==='undefined'||!services.youtubeSearch))return rows;
  // «Otro video» puede descubrir más vínculos aunque el primer resultado
  // ya esté sonando. Excluirlo solo de la consulta, nunca del reproductor.
  const more=!refresh&&!issue&&current?.key===key(v)&&!current.recovering&&
   (rows.length===1||expand&&rows.length<10)&&rows.some(row=>row.id===current.id)&&!cached(v)?.expanded;
  if(more){
   await find(v,owner,rows.map(row=>row.id),false,expand);
   return options(v,true);
  }
  if(!refresh&&cached(v)&&rows.some(row=>!failed.includes(row.id)))return rows;
  // Una búsqueda vacía o fallida se repite solo al pulsar «Volver a buscar».
  // Si ya hay alternativas disponibles, presentarlas de inmediato.
  if(!refresh&&issue&&(issue.expanded||!issue.id||rows.some(row=>row.id!==issue.id&&!failed.includes(row.id))))return rows;
  await find(v,owner,failed.slice(0,5),refresh,expand);
  return options(v,true);
 }
 function choose(v,id,standard=false){
  if(!v?.t||!options(v,true).some(row=>row.id===id))return false;
  failures.get(key(v))?.delete(id);
  choice={key:key(v),id,standard};
  return true;
 }
 function retry(v){
  const issue=lastIssue;
  if(!v?.t||issue?.key!==key(v))return false;
  if(issue.id&&!issue.standard&&!['embed','missing','video'].includes(issue.reason)){
   return choose(v,issue.id,true);
  }
  // Conservar los enlaces seleccionables si la nueva consulta falla.
  if(!options(v).length)recent.delete(issue.key);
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
   if(needsSearch(v))await find(v,plan);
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
  clearInterval(run.timer);clearStall(run);clearTimeout(run.watchdog);clearTimeout(run.kick);clearTimeout(run.hideTimer);
  clearPending(run);
 }
 function removePlayer(run,replacing=false){
  closePip();bindPip(false);
  if(run.slot)run.slot.events=null;
  try{run.player?.destroy()}catch{}
  run.player=run.frame=run.slot=null;
  soundControl(false);
  $('youtubeFrame').replaceChildren();
  $('youtubeOptions').hidden=true;
  $('youtubeOptions').onclick=$('youtubeOptions').onchange=null;
  if(!replacing){
   floatingVideo.set(false);
   $('youtubeDock').hidden=true;
  }
 }
 function discardHandoff(){
  if(handoff)removePlayer(handoff);
  handoff=null;
 }
 function stop(next){
  closePip();bindPip(false);
  if(!next?.t||preparation?.key!==key(next))cancelPreparation();
  discardHandoff();
  const run=current;
  current=null;
  if(!run)return;
  clearWatch(run);release(run);
  // Conservar el reproductor que el usuario ya autorizó. Si el nuevo ID
  // está resuelto, loadVideoById ocurre en el mismo gesto de selección.
  if(next?.t&&!run.fullscreen&&!run.recovering&&run.ready&&run.player?.loadVideoById&&visible(run)&&!!choice?.standard===run.standard){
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
 function silent(player){
  try{if(player.isMuted?.()===true)return true}catch{}
  try{return player.getVolume?.()===0}catch{return false}
 }
 // Aplicar al iniciar cada video o por petición explícita. Respetar un
 // volumen positivo y los cambios que haga el oyente durante la canción.
 function soundOn(player){
  // Los dispositivos con volumen físico pueden rechazar el ajuste del SDK.
  // Eso no debe interrumpir playVideo ni dejar el visor sin vigilancia.
  try{player.unMute?.()}catch{}
  try{if(player.getVolume?.()===0)player.setVolume?.(55)}catch{}
 }
 // El resto del reproductor trabaja en [0,1]. YouTube usa porcentajes
 // enteros y mantiene el silencio separado del nivel guardado.
 function getVolume(){
  const p=pip?.ready?pip.player:current?.player;
  if(!current?.ready||!p?.getVolume||!p.setVolume)return;
  if(p.isMuted?.())return 0;
  const value=p.getVolume();
  if(Number.isFinite(value))return limit(value,0,100)/100;
 }
 function setVolume(value){
  const p=pip?.ready?pip.player:current?.player;
  if(!current?.ready||!p?.setVolume||!Number.isFinite(value))return false;
  const level=Math.round(limit(value,0,1)*100);
  if(level===0&&p.mute)p.mute();
  else{
   p.setVolume(level);
   if(level>0)p.unMute?.();
  }
  current.intentionalMute=level===0;
  if(current.intentionalMute)soundControl(false);
  return true;
 }
 function playerState(player){
  try{return player.getPlayerState?.()}catch{}
 }
 function pause(){
  if(!current)return;
  if(pip){
   pip.playing=false;
   pip.player?.pauseVideo();
  }
  current.resumeOnReturn=false;
  clearTimeout(current.kick);clearStall(current);
  current.paused=true;
  current.player?.pauseVideo?.();
 }
 // El enlace abre el mismo video en YouTube desde el segundo actual.
 // Es una salida deliberada, así que al volver no debe sonar dos veces.
 function externalUrl(run){
  const url=new URL(watch(run.id));
  let time=run.lastTime;
  try{
   time=run.player?.getCurrentTime?.()??time;
  }catch{}
  if(Number.isFinite(time)&&time>=1)url.searchParams.set('t',Math.floor(time)+'s');
  return url;
 }
 function rememberPosition(run){
  if(!run?.id||!run.started||run.ended)return;
  const url=externalUrl(run);
  save('lastVideo',{id:run.id,time:parseInt(url.searchParams.get('t'))||0,title:run.title,at:Date.now()});
 }
 function lastVideo(){
  const row=read('lastVideo',null);
  if(!valid(row?.id)||!Number.isSafeInteger(row.time)||row.time<0||typeof row.title!=='string'||
     !(row.at>Date.now()-86400000))return;
  return {...row,url:watch(row.id)+'&t='+row.time+'s'};
 }
 function openExternal(link,signIn=false){
  if(!current?.id)return;
  const url=externalUrl(current);
  rememberPosition(current);
  link.href=signIn?'https://www.youtube.com/signin?next='+encodeURIComponent(url.pathname+url.search):url.href;
  pause();
 }
 // El tamaño no cambia la reproducción, la posición ni el volumen.
 function minimize(){
  if(!current?.id||$('youtubeDock').hidden)return;
  floatingVideo.set(true);
  $('youtubeMaximize').focus({preventScroll:true});
 }
 function maximize(){
  if(!floatingVideo.active)return;
  if(!overlay.hidden)dismiss();
  floatingVideo.set(false);
  $('youtubeSize').focus({preventScroll:true});
 }
 // Abrir la letra es un gesto del oyente. Usarlo para iniciar con sonido
 // si el navegador bloqueó el arranque. El video activo no se recarga.
 function showForLyrics(autoplay){
  const run=current;
  if(!run)return;
  if(autoplay&&run.blocked&&!run.paused&&visible(run))run.resume(true);
 }
 function visible(run=current){
  if(nativePip(run))return true;
  if(!run?.frame||document.hidden||(!floatingVideo.active&&!overlay.hidden)||$('youtubeDock').hidden)return false;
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
  if(pip){
   pip.playing=true;
   if(pip.fromEye)return pip.player?.playVideo?.();
   return closePip(true);
  }
  if(current?.away){current.playOnShow=false;setAway(current,false)}
  if(!visible())return;
  if(current.pending)return tryStart(current);
  if(!current.player?.playVideo)return;
  current.resume?.();
 }
 function enableSound(){
  const run=current;
  if(!visible(run)||!run.ready||$('youtubeSound').hidden)return;
  if(!run.started||run.blocked||playerState(run.player)!==1)run.resume(true);
  else soundOn(run.player);
 }
 function seek(f){
  const p=pip?.ready?pip.player:current?.player,d=current?.end||p?.getDuration?.();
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
  const run=current={key:k,standard,cb,title:v.title};
  if(reuse)Object.assign(run,{slot:reuse.slot,frame:reuse.frame,player:reuse.player});
  soundControl(false);
  const failed=failedIds(v);
  const pending=!selected&&needsSearch(v)?find(v,run,failed.slice(0,5)):null;
  cancelPreparation();
  const lookupIssue=pending&&await pending;
  if(current!==run)return;
  const tried=new Set(failed);
  const nextId=()=>idsOf(v).find(id=>!tried.has(id));
  const first=selected||nextId();
  const automatic=!selected&&!manual.has(k);
  let attempts=0,expanded=!!cached(v)?.expanded;
  if(!first){
   lastIssue=failed.length&&idsOf(v).length?{key:k,reason:'video',id:failed.at(-1)}:{key:k,reason:lookupIssue||'noMatch'};
   stop();
   throw Error(tr('Sonexo no encontró un enlace de YouTube para esta canción.','Sonexo couldn’t find a YouTube link for this song.'));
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
   lastIssue={key:k,id,reason,code:run.code,standard,expanded};
   stop();cb.error(message,reason,run.code);
  }
  // Solo avanzar ante rechazos del video. Una pausa, un gesto pendiente,
  // un fallo de red y una elección explícita conservan el control del oyente.
  async function recover(message,reason,id){
   if(!automatic||run.paused||run.blocked||run.started||attempts>=5)return fail(message,reason);
   tried.add(id);
   run.recovering=true;
   clearWatch(run);
   if(run.slot)run.slot.events=null;
   let next=nextId();
   if(!next&&!expanded){
    expanded=true;
    cb.ready?.('Buscando otra versión…','Finding another version…');
    await find(v,run,[...tried].slice(-5));
    if(current!==run)return;
    next=nextId();
   }
   if(!next||run.paused)return fail(message,reason,id);
   // El iframe anterior ya no admite ese video. Invalidar todos sus eventos
   // antes de volver a montar el visor, incluso si el SDK los envía tarde.
   removePlayer(run,true);
   mount(next);
  }
  function mount(id,previous,transfer){
   if(!transfer)attempts++;
   run.fullscreen=!!transfer?.fullscreen;
   run.recovering=false;
   run.id=id;
   // Este video contiene todo el disco. Solo la selección de Verano usa
   // el primer capítulo. Los enlaces pegados para otros temas quedan intactos.
   run.end=id==='zxsw8j3hHFA'&&catalog(v).includes('lvOqPo8T-Uo')?184:0;
   const start=transfer?.seconds||0;
   const selection=run.end||start?{videoId:id,startSeconds:start,...(run.end?{endSeconds:run.end}:{})}:id;
   run.code=undefined;
   run.started=run.blocked=run.ended=run.paused=run.retried=run.deferredBlock=run.resumeOnReturn=false;
   run.ready=!!previous;
   run.silent=!!previous?.silent;
   run.paused=!!transfer?.paused;
   run.intentionalMute=!!transfer?.muted;
   run.lastTime=transfer?start:null;
   run.advanced=false;
   soundControl(run.silent);
   // Solo el iframe vigente puede cambiar la cola o el estado de Sonexo.
   const alive=()=>current===run&&run.id===id&&run.frame===frame&&!run.recovering;
   const frame=run.frame=previous?.frame||document.createElement('iframe');
   // YouTube fija playsinline al crear el visor. Cambiar solo para esta
   // canción e invalidar los eventos anteriores aunque el ID sea idéntico.
   function switchMode(fullscreen,settings){
    clearWatch(run);
    removePlayer(run,true);
    cb.pause();
    if(current===run)mount(id,null,{...settings,fullscreen});
   }
   run.present=fullscreen=>{
    if(!alive()||run.ended||!run.ready||fullscreen===run.fullscreen||!presentation.isIOS())return;
    const seconds=parseInt(externalUrl(run).searchParams.get('t'))||0;
    let volume;
    try{volume=run.player.getVolume?.()}catch{}
    const muted=run.intentionalMute||silent(run.player);
    const paused=run.paused||playerState(run.player)===2;
    if(fullscreen)maximize();
    switchMode(fullscreen,{seconds,paused,volume,muted});
   };
   function rollback(){
    if(!run.fullscreen||run.started)return false;
    switchMode(false,{...transfer,paused:run.paused});
    if(current===run)showPipGuide(run,true);
    return true;
   }
   frame.title=v.title+' · '+v.artist+tr(' en YouTube',' on YouTube');
   if(!previous){
    frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.referrerPolicy='strict-origin-when-cross-origin';
    frame.allowFullscreen=true;
    $('youtubeFrame').replaceChildren(frame);
   }
   $('youtubeDock').hidden=false;
   run.second=null;
   $('videoClock').textContent=Math.floor(start/60)+':'+String(start%60).padStart(2,'0');
   $('youtubeOpen').textContent='YouTube ↗';
   $('youtubeOpen').href=start?watch(id)+'&t='+start+'s':watch(id);
   // Los descartes siguen disponibles como enlaces externos en «Otro video».
   if(cb.options){
    const rows=options(v).filter(row=>row.id===id||!tried.has(row.id));
    cb.options(rows,id);
   }
   const buffering=()=>{if(alive())cb.ready?.('Cargando video de YouTube…','Loading YouTube video…')};
   if(transfer&&!run.paused)buffering();
   // Si el navegador exige un gesto, esperar sin avanzar en silencio.
   const requestTap=()=>{
    clearWatch(run);
    run.blocked=true;
    soundControl(true);
    cb.blocked?.();
    if(alive())cb.ready?.('Pulsa «Reproducir con sonido»','Tap “Play with sound”');
   };
   function blocked(){
    if(!alive()||run.paused||run.ended||run.blocked)return;
    clearTimeout(run.kick);clearStall(run);
    if(!run.ready){run.deferredBlock=true;return}
    requestTap();
   }
   // Safari puede dejar el video sin iniciar, pausado o preparado sin
   // emitir onAutoplayBlocked. Solo en esos estados pedir un gesto.
   const waiting=()=>!run.started&&[-1,2,5].includes(playerState(run.player));
   function checkGesture(){
    if(!alive()||run.started||run.paused||run.blocked||!run.player?.getPlayerState)return;
    clearTimeout(run.kick);
    run.kick=setTimeout(()=>{
     if(alive()&&!run.paused&&!run.blocked&&visible(run)&&waiting())requestTap();
    },1600);
   }
   run.resume=(unmute=false)=>{
    if(!alive()||!run.ready)return;
    clearTimeout(run.kick);clearStall(run);
    const state=playerState(run.player);
    // Un video ya cargado puede usar el toque directamente para playVideo.
    const restart=!run.started&&(state===-1||state==null&&(run.blocked||run.paused));
    const audible=unmute||!run.started||run.blocked;
    run.blocked=run.paused=false;
    if(audible&&(!run.intentionalMute||unmute))soundOn(run.player);
    if(!run.started)buffering();
    run.monitor();
    if(restart&&run.player.loadVideoById)run.player.loadVideoById(selection);
    else run.player.playVideo();
    checkGesture();
   };
   // Un evento de carga o de pausa inicial no confirma reproducción.
   // La espera solo se cancela si el reloj avanza o el usuario pausa.
   run.monitor=()=>{
    if(!alive()||run.paused||run.blocked||!visible()||run.stall!=null)return;
    run.stall=setTimeout(()=>{
     run.stall=null;
     if(!alive()||run.paused||run.blocked||!visible())return;
     if(waiting())return requestTap();
     if(rollback())return;
     const message=tr('El video no avanza. Puedes abrirlo directamente en YouTube, reintentar o elegir otro enlace.','The video stalled. Open it on YouTube, try again or choose a different link.');
     if(!run.advanced)rememberFailure(v,id,30000);
     fail(message,'stall');
    },run.advanced?20000:12000);
   };
   function progress(){
    if(!alive())return;
    const d=run.end||run.player.getDuration(),t=run.player.getCurrentTime();
    // El SDK descarta endSeconds tras seekTo. Mantener el límite al buscar.
    if(run.end&&t>=run.end){
     if(!run.ended){
      run.ended=true;clearInterval(run.timer);clearStall(run);
      run.player.pauseVideo();cb.ended();
     }
     return;
    }
    if(cb.volume){
     try{
      const level=getVolume();
      if(level!==run.level){run.level=level;cb.volume(level)}
     }catch{}
    }
    const muted=silent(run.player);
    if(run.silent!==muted){
     if(!muted)run.intentionalMute=false;
     run.silent=muted;soundControl(muted&&!run.intentionalMute);
    }
    // El SDK puede informar PLAYING sin decodificar ni un segundo.
    // Vigilar también duraciones desconocidas y bloqueos a mitad de tema.
    if(run.lastTime!==null){
     if(Number.isFinite(t)&&t>run.lastTime+.01){
      run.advanced=true;clearStall(run);
     }else run.monitor();
    }
    run.lastTime=Number.isFinite(t)?t:0;
    const second=Math.floor(run.lastTime);
    if(second!==run.second){
     run.second=second;
     const link=$('youtubeOpen');
     const label='YouTube';
     const time=Math.floor(second/60)+':'+String(second%60).padStart(2,'0');
     link.href=watch(id)+'&t='+second+'s';
     $('videoClock').textContent=time;
     link.textContent=label+' · '+time+' ↗';
    }
    if(d>0&&Number.isFinite(t))cb.progress(limit(t/d,0,1),d);
   }
   const timedOut=()=>{
    if(!alive()||run.blocked||run.started||rollback())return;
    fail(tr('YouTube no respondió. Puedes abrir el video o seleccionar otro enlace.','YouTube did not respond. You can open the video or select another link.'),'timeout');
   };
   const events={
    onReady(e){
     if(!alive()||run.ready)return;
     run.ready=true;
     clearTimeout(run.watchdog);
     if(transfer){
      bindPip(true);
      try{
       if(Number.isFinite(transfer.volume))e.target.setVolume?.(transfer.volume);
       if(transfer.muted)e.target.mute?.();
      }catch{}
     }
     if(run.paused){
      cb.ready?.('Pulsa ▶ para continuar en YouTube','Press ▶ to resume YouTube');
      return;
     }
     if(run.started)return;
     if(run.deferredBlock){run.deferredBlock=false;blocked();return}
     buffering();
     if(alive())whenVisible(run,()=>{
      if(!run.intentionalMute)soundOn(e.target);
      run.monitor();
      // autoplay=1 ya puede estar arrancando. No enviar dos órdenes
      // simultáneas, sobre todo al cargar un iframe en Safari.
      if(!e.target.getPlayerState){e.target.playVideo();return}
      run.kick=setTimeout(()=>{
       if(!alive()||run.blocked||run.started||run.paused||run.silent||!visible(run))return;
       if(waiting()){e.target.playVideo();checkGesture()}
      },800);
     });
    },
    onAutoplayBlocked:blocked,
    onStateChange(e){
     if(!alive())return;
     if(pip?.fromEye&&pip.run===run){
      if(e.data===1)run.player.pauseVideo();
      return;
     }
     if(run.blocked&&e.data!==1){
      // Tras un toque dentro del iframe, el primer evento puede ser
      // buffering. No confundirlo con eventos tardíos del intento fallido.
      if(e.data!==3||document.activeElement!==frame||!visible(run))return;
      run.blocked=run.paused=false;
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
       run.player.playVideo();checkGesture();
      }else requestTap();
      return;
     }
     if(e.data===0||e.data===2||(e.data===1&&!run.started))clearStall(run);
     if(e.data===1){
      if(!visible()&&!nativePresentation(run)){pause();return}
      if(!run.started&&!run.intentionalMute&&silent(run.player)){
       if(!run.blocked)requestTap();
       if(alive())run.player.pauseVideo();
       return;
      }
      clearTimeout(run.watchdog);
      clearTimeout(run.kick);
      if(!run.started)presentation.bind(true);
      run.started=true;run.paused=run.blocked=run.ended=false;
      syncEye();
      soundControl(run.silent&&!run.intentionalMute);
      failures.get(k)?.delete(id);
      cb.playing();progress();
      if(alive())run.timer=setInterval(progress,500);
     }else if(e.data===0){run.ended=true;cb.ended()}
     else if(e.data===2||e.data===3){
      if(e.data===2){run.paused=true;syncEye()}
      cb.pause();
      if(e.data===3&&!run.paused)buffering();
     }
    },
    onError(e){
     if(!alive())return;
     if(rollback())return;
     // loadVideoById puede entregar un último error de la pista anterior.
     const actual=youtubeId(e.target?.getVideoUrl?.());
     if(reuse&&actual&&actual!==id)return;
     run.code=[2,5,100,101,150,153].includes(e.data)?e.data:undefined;
     if(e.data===153){
      // Tras probar ambos dominios, ofrecer el enlace externo en vez de
      // volver a presentar como reproducible el mismo video bloqueado.
      if(standard)rememberFailure(v,id,30000);
      return fail(tr('YouTube necesita identificar la página. Prueba abrir Sonexo en tu navegador.','YouTube needs to identify this page. Try opening Sonexo in your browser.'),'identity');
     }
     const message=e.data===101||e.data===150?tr('El canal solo permite ver este video en YouTube. Puedes abrirlo allí o elegir otro.','The channel only allows playback on YouTube. Open it there or choose another video.'):
      tr('No se pudo reproducir este video aquí. Abre YouTube o elige otro enlace.','This video cannot play here. Open YouTube or choose another link.');
     const reason=[101,150].includes(e.data)?'embed':e.data===5?'html5':e.data===100?'missing':'video';
     if([2,5,100,101,150].includes(e.data)){
      rememberFailure(v,id,e.data===5?30000:180000);
      return recover(message,reason,id);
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
     if(alive())whenVisible(run,()=>{soundOn(run.player);run.monitor();run.player.loadVideoById(selection);checkGesture()});
     return;
    }catch{
     if(!alive())return;
     clearWatch(run);removePlayer(run,true);
     return mount(id);
    }
   }
   whenVisible(run,()=>{
    try{
     const opts=new URLSearchParams({enablejsapi:'1',playsinline:'1',autoplay:'1',origin:location.origin,controls:'1'});
     if(transfer){
      opts.set('playsinline',run.fullscreen?'0':'1');
      opts.set('autoplay',run.paused||transfer.muted?'0':'1');
      if(start)opts.set('start',String(start));
     }
     if(run.end)opts.set('end',String(run.end));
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
 // El video pertenece a un iframe de otro origen. Si el navegador ofrece
 // Document PiP, transferir la posición a un visor oficial en esa ventana.
 const presentation=createPictureInPicture({
  active:()=>current,externalUrl,openExternal,
  openWindow:openPip,windowActive:()=>!!pip
 });
 const {guide:showPipGuide}=presentation;
 const eye=$('playerEye'),windowEye=$('youtubeEye'),dock=$('youtubeDock');
 function syncEye(enabled=!!current?.started){
  const away=!!current?.away;
  const label=away?tr('Mostrar video de YouTube','Show YouTube video'):
   current?.paused?tr('Ocultar video de YouTube','Hide YouTube video'):
   presentation.supportsWindow()?tr('Ver YouTube en imagen en imagen','Watch YouTube in Picture-in-Picture'):
   tr('Ocultar y pausar el video de YouTube','Hide and pause the YouTube video');
  for(const button of [eye,windowEye]){
   button.hidden=!enabled;
   button.title=label;
   button.setAttribute('aria-label',label);
   button.setAttribute('aria-expanded',String(!away));
  }
 }
 function bindPip(on){
  presentation.bind(on);
  syncEye(on&&!!current?.started);
 }
 // El visor local permanece montado. Liberar también el espacio para la
 // letra y el mapa, incluidos los márgenes de la miniatura en el teléfono.
 function setAway(run,away){
  if(run!==current||!!run.away===away)return;
  run.away=away;
  if(away){
   run.wasFloating=floatingVideo.active;
   if(run.wasFloating)floatingVideo.set(false);
   eye.focus({preventScroll:true});
  }
  dock.hidden=away;
  if(!away&&run.wasFloating)floatingVideo.set(true);
  syncEye();
 }
 function toggleEye(){
  const run=current;
  if(!run?.started||run.ended||opening)return;
  if(pip)return closePip(true);
  if(run.away){
   setAway(run,false);
   if(run.playOnShow&&visible(run))run.resume();
   run.playOnShow=false;
   return;
  }
  if(presentation.supportsWindow()&&!run.paused)return openPip(false,true);
  run.playOnShow=!run.paused&&playerState(run.player)!==2;
  if(run.playOnShow)pause();
  setAway(run,true);
  if(run.playOnShow&&typeof notify==='function'){
   notify(tr('Video en pausa. Toca el ojo para continuar.','Video paused. Tap the eye to continue.'));
  }
 }
 eye.onclick=windowEye.onclick=toggleEye;
 let pip,opening;
 function nativePresentation(run){
  return document.hidden&&run.started&&
   (run.fullscreen||!!window.HTMLVideoElement?.prototype?.webkitSetPresentationMode);
 }
 function nativePip(run){
  return !!run?.frame&&document.pictureInPictureElement===run.frame;
 }
 function transferVolume(from,to){
  // Un visor puede permitir reproducción pero bloquear el control de volumen.
  try{
   const value=from.getVolume?.();
   if(Number.isFinite(value))to.setVolume?.(value);
   if(silent(from))to.mute?.();
   else if(Number.isFinite(value))to.unMute?.();
  }catch{}
 }
 function closePip(restore=false){
  const state=pip;
  if(!state)return;
  pip=null;
  const {win,run,player}=state;
  clearInterval(state.timer);
  if(state.fromEye)setAway(run,false);
  let seconds=state.start,playing=state.playing;
  if(restore&&state.ready&&run===current)transferVolume(player,run.player);
  try{
   const time=player?.getCurrentTime?.();
   if(state.started&&Number.isFinite(time))seconds=time;
   if(playerState(player)===2)playing=false;
   player?.destroy();
  }catch{}
  if(!win.closed)win.close();
  if(!restore||current!==run||run.id!==state.id)return;
  try{run.player.seekTo(seconds,true)}catch{}
  if(playing&&visible(run))run.resume();
  else{
   run.resumeOnReturn=playing&&document.hidden;
   if(state.fromEye)run.cb.pause();
  }
 }
 async function openPip(automatic=false,fromEye=false){
  const run=current;
  if(pip)return closePip(true);
  if(!run?.started||run.ended||run.blocked||run.recovering||opening||nativePip(run))return;
  if(automatic&&run.paused&&!run.resumeOnReturn)return;
  const id=run.id;
  opening=run;
  let win;
  try{
   win=await window.documentPictureInPicture.requestWindow({width:400,height:225});
   if(run!==current||run.id!==id||run.ended||run.recovering||
      (automatic&&((run.paused&&!run.resumeOnReturn)||!document.hidden&&run.returnedDuringPip))){
    win.close();return;
   }
   const start=Number(run.player.getCurrentTime())||0;
   const playing=!run.paused||run.resumeOnReturn;
   pause();
   const state=pip={win,run,id,start,playing,automatic,fromEye};
   if(fromEye){
    clearInterval(run.timer);
    setAway(run,true);
   }
   const doc=win.document;
   doc.title=run.title;
   doc.body.style.cssText='margin:0;background:#000;color:white;font:14px system-ui;display:grid;place-items:center;height:100dvh';
   doc.body.textContent=tr('Abriendo YouTube…','Opening YouTube…');
   win.addEventListener('pagehide',()=>{if(pip===state)closePip(true)},{once:true});
   const fail=()=>{
    if(pip!==state)return;
    closePip(true);
    if(!automatic&&current===run&&!document.hidden)showPipGuide(run,true);
   };
   const script=doc.createElement('script');
   script.src='https://www.youtube.com/iframe_api';
   script.onerror=fail;
   win.onYouTubeIframeAPIReady=()=>{
    if(pip!==state)return;
    try{
     const frame=doc.createElement('iframe');
     const host=run.standard?'https://www.youtube.com':'https://www.youtube-nocookie.com';
     const opts=new URLSearchParams({enablejsapi:'1',playsinline:'1',controls:'1',origin:location.origin,start:String(Math.floor(start))});
     if(run.end)opts.set('end',String(run.end));
     frame.src=host+'/embed/'+id+'?'+opts;
     frame.title=run.frame.title;
     frame.allow=run.frame.allow;
     frame.referrerPolicy=run.frame.referrerPolicy;
     frame.style.cssText='border:0;width:100%;height:100%;min-width:200px;min-height:200px';
     doc.body.replaceChildren(frame);
     state.player=new win.YT.Player(frame,{host,events:{
      onReady({target}){
       if(pip!==state)return;
       state.ready=true;
       transferVolume(run.player,target);
       if(state.playing)target.playVideo();
      },
      onStateChange({data}){
       if(pip!==state)return;
       if(data===1){
        state.started=state.playing=true;
        if(fromEye){
         run.cb.playing();
         const progress=()=>{
          if(pip!==state)return;
          const seconds=state.player.getCurrentTime(),duration=run.end||state.player.getDuration();
          if(run.end&&seconds>=run.end){
           closePip();
           run.slot?.events?.onStateChange({data:0,target:run.player});
           return;
          }
          if(duration>0&&Number.isFinite(seconds))run.cb.progress(limit(seconds/duration,0,1),duration);
         };
         clearInterval(state.timer);
         progress();
         if(pip===state)state.timer=setInterval(progress,500);
        }
       }
       if(data===2&&state.started){
        state.playing=false;
        clearInterval(state.timer);
        if(fromEye)run.cb.pause();
       }
       if(data===0&&state.started){
        closePip();
        run.slot?.events?.onStateChange({data:0,target:run.player});
       }
      },
      onError:fail
     }});
    }catch{fail()}
   };
   doc.head.append(script);
   win.setTimeout(()=>{if(!state.ready)fail()},14000);
  }catch{
   if(pip&&pip.win===win)closePip(true);
   else win?.close();
   if(!automatic&&run===current)showPipGuide(run,true);
  }finally{opening=null;run.returnedDuringPip=false}
 }
 window.addEventListener?.('pagehide',()=>rememberPosition(current));
 document.addEventListener('visibilitychange',()=>{
  const run=current;
  if(document.hidden)rememberPosition(run);
  if(!run)return;
  clearTimeout(run.hideTimer);
  if(!document.hidden&&opening)opening.returnedDuringPip=true;
  if(pip){
   if(!document.hidden&&pip.automatic)closePip(true);
   return;
  }
  if(document.hidden){
   if(nativePip(run))return;
   // En Safari el sistema gestiona PiP desde el reproductor nativo.
   if(nativePresentation(run))return;
   // Un visor oculto no puede seguir reproduciendo YouTube. Conservar
   // la intención de reproducción si se vuelve a esta misma pantalla.
   const suspend=()=>{
    if(current!==run||!document.hidden||pip||nativePip(run)||!run.player||run.paused)return;
    const resume=run.started&&!run.blocked&&!run.ended;
    pause();
    run.resumeOnReturn=resume;
   };
   // La acción de Media Session puede llegar después de visibilitychange.
   if(run.started&&presentation.supportsWindow())run.hideTimer=setTimeout(suspend,600);
   else suspend();
   return;
  }
  if(run.resumeOnReturn&&visible(run)){
   run.resumeOnReturn=false;
   run.resume();
  }else tryStart(run);
 });
 $('youtubeOpen').onclick=()=>openExternal($('youtubeOpen'));
 $('youtubeSound').onclick=enableSound;
 $('youtubeReplace').onclick=()=>accountPanel('video');
 $('youtubeMove').onclick=()=>floatingVideo.switchSide();
 $('youtubeSize').onclick=minimize;
 $('youtubeMaximize').onclick=maximize;
 $('youtubeClose').onclick=()=>stopSample();
 return {
  play,stop,pause,resumeAudio,seek,getVolume,setVolume,syncEye,assign,search,lastVideo,prepare,cancelPreparation,candidates,cancelCandidates:release,choose,retry,failedIds,openExternal,showForLyrics,
  issue(v){return v?.t&&lastIssue?.key===key(v)?lastIssue:null},
  link(v){const id=idsOf(v)[0];return valid(id)?watch(id):''},
  // Consultar el visor sin iniciar ni interrumpir una reproducción.
  playlistVideo(v){
   if(!v?.t)return '';
   const k=key(v),failed=failedIds(v);
   // Una playlist de YouTube no puede limitar la reproducción a un capítulo.
   const playing=current?.key===k&&!current.recovering&&!current.end?current.id:null;
   return [manual.get(k),playing,...idsOf(v)].find(id=>valid(id)&&!failed.includes(id))||'';
  },
  connect:async()=>true,resume:async()=>true,disconnect:stop,connected:true,
  get buffering(){return current?.stall!=null},
  get floating(){return floatingVideo.active},
  allowPreviewFallback:false,get url(){return current?.id?watch(current.id):''}
 };
})();
