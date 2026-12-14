// La barra sigue la pista que suena. En reposo usa la selección del mapa.
const playerTools=(()=>{
 const player=$('player'),start=$('playerStart'),bookmark=$('playerSave');
 const track=()=>currentSample||(!graph?.atlas&&cur);
 start.onclick=()=>playSample(track());
 $('playerAlbum').onclick=()=>expandAlbum(item(track().a));
 $('playerShare').onclick=()=>galaxies.panelView(track());
 bookmark.onclick=()=>galaxies.saveChoice(track());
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
  if(!panel.hidden&&!panel.contains(e.target)&&!button.contains(e.target))close();
 }
 document.addEventListener('pointerdown',outside,true);
 document.addEventListener('focusin',outside,true);
 document.addEventListener('keydown',e=>{
  if(!panel.hidden&&e.key==='Escape'){
   e.preventDefault();e.stopPropagation();close(true);
  }
 },true);
 function sync(){
  const v=track();
  const song=!!v?.t;
  $('songActions').hidden=!song;
  start.hidden=!song||!!currentSample||loadingSample;
  player.classList.toggle('withSong',song);
  // En otras ramas aún se puede reproducir la portada que se está mirando.
  const center=app.querySelector('.center .focus-actions');
  if(center)center.hidden=!!(song&&v.id===cur.id&&!graph.atlas&&!graph.disc);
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
 return {sync,syncSave,volumeChanged};
})();
