let noteTimer;
function notify(message,ms=2800){clearTimeout(noteTimer);$('toast').textContent=message;$('toast').hidden=false;noteTimer=setTimeout(()=>$('toast').hidden=true,ms)}
function sourceName(v){return v.a.origin==='soundcloud'?'SoundCloud':v.a.origin==='apple'?'iTunes':v.a.origin==='mb'?'MusicBrainz':v.a.origin==='lb'?'ListenBrainz':'Sonexo'}
function row(v,idx,search=false){
 const year=releaseYear(v.a,v.t);
 return '<button '+(search?'role="option" id="opt'+idx+'" aria-selected="false" ':'')+'class="result" data-num="'+idx+'">'+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+' · '+(v.t?tr('Canción','Song'):tr('Álbum','Album'))+(year?' · '+year:'')+(v.a.origin?' · '+sourceName(v):'')+'</small></span>'+ic(v.t?'music':'disc')+'</button>'
}
const isSaved=v=>saved.some(z=>z.id===v.id);
function fav(v){const on=isSaved(v),name=v.t?tr('Guardar canción o galaxia','Save song or galaxy'):on?tr('Quitar de guardados','Remove from saved'):tr('Guardar álbum','Save album');return '<button class="icon fav" '+(v.t?'aria-haspopup="dialog" ':'')+'title="'+name+'" aria-label="'+name+'" aria-pressed="'+on+'">'+ic('bookmark')+'</button>'}
function toggleSave(v){
 const was=isSaved(v);saved=was?saved.filter(z=>z.id!==v.id):[v,...saved];
 const ok=save('saved',saved.map(pack));
 if(typeof playerTools!=='undefined')playerTools.syncSave();
 if(typeof myOrbit!=='undefined'&&myOrbit.active)myOrbit.refresh();
 if(cur.id===v.id)document.querySelectorAll('.center .fav').forEach(btn=>btn.outerHTML=fav(v));
 notify((was?tr('Quitado de guardados','Removed from saved'):v.t?tr('Canción guardada','Song saved'):tr('Álbum guardado','Album saved'))+(ok?'':tr(' en esta sesión',' for this session')));
}
