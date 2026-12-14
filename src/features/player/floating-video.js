// Solo se mueve la superficie visible. El iframe nunca cambia de padre.
const floatingVideo=(()=>{
 const dock=$('youtubeDock'),group=$('mediaDock'),handle=$('youtubeDrag'),restore=$('youtubeMaximize');
 let active=false,drag=null,layoutFrame=0,temporary=false;
 const positions=new Map();
 // En horizontal estrecho el video ocupa su propia celda, separado de la barra.
 function surface(){
  return !active&&group?.offsetWidth?group:dock;
 }
 const mode=(el=surface())=>active?'mini':el===group?(window.innerWidth<=680?'phone':'full'):'widePhone';
 function bounds(){
  const el=surface(),viewport=window.visualViewport;
  const styles=getComputedStyle(el);
  const inset=side=>Math.max(4,parseFloat(styles.getPropertyValue('--safe-'+side))||0);
  const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
  const x=left+inset('left'),y=top+inset('top');
  const width=Math.max(0,left+(viewport?.width??window.innerWidth)-inset('right')-el.offsetWidth-x);
  const height=Math.max(0,top+(viewport?.height??window.innerHeight)-inset('bottom')-el.offsetHeight-y);
  // En el teléfono se conserva el hueco del reproductor en la cuadrícula.
  const relative=styles.position==='relative';
  const baseX=relative?el.offsetLeft:0,baseY=relative?el.offsetTop:0;
  return {el,x,y,width,height,baseX,baseY};
 }
 function place(area,point){
  const {el,x,y,width,height,baseX,baseY}=area;
  const left=Math.round(x+width*point.x-baseX),top=Math.round(y+height*point.y-baseY);
  el.style.transform='translate3d('+left+'px,'+top+'px,0)';
 }
 function move(area,left,top){
  const point={x:area.width?limit((left-area.x)/area.width,0,1):0,
   y:area.height?limit((top-area.y)/area.height,0,1):0};
  positions.set(mode(area.el),point);
  temporary=false;
  place(area,point);
 }
 function resize(){
  if(layoutFrame||dock.hidden)return;
  layoutFrame=requestAnimationFrame(()=>{
   layoutFrame=0;
   if(dock.hidden)return;
   cancel();
   const area=bounds();
   const point=temporary?{x:0,y:0}:positions.get(mode());
   if(area.el===group)dock.style.removeProperty('transform');
   if(point)place(area,point);
   else area.el.style.removeProperty('transform');
  });
 }
 function cancel(){
  if(!drag)return;
  const {id}=drag;
  drag=null;
  if(handle.hasPointerCapture(id))handle.releasePointerCapture(id);
  dock.classList.remove('dragging');
 }
 function currentPoint(){
  const area=bounds(),rect=area.el.getBoundingClientRect();
  return {area,rect,right:rect.left>area.x+area.width/2,bottom:rect.top>area.y+area.height/2};
 }
 function switchSide(){
  const {area,rect,right}=currentPoint();
  move(area,area.x+(right?0:area.width),rect.top);
 }
 function shiftCorner(){
  const {area,right,bottom}=currentPoint();
  move(area,area.x+(!bottom?area.width:0),area.y+(right?area.height:0));
 }
 handle.onpointerdown=e=>{
  if(drag||e.button!==0||!e.isPrimary)return;
  const {area,rect}=currentPoint();
  handle.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,area,startX:e.clientX,startY:e.clientY,left:rect.left,top:rect.top};
  dock.classList.add('dragging');
 };
 function slide(e){
  if(!drag||drag.id!==e.pointerId)return;
  const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY;
  if(!drag.moved&&Math.hypot(dx,dy)<4)return;
  drag.moved=true;
  move(drag.area,drag.left+dx,drag.top+dy);
 }
 handle.onpointermove=slide;
 handle.onpointerup=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  slide(e);
  const tap=!drag.moved;
  cancel();
  if(tap)shiftCorner();
 };
 handle.onpointercancel=handle.onlostpointercapture=e=>{if(drag?.id===e.pointerId)cancel()};
 handle.onclick=e=>{if(!e.detail)shiftCorner()};
 handle.onkeydown=e=>{
  const step=e.shiftKey?48:12;
  const offset={ArrowUp:[0,-step],ArrowDown:[0,step],ArrowLeft:[-step,0],ArrowRight:[step,0]}[e.key];
  if(!offset)return;
  e.preventDefault();e.stopPropagation();
  const {area,rect}=currentPoint();
  move(area,rect.left+offset[0],rect.top+offset[1]);
 };
 function listen(on){
  const method=on?'addEventListener':'removeEventListener';
  window[method]('resize',resize);
  window[method]('blur',cancel);
  window.visualViewport?.[method]('resize',resize);
  window.visualViewport?.[method]('scroll',resize);
 }
 function set(on,transient=false){
  if(on===active)return;
  active=on;temporary=on&&transient;
  cancel();
  if(layoutFrame)cancelAnimationFrame(layoutFrame);
  layoutFrame=0;
  dock.classList.toggle('floating',on);
  restore.hidden=!on;
  dock.style.removeProperty('transform');
  if(!group)listen(on);
  if(on){
   const area=bounds();
   if(temporary)place(area,{x:0,y:0});
   else if(!positions.has('mini')){
    const top=window.innerWidth<=680?Math.max(area.y+60,70):area.y+area.height-110;
    move(area,area.x+area.width-8,Math.max(area.y,top));
   }else place(area,positions.get('mini'));
  }else if(group&&positions.has(mode()))place(bounds(),positions.get(mode()));
 }
 if(group){
  listen(true);
  // Una letra larga y una rotación del dispositivo cambian los límites.
  if(window.ResizeObserver){
   const observer=new ResizeObserver(resize);
   observer.observe(group);observer.observe(dock);
  }
 }
 return {set,switchSide,get active(){return active}};
})();
