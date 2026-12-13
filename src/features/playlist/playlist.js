function showMix(list,preserve=false){
 const {tracks,seed}=list;
 if(!tracks.length){notify(tr('No hay suficientes coincidencias. Prueba con otra canción.','Not enough matches. Try another song.'));return}
 storeMix(list);
 const hero='<div class="mixTop"><div class="mosaic">'+Array.from({length:4},(_,i)=>picture(tracks[i%tracks.length].a)).join('')+'</div>'+
 '<div><label for="mixTitle">'+tr('Nombre de la playlist','Playlist name')+'</label><input id="mixTitle" maxlength="90" value="'+esc(list.title)+'"><small>'+mixCount(tracks.length)+' · '+(currentService()?names[serviceName]:tr('Fragmentos','Previews'))+'</small></div></div>';
 const actions='<div class="mixActions"><button class="primary" id="playMix">'+ic('play')+tr('Reproducir similares','Play similar songs')+'</button>'+
 '<div class="exportBtns"><button class="chip appleOut" id="toApple">'+ic('music')+'Apple Music</button><button class="chip spotifyOut" id="toSpotify">'+ic('spotify')+'Spotify</button></div></div>';
 const reference=seed?'<p class="mixReference">'+(seed.t?tr('Afinidad con «','Affinity with “'):tr('Afinidad con el álbum «','Affinity with the album “'))+esc(seed.title)+tr('»','”')+' · '+esc(seed.artist)+'</p>':'';
 const rows=tracks.map((v,i)=>{
  const percent=seed?match(seed,v,true).percent:null;
  const affinity=Number.isFinite(percent)?
   '<span class="mixAffinity"><b>'+percent+'%</b> <small>'+tr('de afinidad','affinity')+'</small></span>':
   '<span class="mixAffinity unknown"><b>—</b> <small>'+tr('Sin datos','No data')+'</small></span>';
  return '<div class="audioRow playlistRow">'+sampleButton(v)+
   '<button class="result" data-song="'+i+'">'+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span>'+affinity+'</button>'+
   '<button class="icon" data-cut="'+i+'" title="'+tr('Quitar de la lista','Remove from playlist')+'" aria-label="'+tr('Quitar ','Remove ')+esc(v.title)+'" '+(tracks.length===1?'disabled':'')+'>'+ic('x')+'</button></div>';
 }).join('');
 showPanel(tr('Playlist similar','Similar playlist'),'mix',hero+actions+'<div class="meta"><strong>'+tr('Tu selección','Your selection')+'</strong><span>'+tr('En Guardados','In Saved')+'</span></div>'+reference+rows,preserve);
 const input=$('mixTitle');
 input.oninput=()=>{list.title=input.value;storeMix(list)};
 input.onchange=()=>{list.title=input.value=input.value.trim()||tr('Mi playlist de Sonexo','My Sonexo playlist');storeMix(list)};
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
  notify(tr('Consultando el álbum…','Loading album…'));
  try{await fetchTracks(seed.a)}catch{}
  if(net!==graph)return;
 }
 showMix(makeMix(seed,net.records.filter(p=>!p.depth)));
};
