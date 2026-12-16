function pushMapStep(v,disc,origin){
 rememberView();
 for(const view of views.splice(at+1))savedGraphs.delete(view);
 trail.splice(at+1);
 // Cambiar de pestaña o de filtro conserva el origen de la canción.
 trail.push({v,disc,origin,suggested:trail[at]?.suggested&&v===cur});
 if(trail.length>80){trail.shift();savedGraphs.delete(views.shift())}
 at=trail.length-1;
}
function go(v,push=true,start=null,disc=false,via=null,resetZoom=false,shared=null){
 if(!v)return;
 if(push&&typeof myOrbit!=='undefined'&&myOrbit.active&&!via)myOrbit.close();
 const origin=disc||shared?null:push?(via||previousNode(graph,v)):trail[at]?.origin;
 if(opening){opening=null;$('toast').hidden=true}
 cancelClick();dismiss();closeSearch(true);$('query').blur();
 if(shared||(push&&(v.id!==cur.id||disc!==(mode==='tracks')||trail[at]?.selection||trail[at]?.atlas))||at===-1){
  pushMapStep(v,disc,origin);
 }
 // Elegir explícitamente la misma pista de portada también cuenta.
 if(push)trail[at].suggested=false;
 cur=v;const id=++renderId;mode=disc?'tracks':'style';suggestionCache=null;
 recent=[v,...recent.filter(x=>x.id!==v.id)].slice(0,50);save('recent',recent.map(pack));
 const view=!push&&views[at],sameSize=view&&view.w===app.clientWidth&&view.h===($('stage').clientHeight||app.clientHeight);
 const refreshLyrics=view&&view.weights===weights&&v.t&&!disc&&!trail[at]?.atlas&&
  typeof lyricRevision==='function'&&(weights.lyrics||affinityLanguage!=='any')&&view.lyricsRevision!==lyricRevision();
 const stored=sameSize&&view.weights===weights&&!refreshLyrics&&view.net;
 if(shared)trail[at].selection={weights,active:shared,mode:'galaxy'};
 const selection=shared?trail[at].selection:!push&&trail[at]?.selection?.weights===weights&&trail[at].selection;
 active=refreshLyrics?refreshViewLyrics(view,v,selection,origin):
  stored?view.active:selection?selection.active:disc?albumTracks(v.a):keepOrigin(cur,related(cur),origin);
 if(selection)mode=selection.mode;
 if(!push&&trail[at]?.atlas)mode=trail[at].atlas.kind;
 if(stored||refreshLyrics){mode=view.mode;savedGraphs.delete(view);delete view.net}
 if(sameSize){
  level=view.level;tx=view.tx;ty=view.ty;
 }else{
  // Una pista nueva cambia el punto de interés, no la escala elegida.
  // El historial guarda su propia cámara y el logo sigue volviendo al inicio.
  tx=ty=0;
  if(resetZoom||!v.t||disc)level=0;
  else if(view)level=view.level;
 }
 draw(true,sameSize?view.depth:-1,stored);
 if(start&&v.t)graph.centerEl.classList.add('pickedSong');
 if(start&&motion.enabled&&!motion.backgrounded){
  const to=nodes.querySelector('.center .art'),r=to.getBoundingClientRect();
  // El desplazamiento se mide en pantalla, pero se anima dentro de la
  // escala de la portada y del plano. Compensar ambas también en 3D.
  const scale=Math.max(.32,zoom);
  const dx=(start.left+start.width/2-r.left-r.width/2)/scale,dy=(start.top+start.height/2-r.top-r.height/2)/scale;
  // El destello y la portada viajan juntos con una sola medición del destino.
  const frames=[{transform:'translate('+dx+'px,'+dy+'px) scale('+start.width/r.width+')'},{transform:'none'}];
  const timing={duration:510,easing:'cubic-bezier(.2,.72,.24,1)'};
  to.animate(frames,timing);
  graph.centerEl.querySelector('.songLight')?.animate(frames,timing);
 }
 if(push&&v.t&&!disc&&!via&&!resetZoom&&!graph.atlas&&typeof followServiceSelection==='function')followServiceSelection(v);
 if(disc||stored||refreshLyrics||selection||graph.atlas)return;
 if(v.t&&v.a.i==null&&active.length<5)listen(id,false);
 if(!v.t&&v.a.mbid&&v.a.i==null&&active.length<5)moreAlbums(v,id);
 if(v.a.i==null&&v.a.storeArtist&&active.length<5&&!v.t){
   apple('lookup',{id:v.a.storeArtist,entity:'album',limit:15}).then(res=>{
    if(id!==renderId)return;
    res.filter(t=>t.wrapperType==='collection').forEach(fromStore);
    active=keepOrigin(v,related(v),trail[at]?.origin);draw(false)
   }).catch(()=>{});
 }
}
function navigate(dir){if(!trail[at+dir])return;rememberView();at+=dir;go(trail[at].v,false,null,trail[at].disc)}
async function listen(id=renderId,manual=true){
 const v=cur;
 if(manual)notify(tr('Buscando conexiones en ListenBrainz…','Looking for connections on ListenBrainz…'),13000);
 try{
  const matches=await neighbors(v,()=>renderId!==id);if(id!==renderId)return;
  if(!matches.length)throw Error('empty');
  const rows=keepOrigin(v,matches.slice(0,8),trail[at]?.origin,true);
  // Una búsqueda automática no debe borrar afinidades verificables con
  // resultados que solo tienen un recuento de escuchas.
  if(!manual&&active.some(m=>m.linked!==false&&m.score>0)){
   const hasStar=active.some(qualifies);
   if(!rows.some(m=>{
    if(m.origin)return false;
    const local=match(v,m.v);
    return hasStar?qualifies(local):local.linked;
   }))return;
  }
  mode='community';active=rows;draw();notify(tr('Conexiones de ListenBrainz','ListenBrainz connections'));
 }catch{
  if(id!==renderId)return;
  if(manual)notify(tr('Sin coincidencias disponibles en ListenBrainz. Se mantiene el mapa actual.','No matches on ListenBrainz. Your current map is unchanged.'),4000);
  if(!active.length&&!v.a.complete)fetchTracks(v.a).then(()=>{if(renderId===id&&mode==='style'){active=keepOrigin(v,related(v),trail[at]?.origin);draw(false)}}).catch(()=>{});
 }
}
