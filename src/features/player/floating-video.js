// Solo se mueve la superficie visible. El iframe nunca cambia de padre.
const floatingVideo=(()=>{
 const dock=$('youtubeDock'),group=$('mediaDock'),handle=$('youtubeDrag'),restore=$('youtubeMaximize');
 let active=false,drag=null,layoutFrame=0,temporary=false;
 const positions=new Map();
 const desktop=window.matchMedia?.('(min-width:681px) and (min-height:501px)');
 const reader=$('lyricDock'),transport=$('transportDock');
 let detached=false,free=false,sizing=null;
 const sizes=new Map();
 function fitSize(width,height,paired){
  const view=window.visualViewport;
  const maxH=(view?.height??window.innerHeight)-8;
  const maxW=(view?.width??window.innerWidth)-8;
  // Dejar al menos 120 px de letra tras las barras y el video 16:9.
  const overhead=window.innerHeight<=680?168:216;
  const w=limit(width,paired?332:280,paired?Math.min(maxW,(maxH-overhead)*16/9):maxW);
  const h=limit(height,paired?overhead+Math.max(200,w*9/16):160,maxH);
  return {w,h};
 }
 function applySize(el,size){
  if(!size){
   el.style.removeProperty('width');el.style.removeProperty('height');return;
  }
  const {w,h}=fitSize(size.w,size.h,el===group);
  el.style.width=w+'px';el.style.height=h+'px';
 }
 function bindSize(button){
  const direction=button.classList.contains('left')?-1:1;
  function adjust({area,rect},dx,dy){
   const size=fitSize(area.miniW+dx*direction,area.miniH+dy,area.el===group);
   sizes.set(area.el,size);
   applySize(area.el,size);
   const dw=size.w-area.miniW,dh=size.h-area.miniH;
   move({...area,width:Math.max(0,area.width-dw),height:Math.max(0,area.height-dh)},
    rect.left-(direction<0?dw:0),rect.top);
  }
  button.onpointerdown=e=>{
   if(sizing||drag||e.button!==0||!e.isPrimary)return;
   button.setPointerCapture(e.pointerId);
   sizing={...currentPoint(),id:e.pointerId,handle:button,x:e.clientX,y:e.clientY};
  };
  button.onpointermove=e=>{
   const state=sizing;
   if(!state||state.id!==e.pointerId)return;
   state.dx=e.clientX-state.x;state.dy=e.clientY-state.y;
   if(!state.frame)state.frame=requestAnimationFrame(()=>{
    state.frame=0;
    adjust(state,state.dx,state.dy);
   });
  };
  button.onpointerup=e=>{
   if(sizing?.id!==e.pointerId)return;
   if(sizing.frame)adjust(sizing,e.clientX-sizing.x,e.clientY-sizing.y);
   cancel();resize();
  };
  button.onlostpointercapture=button.onpointercancel=e=>{if(sizing?.id===e.pointerId){cancel();resize()}};
  const reset=()=>{sizes.delete(surface());positions.delete(mode());resize()};
  button.ondblclick=reset;
  button.onclick=e=>{if(!e.detail)reset()};
  button.onkeydown=e=>{
   const n=e.shiftKey?48:12;
   const delta={ArrowLeft:[-n,0],ArrowRight:[n,0],ArrowUp:[0,-n],ArrowDown:[0,n]}[e.key];
   if(!delta)return;
   e.preventDefault();e.stopPropagation();
   adjust(currentPoint(),...delta);
  };
 }
 function labels(){
  if(!desktop)return;
  for(const [id,title,icon] of [
   ['youtubeSize',desktop.matches?tr('Separar video','Pop out video'):tr('Minimizar video','Minimize video'),desktop.matches?'detach':'shrink'],
   ['youtubeMaximize',desktop.matches?tr('Acoplar al reproductor','Dock in player'):tr('Maximizar video','Maximize video'),desktop.matches?'shrink':'full']
  ]){
   const button=$(id);
   button.title=title;button.setAttribute('aria-label',title);button.innerHTML=ic(icon);
  }
 }
 function layout(){
  detached=!!(desktop?.matches&&active&&!temporary);
  dock.classList.toggle('detached',detached);
  dock.classList.toggle('floating',active&&!detached);
  if(!desktop)return;
  free=desktop.matches&&!active&&!reader.hidden&&(dock.hidden||!!$('youtubeFrame').querySelector('iframe'));
  reader.classList.toggle('freeLyrics',free);
  applySize(reader,free&&sizes.get(reader));
  applySize(group,detached&&!reader.hidden&&sizes.get(group));
  const grip=$('lyricDrag');
  if(grip)grip.disabled=!(free||detached);
  if(!free)reader.style.removeProperty('transform');
  if(detached||free)dock.style.removeProperty('transform');
  if(!detached&&group&&!group.offsetWidth)group.style.removeProperty('transform');
 }
 // En horizontal estrecho el video ocupa su propia celda, separado de la barra.
 function surface(){
  if(free)return reader;
  return detached||(!active&&group?.offsetWidth)?group:dock;
 }
 const mode=(el=surface())=>free?'lyrics':detached?'detached':active?'mini':el===group?(window.innerWidth<=680?'phone':'full'):'widePhone';
 function bounds(){
  const el=surface(),viewport=window.visualViewport;
  const styles=getComputedStyle(el);
  const inset=side=>Math.max(4,parseFloat(styles.getPropertyValue('--safe-'+side))||0);
  const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
  const x=left+inset('left');
  let y=top+inset('top');
  // Medir solo al iniciar un gesto o cambiar de tamaño, nunca por cuadro.
  const map=active&&!temporary&&window.innerWidth<=680&&window.innerHeight>window.innerWidth?
   $('stage')?.parentElement?.getBoundingClientRect?.():null;
  let bottom=top+(viewport?.height??window.innerHeight)-inset('bottom');
  if(map&&map.height>=el.offsetHeight){
   y=Math.max(y,map.top);
   bottom=Math.min(bottom,map.bottom);
  }
  let right=left+(viewport?.width??window.innerWidth)-inset('right');
  if(active&&!temporary&&window.innerHeight<=500&&window.innerWidth>window.innerHeight){
   const reader=$('lyricDock');
   if(reader&&!reader.hidden){
    const edge=reader.getBoundingClientRect().left;
    if(edge>x+el.offsetWidth)right=Math.min(right,edge-4);
    const transport=$('player')?.getBoundingClientRect?.();
    if(transport)bottom=Math.min(bottom,transport.top-4);
   }
  }
  const width=Math.max(0,right-el.offsetWidth-x);
  const height=Math.max(0,bottom-el.offsetHeight-y);
  // En el teléfono se conserva el hueco del reproductor en la cuadrícula.
  const relative=styles.position==='relative';
  const origin=free&&styles.position==='absolute'?transport.getBoundingClientRect():null;
  const baseX=origin?origin.left+transport.clientLeft:relative?el.offsetLeft:0;
  const baseY=origin?origin.top+transport.clientTop:relative?el.offsetTop:0;
  return {el,x,y,width,height,baseX,baseY,map,miniW:el.offsetWidth,miniH:el.offsetHeight};
 }
 function clearOffset(){
  const style=$('stage')?.style;
  style?.removeProperty('--mini-x');style?.removeProperty('--mini-y');
 }
 function place(area,point){
  const {el,x,y,width,height,baseX,baseY}=area;
  const left=Math.round(x+width*point.x-baseX),top=Math.round(y+height*point.y-baseY);
  el.style.transform='translate3d('+left+'px,'+top+'px,0)';
  if(!area.map||drag?.moved)return;
  // Dejar libre el centro al aparcar la miniatura. Un arrastre libre no
  // desplaza la cámara ni cambia el zoom elegido por el oyente.
  const map=area.map,style=$('stage').style;
  const edge=point.x<.12||point.x>.88;
  const gap=map.height-area.miniH;
  const below=top-map.top<20&&gap>185;
  const above=map.bottom-top-area.miniH<20&&gap>185;
  const dx=edge&&!below&&!above?Math.round((point.x<.5?1:-1)*(area.miniW+14)/2):0;
  const dy=below?Math.round(area.miniH/2):above?-Math.round(area.miniH/2):0;
  style.setProperty('--mini-x',dx+'px');
  style.setProperty('--mini-y',dy+'px');
 }
 function move(area,left,top){
  const point={x:area.width?limit((left-area.x)/area.width,0,1):0,
   y:area.height?limit((top-area.y)/area.height,0,1):0};
  positions.set(mode(area.el),point);
  temporary=false;
  place(area,point);
 }
 // La miniatura nace fuera de los controles. Una posición elegida
 // a mano conserva la libertad de movimiento sobre toda la ventana.
 function defaultMini(area){
  const left=area.x+area.width-8;
  let top=area.map?area.y+6:window.innerWidth<=680?Math.max(area.y+60,70):area.y+area.height-110;
  const bar=$('player')?.getBoundingClientRect?.();
  if(bar?.width&&bar.right>left-8&&bar.bottom>top){
   top=Math.min(top,bar.top-area.el.offsetHeight-12);
  }
  move(area,left,Math.max(area.y,top));
  positions.delete('mini');
 }
 function resize(){
  if(sizing||layoutFrame||dock.hidden&&reader?.hidden&&!free)return;
  layoutFrame=requestAnimationFrame(()=>{
   layoutFrame=0;
   if(sizing)return;
   cancel();layout();
   if(dock.hidden&&!free)return;
   const area=bounds();
   if(!area.map)clearOffset();
   const point=temporary?{x:0,y:0}:positions.get(mode());
   if(area.el===group)dock.style.removeProperty('transform');
   if(point)place(area,point);
   else if(free)place(area,{x:Math.max(0,1-16/Math.max(1,area.width)),y:Math.min(1,80/Math.max(1,area.height))});
   else if(detached)group.style.removeProperty('transform');
   else if(active)defaultMini(area);
   else area.el.style.removeProperty('transform');
  });
 }
 function cancel(){
  if(sizing){
   const {frame,handle,id}=sizing;
   sizing=null;
   if(frame)cancelAnimationFrame(frame);
   if(handle.hasPointerCapture(id))handle.releasePointerCapture(id);
  }
  if(!drag)return;
  const {id,handle}=drag;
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
 function bindDrag(handle){
  handle.onpointerdown=e=>{
   if(sizing||drag||e.button!==0||!e.isPrimary)return;
   const {area,rect}=currentPoint();
   handle.setPointerCapture(e.pointerId);
   drag={handle,id:e.pointerId,area,startX:e.clientX,startY:e.clientY,left:rect.left,top:rect.top};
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
   else if(active)resize();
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
 }
 bindDrag(handle);
 function bindLyrics(grip){
  bindDrag(grip);
  for(const button of reader.querySelectorAll('.readerSize'))bindSize(button);
  resize();
 }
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
  clearOffset();
  cancel();
  if(layoutFrame)cancelAnimationFrame(layoutFrame);
  layoutFrame=0;
  layout();
  restore.hidden=!on;
  dock.style.removeProperty('transform');
  if(!group)listen(on);
  if(on){
   const area=bounds();
   if(temporary)place(area,{x:0,y:0});
   else if(positions.has(mode()))place(area,positions.get(mode()));
   else if(detached)group.style.removeProperty('transform');
   else defaultMini(area);
  }else if(free)resize();
  else if(group&&positions.has(mode()))place(bounds(),positions.get(mode()));
 }
 labels();
 desktop?.addEventListener?.('change',()=>{labels();resize()});
 if(group){
  listen(true);
  // Una letra larga y una rotación del dispositivo cambian los límites.
  if(window.ResizeObserver){
   const observer=new ResizeObserver(resize);
   observer.observe(group);observer.observe(dock);
   const map=$('stage')?.parentElement;
   if(map)observer.observe(map);
   if(reader)observer.observe(reader);
   if(desktop&&transport)observer.observe(transport);
  }
 }
 return {set,switchSide,bindLyrics,resize,labels,get active(){return active}};
})();
