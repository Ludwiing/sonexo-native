// La web entrega el archivo al selector del sistema. Solo la persona que
// comparte puede elegir la aplicación y confirmar dónde se publicará.
const storyShare=(()=>{
 function payload(blob,name){
  try{
   if(!navigator.share||!navigator.canShare)return null;
   const files=[new File([blob],name,{type:blob.type})];
   if(navigator.canShare({files}))return {files};
  }catch{}
  return null;
 }
 const networks=[
  ['Instagram','instagram',()=>tr('Historia o reel','Story or reel')],
  ['WhatsApp','whatsapp',()=>tr('Mi estado o chat','My status or chat')],
  ['X','socialX',()=>tr('Nueva publicación','New post')],
  ['Facebook','facebook',()=>tr('Historia o publicación','Story or post')],
  ['TikTok','tiktok',()=>tr('Crear → Cargar','Create → Upload')]
 ];
 async function open(model,back,copyLink){
  if(!model)return;
  const orbit=model.kind==='orbit',name='sonexo-'+(orbit?'my-orbit':'galaxy');
  const song=orbit?model.soundtrack:model.center;
  const songName=song?song.title+' · '+song.artist:'';
  const styles=['Coral','Aurora','Solar'],videoOK=storyVideo.supported();
  const caption=[model.title,model.subtitle,...(orbit?[]:model.stats),...model.highlights.map(p=>p.title+' · '+p.artist+
   (p.percent==null?'':' · '+p.percent+'%'))].join(' — ');
  const linkTip=tr('Copiar enlace público de la galaxia','Copy public galaxy link');
  const choose=tr('Añadir audio','Add audio');
  showPanel(orbit?tr('Compartir Mi Órbita','Share My Orbit'):tr('Compartir galaxia','Share galaxy'),'share',
   '<div class="storyComposer">'+
    '<div class="storyFrame"><img hidden id="storyPreview" alt="'+esc(caption)+'">'+
    '<div id="storyStage" hidden></div><video id="storyMovie" playsinline controls preload="metadata" hidden aria-label="'+esc(caption)+'"></video></div>'+
    '<div class="storyControls"><div class="storyModes" role="group" aria-label="'+tr('Formato','Format')+'">'+
     '<button id="storyPhotoMode" aria-pressed="true">'+ic('disc')+tr('Imagen','Image')+'</button>'+
     '<button id="storyVideoMode" aria-pressed="false">'+ic('film')+tr('Video · 15 s','Video · 15s')+'</button></div>'+
    '<div class="storyToolbar">'+(back?'<button id="storyBack">'+ic('prev')+tr('Volver','Back')+'</button>':'')+
    '<div id="storyStyles" role="group" aria-label="'+tr('Color de la nebulosa','Nebula color')+'">'+
     styles.map((label,i)=>'<button disabled title="'+label+'" aria-label="'+label+'" aria-pressed="false" data-style="'+i+'">'+ic('ok')+'</button>').join('')+
    '</div>'+(copyLink?'<button id="storyLink" title="'+linkTip+'" aria-label="'+linkTip+'">'+ic('copy')+tr('Enlace','Link')+'</button>':'<span>9:16</span>')+'</div>'+
    '<div hidden id="storySound"><div class="storyAudioRow">'+
     '<input type="file" hidden id="storyAudioFile" accept="audio/*,.m4a,.wav,.mp3">'+
     '<button id="storyChoose">'+ic('music')+'<span id="storyFileName">'+choose+'</span></button>'+
     '<button hidden id="storyRemove" aria-label="'+tr('Quitar audio','Remove audio')+'">'+ic('x')+'</button>'+
     (songName?'<button id="storySong" title="'+esc(songName)+'">'+ic('copy')+tr('Copiar título','Copy title')+'</button>':'')+'</div>'+
     '<div id="storyTrim" hidden><audio id="storyListen" preload="metadata"></audio>'+
      '<button id="storyAudition" aria-label="'+tr('Escuchar fragmento','Play clip')+'">'+ic('play')+'</button>'+
      '<input id="storyStart" type="range" min="0" max="0" step=".1" value="0" aria-label="'+tr('Inicio del fragmento','Clip start')+'">'+
      '<output for="storyStart" id="storyTime"></output></div></div>'+
    '<div id="storyDestinations" hidden role="group" aria-label="'+tr('Compartir en','Share to')+'">'+
     networks.map(([network,icon],i)=>'<button data-network="'+i+'">'+ic(icon)+'<span>'+network+'</span></button>').join('')+'</div>'+
    '<div class="storyActions"><button hidden class="primary" id="storyCreate">'+ic('film')+tr('Crear video de 15 s','Create 15s video')+'</button>'+
     '<button hidden class="chip" id="storyCancel">'+tr('Cancelar','Cancel')+'</button>'+
     '<button hidden class="chip" id="storyEdit">'+ic('edit')+tr('Editar','Edit')+'</button>'+
     '<button hidden disabled class="primary" id="storyShare">'+ic('share')+tr('Compartir','Share')+'</button>'+
     '<a hidden class="chip" id="storyDownload">'+ic('download')+tr('Descargar','Download')+'</a>'+
     '<button hidden class="chip" id="storyRetry">'+tr('Reintentar','Try again')+'</button></div>'+
    '<progress id="storyProgress" hidden value="0" max="1"></progress><small role="status" id="storyStatus"></small>'+
    (copyLink?'<input id="storyUrl" aria-label="URL" readonly hidden>':'')+'</div></div>');
  const preview=$('storyPreview'),status=$('storyStatus'),send=$('storyShare'),save=$('storyDownload'),retry=$('storyRetry');
  const buttons=$('storyStyles').querySelectorAll('button'),networksBox=$('storyDestinations');
  const choices=networksBox.querySelectorAll('button');
  const photo=$('storyPhotoMode'),video=$('storyVideoMode'),movie=$('storyMovie'),stage=$('storyStage');
  const create=$('storyCreate'),edit=$('storyEdit'),cancel=$('storyCancel'),progress=$('storyProgress');
  const sound=$('storySound'),file=$('storyAudioFile'),listen=$('storyListen'),start=$('storyStart'),audition=$('storyAudition');
  const active=()=>preview===$('storyPreview');
  let render,selected=orbit?1:0,recording,videoMode=false,image,clip,audioURL,data;
  // Escuchar el recorte o el resultado debe silenciar la sesión de fondo.
  const pausePlayer=()=>{if(isRunning())toggleAudio()};
  listen.onplay=movie.onplay=pausePlayer;
  function releaseMovie(){
   movie.pause();movie.removeAttribute('src');movie.load();
   if(clip)URL.revokeObjectURL(clip.url);
   clip=null;
  }
  function stopListen(){
   listen.pause();audition.innerHTML=ic('play');
  }
  function releaseSound(){
   stopListen();listen.removeAttribute('src');listen.load();
   if(audioURL)URL.revokeObjectURL(audioURL);
   audioURL=null;
  }
  panelCleanup=()=>{
   recording?.abort();
   releaseSound();releaseMovie();
   if(image)URL.revokeObjectURL(image.url);
  };
  if(back)$('storyBack').onclick=back;
  if(copyLink)$('storyLink').onclick=async()=>{
   const link=$('storyLink'),field=$('storyUrl');
   link.disabled=true;
   try{
    const manual=await copyLink();
    if(!active())return;
    field.hidden=!manual;
    if(manual){field.value=manual;field.focus();field.select()}
    status.textContent=manual?tr('Copia este enlace para tu publicación.','Copy this link for your post.'):
     tr('Enlace copiado. Pégalo en tu publicación.','Link copied. Paste it in your post.');
   }catch{
    status.textContent=tr('No se pudo crear el enlace. Vuelve a intentarlo.','Could not create the link. Try again.');
   }finally{link.disabled=false}
  };
  // La llamada nativa debe ocurrir en el mismo toque que elige el destino.
  async function share(destination){
   if(!active()||networksBox.hidden||data&&send.disabled)return;
   if(destination){
    const [network,,where]=destination;
    status.textContent=data?tr('Elige ','Choose ')+network+' → '+where()+
     tr(' en el menú del dispositivo.',' in your device’s share menu.'):
     tr('Descarga el archivo y abre ','Download the file and open ')+network+' → '+where()+'.';
   }
   if(!data)return;
   movie.pause();
   send.disabled=true;
   try{await navigator.share(data)}
   catch(error){
    if(error.name!=='AbortError')status.textContent=tr('No se pudo compartir. Descarga el archivo y ábrelo en la app.',
     'Could not share. Download the file and open it in the app.');
   }finally{send.disabled=false}
  }
  send.onclick=()=>share();
  choices.forEach((button,i)=>button.onclick=()=>share(networks[i]));
  const prompt=()=>file.files?.[0]?tr('Elige el inicio del fragmento. El audio se procesa en tu dispositivo.',
   'Choose where to start the clip. Audio stays on your device.'):
   tr('Usa audio propio o autorizado. También puedes crear el video sin sonido y añadir la canción en tu red social.',
    'Use your own or licensed audio. You can also create a silent video and add the song in your social app.');
  function display(){
   const ready=videoMode?clip:image,editing=videoMode&&!clip&&!recording;
   photo.setAttribute('aria-pressed',String(!videoMode));
   video.setAttribute('aria-pressed',String(videoMode));
   photo.disabled=video.disabled=!!recording||!image;
   for(const b of buttons)b.disabled=!!recording;
   if(copyLink)$('storyLink').disabled=!!recording;
   if(back)$('storyBack').disabled=!!recording;
   preview.hidden=!image||!!recording||!!(videoMode&&clip);
   stage.hidden=cancel.hidden=progress.hidden=!recording;
   movie.hidden=edit.hidden=!(videoMode&&clip);
   sound.hidden=create.hidden=!editing;
   networksBox.hidden=save.hidden=!ready;
   data=ready&&payload(ready.blob,ready.name);
   send.hidden=send.disabled=!data;
   if(ready){
    save.href=ready.url;save.download=ready.name;
    for(const [i,button] of choices.entries()){
     const network=networks[i][0];
     button.title=(data?tr('Abrir menú para ','Open share menu for '):tr('Cómo publicar en ','How to post on '))+network;
    }
    status.textContent=(videoMode?ready.name.split('.').pop().toUpperCase()+' · ':'')+(data?
     tr('Elige la aplicación en el menú del dispositivo.','Choose the app in your device’s share menu.'):
     tr('Descarga el archivo y súbelo desde la aplicación.','Download the file and upload it in your app.'));
   }else if(editing)status.textContent=prompt();
  }
  function mode(on){
   if(recording||!image)return;
   if(on&&!videoOK){
    status.textContent=tr('Este navegador no puede crear video. Prueba Safari o Chrome actualizado.',
     'This browser cannot record video. Try an updated version of Safari or Chrome.');
    return;
   }
   stopListen();movie.pause();
   videoMode=on;display();
  }
  photo.onclick=()=>mode(false);
  video.onclick=()=>mode(true);
  edit.onclick=()=>{releaseMovie();display()};
  function audioChanged(){
   releaseSound();
   const track=file.files[0];
   start.value=start.max='0';
   $('storyTrim').hidden=true;
   $('storyFileName').textContent=track?.name||choose;
   $('storyRemove').hidden=!track;
   status.textContent=prompt();
   if(!track)return;
   audioURL=URL.createObjectURL(track);
   listen.src=audioURL;
  }
  $('storyChoose').onclick=()=>file.click();
  file.onchange=audioChanged;
  $('storyRemove').onclick=()=>{file.value='';audioChanged()};
  const seconds=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
  start.oninput=()=>{
   stopListen();
   $('storyTime').textContent=seconds(+start.value)+' – '+seconds(Math.min(+start.value+15,listen.duration));
  };
  listen.onloadedmetadata=()=>{
   if(!active()||!audioURL||!Number.isFinite(listen.duration))return;
   start.max=String(Math.max(0,listen.duration-15));
   start.disabled=listen.duration<=15;
   $('storyTrim').hidden=false;start.oninput();
  };
  listen.ontimeupdate=()=>{if(listen.currentTime>=+start.value+15)stopListen()};
  listen.onended=stopListen;
  audition.onclick=async()=>{
   if(!listen.paused)return stopListen();
   listen.currentTime=+start.value;
   try{await listen.play();audition.innerHTML=ic('pause')}
   catch{status.textContent=tr('No se pudo escuchar el archivo.','Could not play this file.')}
  };
  if(songName)$('storySong').onclick=async()=>{
   try{await navigator.clipboard.writeText(songName);status.textContent=tr('Copiado · ','Copied · ')+songName}
   catch{status.textContent=songName}
  };
  cancel.onclick=()=>recording?.abort();
  create.onclick=async()=>{
   if(!image||recording||!videoMode||clip)return;
   stopListen();
   recording=new AbortController();
   progress.value=0;cancel.textContent=tr('Cancelar','Cancel');
   display();
   status.textContent=tr('Creando video… Mantén Sonexo abierto.','Creating video… Keep Sonexo open.');
   let scene,message;
   try{
    scene=render.scene(selected);
    const blob=await storyVideo.record({
     signal:recording.signal,audioFile:file.files[0],startSeconds:+start.value,
     draw(ctx,t){
      if(!stage.firstChild)stage.append(ctx.canvas);
      scene.draw(ctx,t);
     },
     onProgress:value=>{progress.value=value;cancel.textContent=tr('Cancelar','Cancel')+' · '+Math.round(value*100)+'%'}
    });
    if(!active())return;
    const ext=blob.type==='video/mp4'?'mp4':'webm';
    clip={blob,url:URL.createObjectURL(blob),name:name+'.'+ext};
    movie.poster=image.url;movie.src=clip.url;
   }catch(error){
    if(error.name!=='AbortError')message=error.message||tr('No se pudo crear el video.','Could not create the video.');
   }finally{
    scene?.dispose();stage.replaceChildren();recording=null;
    if(active()){display();if(message)status.textContent=message}
   }
  };
  async function update(index){
   if(recording)return;
   selected=index;data=null;
   if(clip)releaseMovie();
   stopListen();
   for(const button of buttons){
    button.disabled=true;
    button.setAttribute('aria-pressed',String(+button.dataset.style===index));
   }
   networksBox.hidden=save.hidden=send.hidden=retry.hidden=edit.hidden=create.hidden=movie.hidden=true;
   photo.disabled=video.disabled=true;
   if(copyLink)$('storyLink').disabled=true;
   status.textContent=tr('Creando tu imagen…','Creating your image…');
   try{
    render??=await storyPoster.prepare(model);
    if(!active())return;
    const blob=await render(index);
    if(!active())return;
    if(image)URL.revokeObjectURL(image.url);
    image={url:URL.createObjectURL(blob),name:name+'.jpg',blob};
    preview.src=image.url;
    display();
   }catch{
    if(image)URL.revokeObjectURL(image.url);
    image=null;
    preview.hidden=true;retry.hidden=false;
    status.textContent=tr('No se pudo crear la imagen. Inténtalo otra vez.','Could not create the image. Try again.');
   }finally{
    if(copyLink&&active())$('storyLink').disabled=false;
    for(const button of buttons)button.disabled=false;
   }
  }
  for(const button of buttons)button.onclick=()=>update(+button.dataset.style);
  retry.onclick=()=>update(selected);
  return update(selected);
 }
 return {open};
})();
