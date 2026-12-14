// Cambiar solo la geometría. Mover el iframe en el DOM reiniciaría la sesión.
const floatingVideo=(()=>{
 const dock=$('youtubeDock'),handle=$('youtubeDrag'),restore=$('youtubeMaximize');
 let active=false,position=null,drag=null,layoutFrame=0;
 function bounds(){
  const viewport=window.visualViewport;
  const styles=getComputedStyle(dock);
  const inset=side=>Math.max(4,parseFloat(styles.getPropertyValue('--safe-'+side))||0);
  const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
  const x=left+inset('left'),y=top+inset('top');
  const width=Math.max(0,left+(viewport?.width??window.innerWidth)-inset('right')-dock.offsetWidth-x);
  const height=Math.max(0,top+(viewport?.height??window.innerHeight)-inset('bottom')-dock.offsetHeight-y);
  return {x,y,width,height};
 }
 function place(area,point){
  const {x,y,width,height}=area;
  const left=Math.round(x+width*point.x),top=Math.round(y+height*point.y);
  dock.style.transform='translate3d('+left+'px,'+top+'px,0)';
 }
 function move(area,left,top){
  position={x:area.width?limit((left-area.x)/area.width,0,1):0,
   y:area.height?limit((top-area.y)/area.height,0,1):0};
  place(area,position);
 }
 function resize(){
  if(!active||layoutFrame)return;
  layoutFrame=requestAnimationFrame(()=>{
   layoutFrame=0;
   if(!active)return;
   cancel();
   place(bounds(),position||{x:0,y:0});
  });
 }
 function cancel(){
  if(!drag)return;
  const {id}=drag;
  drag=null;
  if(handle.hasPointerCapture(id))handle.releasePointerCapture(id);
  dock.classList.remove('dragging');
 }
 function shiftCorner(){
  const {x,y}=position||{x:0,y:0};
  position=x<.5?(y<.5?{x:1,y:0}:{x:0,y:0}):(y<.5?{x:1,y:1}:{x:0,y:1});
  place(bounds(),position||{x:0,y:0});
 }
 handle.onpointerdown=e=>{
  if(!active||drag||e.button!==0||!e.isPrimary)return;
  const rect=dock.getBoundingClientRect();
  handle.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,area:bounds(),startX:e.clientX,startY:e.clientY,left:rect.left,top:rect.top};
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
 handle.onclick=e=>{if(active&&!e.detail)shiftCorner()};
 handle.onkeydown=e=>{
  if(!active)return;
  const step=e.shiftKey?48:12;
  const offset={ArrowUp:[0,-step],ArrowDown:[0,step],ArrowLeft:[-step,0],ArrowRight:[step,0]}[e.key];
  if(!offset)return;
  e.preventDefault();e.stopPropagation();
  const rect=dock.getBoundingClientRect();
  move(bounds(),rect.left+offset[0],rect.top+offset[1]);
 };
 function set(on,temporary=false){
  if(on===active)return;
  active=on;
  cancel();
  dock.classList.toggle('floating',on);
  restore.hidden=!on;
  if(on){
   const area=bounds();
   if(temporary)place(area,{x:0,y:0});
   else if(!position){
    // Dejar libres los controles centrales y la barra de reproducción.
    const narrow=window.innerWidth<=680;
    const top=narrow?Math.max(area.y+60,70):area.y+area.height-110;
    move(area,area.x+area.width-8,Math.max(area.y,top));
   }else place(area,position);
   window.addEventListener('resize',resize);
   window.addEventListener('blur',cancel);
   window.visualViewport?.addEventListener('resize',resize);
   window.visualViewport?.addEventListener('scroll',resize);
  }else{
   window.removeEventListener('resize',resize);
   window.removeEventListener('blur',cancel);
   window.visualViewport?.removeEventListener('resize',resize);
   window.visualViewport?.removeEventListener('scroll',resize);
   if(layoutFrame)cancelAnimationFrame(layoutFrame);
   layoutFrame=0;
   dock.style.removeProperty('transform');
  }
 }
 return {set,get active(){return active}};
})();
