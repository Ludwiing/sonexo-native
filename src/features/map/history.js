function rememberView(){
 if(at<0)return;
 // Evitar que el alejamiento se acumule entre canciones de Affinity Loop.
 if(graph.orbitLens){
  level=graph.orbitLens.base;
  ty-=graph.orbitLens.offset;
  visibleDepth=graph.orbitLens.depth;
  delete graph.orbitLens;
 }
 // El historial conserva las conexiones originales aunque cambie el catálogo.
 // Se liberan los elementos de la vista al salir de ella.
 for(const d of graph.mounted.keys()){
  for(const i of graph.bands[d])delete graph.records[i].el;
 }
 // La función de seguimiento captura el botón y, con él, el mapa anterior.
 graph.followTrace=null;
 graph.awaiting=false;graph.mounted.clear();delete graph.centerEl;delete graph.measure;
 savedGraphs.delete(views[at]);
 // Una letra puede llegar antes de salir pero después del último dibujo.
 const lyricsRevision=graph.lyricsRevision??(typeof lyricRevision==='function'?lyricRevision():0);
 const view={level,tx,ty,depth:visibleDepth,w:graph.w,h:graph.h,mode,weights,active,lyricsRevision,net:graph};
 views[at]=view;
 savedGraphs.add(view);
 if(savedGraphs.size>5){
  const old=savedGraphs.values().next().value;
  delete old.net;savedGraphs.delete(old);
 }
}
function refreshViewLyrics(view,v,selection,origin){
 // Conservar la búsqueda manual. Al redibujar, el mapa evalúa de nuevo las
 // pistas de ListenBrainz sin convertir el recuento de escuchas en afinidad.
 if(view.mode==='community'||view.mode==='sound'||view.mode==='galaxy')return view.active;
 if(!selection)return keepOrigin(v,related(v),origin);
 // Una mezcla o grupo conserva su propia lista. No introducir un origen
 // de otro género o artista que el usuario había dejado fuera del grupo.
 const rows=selection.active.filter(m=>allowsSong(v,m.v)).map(m=>match(v,m.v)).filter(m=>m.linked);
 rows.sort(compareGroupMatches);
 const previous=selection.active.find(m=>m.origin)?.v;
 selection.active=keepOrigin(v,rows,previous);
 return selection.active;
}
