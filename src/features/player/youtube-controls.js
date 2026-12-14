// La preferencia se guarda aparte de las sesiones. Una cuenta elegida sigue
// teniendo prioridad, incluso si aún está recuperando su autorización.
const automaticVideo=(()=>{
 let active=read('youtubeAutoplay','on')!=='off',started=false;
 const eligible=()=>!pendingService&&!['apple','spotify'].includes(playbackChoice());
 function enabled(){return started&&active&&eligible()}
 function set(on){active=on;save('youtubeAutoplay',on?'on':'off')}
 function start(chart,playInitial=true){
  started=true;
  syncServiceLabels();
  if(!playInitial||!active||currentSample||!cur?.t)return;
  const initial=renderId,request=sampleRequest;
  // Dar tiempo al ranking para sustituir la copia local antes de abrir el visor.
  function begin(){
   if(!active||initial!==renderId||request!==sampleRequest||currentSample||
      !overlay.hidden||!results.hidden||query.value||query===document.activeElement)return;
   if(document.hidden){document.addEventListener('visibilitychange',begin,{once:true});return}
   if(enabled())followServiceSelection(cur);
   else if(!pendingService&&['apple','spotify'].includes(playbackChoice()))playSample(cur);
  }
  const ranking=Promise.race([chart,new Promise(resolve=>setTimeout(resolve,180))]);
  return Promise.allSettled([ranking,pendingService]).then(begin);
 }
 function markup(){
  if(!eligible())return '';
  return '<label class="videoPreference"><span><b>'+tr('YouTube automático','YouTube autoplay')+
   '</b><small>'+tr('Reproducir al elegir una canción en el mapa','Play when selecting a song on the map')+
   '</small></span><input type="checkbox" role="switch" id="youtubeAutoplay"'+(active?' checked':'')+'></label>';
 }
 function bind(v){
  const button=$('youtubeAutoplay');
  if(!button)return;
  button.onchange=()=>{
   const on=button.checked;
   set(on);
   if(!on){
    if(streaming===youtubePlayback||awaitingVideo)stopSample();
    if(serviceName==='youtube')selectService('');
    syncServiceLabels();accountPanel();return;
   }
   syncServiceLabels();
   if(v?.t){dismiss();if(currentSample?.id===v.id&&queue[position])playAt(position);else playSample(v)}
  };
 }
 return {start,enabled,set,markup,bind};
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
  function label(b,row,i){
   const detail=row.channel&&rows.filter(other=>other.channel===row.channel).length===1?row.channel:
    row.title!==v.title?row.title:'';
   const name=detail?(i+1)+' · '+detail:tr('Opción ','Option ')+(i+1);
   b.querySelector('span').textContent=name;
   b.title=name+' · '+row.title;
   b.setAttribute('aria-label',(row.id===id?tr('Video actual','Current video'):tr('Reproducir','Play'))+' · '+b.title);
  }
  const tip=tr('Continuar desde aquí en la app de YouTube. El segundo plano requiere Premium.',
   'Continue from here in the YouTube app. Background play requires Premium.');
  box.innerHTML='<a class="youtubeBackground" href="'+esc(youtubePlayback.url)+'" target="_blank" rel="noopener noreferrer" title="'+tip+
   '" aria-label="'+tip+'">'+tr('Segundo plano ↗','Background play ↗')+'</a>'+
   rows.map((row,i)=>'<button type="button" data-option="'+i+'" aria-pressed="'+(row.id===id)+'">'+
   ic(row.id===id?'youtube':'play')+'<span></span></button>').join('')+
   '<a href="'+esc(youtubePlayback.search(v))+'" target="_blank" rel="noopener noreferrer">'+tr('Buscar ↗','Search ↗')+'</a>';
  const buttons=box.querySelectorAll('button');
  buttons.forEach((b,i)=>label(b,rows[i],i));
  // Mantener visible la opción elegida también en la franja estrecha.
  const picked=buttons[rows.findIndex(row=>row.id===id)];
  box.scrollLeft=picked?Math.max(0,picked.offsetLeft-(box.clientWidth-picked.offsetWidth)/2):0;
  box.onclick=e=>{
   if(currentSample!==v||streaming!==youtubePlayback||!queue[position])return;
   const link=e.target.closest('a');
   if(link){
    if(link.classList.contains('youtubeBackground'))youtubePlayback.openExternal(link);
    else youtubePlayback.pause();
    return;
   }
   const button=e.target.closest('button[data-option]');
   if(!button)return;
   const choice=rows[Number(button.dataset.option)];
   if(choice?.id===id){if(!isRunning())youtubePlayback.resumeAudio();return}
   if(choice&&youtubePlayback.choose(v,choice.id))playAt(position,1,false,true);
  };
 }
 function show(v,rows,id){
  current={v,rows,id};
  render();
 }
 return {show,offer,closeOffer,focusOffer,translate:render};
})();
