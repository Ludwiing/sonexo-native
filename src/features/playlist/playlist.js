function showMix(list,preserve=false){
 const {tracks,seed}=list,personal=!!list.collectionId;
 if(!tracks.length){notify(tr('No hay suficientes coincidencias. Prueba con otra canción.','Not enough matches. Try another song.'));return}
 storeMix(list);
 const hero='<div class="mixTop"><div class="mosaic">'+Array.from({length:4},(_,i)=>picture(tracks[i%tracks.length].a)).join('')+'</div>'+
 '<div><label for="mixTitle">'+tr('Nombre de la playlist','Playlist name')+'</label><input id="mixTitle" maxlength="90" value="'+esc(list.title)+'"><small>'+mixCount(tracks.length)+' · '+(currentService()?names[serviceName]:typeof autoVideoOn==='function'&&autoVideoOn()?'YouTube':tr('Fragmentos','Previews'))+'</small></div></div>';
 const actions='<div class="mixActions"><button class="primary" id="playMix">'+ic('play')+ (personal?tr('Reproducir playlist','Play playlist'):tr('Reproducir similares','Play similar songs'))+'</button>'+
 '<div class="exportBtns" role="group" aria-label="'+tr('Enviar playlist a','Send playlist to')+'">'+
 '<button class="chip" id="toYouTube">'+ic('youtube')+'YouTube</button>'+
 '<button class="chip appleOut" id="toApple">'+ic('appleMusic')+'Apple Music</button>'+
 '<button class="chip spotifyOut" id="toSpotify">'+ic('spotify')+'Spotify</button></div>'+
 '<button type="button" class="chip" id="importPlaylist">'+ic('youtube')+tr('Importar playlist de YouTube','Import YouTube playlist')+'</button></div>';
 const reference=seed?'<p class="mixReference">'+(seed.t?tr('Afinidad con «','Affinity with “'):tr('Afinidad con el álbum «','Affinity with the album “'))+esc(seed.title)+tr('»','”')+' · '+esc(seed.artist)+'</p>':'';
 const rows=tracks.map((v,i)=>{
  const percent=seed?match(seed,v,true).percent:null;
  const affinity=personal?'':Number.isFinite(percent)?
   '<span class="mixAffinity"><b>'+percent+'%</b> <small>'+tr('de afinidad','affinity')+'</small></span>':
   '<span class="mixAffinity unknown"><b>—</b> <small>'+tr('Sin datos','No data')+'</small></span>';
  return '<div class="audioRow playlistRow">'+sampleButton(v)+
   '<button class="result" data-song="'+i+'">'+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span>'+affinity+'</button>'+
   '<button class="icon" data-cut="'+i+'" title="'+tr('Quitar de la lista','Remove from playlist')+'" aria-label="'+tr('Quitar ','Remove ')+esc(v.title)+'" '+(tracks.length===1?'disabled':'')+'>'+ic('x')+'</button></div>';
 }).join('');
 const back=personal?'<button id="myLists" class="smallLink">'+tr('Volver a mi biblioteca','Back to my library')+'</button>':'';
 showPanel(personal?tr('Mi playlist','My playlist'):tr('Playlist similar','Similar playlist'),'mix',back+hero+actions+'<div class="meta"><strong>'+tr('Tu selección','Your selection')+'</strong><span>'+tr('En Guardados','In Saved')+'</span></div>'+reference+rows,{preserve,key:showMix,reopen:()=>showMix(list)});
 $('importPlaylist').onclick=()=>showPlaylistImport();
 if(personal)$('myLists').onclick=()=>libraryPanel();
 const input=$('mixTitle');
 input.oninput=()=>{list.title=input.value;storeMix(list)};
 input.onchange=()=>{list.title=input.value=input.value.trim()||tr('Mi playlist de Sonexo','My Sonexo playlist');storeMix(list)};
 const key='mix:'+JSON.stringify(tracks.map(v=>v.id));
 $('playMix').dataset.queue=key;
 if(personal)$('playMix').dataset.personal='true';
 $('playMix').onclick=()=>playQueue(tracks,key);
 panel.querySelectorAll('.playlistRow').forEach((el,i)=>{
  const v=tracks[i];el.querySelector('.sample').sampleItem=v;
  el.querySelector('[data-song]').onclick=()=>go(v);
  el.querySelector('[data-cut]').onclick=()=>{
   if(queueId===key)stopSample();
   tracks.splice(i,1);showMix(list,true);
  };
 });
 $('toYouTube').onclick=()=>showTransfer('youtube',exportData(list),list);
 $('toSpotify').onclick=()=>showTransfer('spotify',exportData(list),list);
 $('toApple').onclick=()=>showTransfer('apple',exportData(list),list);
 syncPlayer();
}
$('mix').onclick=async()=>{
 const seed=cur,net=graph;
 if(!seed.t&&!seed.a.complete){
  notify(tr('Consultando el álbum…','Loading album…'));
  const version=panelVersion;
  try{await fetchTracks(seed.a)}catch{}
  if(net!==graph||version!==panelVersion)return;
 }
 showMix(makeMix(seed,net.records.filter(p=>!p.depth)));
};
