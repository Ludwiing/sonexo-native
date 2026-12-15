let cur=item(SEED[0]),trail=[],at=-1,active=[],mode='style',renderId=0,zoom=1,tx=0,ty=0;
const plane=$('plane'),nodes=$('nodes'),stage=$('stage');
let graph,visibleDepth=-1,level=0;
const views=[];
const savedGraphs=new Set();

// Cada señal modifica la cámara de inmediato. En los gestos continuos basta
// proyectar el último estado del cuadro, incluso al girar y ampliar a la vez.
let quickMap=false,mapFrame=0,movePending=false,resumeTransform=false;
let inverseTarget,inverseValue;
function mapVisibility(hidden){
 if(hidden&&mapFrame){
  cancelAnimationFrame(mapFrame);
  mapFrame=0;
  resumeTransform=true;
 }else if(!hidden&&resumeTransform)setTransform();
}
function scheduleMapTransform(continuous=false,orbitOnly=false){
 if(motion.backgrounded){resumeTransform=true;return}
 if(!quickMap&&!continuous){setTransform();return}
 // El ratón y el trackpad también pueden enviar varios eventos en un
 // cuadro. Al combinar giro, nueva escala y paneo solo se proyecta una vez.
 if(!orbitOnly)movePending=true;
 if(!mapFrame)mapFrame=requestAnimationFrame(()=>{
  mapFrame=0;
  if(movePending)setTransform(true);
  else explorer3d.render();
 });
}
function setQuickMap(active){
 if(quickMap===active)return;
 quickMap=active;
 stage.classList.toggle('quickMap',active);
 if(!active&&graph){
  graph.labelKey=null;
  setTransform();
 }
}

