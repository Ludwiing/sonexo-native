function trackline(a,t,i,v){
 const bpm=a.tempos?.[i],duration=a.durations?.[i]||'';
 return '<button class="trackrow '+(v.t===t?'sel':'')+'" data-track="'+i+'"><span>'+String(i+1).padStart(2,'0')+'</span><b>'+esc(t)+'</b>'+(bpm?'<em>'+bpm+' BPM</em>':duration?'<em>'+esc(duration)+'</em>':'')+ic('map')+'</button>'
}
function openRecord(v,stage='open'){
 const a=v.a,fetching=!a.complete&&stage!=='failed',onMap=!cur.t&&cur.a.id===a.id;
 const top='<div class="hero">'+picture(a)+'<div><h3>'+esc(a.title)+'</h3><p>'+esc(a.artist)+(a.year?' · '+a.year:'')+'</p></div></div>';
 const pills=unique([...(v.profile||[]),...a.tags]).slice(0,5).map(t=>'<span>'+esc(t)+'</span>').join('');
 const link=a.url+(v.t&&a.storeIds?.[clean(v.t)]?'?i='+a.storeIds[clean(v.t)]:'');
 const more='<div class="panelBtns">'+sampleButton(item(a))+(!onMap?'<button id="albumMap" class="primary">'+ic('map')+'Mapa del álbum</button>':'')+
 (safeUrl(link)?'<a class="chip" target="_blank" rel="noopener noreferrer" href="'+safeUrl(link)+'">'+ic(a.url.includes('musicbrainz.org')?'db':'music')+(a.url.includes('musicbrainz.org')?'MusicBrainz':'Apple Music')+'</a>':'')+fav(item(a))+'</div>';
 const headline='<div class="meta"><strong>'+(a.complete?a.tracks.length+' '+(a.tracks.length===1?'canción':'canciones'):'Canciones')+'</strong><span>Elige una para ver su mapa</span></div>';
 const alert=fetching?'<p class="loading" role="status">Buscando las pistas del álbum…</p>':!a.complete?'<div class="loading">No se pudo cargar el álbum completo. <button id="retry" class="smallLink">Reintentar</button></div>':'';
 const tracklist=a.tracks.map((t,i)=>'<div class="audioRow">'+trackline(a,t,i,v)+sampleButton(item(a,t))+'</div>').join('');
 const sourceLinks=[a.group?anchor('https://musicbrainz.org/release-group/'+a.group,'MusicBrainz'):'',a.tempoSource?'Tempo estimado por '+anchor(a.tempoSource,a.tempoSource.includes('getsongbpm')?'GetSongBPM':'SongData.io'):''].filter(Boolean).join(' · ');
 const current=showPanel('Álbum','disc',top+(pills?'<div class="pills">'+pills+'</div>':'')+more+headline+alert+tracklist+(sourceLinks?'<div class="credits">'+sourceLinks+'</div>':''),stage!=='open');
 panel.querySelector('.panelBtns .sample').sampleItem=item(a);
 if($('albumMap'))$('albumMap').onclick=()=>go(item(a));
 panel.querySelector('.fav').onclick=ev=>{toggleSave(item(a));ev.currentTarget.setAttribute('aria-pressed',String(isSaved(item(a))));ev.currentTarget.setAttribute('aria-label',isSaved(item(a))?'Quitar de guardados':'Guardar álbum');ev.currentTarget.title=ev.currentTarget.getAttribute('aria-label')};
 panel.querySelectorAll(".audioRow .sample").forEach((b,i)=>b.sampleItem=item(a,a.tracks[i]));
 panel.querySelectorAll('[data-track]').forEach(b=>b.onclick=()=>go(item(a,a.tracks[+b.dataset.track])));
 if($('retry'))$('retry').onclick=()=>openRecord(v);
 if(fetching)fetchTracks(a).then(()=>{if(panelVersion===current)openRecord(v,'done')}).catch(()=>{if(panelVersion===current)openRecord(v,'failed')});
}
