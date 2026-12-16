// La preferencia se guarda aparte de las sesiones. Una cuenta elegida sigue
// teniendo prioridad, incluso si aún está recuperando su autorización.
const automaticVideo=(()=>{
 let active=read('youtubeAutoplay','on')!=='off',started=false;
 const eligible=()=>!pendingService&&!['apple','spotify'].includes(playbackChoice());
 function enabled(){return started&&active&&eligible()}
 function set(on){active=on;save('youtubeAutoplay',on?'on':'off')}
 function start(){
  started=true;
  syncServiceLabels();
  if(!currentSample)syncPlayer();
 }
 async function playHome(){
  if(!active||currentSample||!cur?.t)return;
  const initial=renderId,request=sampleRequest;
  // También YouTube puede tener una sesión pendiente al abrir la app.
  if(pendingService)await pendingService;
  function play(){
   if(!enabled()||request!==sampleRequest||initial!==renderId||currentSample||
      document.hidden||navigator.onLine===false||!overlay.hidden||!results.hidden||
      query.value||myOrbit.active)return;
   playSample(cur);
  }
  if(document.hidden)document.addEventListener('visibilitychange',play,{once:true});
  else play();
 }
 function markup(){
  if(!eligible())return '';
  const continuous=typeof youtubePlayback!=='undefined'&&youtubePlayback.supportsContinuous?
   '<label class="videoPreference"><span><b>'+tr('Reproducción continua','Continuous playback')+
   '</b><small>'+tr('Mantén YouTube en una ventana visible al cambiar de pestaña y al volver. Se abre ahora si ya suena o al pulsar Play.',
    'Keep YouTube in a visible window when switching tabs and returning. Opens now if playing or when you press Play.')+
   '</small></span><input type="checkbox" role="switch" id="youtubeContinuous"'+(read('youtubeContinuous','off')==='on'?' checked':'')+'></label>':'';
  const mini=typeof youtubePlayback!=='undefined'&&youtubePlayback.supportsAutoMini?
   '<label class="videoPreference"><span><b>'+tr('Miniventana automática','Automatic mini window')+
   '</b><small>'+tr('Si el navegador rechaza PiP al salir, abrir una ventana normal con el video. Permite las ventanas emergentes para Sonexo.',
    'If your browser blocks PiP when you leave, open the video in a regular window. Allow pop-ups for Sonexo.')+
   '</small></span><input type="checkbox" role="switch" id="youtubeAutoMini"'+(read('youtubeAutoMini','off')==='on'?' checked':'')+'></label>':'';
  return '<label class="videoPreference"><span><b>'+tr('YouTube automático','YouTube autoplay')+
   '</b><small>'+tr('Reproducir al abrir Sonexo y al cambiar de canción','Play when Sonexo opens and when you change songs')+
   '</small></span><input type="checkbox" role="switch" id="youtubeAutoplay"'+(active?' checked':'')+'></label>'+continuous+mini;
 }
 function bind(v){
  const continuous=$('youtubeContinuous');
  if(continuous)continuous.onchange=()=>youtubePlayback.setContinuous(continuous.checked);
  const mini=$('youtubeAutoMini');
  if(mini)mini.onchange=()=>save('youtubeAutoMini',mini.checked?'on':'off');
  const button=$('youtubeAutoplay');
  if(!button)return;
  button.onchange=()=>{
   const on=button.checked;
   set(on);
   if(!currentSample)syncPlayer();
   if(!on){
    if(streaming===youtubePlayback||awaitingVideo)stopSample();
    if(serviceName==='youtube')selectService('');
    syncServiceLabels();accountPanel();return;
   }
   syncServiceLabels();
   if(v?.t){dismiss();if(currentSample?.id===v.id&&queue[position]&&isRunning())playAt(position)}
  };
 }
 return {start,playHome,enabled,set,markup,bind};
})();

