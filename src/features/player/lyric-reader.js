// La letra y el video comparten ventana solo al sacar el visor en escritorio.
let lyricReaderRevision=0,lyricTrack=null;
function syncLyricButtons(){
 for(const [button,v] of [['playerLyrics',currentSample||(typeof cur==='undefined'?null:cur)],['showLyrics',typeof cur==='undefined'?null:cur]]){
  $(button)?.setAttribute('aria-pressed',String(!!lyricTrack&&(v===lyricTrack||!!v?.id&&v.id===lyricTrack.id)));
 }
}
function closeLyricReader(){
 ++lyricReaderRevision;lyricTrack=null;
 const dock=$('lyricDock');
 dock.hidden=true;dock.replaceChildren();syncLyricButtons();
 if(typeof floatingVideo!=='undefined')floatingVideo.resize();
}
async function openLyricReader(v,refresh=false){
 if(!v?.t)return;
 if(streaming?.service==='spotify')return notify(tr('Cierra el reproductor de Spotify para consultar la letra.','Close the Spotify player to view lyrics.'));
 if(!refresh&&(lyricTrack===v||v.id&&lyricTrack?.id===v.id))return closeLyricReader();
 closeSearch(false);
 const title=tr('Letra','Lyrics'),view=++lyricReaderRevision,dock=$('lyricDock');
 lyricTrack=v;
 dock.setAttribute('aria-label',title);
 dock.innerHTML='<div class="lyricHead"><button type="button" id="lyricDrag" disabled>'+ic('lyrics')+
  '<b>'+title+' · '+esc(v.title)+'</b></button>'+
  '<button type="button" class="icon" id="closeLyrics" aria-label="'+tr('Cerrar letra','Close lyrics')+'">'+ic('x')+'</button></div>'+
  '<article class="lyricReader" tabindex="0">'+
  '<div class="lyricSong">'+picture(v.a)+'<span class="desc"><b dir="auto">'+esc(v.title)+
  '</b><small dir="auto">'+esc(v.artist)+'</small></span>'+sampleButton(v)+'</div>'+
  '<div id="lyricStatus" role="status">'+tr('Buscando la letra…','Finding lyrics…')+'</div>'+
  '<div id="lyricLines" dir="auto" hidden></div><div id="lyricSource"></div></article>'+
  ['left','right'].map(side=>'<button type="button" class="readerSize '+side+'" aria-label="'+
   tr('Cambiar tamaño de la ventana','Resize window')+'" title="'+
   tr('Arrastra o usa las flechas. Doble clic para restablecer','Drag or use arrows. Double-click to reset')+'"></button>').join('');
 dock.hidden=false;$('closeLyrics').onclick=closeLyricReader;
 if(typeof floatingVideo!=='undefined')floatingVideo.bindLyrics($('lyricDrag'));
 loadArt(dock);syncLyricButtons();syncPlayer();
 dock.querySelector('.lyricSong .sample').sampleItem=v;
 // Leer la letra en reposo no debe arrancar una sesión.
 if(streaming===youtubePlayback&&currentSample&&currentSample.id===v.id)
  youtubePlayback.showForLyrics(autoVideoOn());
 const status=$('lyricStatus'),lines=$('lyricLines');
 try{
  const data=await getLyrics(v,()=>view!==lyricReaderRevision);
  if(view!==lyricReaderRevision)return;
  if(data?.instrumental)status.textContent=tr('Pista instrumental.','Instrumental track.');
  else if(data?.lyrics?.trim()){
   status.hidden=true;
   // Conservar estrofas y saltos de línea sin interpretar marcado externo.
   lines.textContent=data.lyrics.trim();
   lines.hidden=false;
  }else status.textContent=tr('No encontramos una letra para esta versión en LRCLIB.',
   'No lyrics found for this version on LRCLIB.');
  if(/^https:\/\/lrclib\.net\/api\/get\/\d+$/.test(data?.source)){
   $('lyricSource').innerHTML=anchor(data.source,'LRCLIB ↗');
  }
 }catch(error){
  if(view!==lyricReaderRevision)return;
  const message=error?.status===429?tr('Muchas consultas a la vez. Inténtalo en un momento.',
   'Too many requests. Try again in a moment.'):tr('No pudimos cargar la letra.','Could not load the lyrics.');
  status.innerHTML='<p>'+message+'</p><button class="chip" id="retryLyrics">'+tr('Reintentar','Retry')+'</button>';
  $('retryLyrics').onclick=()=>openLyricReader(v,true);
 }
}
$('playerLyrics').onclick=()=>openLyricReader(currentSample||cur);
