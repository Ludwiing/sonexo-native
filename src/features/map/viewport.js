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
 if(!trace.hidden)trace.hidden=true;
 level=Math.max(levelFor(maxMagnification()),level);
 zoom=layerScale(0,Math.min(level,retained+1));
 const close=Math.max(1,zoom);
 plane.style.transform='translate('+tx+'px,'+ty+'px) scale('+close+')';
 // Esta propiedad se hereda en toda la malla. Durante el pellizco solo la
 // necesita el título central, el resto de los rótulos espera al final.
 const target=quickMap&&graph?graph.centerEl:plane;
 // La escala de lectura y del trazo se heredan en cientos de elementos.
 // El movimiento sigue siendo continuo entre cambios visibles de escala.
 const ratio=1/Math.max(.32,zoom),inverse=automatic?Math.round(ratio*200)/200:ratio;
 if(target!==inverseTarget||inverse!==inverseValue){
  if(inverseTarget&&inverseTarget!==target&&inverseTarget!==plane)inverseTarget.style.removeProperty('--inverse');
  target.style.setProperty('--inverse',inverse);
  inverseTarget=target;inverseValue=inverse;
 }
 if((!quickMap||explorer3d.enabled)&&motion.enabled)motion.move(tx,ty);
 if(graph){showBranches(continuous,automatic);explorer3d.render(automatic)}
 if(!automatic||lastWireZoom==null||Math.abs(lastWireZoom-zoom)>=.005)syncWireZoom();
 const badge=$('zoomVal');
 const caption=level<7.5?Math.round(zoom*100)+'%':tr('N ','L ')+Math.round(level);
 if(badge.textContent!==caption)badge.textContent=caption;
 const title=(level>=7.5?tr('Nivel ','Level ')+Math.round(level)+' · ':'')+tr('Restablecer zoom','Reset zoom');
 if(badge.title!==title)badge.title=title;
 const button=$('in'),atLimit=zoom>=maxMagnification()-1e-5;
 if(button.disabled!==atLimit)button.disabled=atLimit;
}
// Un único recorrido por canción. Un salto del cursor, una pestaña que
// vuelve a estar visible o el primer dato tardío se absorben sin un tirón.
function orbitZoom(ms,amount){
 const lens=graph.orbitLens??={base:level,depth:visibleDepth,offset:0,amount:0,target:0};
 if(amount!=null){
  // El gesto puede haber fijado otro zoom durante la expansión. Conservar
  // la separación visible mientras la cámara vuelve a seguir la música.
  const spread=graph.orbitAmount??0;
  if(Math.abs(amount-lens.target)>.035||(!lens.target&&Math.abs(amount-spread)>.035&&lens.blend==null)){
   lens.from=lens.amount;
   lens.spreadFrom=spread;
   lens.blend=0;
  }
  lens.target=amount;
  if(lens.blend<1){
   const t=lens.blend=Math.min(1,lens.blend+ms/1700);
   const f=t*t*(3-2*t);
   lens.amount=lens.from+(amount-lens.from)*f;
   graph.orbitAmount=lens.spreadFrom+(amount-lens.spreadFrom)*f;
  }else graph.orbitAmount=lens.amount=amount;
 }
 // Abrir el campo para revelar la órbita exterior en equipos con margen.
 // La separación entre planetas crece al mismo tiempo que el campo visual.
 const nextLevel=lens.base+.58*lens.amount;
 // Espaciar solo las actualizaciones subpíxel del zoom. Las portadas,
 // las líneas y los haces continúan moviéndose a la frecuencia de dibujo.
 if(motion.lightweight&&explorer3d.enabled){
  lens.elapsed=(lens.elapsed||0)+ms;
  if(nextLevel===level||lens.elapsed<100&&Math.abs(nextLevel-level)<.002&&lens.amount>0&&lens.amount<1){
   explorer3d.render(true);return;
  }
  lens.elapsed%=100;
 }
 level=nextLevel;
 const next=layerScale(0,Math.min(level,retained+1));
 const shift=(graph.center.y-graph.h/2)*(zoom-next);
 ty+=shift;lens.offset+=shift;
 setTransform(false,true);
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
function zoomStep(direction){
 if(typeof idleOrbit!=='undefined')idleOrbit.activity();
 if(direction>0)travel(level>0?Math.max(0,Math.ceil(level-.001)-1):levelFor(zoom+.15));
 else travel(level<0?Math.min(0,levelFor(Math.max(1,zoom-.15))):Math.floor(level+.001)+1);
}
function fit(){
 cancelClick();
 if(graph){delete graph.orbitLens;graph.awaiting=false;graph.inheritedLevel=0}
 level=ty=tx=0;
 if(typeof idleOrbit!=='undefined')idleOrbit.reset();
 explorer3d.reset();setTransform();
 if(typeof idleOrbit!=='undefined')idleOrbit.sync();
}
