// La barra sigue la pista que suena. En reposo usa la selección del mapa.
const playerTools=(()=>{
 const player=$('player'),start=$('playerStart'),bookmark=$('playerSave');
 const explore=$('playerExplore');
 // Solo cambia de sitio el botón. En una pantalla baja, al ampliar
 // el video comparte la fila superior del visor para dejar libre el mapa.
 const portrait=matchMedia('(max-width:680px) and (orientation:portrait)');
 const short=matchMedia('(max-width:680px) and (max-height:740px), (max-height:500px)');
 const video=$('youtubeDock');
 function placeExplore(){
  const compact=short.matches&&!video.hidden&&!video.classList.contains('floating');
  const target=compact?$('youtubeDrag').parentElement:portrait.matches?$('mediaDock'):player;
  if(explore.parentElement===target)return;
  if(compact)$('youtubeDrag').after(explore);
  else if(target===player)$('playerMain').after(explore);
  else target.append(explore);
 }
 portrait.addEventListener('change',placeExplore);
 short.addEventListener('change',placeExplore);
 new MutationObserver(placeExplore).observe(video,{attributeFilter:['class','hidden']});
 placeExplore();
 const track=()=>currentSample||(!graph?.atlas&&cur);
 start.onclick=()=>playSample(track());
 explore.onclick=()=>{
  if(!currentSample?.t)return;
  const rect=$('playerArt').getBoundingClientRect();
  myOrbit.exploreSong(currentSample,rect.width?rect:null);
 };
 function syncExplore(){
  const v=currentSample;
  const centered=$('orbit').hidden&&!graph?.atlas&&cur?.t&&v?.t&&(cur.id===v.id||keyOf(cur)===keyOf(v));
  explore.hidden=!v?.t||!!centered;
  if(explore.hidden)return;
  explore.title=tr('Explorar','Explore')+' · '+v.title;
  explore.setAttribute('aria-label',explore.title);
 }
 $('playerAlbum').onclick=()=>openRecord(track());
 $('playerShare').onclick=()=>galaxies.panelView(track());
 const picker=$('sourcePicker'),sources=$('musicServices');
 const mobile=matchMedia('(max-width:680px), (max-height:500px)');
 function closeSources(focus=false){
  picker.setAttribute('aria-expanded','false');
  if(focus)picker.focus({preventScroll:true});
 }
 function sourcesOpen(){return picker.getAttribute('aria-expanded')==='true'}
 picker.onclick=()=>{
  if(sourcesOpen())return closeSources(true);
  hideBubble();close();
  picker.setAttribute('aria-expanded','true');
  const selected=sources.querySelector('[aria-current=true]')||$('playYouTube');
  selected.focus({preventScroll:true});
 };
 mobile.addEventListener('change',()=>closeSources());
 // YouTube procesa el toque en captura. No cancelar el evento original.
 document.addEventListener('click',e=>{
  if(sourcesOpen()&&sources.contains(e.target))closeSources(true);
 },true);
 function syncPicker(v){
  if(player.hidden||picker.dataset.track!==v?.id)closeSources();
  if(!v)return;
  picker.dataset.track=v.id;
  const current=sources.querySelector('[aria-current=true]');
  const service=({playYouTube:'youtube',playApple:'apple',playSpotify:'spotify',playSoundCloud:'soundcloud'})[current?.id]||idleSource();
  if(picker.dataset.service!==service){
   picker.dataset.service=service;
   picker.innerHTML=ic(service==='apple'?'appleMusic':service);
  }
  picker.title=tr('Cambiar fuente','Change source')+' · '+names[service];
  picker.setAttribute('aria-label',picker.title);
  sources.setAttribute('aria-label',tr('Fuentes de audio','Audio sources'));
 }
 const bubble=$('saveBubble');
 let savingTrack;
 function placeBubble(){
  const rect=bookmark.getBoundingClientRect();
  if(!rect.width)return hideBubble();
  const center=rect.left+rect.width/2;
  const left=limit(center-bubble.offsetWidth+30,8,innerWidth-bubble.offsetWidth-8);
  bubble.style.left=left+'px';
  bubble.style.bottom=(innerHeight-rect.top+9)+'px';
  bubble.style.setProperty('--tip',(center-left)+'px');
 }
 function hideBubble(focus=false){
  if(bubble.hidden)return;
  bubble.hidden=true;savingTrack=null;
  bubble.replaceChildren();
  bookmark.setAttribute('aria-expanded','false');
  window.removeEventListener('resize',placeBubble);
  if(focus)bookmark.focus({preventScroll:true});
 }
 bookmark.onclick=()=>{
  if(!bubble.hidden)return hideBubble(true);
  const song=track();
  if(!song?.t)return;
  savingTrack=song;
  const root=galaxies.visibleRoot(song);
  const label=isSaved(song)?tr('Quitar de guardados','Remove from saved'):tr('Guardar canción','Save song');
  const galaxy=tr('Guardar galaxia','Save galaxy');
  const option=(icon,text,v)=>'<button>'+ic(icon)+'<span><b>'+text+'</b><small>'+esc(v.title+' · '+v.artist)+'</small></span></button>';
  bubble.setAttribute('aria-label',bookmark.title);
  bubble.innerHTML=option('music',label,song)+option('sparkles',galaxy,root);
  const [single,group]=bubble.children;
  single.onclick=()=>{hideBubble(true);toggleSave(song)};
  group.onclick=()=>{
   const map=galaxies.draft(root);
   if(!map)return notify(tr('No se pudo preparar este mapa.','Could not prepare this map.'));
   const action=map.existing?tr('Actualizar galaxia','Update galaxy'):galaxy;
   bubble.innerHTML='<form><label>'+tr('Nombre de la galaxia','Galaxy name')+
    '<input maxlength="80" value="'+esc(map.suggested)+'"></label><button>'+ic('sparkles')+action+'</button></form>';
   const form=bubble.firstElementChild,[input,submit]=form.elements;
   form.onsubmit=async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    submit.disabled=true;
    const name=input.value.trim()||map.suggested;
    const ok=await map.store(name);
    if(ok&&form.isConnected)hideBubble(true);
    submit.disabled=false;
    notify(ok?tr('Galaxia guardada · ','Galaxy saved · ')+name:tr('No se pudo guardar.','Could not save.'));
   };
   placeBubble();input.focus({preventScroll:true});input.select();
  };
  bookmark.setAttribute('aria-expanded','true');
  bubble.hidden=false;placeBubble();
  window.addEventListener('resize',placeBubble);
  single.focus({preventScroll:true});
 };
 function syncSave(){
  const v=track();
  if(!v?.t)return;
  const saved=isSaved(v);
  bookmark.setAttribute('aria-pressed',String(saved));
  bookmark.title=saved?tr('Canción guardada · Opciones de guardado','Song saved · Save options'):tr('Guardar canción o galaxia','Save song or galaxy');
  bookmark.setAttribute('aria-label',bookmark.title);
 }

 const button=$('volumeButton'),panel=$('volumePanel'),level=$('volumeLevel');
 const value=$('volumeValue'),mute=$('muteAudio'),hint=$('volumeHint');
 let output,request,revision=0,previous,verify,changing=false,locked=false;
 function close(focus=false){
  panel.hidden=true;
  button.setAttribute('aria-expanded','false');
  if(focus)button.focus({preventScroll:true});
 }
 function render(n){
  const supported=Number.isFinite(n)&&!locked;
  level.hidden=mute.hidden=value.hidden=!supported;
  hint.hidden=supported;
  if(!supported){
   hint.textContent=tr('Usa los botones de volumen del dispositivo.','Use your device’s volume buttons.');
   button.innerHTML=ic('volume');
   return;
  }
  const percent=Math.round(limit(n,0,1)*100);
  if(percent)previous=percent;
  const icon=ic(percent?'volume':'muted');
  button.innerHTML=mute.innerHTML=icon;
  mute.title=percent?tr('Silenciar','Mute'):tr('Activar sonido','Unmute');
  mute.setAttribute('aria-label',mute.title);
  level.value=percent;
  value.textContent=percent+'%';
  level.setAttribute('aria-valuetext',value.textContent);
 }
 async function readLevel(focus=false){
  const stamp=++revision;
  let n;
  try{n=await output?.getVolume?.()}catch{}
  if(stamp!==revision)return;
  render(n);
  if(focus&&!panel.hidden&&!level.hidden)level.focus({preventScroll:true});
 }
 async function adjust(n){
  const stamp=++revision;
  clearTimeout(verify);
  changing=true;
  render(n);
  // El iframe confirma el valor al recibir su siguiente mensaje. Ignorar
  // lecturas anteriores mientras se está arrastrando el control.
  try{
   const ok=await output.setVolume(n);
   if(stamp!==revision)return;
   if(!ok)throw Error();
   verify=setTimeout(async()=>{
    let actual;
    try{actual=await output.getVolume()}catch{}
    if(stamp!==revision)return;
    changing=false;
    locked=!Number.isFinite(actual)||Math.abs(actual-n)>.025;
    render(actual);
   },450);
  }catch{
   if(stamp===revision){locked=true;changing=false;render()}
  }
 }
 function volumeChanged(n){
  if(output===streaming&&!changing&&!locked&&Number.isFinite(n))render(n);
 }
 level.oninput=()=>adjust(Number(level.value)/100);
 mute.onclick=()=>adjust(Number(level.value)?0:(previous||50)/100);
 button.onclick=()=>{
  if(!panel.hidden)return close(true);
  panel.hidden=false;
  button.setAttribute('aria-expanded','true');
  if(!changing)readLevel(true);
 };
 function outside(e){
  if(!$('nextSongInfo').hidden&&!$('peekNext').contains(e.target))nextSongPeek.close();
  if(sourcesOpen()&&!sources.contains(e.target)&&!picker.contains(e.target))closeSources();
  if(!bubble.hidden&&!bubble.contains(e.target)&&!bookmark.contains(e.target))hideBubble();
  if(!panel.hidden&&!panel.contains(e.target)&&!button.contains(e.target))close();
 }
 document.addEventListener('pointerdown',outside,true);
 document.addEventListener('focusin',outside,true);
 document.addEventListener('keydown',e=>{
  if(!$('nextSongInfo').hidden&&e.key==='Escape'){
   e.preventDefault();e.stopPropagation();nextSongPeek.close();return;
  }
  if(sourcesOpen()&&e.key==='Escape'){
   e.preventDefault();e.stopPropagation();closeSources(true);return;
  }
  if(!bubble.hidden&&e.key==='Escape'){
   e.preventDefault();e.stopPropagation();hideBubble(true);return;
  }
  if(!panel.hidden&&e.key==='Escape'){
   e.preventDefault();e.stopPropagation();close(true);
  }
 },true);
 function sync(){
  const v=track();
  const song=!!v?.t;
  const matchesCenter=song&&!graph?.atlas&&cur?.id===v.id;
  player.classList.toggle('matchesCenter',matchesCenter);
  syncExplore();
  syncPicker(v);
  if(savingTrack&&savingTrack.id!==v?.id)hideBubble();
  $('songActions').hidden=!song;
  start.hidden=!song||!!currentSample||loadingSample;
  player.classList.toggle('withSong',song);
  if(!start.hidden){
   showPlayer(v.title,v.a);
   const credit=v.artist+' · '+names[idleSource()];
   setPlayerNote(credit,credit,v.artist,v.artist);
   start.setAttribute('aria-label',tr('Reproducir ','Play ')+v.title+' · '+v.artist);
  }
  if(song){
   $('playerAlbum').hidden=v.a.origin==='kworb';
   syncSave();
  }
  const next=currentSample&&!loadingSample&&!awaitingVideo&&!fullProblem&&!previewRetry?(streaming||loopMotion):null;
  button.disabled=!next;
  if(next!==output||request!==sampleRequest){
   close();clearTimeout(verify);changing=false;revision++;
   output=next;request=sampleRequest;locked=false;previous=null;
   if(next)readLevel();
  }else if(!panel.hidden&&!changing)readLevel();
 }
 return {sync,syncExplore,syncSave,volumeChanged};
})();
