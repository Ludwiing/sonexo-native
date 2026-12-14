// La preferencia se guarda aparte de las sesiones. Una cuenta elegida sigue
// teniendo prioridad, incluso si aún está recuperando su autorización.
const automaticVideo=(()=>{
 let active=read('youtubeAutoplay','on')!=='off',started=false;
 const eligible=()=>!pendingService&&!['apple','spotify'].includes(playbackChoice());
 function enabled(){return started&&active&&eligible()}
 function set(on){active=on;save('youtubeAutoplay',on?'on':'off')}
 function start(chart){
  started=true;
  syncServiceLabels();
  if(!active||currentSample||!cur?.t||pendingService&&read('playService','')!=='youtube')return;
  const initial=renderId,request=sampleRequest;
  // Dar tiempo al ranking para sustituir la copia local antes de abrir el visor.
  function begin(){
   if(!enabled()||initial!==renderId||request!==sampleRequest||currentSample||
      !overlay.hidden||!results.hidden||query.value||query===document.activeElement)return;
   if(document.hidden){document.addEventListener('visibilitychange',begin,{once:true});return}
   followServiceSelection(cur);
  }
  const ranking=Promise.race([chart,new Promise(resolve=>setTimeout(resolve,1250))]);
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
    if(streaming===youtubePlayback)stopSample();
    if(serviceName==='youtube')selectService('');
    syncServiceLabels();accountPanel();return;
   }
   syncServiceLabels();
   if(v?.t){dismiss();if(currentSample?.id===v.id&&queue[position])playAt(position);else playSample(v)}
  };
 }
 return {start,enabled,set,markup,bind};
})();

function syncVideoSize(){
 const compact=$('youtubeDock').classList.contains('compact');
 const button=$('youtubeSize');
 button.title=compact?tr('Maximizar video','Maximize video'):tr('Minimizar video','Minimize video');
 button.setAttribute('aria-label',button.title);
 button.innerHTML=ic(compact?'full':'shrink');
}
$('youtubeDock').classList.toggle('compact',read('youtubeSize','full')==='small');
$('youtubeSize').onclick=()=>{
 const compact=$('youtubeDock').classList.toggle('compact');
 save('youtubeSize',compact?'small':'full');
 syncVideoSize();
};
syncVideoSize();

async function showVideoOptions(v,version){
 const box=$('videoChoices');
 let options=[];
 try{options=await youtubePlayback.candidates(v)}catch{}
 if(version!==panelVersion||box!==$('videoChoices'))return;
 const failed=new Set(youtubePlayback.failedIds(v));
 const current=streaming===youtubePlayback?youtubePlayback.url:'';
 box.innerHTML=options.length?options.map(({id,title,channel,url},i)=>{
  const unavailable=failed.has(id);
  const caption=title||v.title;
  const repeated=options.some((item,j)=>i!==j&&(item.title||v.title)===caption&&item.channel===channel);
  const videoTitle=repeated?caption+' · '+tr('Opción ','Option ')+(i+1):caption;
  if(unavailable)return '<a class="videoOption" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+
   ic('youtube')+'<span><b>'+esc(videoTitle)+'</b><small>'+tr('Abrir en YouTube ↗','Open on YouTube ↗')+'</small></span></a>';
  const note=url===current?tr('Video actual','Current video'):channel||'YouTube';
  return '<button type="button" class="videoOption" data-index="'+i+'">'+
   ic('youtube')+'<span><b>'+esc(videoTitle)+'</b><small>'+esc(note)+'</small></span>'+ic('play')+'</button>';
 }).join(''):'<p class="note">'+tr('Sin más resultados. Puedes pegar un enlace.','No other results. You can paste a link.')+'</p>';
 box.onclick=e=>{
  const b=e.target.closest('button[data-index]');
  if(version!==panelVersion||!b||b.disabled)return;
  const choice=options[Number(b.dataset.index)];
  if(!choice||!youtubePlayback.choose(v,choice.id))return;
  dismiss();
  if(currentSample?.id===v.id&&queue[position])playAt(position,1,false,true);
  else playOnYouTube(v);
 };
}
