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
 graph.awaiting=false;graph.mounted.clear();delete graph.centerEl;delete graph.measure;
 savedGraphs.delete(views[at]);
 const view={level,tx,ty,depth:visibleDepth,w:graph.w,h:graph.h,mode,weights,active,net:graph};
 views[at]=view;
 savedGraphs.add(view);
 if(savedGraphs.size>5){
  const old=savedGraphs.values().next().value;
  delete old.net;savedGraphs.delete(old);
 }
}
