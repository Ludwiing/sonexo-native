function collection(which){
 const bookmarks=which==='saved',src=bookmarks?saved:recent;
 const body=src.length?src.map((v,i)=>'<div class="book">'+row(v,i)+(bookmarks?'<button class="icon" aria-label="'+tr('Quitar ','Remove ')+esc(v.title)+tr(' de guardados',' from Saved')+'" data-remove="'+i+'">'+ic('x')+'</button>':'')+'</div>').join(''):
 '<div class="empty">'+(bookmarks?tr('Aquí aparecerán los álbumes y canciones que guardes con el marcador del centro del mapa.','Albums and songs you save with the bookmark at the center of the map will appear here.'):tr('El historial se llena al explorar mapas de canciones y álbumes.','Your history will appear here as you explore song and album maps.'))+'</div>';
 const mix=bookmarks&&savedMix();
 showPanel(bookmarks?tr('Guardados','Saved'):tr('Historial','History'),bookmarks?'bookmark':'history','<button class="profileEntry" id="openLibrary">'+ic('rotate')+'<span><b>'+tr('Mis galaxias y playlists','My galaxies and playlists')+'</b><small>'+tr('Crear playlist con mis últimas escuchas','Create a playlist from recently played songs')+'</small></span>'+ic('next')+'</button>'+(bookmarks&&galaxyCards.records().length?galaxyCards.maps(false,true):'')+(mix?'<button class="result" id="lastMix">'+ic('mix')+'<span class="desc"><b>'+esc(mix.title)+'</b><small>'+tr('Última playlist','Latest playlist')+' · '+mixCount(mix.tracks.length)+'</small></span></button>':'')+(mix&&!src.length?'':body),{key:which,reopen:()=>collection(which)});
 $('openLibrary').onclick=()=>libraryPanel();
 if(bookmarks){
  $('openLibrary').insertAdjacentHTML('afterend','<button class="profileEntry" id="scSaved">'+ic('soundcloud')+'<span><b>SoundCloud</b><small>'+tr('Mi biblioteca en este navegador','My library in this browser')+'</small></span>'+ic('next')+'</button>');
  $('scSaved').onclick=()=>soundcloudLibrary.open();
 }
 if(bookmarks)galaxyCards.bind(()=>collection('saved'));
 if(mix)$('lastMix').onclick=()=>showMix(mix);
 panel.querySelectorAll('[data-num]').forEach(el=>{
  const v=src[+el.dataset.num];
  el.onclick=ev=>chooseRow(ev,v,()=>go(v));
  if(!v.t)el.ondblclick=ev=>doubleCover(ev,v);
 });
 panel.querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{toggleSave(src[+el.dataset.remove]);collection('saved')})
}
