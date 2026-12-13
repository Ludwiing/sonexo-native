function collection(which){
 const bookmarks=which==='saved',src=bookmarks?saved:recent;
 const body=src.length?src.map((v,i)=>'<div class="book">'+row(v,i)+(bookmarks?'<button class="icon" aria-label="Quitar '+esc(v.title)+' de guardados" data-remove="'+i+'">'+ic('x')+'</button>':'')+'</div>').join(''):
 '<div class="empty">'+(bookmarks?'Aquí aparecerán los álbumes y canciones que guardes con el marcador del centro del mapa.':'El historial se llena al explorar mapas de canciones y álbumes.')+'</div>';
 const mix=bookmarks&&savedMix();
 showPanel(bookmarks?'Guardados':'Historial',bookmarks?'bookmark':'history',(mix?'<button class="result" id="lastMix">'+ic('mix')+'<span class="desc"><b>'+esc(mix.title)+'</b><small>Última playlist · '+mix.tracks.length+' canciones</small></span></button>':'')+(mix&&!src.length?'':body));
 if(mix)$('lastMix').onclick=()=>showMix(mix);
 panel.querySelectorAll('[data-num]').forEach(el=>{
  const v=src[+el.dataset.num];
  el.onclick=ev=>chooseRow(ev,v,()=>go(v));
  if(!v.t)el.ondblclick=ev=>doubleCover(ev,v);
 });
 panel.querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{toggleSave(src[+el.dataset.remove]);collection('saved')})
}
