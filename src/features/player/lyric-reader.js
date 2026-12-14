// La ficha conserva su canción aunque el mapa y la cola de audio sean distintos.
async function openLyricReader(v){
 if(!v?.t)return;
 const title=tr('Letra','Lyrics');
 const view=showPanel(title,'lyrics','<article class="lyricReader">'+
  '<div class="lyricSong">'+picture(v.a)+'<span class="desc"><b dir="auto">'+esc(v.title)+
  '</b><small dir="auto">'+esc(v.artist)+'</small></span>'+sampleButton(v)+'</div>'+
  '<div id="lyricStatus" role="status">'+tr('Buscando la letra…','Finding lyrics…')+'</div>'+
  '<div id="lyricLines" dir="auto" hidden></div><div id="lyricSource"></div></article>');
 panel.querySelector('.lyricSong .sample').sampleItem=v;
 // Activar el visor en el mismo toque, sin esperar la consulta de la letra.
 // Si se está escuchando otra canción, respetar esa sesión y su cola.
 if(!currentSample&&autoVideoOn())playOnYouTube(v);
 else if(streaming===youtubePlayback&&currentSample&&currentSample.id===v.id)
  youtubePlayback.showForLyrics(autoVideoOn());
 const status=$('lyricStatus'),lines=$('lyricLines');
 try{
  const data=await getLyrics(v,()=>view!==panelVersion);
  if(view!==panelVersion)return;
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
  if(view!==panelVersion)return;
  const message=error?.status===429?tr('Muchas consultas a la vez. Inténtalo en un momento.',
   'Too many requests. Try again in a moment.'):tr('No pudimos cargar la letra.','Could not load the lyrics.');
  status.innerHTML='<p>'+message+'</p><button class="chip" id="retryLyrics">'+tr('Reintentar','Retry')+'</button>';
  $('retryLyrics').onclick=()=>openLyricReader(v);
 }
}
$('playerLyrics').onclick=()=>openLyricReader(currentSample);
