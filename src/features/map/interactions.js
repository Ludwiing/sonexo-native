// Ambos mapas fijan el gesto al pulsar. En macOS Ctrl+clic también puede
// llegar como botón secundario, así que el desplazamiento tiene prioridad.
function mapDragMode(ev,rotating,control=false){
 const mouse=ev.pointerType==='mouse',pan=mouse&&(ev.ctrlKey||ev.metaKey);
 const right=mouse&&ev.button===2&&(explorer3d.enabled||pan);
 if(ev.button!==0&&ev.button!==1&&!right)return null;
 if(right||ev.button===1||pan)ev.preventDefault();
 if(!explorer3d.enabled||pan||ev.button===1)return 'pan';
 if(right)return 'rotate';
 const spin=mouse&&ev.shiftKey?!rotating:rotating;
 return !control&&spin?'rotate':'pan';
}

// Se espera solo cuando la portada tiene dos acciones posibles. Los botones y
// el teclado responden enseguida. Se identifica el disco, no el contador de clics.
const doubleDelay=470;
let clickTimer,lastPress=null,opening=null;
function cancelClick(){clearTimeout(clickTimer);lastPress=null}
function beginCoverPress(cover){
 if(cover&&lastPress?.id===cover.id&&performance.now()-lastPress.time<=doubleDelay){
  clearTimeout(clickTimer);return cover;
 }
 cancelClick();return null;
}
function finishCoverPress(cover){
 if(!cover||lastPress?.id!==cover.id)return false;
 cancelClick();expandAlbum(item(cover.a));return true;
}
function chooseCover(ev,v,single){
 if(ev.detail===0&&!ev.pointerType){cancelClick();single();return}
 if(lastPress&&performance.now()-lastPress.time<=doubleDelay&&finishCoverPress(v))return;
 cancelClick();
 lastPress={id:v.id,time:performance.now()};
 clickTimer=setTimeout(()=>{lastPress=null;single()},doubleDelay);
}
function doubleCover(ev,v){
 ev.preventDefault();
 if(!v)return;
 cancelClick();
 if(opening?.a===v.a&&opening.id===renderId)return;
 expandAlbum(item(v.a));
}
// Los resultados, los guardados y el historial comparten el gesto del mapa.
function chooseRow(ev,v,single){
 if(!v)return;
 if(v.t||(ev.detail===0&&!ev.pointerType)){cancelClick();single();return}
 chooseCover(ev,v,single);
}
