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
