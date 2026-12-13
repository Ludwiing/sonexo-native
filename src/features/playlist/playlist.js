function showMix(list,preserve=false){
 const {tracks}=list;
 if(!tracks.length){notify('No hay suficientes coincidencias. Prueba con otra canción.');return}
 storeMix(list);
 const hero='<div class="mixTop"><div class="mosaic">'+Array.from({length:4},(_,i)=>picture(tracks[i%tracks.length].a)).join('')+'</div>'+
 '<div><label for="mixTitle">Nombre de la playlist</label><input id="mixTitle" maxlength="90" value="'+esc(list.title)+'"><small>'+tracks.length+' canciones · '+(currentService()?names[serviceName]:'Fragmentos')+'</small></div></div>';
 const actions='<div class="mixActions"><button class="primary" id="playMix">'+ic('play')+'Reproducir similares</button>'+
 '<div class="exportBtns"><button class="chip appleOut" id="toApple">'+ic('music')+'Apple Music</button><button class="chip spotifyOut" id="toSpotify">'+ic('spotify')+'Spotify</button></div></div>';
 const rows=tracks.map((v,i)=>'<div class="audioRow playlistRow">'+sampleButton(v)+'<button class="result" data-song="'+i+'">'+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span></button><button class="icon" data-cut="'+i+'" title="Quitar de la lista" aria-label="Quitar '+esc(v.title)+'" '+(tracks.length===1?'disabled':'')+'>'+ic('x')+'</button></div>').join('');
 showPanel('Playlist similar','mix',hero+actions+'<div class="meta"><strong>Tu selección</strong><span>En Guardados</span></div>'+rows,preserve);
 const input=$('mixTitle');
 input.oninput=()=>{list.title=input.value;storeMix(list)};
 input.onchange=()=>{list.title=input.value=input.value.trim()||'Mi playlist de Sonexo';storeMix(list)};
 const key='mix:'+JSON.stringify(tracks.map(v=>v.id));
 $('playMix').dataset.queue=key;
 $('playMix').onclick=()=>playQueue(tracks,key);
 panel.querySelectorAll('.playlistRow').forEach((el,i)=>{
  const v=tracks[i];el.querySelector('.sample').sampleItem=v;
  el.querySelector('[data-song]').onclick=()=>go(v);
  el.querySelector('[data-cut]').onclick=()=>{
   if(queueId===key)stopSample();
   tracks.splice(i,1);showMix(list,true);
  };
 });
 $('toSpotify').onclick=()=>showTransfer('spotify',exportData(list));
 $('toApple').onclick=()=>showTransfer('apple',exportData(list));
 syncPlayer();
}
$('mix').onclick=async()=>{
 const seed=cur,net=graph;
 if(!seed.t&&!seed.a.complete){
  notify('Consultando el álbum…');
  try{await fetchTracks(seed.a)}catch{}
  if(net!==graph)return;
 }
 showMix(makeMix(seed,net.records.filter(p=>!p.depth)));
};
