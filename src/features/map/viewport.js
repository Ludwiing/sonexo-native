let cur=item(SEED[0]),trail=[],at=-1,active=[],mode='style',renderId=0,zoom=1,tx=0,ty=0;
const plane=$('plane'),nodes=$('nodes'),stage=$('stage');
let graph,visibleDepth=-1,level=0;
const views=[];
const savedGraphs=new Set();

// El nivel es logarítmico. La escala CSS del mapa nunca se aproxima a cero.
function setTransform(){
 const w=app.clientWidth,h=app.clientHeight;
 const reach=.54*layerScale(Math.max(0,Math.min(visibleDepth,level+2)),level);
 tx=limit(tx,-w*reach,w*reach);ty=limit(ty,-h*reach,h*reach);
 $('trace').hidden=true;
 zoom=layerScale(0,limit(level,levelFor(2.4),retained+1));
 const close=Math.max(1,zoom);
 plane.style.transform='translate('+tx+'px,'+ty+'px) scale('+close+')';
 plane.style.setProperty('--inverse',1/Math.max(.32,zoom));
 if(motion.enabled)motion.move(tx,ty);
 if(graph){showBranches();explorer3d.render()}
 const badge=$('zoomVal');
 badge.textContent=level<7.5?Math.round(zoom*100)+'%':'N '+Math.round(level);
 badge.title=(level>=7.5?'Nivel '+Math.round(level)+' · ':'')+'Restablecer zoom';
 $('in').disabled=zoom>=2.39999;
}
function travel(next,x=0,y=0){
 if(!Number.isFinite(next))return;
 cancelClick();
 const old=level;
 level=Math.abs(next)<1e-6?0:Math.max(levelFor(2.4),next);
 const ratio=layerScale(old,level);
 tx=x-(x-tx)*ratio;ty=y-(y-ty)*ratio;
 if(level>old&&level>1){
  // El punto de zoom sigue el gesto, pero el conjunto no se pierde en una esquina.
  const keep=Math.pow(.67,level-old);
  tx*=keep;ty*=keep;
 }
 setTransform();
}
function magnifyBy(factor,x,y){
 if(factor>0)travel(level+limit(levelFor(factor),-2,2),x,y);
}
function zoomStep(direction){
 if(direction>0)travel(level>0?Math.max(0,Math.ceil(level-.001)-1):levelFor(zoom+.15));
 else travel(level<0?Math.min(0,levelFor(Math.max(1,zoom-.15))):Math.floor(level+.001)+1);
}
function fit(){cancelClick();if(graph)graph.awaiting=false;level=ty=tx=0;explorer3d.reset();setTransform()}
