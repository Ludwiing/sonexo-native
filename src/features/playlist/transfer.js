function downloadList(data){
 const file=new Blob([mixText(data)+'\n'],{type:'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(file),a=document.createElement('a');
 a.href=url;a.download=(clean(data.title)||'sonexo')+'.txt';
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function copyList(data){
 try{await navigator.clipboard.writeText(mixText(data));notify(tr('Lista copiada. Pégala en la opción de texto de Soundiiz.','Playlist copied. Paste it into the text import option in Soundiiz.'))}
 catch{
  const field=$('copyText');if(!field)return;
  field.hidden=false;field.value=mixText(data);field.focus();field.select();
  notify(tr('Copia el texto seleccionado.','Copy the selected text.'));
 }
}
function soundiizOptions(name,configured){
 const youtube=name==='YouTube';
 const steps=youtube?tr(
  '<p>Copia las canciones o descarga el TXT. En Soundiiz, elige <b>Importar playlist</b>, pega el texto o sube el archivo y selecciona <b>YouTube</b> o <b>YouTube Music</b>.</p>',
  '<p>Copy the songs or download the TXT file. In Soundiiz, choose <b>Import playlist</b>, paste the text or upload the file and select <b>YouTube</b> or <b>YouTube Music</b>.</p>'):
  '<ol><li>'+tr('Copia la lista o descarga el archivo de texto.','Copy the playlist or download the text file.')+'</li><li>'+tr('En Soundiiz elige ','In Soundiiz, choose ')+'<b>'+tr('Importar playlist','Import playlist')+'</b>'+tr(' y pega el texto o sube el archivo.',' and paste the text or upload the file.')+'</li><li>'+tr('Revisa las canciones y elige ','Review the songs and choose ')+'<b>'+name+'</b>'+tr(' como destino. Conecta tu cuenta para terminar.',' as the destination. Connect your account to finish.')+'</li></ol>';
 return '<h3>'+tr('Transferir con Soundiiz','Transfer with Soundiiz')+'</h3>'+
 steps+
 '<div class="exportBtns"><button class="chip" id="copyList">'+ic('copy')+tr('Copiar lista','Copy playlist')+'</button><button class="chip" id="downloadList">'+ic('download')+tr('Archivo TXT','TXT file')+'</button></div><textarea hidden id="copyText" readonly aria-label="'+tr('Canciones para copiar','Songs to copy')+'"></textarea>'+
 '<a class="'+(configured?'chip':'primary')+'" href="https://soundiiz.com/webapp" rel="noreferrer noopener" target="_blank">'+tr('Abrir Soundiiz ↗','Open Soundiiz ↗')+'</a>'+
 '<p class="note">'+tr('Solo se transfiere la lista de títulos y artistas. La disponibilidad puede variar según tu región.','Only song titles and artist names are transferred. Availability varies by region.')+'</p>';
}
function showTransfer(service,data,original){
 const apple=service==='apple',youtube=service==='youtube';
 const name=youtube?'YouTube':apple?'Apple Music':'Spotify';
 const configured=!!(youtube?services.youtubeClientId:apple?services.appleToken:services.spotifyId);
 const direct=youtube?youtubeActions(configured):configured?
  '<button class="primary" id="transferDirect">'+tr('Crear playlist privada en ','Create a private playlist on ')+name+'</button><p>'+tr('Autoriza tu cuenta para buscar las canciones y guardar las coincidencias.','Authorize your account to find songs and save the matches.')+'</p>':'';
 const detail='<div class="instructions transfer"><h3>'+esc(data.title)+'</h3><p>'+mixCount(data.tracks.length)+tr(' para ',' for ')+name+'</p>'+
  direct+'<div role="status" id="exportResult"></div><div id="manualTransfer">'+soundiizOptions(name,configured)+'</div>'+
 '<button id="backToMix" class="smallLink">'+tr('Volver a mi playlist','Back to my playlist')+'</button></div>';
 showPanel(tr('Enviar a ','Send to ')+name,'mix',detail);
 $('copyList').onclick=()=>copyList(data);$('downloadList').onclick=()=>downloadList(data);
 $('backToMix').onclick=()=>{const list=original||savedMix();if(list)showMix(list);else dismiss()};
 const current=panelVersion,active=()=>panelVersion===current;
 const update=ev=>{if(active())transferReport(ev);else if(ev.status!=='progress')notify(ev.message,5000)};
 if(youtube){
  bindYouTubeTransfer({title:data.title,tracks:original.tracks.slice()},active,update);
  return;
 }
 if(!configured){
  if(apple&&services.appleServer){
   refreshAppleService().then(ok=>{if(ok&&active())showTransfer(service,data,original)});
  }
  return;
 }
 if(apple)appleExport.prepare(services.appleToken);
 $('transferDirect').onclick=()=>{
  $('transferDirect').disabled=true;
  if(apple)appleExport.start(data,services.appleToken,update);
  else spotifyExport.start(data,services.spotifyId,update);
 };
}
function transferReport(ev){
 const el=$('exportResult');
 if(!el){notify(ev.message,4800);return}
 el.textContent=ev.message;
 if(ev.url&&/^https:\/\/(music\.apple\.com|open\.spotify\.com)\//.test(ev.url))el.insertAdjacentHTML('beforeend',' '+anchor(ev.url,tr('Abrir playlist ↗','Open playlist ↗')));
 if(ev.playlistId&&/^[\w-]{1,128}$/.test(ev.playlistId)){
  $('youtubeAuth').hidden=true;
  $('youtubeQueue').hidden=true;
  $('manualTransfer').hidden=!ev.skipped?.length;
  el.insertAdjacentHTML('beforeend','<div class="youtubeLinks">'+
   anchor('https://www.youtube.com/playlist?list='+ev.playlistId,'YouTube ↗')+
   anchor('https://music.youtube.com/playlist?list='+ev.playlistId,'YouTube Music ↗')+'</div>'+
   '<small>'+tr('YouTube Music solo muestra los videos que reconoce como música.','YouTube Music only shows videos it recognizes as music.')+'</small>'+
   skippedSongs(ev.skipped));
 }
 if($('transferDirect'))$('transferDirect').disabled=ev.status!=='error'||!!ev.url||!!ev.playlistId;
}
function resumeTransfer(){
 let shown=false;
 spotifyExport.resume((ev,data)=>{
  if(!shown&&data){showTransfer('spotify',data);shown=true}
  transferReport(ev);
 });
}

function youtubeActions(configured){
 const save=configured?
  '<div id="youtubeAuth"><button class="primary" id="transferDirect" disabled>'+ic('youtube')+tr('Crear playlist privada','Create private playlist')+'</button>'+
  '<p class="note">'+tr('Elige tu cuenta de Google y autoriza a Sonexo a buscar videos y guardar esta playlist en YouTube.',
    'Choose your Google account and allow Sonexo to find videos and save this playlist on YouTube.')+'</p></div>':'';
 return save+'<div id="youtubeQueue" role="status">'+(configured?
  '<button class="smallLink" id="prepareQueue">'+tr('Preparar una cola temporal','Prepare a temporary queue')+'</button>':'')+'</div>';
}
function skippedSongs(songs){
 if(!songs?.length)return '';
 return '<details class="skippedSongs"><summary>'+tr('Sin añadir','Not added')+' · '+songs.length+
  '</summary><ul>'+songs.map(v=>'<li>'+esc(v.title)+' · '+esc(v.artist)+'</li>').join('')+'</ul></details>';
}
function bindYouTubeTransfer(list,active,update){
 const queue=$('youtubeQueue'),direct=$('transferDirect');
 async function prepareQueue(){
  try{
   const progress=(done,n)=>{queue.textContent=tr('Buscando videos · ','Finding videos · ')+done+' / '+n};
   const {ids,skipped}=await youtubeExport.queue(list.tracks,progress,active);
   if(!active())return;
   if(!ids.length){
    queue.textContent=tr('No encontramos videos para la cola. Puedes importar los títulos con Soundiiz.',
                         'No videos found for this queue. You can import the titles with Soundiiz.');
    return;
   }
   // El enlace solo se abre al tocarlo. Una cola temporal no guarda una
   // playlist privada en la cuenta del oyente.
   const url=queueUrl(ids);
   queue.innerHTML='<a class="'+(direct?'chip':'primary')+'" href="'+safeUrl(url)+'" target="_blank" rel="noopener noreferrer">'+
    ic('youtube')+tr('Abrir en YouTube ↗','Open in YouTube ↗')+'</a>'+
    '<small>'+ids.length+' / '+list.tracks.length+tr(' en la cola temporal. No se guarda en tu cuenta.',
    ' in the temporary queue. It won’t be saved to your account.')+'</small>'+skippedSongs(skipped);
  }catch{
   if(active())queue.textContent=tr('No se pudo preparar la cola. Prueba con Soundiiz.',
                                     'Could not prepare the queue. Try Soundiiz.');
  }
 }
 if(!direct){prepareQueue();return}
 $('prepareQueue').onclick=prepareQueue;
 youtubeExport.prepare().then(ready=>{
  if(!active())return;
  if(!ready){
   $('youtubeAuth').hidden=true;
   update({status:'error',message:tr('No se pudo cargar Google. Vuelve a abrir este panel o usa Soundiiz.',
    'Google could not load. Reopen this panel or use Soundiiz.')});
   return;
  }
  direct.disabled=false;
  direct.onclick=()=>{
   direct.disabled=true;
   youtubeExport.start(list,services.youtubeClientId,update,active);
  };
 });
}

function queueUrl(ids){
 return ids.length===1?'https://www.youtube.com/watch?v='+ids[0]:
  'https://www.youtube.com/watch_videos?video_ids='+ids.join(',');
}
async function shareAffinityQueue(seed,edges){
 const button=$('shareYouTubeQueue'),status=$('shareQueueStatus');
 if(!button||button.disabled)return;
 const active=()=>button===$('shareYouTubeQueue');
 button.disabled=true;
 status.hidden=false;
 status.textContent=tr('Preparando la cola…','Preparing queue…');
 try{
  // Buscar suplentes solo si faltan videos. Respetar el orden del mapa.
  const {tracks}=makeMix(seed,edges,30);
  const ids=new Set();
  for(let i=0;i<tracks.length&&ids.size<20&&active();){
   const batch=tracks.slice(i,i+20-ids.size);
   const progress=n=>{
    if(active())status.textContent=tr('Buscando videos · ','Finding videos · ')+(ids.size+n)+' / 20';
   };
   const result=await youtubeExport.queue(batch,progress,active);
   if(!active())return;
   for(const id of result.ids)ids.add(id);
   i+=batch.length;
  }
  if(!ids.size){
   status.textContent=tr('No encontramos videos afines. Prueba con otra canción.','No similar videos found. Try another song.');
   return;
  }
  const link=document.createElement('a');
  link.className='chip';
  link.href=queueUrl([...ids]);
  link.target='_blank';link.rel='noopener noreferrer';
  link.innerHTML=ic('youtube')+tr('Abrir en YouTube ↗','Open in YouTube ↗');
  status.textContent=ids.size+tr(' de 20 canciones disponibles. La cola es temporal.',' of 20 songs available. This queue is temporary.');
  button.replaceWith(link);
 }catch{
  if(active())status.textContent=tr('No se pudo preparar la cola. Vuelve a intentarlo.','Could not prepare the queue. Try again.');
 }finally{
  if(active())button.disabled=false;
 }
}
