function collection(which){
 const bookmarks=which==='saved',items=bookmarks?galaxyCards.libraryRows():null;
 const src=bookmarks?items.map(r=>r.v):recent;
 const body=src.length?src.map((v,i)=>{
  const item=items?.[i];
  const action=(attr,icon,label)=>'<button class="icon" aria-label="'+label+' '+esc(v.title)+'" data-'+attr+'="'+i+'">'+ic(icon)+'</button>';
  return '<div class="book">'+row(v,i)+
   (item?.liked?action('unlike','heart',tr('Quitar Me gusta de','Unlike')):'')+
   (item?.bookmark?action('remove','bookmark',tr('Quitar marcador de','Remove bookmark from')):'')+'</div>';
 }).join(''):
 '<div class="empty">'+(bookmarks?tr('Aquí aparecerán tus canciones favoritas y los álbumes y canciones que guardes.','Liked songs and bookmarked songs and albums will appear here.'):tr('El historial se llena al explorar mapas de canciones y álbumes.','Your history will appear here as you explore song and album maps.'))+'</div>';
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
 panel.querySelectorAll('[data-unlike]').forEach(el=>el.onclick=()=>{
  const v=src[+el.dataset.unlike];
  if(myOrbit.liked(v))myOrbit.toggle(v);
  collection('saved');
 });
 panel.querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{const v=src[+el.dataset.remove];if(isSaved(v))toggleSave(v);collection('saved')})
}