async function showVideoOptions(v,version,offer,refresh=false){
 const box=offer?$('youtubeFrame'):$('videoChoices');
 const valid=()=>offer?!offer.closed&&currentSample===v&&version===offer.version:
  version===panelVersion&&box===$('videoChoices');
 if(!valid())return;
 const issue=offer?.issue||youtubePlayback.issue?.(v);
 const standard=issue?.id&&!issue.standard&&!['embed','missing','video'].includes(issue.reason);
 const retryLabel=standard?tr('Reintentar con YouTube estándar','Retry with standard YouTube'):tr('Volver a buscar','Search again');
 function start(){
  if(!offer)dismiss();
  if(currentSample?.id===v.id&&queue[position])playAt(position,1,false,true);
  else playOnYouTube(v);
 }
 box.innerHTML='<p class="note">'+tr('Buscando videos…','Finding videos…')+'</p>';
 box.onclick=null;
 let options=[];
 try{options=await youtubePlayback.candidates(v,offer,refresh,!offer)}catch{}
 if(!valid())return;
 const failed=new Set(youtubePlayback.failedIds(v));
 const first=options.find(row=>!failed.has(row.id));
 const choices=!!first;
 // Un reintento explícito usa la primera opción disponible.
 const emptySearch=!issue?.id&&['lookup','noMatch'].includes(issue?.reason);
 if(refresh&&offer&&(emptySearch||failed.size)&&first&&youtubePlayback.choose(v,first.id)){
  start();return;
 }
 const heading=offer&&choices?'<b>'+tr('Elige un video','Choose a video')+'</b>':'';
 const warning=emptySearch&&choices?heading:issue?'<div class="videoReason">'+heading+'<p>'+esc(videoFailureText(issue))+'</p>'+
  '<button type="button" class="chip" data-video-retry>'+retryLabel+'</button></div>':'';
 // Mostrar primero los videos que se pueden probar en el reproductor.
 const order=new Map(options.map((row,i)=>[row.id,i+1]));
 options=options.slice().sort((a,b)=>Number(failed.has(a.id))-Number(failed.has(b.id)));
 const current=streaming===youtubePlayback?youtubePlayback.url:'';
 box.scrollTop=0;
 const count=options.length;
 const label=count&&!offer?'<p class="optionCount">'+count+tr(count===1?' video disponible':' videos encontrados',count===1?' video available':' videos found')+'</p>':'';
 box.innerHTML=warning+label+(options.length?options.map(({id,title,channel,url},i)=>{
  const unavailable=failed.has(id);
  const caption=title||v.title;
  const repeated=options.some((item,j)=>i!==j&&(item.title||v.title)===caption&&item.channel===channel);
  const videoTitle=repeated?caption+' · '+tr('Opción ','Option ')+order.get(id):caption;
  if(unavailable)return '<a class="videoOption" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+
   ic('youtube')+'<span><b>'+esc(videoTitle)+'</b><small>'+(channel?esc(channel)+' · ':'')+tr('Abrir en YouTube ↗','Open on YouTube ↗')+'</small></span></a>';
  const note=url===current?tr('Video actual','Current video'):channel||'YouTube';
  return '<button type="button" class="videoOption" data-index="'+i+'">'+
   ic('youtube')+'<span><b>'+esc(videoTitle)+'</b><small>'+esc(note)+'</small></span>'+ic('play')+'</button>';
 }).join(''):'<p class="note">'+(offer?
  tr('Busca en YouTube y pega el enlace en «Otro video».','Search YouTube and paste the link under “Change video”.'):
  tr('Busca en YouTube y pega el enlace para verlo aquí.','Search YouTube and paste a video link to play it here.'))+'</p>');
 box.onclick=e=>{
  if(!valid())return;
  if(issue&&e.target.closest('[data-video-retry]')){
   if(!youtubePlayback.retry(v))return;
   if(standard)start();
   else showVideoOptions(v,version,offer,true);
   return;
  }
  const b=e.target.closest('button[data-index]');
  if(!b||b.disabled)return;
  const choice=options[Number(b.dataset.index)];
  if(!choice||!youtubePlayback.choose(v,choice.id))return;
  start();
 };
}

