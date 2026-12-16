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
 // El selector y el inicio automático comparten el orden, incluso cuando
 // se combinan resultados de búsqueda con referencias del catálogo local.
 function ranked(v){
  const saved=manual.get(key(v))||(valid(v.playlistVideo)?v.playlistVideo:null),row=cached(v),song=videoIdentity(v.artist,v.title);
  const ids=new Set((row?.ids||[]).filter(valid));
  function describe(id){
   const info=row?.details.get(id),fallback=catalogVideoInfo.get(id);
   return {id,title:info?.title||fallback?.title||'',channel:info?.channel||fallback?.channel||''};
  }
  ids.delete(saved);
  const rows=orderVideoCandidates(song,[...ids].map(describe));
  const fallback=catalogVideos(song).filter(id=>valid(id)&&id!==saved&&!ids.has(id));
  rows.push(...orderVideoCandidates(song,fallback.map(describe)));
  if(saved)rows.unshift(describe(saved));
  return rows;
 }
 const idsOf=v=>ranked(v).map(row=>row.id);
 // Una elección guardada sigue teniendo prioridad. Cuando el servicio está
 // configurado, consultar el orden actual incluso para temas del catálogo.
 function needsSearch(v){
  if(cached(v)||manual.has(key(v))||valid(v.playlistVideo))return false;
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
  const rows=ranked(v).map(({id,title,channel})=>({id,title:title||v.title,channel,url:watch(id)}));
  const ids=rows.map(row=>row.id);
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
  cancelNativeWait(run);
  clearInterval(run.timer);clearStall(run);clearTimeout(run.watchdog);clearTimeout(run.kick);
  clearPending(run);
 }
 function removePlayer(run,replacing=false){
  if(run.reserved){
   run.reserved.then(win=>win?.close());
   run.reserved=null;
  }
  if(!replacing||pip?.run)closePip();
  bindPip(false);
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
  if(!next?.t||preparation?.key!==key(next))cancelPreparation();
  discardHandoff();
  const run=current;
  current=null;
  if(!run){closePip();return}
  clearWatch(run);release(run);
  const reuse=next?.t&&!run.fullscreen&&!run.recovering&&!!choice?.standard===run.standard;
  // La ventana visible ya tiene permiso. Al avanzar la cola, desvincular
  // la pista sin cerrar la ventana ni solicitar otro gesto del usuario.
  if(reuse&&pip?.started&&!pip.win.closed&&pip.player.loadVideoById){
   cancelPipStart(pip);
   clearInterval(pip.timer);
   pip.run=null;
   pip.muted=run.intentionalMute;
   pip.playing=pip.started=false;
   if(!run.ended)pip.player.pauseVideo();
   removePlayer(run,true);
   handoff={next:key(next),pip};
  }else{
   closePip();
   if(!reuse||!run.ready||!run.player?.loadVideoById||!visible(run))return removePlayer(run);
   bindPip(false);
   // Conservar el reproductor que el usuario ya autorizó. Si el nuevo ID
   // está resuelto, loadVideoById ocurre en el mismo gesto de selección.
   run.slot.events=null;
   if(!run.ended&&!idsOf(next).length)run.player.pauseVideo();
   handoff={next:key(next),slot:run.slot,player:run.player,frame:run.frame,
    silent:run.silent};
  }
  const saved=handoff;
  queueMicrotask(()=>{if(handoff===saved)discardHandoff()});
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
 function volumePlayer(){
  if(pip?.ready)return pip.run===current&&current?pip.player:null;
  return current?.ready?current.player:null;
 }
 function getVolume(){
  const p=volumePlayer();
  if(!p?.getVolume||!p.setVolume)return;
  if(p.isMuted?.())return 0;
  const value=p.getVolume();
  if(Number.isFinite(value))return limit(value,0,100)/100;
 }
 function setVolume(value){
  const p=volumePlayer();
  if(!p?.setVolume||!Number.isFinite(value))return false;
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
 function loadedId(player){
  try{return youtubeId(player?.getVideoUrl?.())}catch{return ''}
 }
 function pause(automatic=false){
  if(!current)return;
  if(!automatic&&opening?.run===current)opening.cancelled=true;
  cancelNativeWait(current);
  if(pip){
   cancelPipStart(pip);
   pip.blocked=false;
   pip.playing=false;
   pip.suspended=false;
   pip.pauseRequested=true;
   clearTimeout(current.watchdog);
   pip.player?.pauseVideo();
   if(!pip.started)current.cb.pause();
   return;
  }
  if(!automatic&&current.resumeOnReturn){
   current.resumeOnReturn=false;
   clearPending(current);
  }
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
   const player=pip?.started&&pip.run===run?pip.player:run.player;
   time=player?.getCurrentTime?.()??time;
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
  if(!run?.frame||document.hidden||$('youtubeDock').hidden)return false;
  if(!overlay.hidden&&(!floatingVideo.active||floatingVideo.inPlayer))return false;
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
   if(!current||pip.run!==current)return;
   pip.pauseRequested=pip.blocked=false;
   pip.playing=true;
   pip.suspended=!!pip.popupDocument?.hidden;
   if(pip.ready&&!pip.suspended)pip.player.playVideo();
   return;
  }
  if(!visible())return;
  if(current.pending)return tryStart(current);
  if(!current.player?.playVideo)return;
  if(startContinuous(current))return;
  current.resume?.();
 }
 function enableSound(){
  const run=current;
  if(!run||$('youtubeSound').hidden)return;
  if(pip){
   if(!pip.ready||pip.run!==run)return;
   soundOn(pip.player);
   if(!pip.playing)resumeAudio();
   return;
  }
  if(!visible(run)||!run.ready)return;
  if(startContinuous(run,true))return;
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
  if(handoff&&(handoff.next!==k||!handoff.pip&&!visible(handoff)||!window.YT?.Player))discardHandoff();
  const reuse=handoff?.pip?null:handoff;handoff=null;
  // El nuevo intento es dueño del visor desde antes de la consulta.
  // Cerrar o cambiar de canción durante la búsqueda también lo libera.
  const run=current={key:k,standard,title:v.title,cb};
  // Pedir la ventana en el gesto que inicia la escucha. La búsqueda del
  // video y la carga del SDK pueden durar más que el permiso transitorio.
  if(!reuse&&!pip&&continuous()&&!document.hidden&&window.navigator.userActivation?.isActive){
   run.reserved=requestPipWindow().catch(()=>null);
  }
  if(reuse)Object.assign(run,{slot:reuse.slot,frame:reuse.frame,player:reuse.player});
  soundControl(false);
  const failed=failedIds(v);
  const pending=!selected&&needsSearch(v)?find(v,run,failed.slice(0,5)):null;
  // Cargar la API en paralelo con la búsqueda. El visor espera al primer ID
  // válido. Si la pista cambia antes, el rechazo del SDK ya está atendido.
  const loading=pending&&!window.YT?.Player?load():null;
  loading?.catch(()=>{});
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
   try{yt=await (loading||load())}catch(e){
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
   if(pip?.run===run)pip.run=null;
   removePlayer(run,true);
   mount(next);
  }
  function mount(id,previous,transfer){
   if(!transfer)attempts++;
   run.restore=run.pipError=null;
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
   floatingVideo.show();
   // Una ficha que permite escuchar sin salir necesita el visor visible
   // también cuando la reproducción se inicia después de abrir el panel.
   if(!overlay.hidden&&floatingVideo.inPlayer&&overlay.querySelector('[data-panel-video]'))syncPanelVideo();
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
    // En UNSTARTED el visor ya puede devolver la URL y mostrar la portada
    // sin tener el video preparado. Iniciarlo en el mismo iframe y gesto.
    const restart=!run.started&&(state===-1||state==null&&(run.blocked||run.paused));
    const audible=unmute||!run.started||run.blocked;
    run.blocked=run.paused=false;
    if(audible&&(!run.intentionalMute||unmute))soundOn(run.player);
    if(restart&&run.player.loadVideoById){
     try{run.player.loadVideoById(selection)}catch{run.player.playVideo()}
    }else run.player.playVideo();
    if(!alive()||run.blocked||run.paused)return;
    if(!run.started)buffering();
    run.monitor();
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
    const player=pip?.started?pip.player:run.player;
    const d=run.end||player.getDuration(),t=player.getCurrentTime();
    // El SDK descarta endSeconds tras seekTo. Mantener el límite al buscar.
    if(run.end&&t>=run.end){
     if(!run.ended){
      run.ended=true;clearInterval(run.timer);clearStall(run);
      player.pauseVideo();cb.ended();
      if(pip?.run===run)closePip();
     }
     return;
    }
    if(cb.volume){
     try{
      const level=getVolume();
      if(level!==run.level){run.level=level;cb.volume(level)}
     }catch{}
    }
    const muted=silent(player);
    if(run.silent!==muted){
     if(!muted)run.intentionalMute=false;
     run.silent=muted;soundControl(muted&&!run.intentionalMute);
    }
    // El SDK puede informar PLAYING sin decodificar ni un segundo.
    // Vigilar también duraciones desconocidas y bloqueos a mitad de tema.
    if(run.lastTime!==null){
     if(Number.isFinite(t)&&t>run.lastTime+.01){
      run.advanced=true;clearStall(run);
     }else if(!pip)run.monitor();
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
   run.progress=progress;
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
     // Al transferir el video, la pausa tardía del visor original no
     // representa una orden del usuario en la ventana que está sonando.
     if(pip){
      if(e.data===1)run.player.pauseVideo();
      return;
     }
     // No habilitar Play durante la carga del iframe. El SDK todavía
     // no puede aprovechar un toque hasta que llegue onReady.
     if(!run.ready&&!run.started&&(e.data===2||e.data===3))return;
     if(run.blocked&&e.data!==1){
      // Tras un toque dentro del iframe, el primer evento puede ser
      // buffering. No confundirlo con eventos tardíos del intento fallido.
      if(e.data!==3||document.activeElement!==frame||!visible(run))return;
      run.blocked=run.paused=false;
     }
     if(e.data===0&&(!run.started||run.ended))return;
     if(e.data===1&&!run.started){
      const actual=loadedId(e.target);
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
      if(!visible()&&!nativePresentation(run)){
       if(run.nativeWait==null)pause(true);
       return;
      }
      if(!run.started&&!run.intentionalMute&&silent(run.player)){
       if(!run.blocked)requestTap();
       if(alive())run.player.pauseVideo();
       return;
      }
      clearTimeout(run.watchdog);
      clearTimeout(run.kick);
      if(!run.started)bindPip(true);
      run.started=true;run.paused=run.blocked=run.ended=false;
      soundControl(run.silent&&!run.intentionalMute);
      failures.get(k)?.delete(id);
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
     if(rollback())return;
     // loadVideoById puede entregar un último error de la pista anterior.
     const actual=loadedId(e.target);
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
   if(run.reserved){
    const reserved=run.reserved;
    run.reserved=null;
    run.restore=settings=>switchMode(false,settings);
    bindPip(true);
    buffering();
    openPip(false,false,{reserved});
    return;
   }
   if(pip&&!pip.run&&!pip.win.closed){
    // Cuando se cierre la ventana, construir el visor de la página desde
    // la posición actual. Mientras tanto solo existe un visor con video.
    run.restore=settings=>switchMode(false,settings);
    run.intentionalMute=!!pip.muted;
    run.pipError=events.onError;
    pip.run=run;
    pip.id=id;
    pip.start=0;
    pip.pauseRequested=pip.blocked=false;
    pip.playing=true;
    pip.win.document.title=run.title;
    pip.frame.title=frame.title;
    bindPip(true);
    buffering();
    run.watchdog=setTimeout(timedOut,14000);
    try{pip.player.loadVideoById(selection)}catch{closePip(true)}
    return;
   }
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
 const {bind:bindPip,guide:showPipGuide}=presentation;
 const canAutoMini=()=>presentation.desktopChromium()&&typeof window.open==='function';
 const autoMini=()=>canAutoMini()&&read('youtubeAutoMini','off')==='on';
 const canContinue=()=>presentation.desktopChromium()&&presentation.supportsWindow();
 const continuous=()=>canContinue()&&read('youtubeContinuous','off')==='on';
 let pip,opening,pipHintShown=false;
 function requestPipWindow(){
  try{return window.documentPictureInPicture.requestWindow({width:400,height:225})}
  catch(error){return Promise.reject(error)}
 }
 function startContinuous(run,unmute=false){
  if(!run?.ready||run.ended||run.recovering||document.hidden||pip||opening||nativePip(run)||!continuous())return false;
  openPip(false,false,{play:true,unmute});
  return true;
 }
 function setContinuous(enabled){
  save('youtubeContinuous',enabled?'on':'off');
  if(enabled&&current?.started&&!current.paused)startContinuous(current);
  if(!enabled&&opening?.continuous)opening.cancelled=true;
  if(!enabled&&pip?.continuous)closePip(true);
 }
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
 function cancelNativeWait(run){
  clearTimeout(run.nativeWait);
  run.nativeWait=null;
 }
 function cancelPipStart(state){
  if(state.retry!=null)state.win.clearTimeout?.(state.retry);
  if(state.startDeadline!=null)state.win.clearTimeout?.(state.startDeadline);
  state.retry=state.startDeadline=null;
 }
 // El iframe puede quedar preparado o pausado antes del primer PLAYING.
 // Comprobarlo una sola vez en la ventana visible. Después del arranque
 // una pausa pertenece al oyente, incluso si llega enseguida.
 function watchPipStart(state,run,target){
  if(!target.getPlayerState||state.started||state.blocked||!state.playing)return;
  cancelPipStart(state);
  const waiting=()=>pip===state&&state.run===run&&current===run&&!state.started&&!run.ended&&
   !state.blocked&&!state.pauseRequested&&state.playing&&!state.popupDocument?.hidden;
  state.retry=state.win.setTimeout(()=>{
   state.retry=null;
   if(waiting()&&[-1,2,5].includes(playerState(target)))target.playVideo();
  },850);
  // onReady solo confirma la conexión con el SDK. Si YouTube se queda
  // cargando en 0:00, recuperar el visor anterior sin reiniciar la cola.
  state.startDeadline=state.win.setTimeout(()=>{
   state.startDeadline=null;
   if(!waiting()||playerState(target)===1)return;
   closePip(true);
   if(current===run&&!document.hidden&&typeof notify==='function')notify(tr(
    'YouTube no inició el video en la ventana. Volvimos al reproductor de Sonexo.',
    'YouTube did not start in the window. Returned to the Sonexo player.'),5500);
  },14000);
 }
 function closePip(restore=false){
  const state=pip;
  if(!state)return;
  pip=null;
  const {win,run,player}=state;
  cancelPipStart(state);
  clearInterval(state.timer);
  $('youtubePip').setAttribute('aria-pressed','false');
  let seconds=state.start,playing=state.playing||!!state.blocked,volume,muted;
  if(restore&&state.started&&state.ready&&!state.blocked&&run&&run===current){
   if(run.restore){
    try{volume=player.getVolume?.()}catch{}
    muted=silent(player);
   }else transferVolume(player,run.player);
  }
  try{
   const time=player?.getCurrentTime?.();
   if(state.started&&Number.isFinite(time))seconds=time;
   if(state.started&&!state.suspended&&playerState(player)===2)playing=false;
   player?.destroy();
  }catch{}
  if(!win.closed)win.close();
  if(!restore||!run||current!==run||run.id!==state.id)return;
  if(run.restore)return run.restore({seconds:Math.floor(seconds),paused:!playing,volume,muted});
  // Si la ventana no llegó a sonar, el original conserva su búfer y el
  // punto exacto de pausa. Un seek al mismo segundo lo interrumpiría.
  if(state.started){
   let original=state.start;
   try{original=run.player.getCurrentTime()}catch{}
   if(!Number.isFinite(original)||Math.abs(seconds-original)>.35){
    try{run.player.seekTo(seconds,true)}catch{}
   }
  }
  if(playing&&visible(run)){
   run.resume();
   if(state.blocked&&typeof notify==='function')notify(canContinue()&&!continuous()?
    tr('El navegador bloqueó el audio. Activa «Reproducción continua» en Tu música mientras suena la canción.',
       'Your browser blocked audio. Turn on “Continuous playback” in Your music while the song plays.'):
    tr('El navegador bloqueó el audio en la ventana. Revisa el permiso de reproducción automática de Sonexo.',
       'Your browser blocked audio in the window. Check the autoplay permission for Sonexo.'),6500);
  }
  else{
   run.resumeOnReturn=playing;
   run.cb.pause();
   if(playing&&!document.hidden)resumeWhenVisible(run);
  }
 }
 async function openPip(automatic=false,usePopup=false,{reserved,play=false,unmute=false}={}){
  const run=current;
  if(pip)return automatic?undefined:closePip(true);
  if(!run||(!reserved&&!play&&(!run.started||run.blocked))||run.ended||run.recovering||opening?.run===run||nativePip(run))return;
  if(automatic&&run.paused&&!run.resumeOnReturn)return;
  const id=run.id;
  const request=opening={run,automatic,continuous:!!reserved||play};
  const popup=usePopup||(!automatic&&presentation.supportsPopup());
  let win;
  try{
   win=popup?window.open('','_blank','popup,width=480,height=270,resizable=yes'):
    await (reserved||requestPipWindow());
   if(!win||win.closed)throw Error('Window unavailable');
   if(popup){
    win.opener=null;
    // Si el navegador abrió una pestaña en segundo plano, no cargar allí
    // otro reproductor ni interrumpir la ventana que estaba en uso.
    if(automatic&&win.document.hidden){win.close();return}
   }
   if(request.cancelled||opening!==request||run!==current||run.id!==id||run.ended||run.recovering||nativePip(run)||
      (automatic&&run.paused&&!run.resumeOnReturn)){
    win.close();
    if(reserved&&run===current&&run.id===id)run.restore({paused:true});
    return;
   }
   cancelNativeWait(run);
   const position=Number(run.player?.getCurrentTime());
   const start=Number.isFinite(position)?position:run.lastTime||0;
   const playing=play||!run.paused||!!run.resumeOnReturn;
   clearInterval(run.timer);
   // La pausa del visor de origen es interna. Algunos reproductores
   // notifican PAUSED en la propia llamada y otros lo hacen más tarde.
   const state=pip={win,run,id,start,playing,automatic,continuous:request.continuous};
   if(play&&!run.started){
    bindPip(true);
    soundControl(false);
    run.cb.ready?.('Cargando YouTube en la ventana…','Loading YouTube in the window…');
   }
   run.resumeOnReturn=false;
   if(!run.paused){
    clearTimeout(run.kick);clearStall(run);
    run.paused=true;
    run.player?.pauseVideo();
   }
   $('youtubePip').setAttribute('aria-pressed','true');
   const doc=win.document;
   // Inicializar el documento vacío desde Sonexo antes de cargar el SDK.
   // Si conserva about:blank, el navegador omite el origen de la página
   // en el Referer y YouTube rechaza el video con el error 153.
   if(doc.URL==='about:blank'){
    doc.open();
    doc.close();
   }
   if(popup){
    // La visibilidad relevante es la de la ventana que contiene el visor.
    // Un cambio de foco entre ventanas no equivale a minimizar el video.
    state.popupDocument=doc;
    doc.addEventListener('visibilitychange',()=>{
     if(pip!==state||!state.run||!state.playing)return;
     if(doc.hidden){
      state.suspended=true;
      if(state.ready)state.player.pauseVideo();
     }else if(state.suspended){
      state.suspended=false;
      if(state.ready)state.player.playVideo();
     }
    });
   }
   doc.title=run.title;
   doc.body.style.cssText='margin:0;background:#000;color:white;font:14px system-ui;display:grid;place-items:center;height:100dvh';
   win.addEventListener('pagehide',()=>{if(pip===state)closePip(true)},{once:true});
   const fail=()=>{
    if(pip!==state)return;
    const active=state.run;
    closePip(true);
    if(!automatic&&active&&current===active&&!document.hidden)showPipGuide(active,true,popup);
   };
   // El SDK puede entregar un evento de la pista anterior tras loadVideoById.
   const activeTrack=target=>{
    if(pip!==state||!state.run||state.run.recovering||state.run.ended)return;
    const actual=loadedId(target);
    if(!actual||actual===state.id)return state.run;
   };
   function playingInWindow(run,target){
    if(state.pauseRequested){target.pauseVideo();return}
    if(state.popupDocument?.hidden){
     state.suspended=true;
     target.pauseVideo();return;
    }
    cancelPipStart(state);
    clearTimeout(run.watchdog);
    clearInterval(state.timer);
    run.started=true;
    run.blocked=false;
    state.blocked=false;
    state.started=state.playing=true;
    // Reutilizar el PiP confirmado en Chromium. Cerrar al recuperar el
    // foco obligaría a solicitar otro permiso en la siguiente salida.
    if(state.automatic&&!popup&&canContinue()){
     state.automatic=false;
     state.continuous=true;
    }
    if(!run.player||play){
     bindPip(true);
     soundControl(false);
    }
    run.cb.playing();
    if(pip!==state||state.run!==run)return;
    state.timer=setInterval(run.progress,500);
    run.progress();
   }
   const frame=state.frame=doc.createElement('iframe');
   const host=run.standard?'https://www.youtube.com':'https://www.youtube-nocookie.com';
   const opts=new URLSearchParams({enablejsapi:'1',playsinline:'1',controls:'1',origin:location.origin,start:String(Math.floor(start))});
   // Cargar el visor y el SDK en paralelo. El permiso de autoplay ya está
   // delegado en frame.allow. Con silencio intencional, aplicar el volumen
   // en onReady antes de arrancar para evitar una ráfaga de sonido.
   const autoplay=state.playing&&!state.popupDocument?.hidden&&(unmute||!run.intentionalMute&&(!run.player||!silent(run.player)));
   opts.set('autoplay',autoplay?'1':'0');
   if(run.end)opts.set('end',String(run.end));
   frame.src=host+'/embed/'+id+'?'+opts;
   frame.title=run.frame.title;
   frame.allow=run.frame.allow;
   frame.referrerPolicy=run.frame.referrerPolicy||'strict-origin';
   frame.style.cssText='border:0;width:100%;height:100%;min-width:200px;min-height:200px';
   doc.body.replaceChildren(frame);
   const script=doc.createElement('script');
   script.src='https://www.youtube.com/iframe_api';
   script.onerror=fail;
   win.onYouTubeIframeAPIReady=()=>{
    if(pip!==state)return;
    try{
     state.player=new win.YT.Player(frame,{host,events:{
      onReady({target}){
       if(pip!==state)return;
       state.ready=true;
       if(unmute)soundOn(target);
       else if(run.player)transferVolume(run.player,target);
       if(!state.playing||state.pauseRequested){
        if(playerState(target)===1)target.pauseVideo();
        return;
       }
       if(state.popupDocument?.hidden){state.suspended=true;return}
       // El botón de YouTube puede haberse activado antes de cargar el SDK.
       if(state.started)return;
       const status=playerState(target);
       if(status===1){playingInWindow(run,target);return}
       watchPipStart(state,run,target);
       if(status!==3)target.playVideo();
      },
      onStateChange({data,target}){
       const run=activeTrack(target);
       if(!run)return;
       if(data===1)return playingInWindow(run,target);
       if(data===2)state.pauseRequested=false;
       if(data===2&&state.started){
        clearInterval(state.timer);
        if(!state.suspended)state.playing=false;
        run.cb.pause();
       }
       if(data===0&&state.started){
        run.ended=true;
        run.cb.ended();
        if(state.run===run&&pip===state)closePip();
       }
      },
      onAutoplayBlocked(event){
       const run=activeTrack(event?.target);
       // Un bloqueo del arranque inicial no es una pausa manual. Si el
       // navegador exige permiso, conservar la intención al volver a Sonexo.
       if(!run||state.started||!state.playing||state.pauseRequested)return;
       // autoplay=1 puede fallar durante la carga del iframe. Dejar que
       // onReady haga su única solicitud con el visor ya preparado.
       if(!state.ready)return;
       cancelPipStart(state);
       clearTimeout(run.watchdog);
       state.blocked=true;
       state.playing=false;
       if(!document.hidden&&visible(run)){
        // Si la transferencia manual falla, volver a la sesión que ya
        // tenía sonido en la página, sin dejar una ventana en pausa.
        closePip(true);
        return;
       }
       run.cb.pause();
      },
      onError(event){
       const run=activeTrack(event?.target);
       if(!run)return;
       if(run.pipError)return run.pipError(event);
       fail();
      }
     }});
    }catch{fail()}
   };
   doc.head.append(script);
   win.setTimeout(()=>{if(!state.ready)fail()},14000);
  }catch{
   if(pip&&pip.win===win)closePip(true);
   else{
    win?.close();
    if(run!==current||run.id!==id)return;
    if(reserved)return run.restore({paused:!!request.cancelled});
    if(play&&!request.cancelled&&visible(run)&&(run.paused||run.blocked||!run.started||unmute))return run.resume(unmute);
   }
   if(!automatic&&!play&&!reserved&&run===current)showPipGuide(run,true,popup);
  }finally{if(opening===request)opening=null}
 }
 function resumeWhenVisible(run){
  if(run.pending)return tryStart(run);
  whenVisible(run,()=>{
   if(!run.resumeOnReturn||run.ended||pip)return;
   run.resumeOnReturn=false;
   run.resume();
   if(!pipHintShown&&typeof notify==='function'){
    pipHintShown=true;
    notify(canAutoMini()?
     (autoMini()?tr('Permite las ventanas emergentes de Sonexo para abrir la miniventana al salir.',
                     'Allow pop-ups for Sonexo to open the mini window when you leave.'):
      tr('Para seguir escuchando, pulsa «Seguir al minimizar» antes de salir o activa «Miniventana automática» en Tu música.',
         'Choose “Play when minimized” before leaving, or enable “Automatic mini window” in Your music.')):
     presentation.desktopFirefox()&&document.pictureInPictureEnabled?
     tr('En los ajustes de Firefox, activa Imagen en imagen al cambiar de pestaña. Para minimizar, abre PiP antes de salir.',
        'In Firefox settings, enable Picture-in-Picture when switching tabs. To minimize, open PiP before leaving.'):
     presentation.supportsPopup()?
     tr('Antes de cambiar de pestaña, pulsa «Abrir miniventana» y déjala visible.',
        'Before switching tabs, choose “Open mini window” and keep it visible.'):
     presentation.supportsWindow()?
     tr('Antes de cambiar de pestaña, pulsa «Seguir al minimizar» para dejar el video siempre visible.',
        'Choose “Play when minimized” before switching tabs to keep the video on top.'):
     tr('Para seguir viendo el video al cambiar de app, pulsa «Imagen en imagen» antes de salir.',
        'To keep watching when switching apps, choose Picture-in-Picture before leaving.'),5000);
   }
  });
 }
 window.addEventListener?.('pagehide',()=>{
  rememberPosition(current);
  if(current)cancelNativeWait(current);
  if(opening?.automatic)opening=null;
  if(pip?.popupDocument)closePip();
 });
 // Firefox también marca visible la página original al abrir Document
 // PiP. Esperar el foco de Sonexo para distinguirlo de un regreso real.
 window.addEventListener?.('focus',()=>{
  if(document.hidden||!presentation.desktopFirefox())return;
  if(pip?.automatic)closePip(true);
  else if(opening?.automatic){
   opening=null;
   if(current?.resumeOnReturn)resumeWhenVisible(current);
  }
 });
 document.addEventListener('visibilitychange',()=>{
  const run=current;
  if(document.hidden)rememberPosition(run);
  if(!run)return;
  cancelNativeWait(run);
  if(!document.hidden&&(opening?.automatic||pip?.automatic)&&
     presentation.desktopFirefox()&&document.hasFocus?.()===false)return;
  if(!document.hidden&&opening?.automatic)opening=null;
  if(pip){
   if(!document.hidden&&pip.automatic)closePip(true);
   return;
  }
  if(document.hidden){
   if(nativePip(run))return;
   // En Safari el sistema gestiona PiP desde el reproductor nativo.
   if(nativePresentation(run))return;
   if(!run.player||run.paused)return;
   const resume=run.started&&!run.blocked&&!run.ended;
   function moveOrPause(useFallback=false){
    run.nativeWait=null;
    if(current!==run||pip||!document.hidden||nativePip(run)||run.ended||run.paused)return;
    if(useFallback){
     if(!opening&&autoMini())openPip(true,true);
     if(pip||current!==run||run.paused)return;
    }else if(resume&&presentation.supportsWindow())openPip(true);
    pause(true);
    run.resumeOnReturn=resume;
   }
   if(resume&&presentation.desktopChromium()&&(presentation.supportsWindow()||autoMini())){
    // En Chromium la acción de Media Session puede llegar después de
    // visibilitychange. Pedir PiP de inmediato y conservar PLAYING hasta
    // que haya destino, o hasta que termine esta breve espera acotada.
    run.nativeWait=setTimeout(()=>moveOrPause(true),500);
    if(presentation.supportsWindow())openPip(true);
   }else if(resume&&presentation.desktopFirefox()&&document.pictureInPictureEnabled){
    // Firefox necesita el visor en marcha para transferir el mismo video
    // a su PiP nativo. Al conseguirlo vuelve a marcar la página visible.
    run.nativeWait=setTimeout(moveOrPause,850);
   }else moveOrPause();
   return;
  }
  if(run.resumeOnReturn)resumeWhenVisible(run);
  else tryStart(run);
 });
 $('youtubeOpen').onclick=()=>openExternal($('youtubeOpen'));
 $('youtubeSound').onclick=enableSound;
 $('youtubeReplace').onclick=()=>accountPanel('video');
 $('youtubeMove').onclick=()=>floatingVideo.switchSide();
 $('youtubeSize').onclick=minimize;
 $('youtubeMaximize').onclick=maximize;
 $('youtubeClose').onclick=()=>stopSample();
 return {
  play,stop,pause,resumeAudio,seek,getVolume,setVolume,assign,search,lastVideo,prepare,cancelPreparation,candidates,cancelCandidates:release,choose,retry,failedIds,openExternal,showForLyrics,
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
  get reloadPlaying(){
   if(pip)return pip.playing;
   return !!(current?.started&&!current.ended&&(current.resumeOnReturn||!current.paused&&!current.blocked));
  },
  get buffering(){return current?.stall!=null},
  get supportsAutoMini(){return canAutoMini()},
  get supportsContinuous(){return canContinue()},
  setContinuous,
  get supportsPopup(){return presentation.supportsPopup()},
  get supportsPipWindow(){return presentation.supportsWindow()},
  get floating(){return floatingVideo.active},
  allowPreviewFallback:false,get url(){return current?.id?watch(current.id):''}
 };
})();
