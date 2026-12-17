function trackline(a,t,i,v){
 const bpm=a.tempos?.[i],duration=a.durations?.[i]||'';
 const year=releaseYear(a,t);
 const details=[year&&year!==a.year?year:'',bpm?bpm+' BPM':duration].filter(Boolean).join(' · ');
 return '<button class="trackrow '+(v.t===t?'sel':'')+'" data-track="'+i+'"><span>'+String(i+1).padStart(2,'0')+'</span><b>'+esc(t)+'</b>'+(details?'<em>'+esc(details)+'</em>':'')+ic('map')+'</button>'
}
function openRecord(v,stage='open'){
 const a=v.a,fetching=!a.complete&&stage==='open',onMap=graph?.disc&&cur.a.id===a.id;
 const top='<div class="hero">'+picture(a)+'<div><h3>'+esc(a.title)+'</h3><p>'+esc(a.artist)+(a.year?' · '+a.year:'')+'</p></div></div>';
 const pills=unique([...(v.profile||[]),...a.tags]).slice(0,5).map(t=>'<span>'+esc(musicTerm(t))+'</span>').join('');
 const link=a.url+(v.t&&a.storeIds?.[clean(v.t)]?'?i='+a.storeIds[clean(v.t)]:'');
 const record=item(a);
 const play=a.complete&&a.tracks.length?'<button class="primary sample" id="playAlbum" data-sample="'+esc(record.id)+'">'+ic('play')+tr('Reproducir álbum','Play album')+'</button>':'';
 const controls=play?'<div class="albumPlayback">'+play+fav(record)+'</div>':fav(record);
 const source=a.url?.includes('musicbrainz.org')?'MusicBrainz':a.origin==='soundcloud'?'SoundCloud':'Apple Music';
 const more='<div class="panelBtns albumActions">'+controls+(!onMap?'<button id="albumMap" class="chip">'+ic('map')+tr('Mapa del álbum','Album map')+'</button>':'')+
 (safeUrl(link)?'<a class="chip" target="_blank" rel="noopener noreferrer" href="'+safeUrl(link)+'">'+ic(source==='MusicBrainz'?'db':'music')+source+'</a>':'')+'</div>';
 const headline='<div class="meta"><strong>'+(a.complete?a.tracks.length+' '+(a.tracks.length===1?tr('canción','song'):tr('canciones','songs')):tr('Canciones','Songs'))+'</strong><span>'+tr('Elige una para ver su mapa','Choose a song to see its map')+'</span></div>';
 const alert=fetching?'<p class="loading" role="status">'+tr('Buscando las pistas del álbum…','Loading album tracks…')+'</p>':!a.complete?'<div class="loading">'+tr('No se pudo cargar el álbum completo. ','Could not load the full album. ')+'<button id="retry" class="smallLink">'+tr('Reintentar','Try again')+'</button></div>':'';
 const tracklist=a.tracks.map((t,i)=>'<div class="audioRow">'+trackline(a,t,i,v)+sampleButton(item(a,t))+'</div>').join('');
 const sourceLinks=[a.group?anchor('https://musicbrainz.org/release-group/'+a.group,'MusicBrainz'):'',a.tempoSource?tr('Tempo estimado por ','Tempo estimated by ')+anchor(a.tempoSource,a.tempoSource.includes('getsongbpm')?'GetSongBPM':'SongData.io'):''].filter(Boolean).join(' · ');
 const current=showPanel(tr('Álbum','Album'),'disc',top+(pills?'<div class="pills">'+pills+'</div>':'')+more+headline+alert+tracklist+(sourceLinks?'<div class="credits">'+sourceLinks+'</div>':''),{preserve:stage!=='open'});
 if(play)$('playAlbum').sampleItem=record;
 if($('albumMap'))$('albumMap').onclick=()=>expandAlbum(record);
 panel.querySelector('.fav').onclick=ev=>{toggleSave(record);ev.currentTarget.setAttribute('aria-pressed',String(isSaved(record)));ev.currentTarget.setAttribute('aria-label',isSaved(record)?tr('Quitar de guardados','Remove from Saved'):tr('Guardar álbum','Save album'));ev.currentTarget.title=ev.currentTarget.getAttribute('aria-label')};
 panel.querySelectorAll('.audioRow .sample').forEach((b,i)=>b.sampleItem=item(a,a.tracks[i]));
 panel.querySelectorAll('[data-track]').forEach(b=>b.onclick=()=>go(item(a,a.tracks[+b.dataset.track])));
 if($('retry'))$('retry').onclick=()=>openRecord(v);
 if(fetching)fetchTracks(a).then(()=>{if(panelVersion===current)openRecord(v,'done')}).catch(()=>{if(panelVersion===current)openRecord(v,'failed')});
}