const maxMagnification=()=>explorer3d.enabled?4:2.4;
// Actualizar solo el SVG y solo con cambios de escala. Por encima del 100 %
// el plano completo ya crece por CSS, compensamos esa ampliación del trazo.
let lastWireZoom;
function syncWireZoom(){
 if(zoom===lastWireZoom)return;
 lastWireZoom=zoom;
 const style=$('wires').style;
 // El grosor subpíxel ya resta intensidad al trazo. Conservar un mínimo
 // visible, incluso tras combinar la opacidad del nivel y la profundidad.
 const scale=zoom<1?.90+.10*zoom**.78:1+.16*Math.log2(zoom);
 const light=zoom<1?.79+.21*zoom**.82:1+.05*Math.log2(zoom);
 style.setProperty('--wireScale',(scale/Math.max(1,zoom)).toFixed(4));
 style.setProperty('--wireLight',light.toFixed(4));
 style.setProperty('--indirectLight',(.93+.07*Math.min(1,zoom)).toFixed(4));
}
// El nivel es logarítmico. La escala CSS del mapa nunca se aproxima a cero.
function setTransform(continuous=false,automatic=false){
 if(mapFrame){cancelAnimationFrame(mapFrame);mapFrame=0}
 movePending=resumeTransform=false;
 if(!explorer3d.enabled){
  const w=graph?.w||app.clientWidth,h=graph?.h||app.clientHeight;
  const lens=graph?.orbitLens,base=lens?.base??level,offset=lens?.offset??0;
  const reach=.54*layerScale(Math.max(0,Math.min(lens?.depth??visibleDepth,base+2)),base);
  tx=limit(tx,-w*reach,w*reach);ty=limit(ty,offset-h*reach,offset+h*reach);
 }
 const trace=$('trace');
 if(!trace.hidden&&(!automatic||!graph?.followTrace))trace.hidden=true;
 level=Math.max(levelFor(maxMagnification()),level);
 zoom=layerScale(0,Math.min(level,retained+1));
 const close=Math.max(1,zoom);
 plane.style.transform='translate('+tx+'px,'+ty+'px) scale('+close+')';
 // Esta propiedad se hereda en toda la malla. Durante el pellizco solo la
 // necesita el título central, el resto de los rótulos espera al final.
 const target=quickMap&&graph?graph.centerEl:plane;
 // La escala de lectura y del trazo se heredan en cientos de elementos.
 // El movimiento sigue siendo continuo entre cambios visibles de escala.
 const ratio=1/Math.max(.32,zoom),steps=automatic&&graph?.w<681?100:200;
 const inverse=automatic?Math.round(ratio*steps)/steps:ratio;
 if(target!==inverseTarget||inverse!==inverseValue){
  if(inverseTarget&&inverseTarget!==target&&inverseTarget!==plane)inverseTarget.style.removeProperty('--inverse');
  target.style.setProperty('--inverse',inverse);
  inverseTarget=target;inverseValue=inverse;
 }
 if((!quickMap||explorer3d.enabled)&&motion.enabled)motion.move(tx,ty);
 if(graph){showBranches(continuous,automatic);explorer3d.render(automatic)}
 if(!automatic||lastWireZoom==null||Math.abs(lastWireZoom-zoom)>=(graph?.w<681 ? .008 : .005))syncWireZoom();
 syncMapZoom();
}
function syncMapZoom(){
 if(typeof myOrbit!=='undefined'&&myOrbit.active)return;
 const badge=$('zoomVal');
 // El redondeo normal anunciaría el 100 % varios segundos antes del relevo.
 const percent=graph?.orbitLens?.returning&&zoom<1?Math.min(99,Math.round(zoom*100)):Math.round(zoom*100);
 const caption=level<7.5?percent+'%':tr('N ','L ')+Math.round(level);
 if(badge.textContent!==caption)badge.textContent=caption;
 const title=(level>=7.5?tr('Nivel ','Level ')+Math.round(level)+' · ':'')+tr('Restablecer zoom','Reset zoom');
 if(badge.title!==title)badge.title=title;
 const button=$('in'),atLimit=zoom>=maxMagnification()-1e-5;
 if(button.disabled!==atLimit)button.disabled=atLimit;
}
// Un único recorrido por canción. Un salto del cursor, una pestaña que
// vuelve a estar visible o el primer dato tardío se absorben sin un tirón.
function orbitZoom(ms,amount,returning=false,duration=0,direct=false){
 const lens=graph.orbitLens??={base:level,depth:visibleDepth,offset:0,target:0};
 let nextLevel=level;
 if(amount!=null){
  // En móvil ampliamos el campo visible sin abrir ramas. Mantener
  // la misma reducción relativa. Un gesto inicia un tramo en su escala.
  const peak=lens.peak??=Math.max(0,lens.base)+levelFor(graph.w<681 ? .50 : .65);
  // Al arrastrar, la posición absoluta sustituye tanto el tramo iniciado
  // por un gesto anterior como cualquier interpolación aún en curso.
  if(direct){lens.start=0;lens.resume=undefined}
  else if(lens.targetLevel==null&&amount<1&&!returning)lens.start=amount;
  if(!direct&&lens.targetLevel==null&&returning&&amount>0&&amount<1&&level>0){
   // Si el usuario cambió el zoom durante el regreso, continuar desde ahí.
   lens.resume=lens.target=amount;
  }
  if(!returning||amount>lens.resume)lens.resume=undefined;
  if(lens.start&&amount<lens.start&&!returning)lens.start=0;
  const start=returning?0:lens.start||0;
  amount=(amount-start)/(1-start);
  const target=returning?(lens.resume?lens.base*(amount/lens.resume):peak*amount):
   lens.base+(peak-lens.base)*amount;
  // La pendiente máxima del coseno es π/duración. En clips cortos,
  // un cuadro lento puede avanzar mucho sin que el usuario haya saltado.
  const expected=duration>0?Math.PI*ms/(duration*1000*(1-start)):0;
  const jumped=Math.abs(amount-lens.target)>expected+.035||
   Math.abs(target-(lens.targetLevel??level))>expected*Math.max(peak,peak-lens.base)+.08;
  const endpoint=amount===1||returning&&amount===0;
  if(direct||endpoint)lens.blend=1;
  else if(jumped){
   lens.fromLevel=level;
   lens.blend=0;
  }
  lens.target=amount;
  lens.targetLevel=target;
  lens.returning=returning;
  if(lens.blend<1){
   const t=lens.blend=Math.min(1,lens.blend+ms/1700);
   const f=t*t*(3-2*t);
   nextLevel=t===1?target:lens.fromLevel+(target-lens.fromLevel)*f;
  }else nextLevel=target;
 }
 // Espaciar solo las actualizaciones subpíxel del zoom. Las portadas,
 // las líneas y los haces continúan moviéndose a la frecuencia de dibujo.
 lens.elapsed=(lens.elapsed||0)+ms;
 const threshold=motion.lightweight?.002:.0005;
 if(nextLevel===level||!direct&&lens.elapsed<100&&Math.abs(nextLevel-level)<threshold&&lens.target>0&&lens.target<1){
  explorer3d.render(true);
  return;
 }
 lens.elapsed=0;
 level=nextLevel;
 const next=layerScale(0,Math.min(level,retained+1));
 const shift=(graph.center.y-graph.h/2)*(zoom-next);
 ty+=shift;lens.offset+=shift;
 setTransform(false,true);
}
// El proveedor puede cambiar de pista entre dos fotogramas. Completar
// también la cámara antes de que el historial restaure la escala manual.
function finishOrbitZoom(track){
 const lens=graph?.orbitLens;
 if(!track||graph?.root?.id!==track.id||lens?.targetLevel==null)return;
 ty-=lens.offset;
 delete graph.orbitLens;
 level=0;zoom=1;
 scheduleMapTransform();
}
function travel(next,x=0,y=0,continuous=false){
 if(!Number.isFinite(next))return;
 if(graph)delete graph.orbitLens;
 cancelClick();
 const old=level;
 level=Math.abs(next)<1e-6?0:Math.max(levelFor(maxMagnification()),next);
 if(graph?.inheritedLevel&&level<old)graph.inheritedLevel=Math.max(0,Math.min(level,graph.inheritedLevel));
 const ratio=layerScale(old,level);
 tx=x-(x-tx)*ratio;ty=y-(y-ty)*ratio;
 if(!explorer3d.enabled&&level>old&&level>1){
  // Solo la vista plana amortigua el desplazamiento al alejarse.
  const keep=Math.pow(.67,level-old);
  tx*=keep;ty*=keep;
 }
 scheduleMapTransform(continuous);
}
function magnifyBy(factor,x,y){
 if(factor>0)travel(level+limit(levelFor(factor),-2,2),x,y,true);
}
function zoomStepLevel(direction,level,zoom){
 if(direction>0)return level>0?Math.max(0,Math.ceil(level-.001)-1):levelFor(zoom+.15);
 return level<0?Math.min(0,levelFor(Math.max(1,zoom-.15))):Math.floor(level+.001)+1;
}
function zoomStep(direction){
 if(typeof idleOrbit!=='undefined')idleOrbit.activity();
 travel(zoomStepLevel(direction,level,zoom));
}
function fit(){
 cancelClick();
 if(graph){delete graph.orbitLens;graph.awaiting=false;graph.inheritedLevel=0}
 level=ty=tx=0;
 if(typeof idleOrbit!=='undefined')idleOrbit.reset();
 explorer3d.reset();setTransform();
 if(typeof idleOrbit!=='undefined')idleOrbit.sync();
}