// Al fallar, usar el espacio del visor sin cerrar la letra ni cambiar la cola.
const videoList=(()=>{
 let current,pending;
 function closeOffer(){
  if(!pending)return;
  pending.closed=true;
  youtubePlayback.cancelCandidates(pending);
  pending=null;
  $('youtubeDock').hidden=true;
  $('youtubeSize').hidden=false;
  const box=$('youtubeFrame');
  box.classList.remove('videoChoices');
  box.removeAttribute('aria-live');
  box.onclick=null;box.replaceChildren();
  const link=$('youtubeOpen');
  link.textContent='YouTube ↗';
  link.title=tr('Continuar en YouTube desde aquí','Continue on YouTube from here');
  link.setAttribute('aria-label',link.title);
 }
 function renderOffer(){
  const link=$('youtubeOpen');
  link.href=youtubePlayback.search(pending.v);
  link.textContent=tr('Buscar en YouTube ↗','Search YouTube ↗');
  link.title=link.textContent;
  link.setAttribute('aria-label',link.title);
  return showVideoOptions(pending.v,++pending.version,pending);
 }
 function offer(v,issue){
  closeOffer();
  current=null;
  pending={v,issue,version:0};
  $('youtubeSize').hidden=true;
  $('youtubeDock').hidden=false;
  const box=$('youtubeFrame');
  box.classList.add('videoChoices');
  box.setAttribute('aria-live','polite');
  return renderOffer();
 }
 function focusOffer(){
  if(!pending)return;
  const first=$('youtubeFrame').querySelector('button[data-index]');
  (first||$('youtubeOpen')).focus();
 }
 function render(){
  if(pending)return renderOffer();
  const box=$('youtubeOptions');
  if(!current||streaming!==youtubePlayback||currentSample!==current.v)return;
  const {v,rows,id}=current;
  box.hidden=false;
  // Un selector nativo conserva los títulos completos y las diez opciones
  // incluso en un teléfono, sin desplazar ni tapar el iframe.
  const currentIndex=rows.findIndex(row=>row.id===id);
  const label=tr('Video ','Video ')+(currentIndex+1)+' / '+rows.length;
  const picker=rows.length?'<label class="videoPicker">'+ic('youtube')+'<span>'+label+'</span>'+ic('next')+
   '<select aria-label="'+tr('Elegir video','Choose video')+'">'+rows.map((row,i)=>{
    const detail=[row.title||v.title,row.channel].filter(Boolean).join(' · ');
    return '<option value="'+i+'"'+(row.id===id?' selected':'')+'>'+(i+1)+' · '+esc(detail)+'</option>';
   }).join('')+'</select></label>':'';
  const tip=tr('Continuar desde aquí en la app de YouTube. El segundo plano requiere Premium.',
   'Continue from here in the YouTube app. Background play requires Premium.');
  // El enlace del reloj sigue disponible para abrir YouTube. Cuando hay
  // ventana flotante, el gesto aquí mantiene al oyente en la cola de Sonexo.
  const popup=youtubePlayback.supportsPopup;
  const action=popup?tr('Abrir miniventana','Open mini window'):tr('Seguir al minimizar','Play when minimized');
  const title=popup?tr('Mantén la miniventana visible al cambiar de pestaña','Keep the mini window visible when switching tabs'):
   tr('Imagen en imagen','Picture-in-Picture');
  if(popup){
   const button=$('youtubePip');
   button.title=title;
   button.setAttribute('aria-label',action);
   const label=button.querySelector('span');
   if(label)label.textContent=action;
  }
  const background=youtubePlayback.supportsPipWindow||popup?
   '<button class="youtubeBackground" id="youtubeMinimize" title="'+title+'">'+
    ic('shrink')+'<span>'+action+'</span>'+
    '<span>'+tr('Volver al reproductor','Return to player')+'</span></button>':
   '<a class="youtubeBackground" href="'+esc(youtubePlayback.url)+'" target="_blank" rel="noopener noreferrer" title="'+tip+
    '" aria-label="'+tip+'">'+ic('share')+'<span>'+tr('Segundo plano ↗','Background play ↗')+'</span></a>';
  box.innerHTML=background+picker;
  box.onchange=e=>{
   if(currentSample!==v||streaming!==youtubePlayback||!queue[position])return;
   const choice=rows[Number(e.target.value)];
   if(choice&&choice.id!==id&&youtubePlayback.choose(v,choice.id))playAt(position,1,false,true);
  };
  box.onclick=e=>{
   if(currentSample!==v||streaming!==youtubePlayback||!queue[position])return;
   if(e.target.closest('#youtubeMinimize'))return $('youtubePip').click();
   const link=e.target.closest('a.youtubeBackground');
   if(link)youtubePlayback.openExternal(link);
  };
 }
 function show(v,rows,id){
  current={v,rows,id};
  render();
 }
 return {show,offer,closeOffer,focusOffer,translate:render};
})();
