// La letra ocupa una fila propia. No mover ni reconstruir el iframe al abrirla.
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
}
async function openLyricReader(v,refresh=false){
 if(!v?.t)return;
 if(!refresh&&(lyricTrack===v||v.id&&lyricTrack?.id===v.id))return closeLyricReader();
 closeSearch(false);
 const title=tr('Letra','Lyrics'),view=++lyricReaderRevision,dock=$('lyricDock');
 lyricTrack=v;
 dock.setAttribute('aria-label',title);
 dock.innerHTML='<div class="lyricHead">'+ic('lyrics')+'<b>'+title+' · '+esc(v.title)+'</b>'+
  '<button type="button" class="icon" id="closeLyrics" aria-label="'+tr('Cerrar letra','Close lyrics')+'">'+ic('x')+'</button></div>'+
  '<article class="lyricReader" tabindex="0">'+
  '<div class="lyricSong">'+picture(v.a)+'<span class="desc"><b dir="auto">'+esc(v.title)+
  '</b><small dir="auto">'+esc(v.artist)+'</small></span>'+sampleButton(v)+'</div>'+
  '<div id="lyricStatus" role="status">'+tr('Buscando la letra…','Finding lyrics…')+'</div>'+
  '<div id="lyricLines" dir="auto" hidden></div><div id="lyricSource"></div></article>';
 dock.hidden=false;$('closeLyrics').onclick=closeLyricReader;
 loadArt(dock);syncLyricButtons();syncPlayer();
 dock.querySelector('.lyricSong .sample').sampleItem=v;
 // Activar el visor en el mismo toque, sin esperar la consulta de la letra.
 // Si se está escuchando otra canción, respetar esa sesión y su cola.
 if(!currentSample&&autoVideoOn())playOnYouTube(v);
 else if(streaming===youtubePlayback&&currentSample&&currentSample.id===v.id)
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
