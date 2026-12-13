// Las pestañas agrupan las relaciones de la misma canción o álbum, sin
// fabricar puntuaciones para un artista ni interrumpir la cola del oyente.
const groupKinds=['genres','artists'];
function groupTitle(kind){
 return kind==='genres'?tr('Géneros','Genres'):tr('Artistas','Artists');
}
function groupHeading(kind){
 return kind==='genres'?tr('Géneros afines','Related genres'):tr('Artistas afines','Related artists');
}
function groupLabel(kind,name){
 return kind==='genres'?musicTerm(name):name;
}
function syncMapTabs(disc){
 const selection=mapSelection(),group=selection?.group;
 $('albums').setAttribute('aria-pressed',String(!group&&!cur.t&&!disc));
 $('songs').setAttribute('aria-pressed',String(!group&&(!!cur.t||disc)));
 for(const kind of groupKinds){
  const button=$(kind),on=group&&selection.mode===kind,title=groupTitle(kind);
  const label=on?groupLabel(kind,group.name):title;
  button.querySelector('.tabValue').textContent=label;
  button.setAttribute('aria-pressed',String(!!on));
  button.title=on?title+' · '+label:groupHeading(kind);
  button.setAttribute('aria-label',on?button.title:title);
 }
 const reset=$('restoreAffinity');
 reset.hidden=!selection;
 reset.title=selection?.restore?tr('Restaurar afinidad','Restore affinity'):tr('Quitar filtro','Clear filter');
 reset.setAttribute('aria-label',reset.title);
}
function showAffinityGroup(seed,kind,group){
 if(cur!==seed||!group?.matches.length)return;
 if(duringMix()){notify(tr('Espera a que termine el fundido.','Wait for the crossfade to finish.'));return}
 const origin=trail[at]?.origin;
 const rows=group.matches.slice(0,8).map(m=>origin&&keyOf(m.v)===keyOf(origin)?{...m,origin:true}:m);
 dismiss();++renderId;loopMotion.release();
 pushMapStep(seed,false,origin);
 mode=kind;active=rows;suggestionCache=null;
 trail[at].selection={weights,mode,active,group:{key:group.key,name:group.name}};
 level=tx=ty=0;
 draw();
 const count=graph.bands[0].length;
 notify(groupLabel(kind,group.name)+' · '+count+(count===1?tr(' conexión',' connection'):tr(' conexiones',' connections')));
}
function openAffinityGroups(kind){
 const seed=cur,byArtist=kind==='artists',title=groupTitle(kind);
 const selected=mapSelection(),picked=selected?.mode===kind?selected.group:null;
 // Buscar y ordenar por lo que ve el usuario sin reemplazar las claves
 // del catálogo que usan la selección, el historial y el cálculo de afinidad.
 const groups=affinityGroups(seed,kind,active).map(group=>{
  const name=groupLabel(kind,group.name);
  const key=name===group.name?group.key:group.key+'\n'+clean(name);
  return {group,name,key,matches:group.matches};
 });
 const reference=seed.t?tr('Canciones afines a','Songs similar to'):tr('Álbumes afines a','Albums similar to');
 const label=byArtist?tr('Buscar artista','Search artists'):tr('Buscar género','Search genres');
 const summary=reference+tr(' «',' “')+seed.title+tr('»','”');
 showPanel(groupHeading(kind),kind,
  '<div class="groupBrowser"><div class="groupBase">'+picture(seed.a)+'<span class="desc"><small>'+reference+'</small><b>'+esc(seed.title)+'</b><small>'+esc(seed.artist)+'</small></span>'+
  (picked?'<button id="clearGroup" class="smallLink">'+tr('Quitar filtro','Clear filter')+'</button>':'')+'</div>'+
  '<div class="groupTools"><label>'+ic('search')+'<input id="groupQuery" type="search" autocomplete="off" placeholder="'+label+'" aria-label="'+label+'"></label>'+
  '<select id="groupOrder" aria-label="'+tr('Ordenar ','Sort ')+title.toLowerCase()+'"><option value="affinity">'+tr('Afinidad','Affinity')+'</option><option value="name">'+tr('Nombre A–Z','Name A–Z')+'</option></select></div>'+
  '<div class="groupMeta" role="status" id="groupMeta"></div><div id="groupResults" aria-label="'+esc(summary)+'"></div></div>');
 const results=$('groupResults'),query=$('groupQuery'),order=$('groupOrder');
 const version=panelVersion;
 let visible=[],pageSize=20;
 function render(){
  const page=visible.slice(0,pageSize);
  $('groupMeta').textContent=visible.length?
   (byArtist?tr('Elige un artista para ver sus conexiones en el mapa.','Choose an artist to see their connections on the map.'):
    tr('Elige un género para ver sus conexiones en el mapa.','Choose a genre to see its connections on the map.')):
   groups.length?tr('Sin coincidencias. Prueba con otro nombre.','No matches. Try another name.'):
    tr('Faltan datos para estos criterios. Prueba a ajustar la afinidad.','Not enough data for these criteria. Try adjusting affinity.');
  results.innerHTML=page.map(({group,name,matches},i)=>{
   const top=matches[0],v=top.v,n=matches.length;
   const count=n+(seed.t?(n===1?tr(' canción',' song'):tr(' canciones',' songs')):(n===1?tr(' álbum',' album'):tr(' álbumes',' albums')));
   const track=v.title+(byArtist?'':' · '+v.artist);
   const percent=Math.round(top.score*100/24)+'%';
   return '<button class="result groupChoice'+(picked?.key===group.key?' hi':'')+'" data-group="'+i+'">'+picture(v.a)+
    '<span class="desc"><b>'+esc(name)+'</b><small>'+esc(track)+'</small></span>'+
    '<span class="groupValue"><b title="'+tr('Afinidad de ','Affinity for ')+esc(v.title)+'">'+percent+'</b><small>'+count+'</small></span>'+ic('next')+'</button>';
  }).join('')+(page.length<visible.length?'<button class="smallLink" id="moreGroups">'+tr('Ver más','Show more')+'</button>':'');
  loadArt(results);
 }
 function filter(){
  pageSize=20;
  visible=filterGroups(groups,query.value,order.value);
  render();$('details').scrollTop=0;
 }
 query.oninput=order.onchange=filter;
 if(picked)$('clearGroup').onclick=()=>{dismiss();restoreAffinity()};
 results.onclick=e=>{
  if(panelVersion!==version||cur!==seed)return;
  if(e.target.closest('#moreGroups')){
   const first=pageSize;pageSize+=20;render();
   results.querySelector('[data-group="'+first+'"]')?.focus();return;
  }
  const row=e.target.closest('[data-group]');
  if(row)showAffinityGroup(seed,kind,visible[+row.dataset.group].group);
 };
 filter();
}
for(const kind of groupKinds)$(kind).onclick=()=>openAffinityGroups(kind);
