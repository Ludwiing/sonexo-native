// El zoom se conserva entre canciones. Si recorta la estrella, identificar
// la misma recomendación en el botón fijo sin medir el mapa en cada giro.
const watchLeader=(()=>{
 let observer,star,thumb,image,clipped=false,covered=false;
 function draw(){
  if(!image?.naturalWidth)return;
  // Reutilizar la imagen decodificada, incluso si su servidor no la cachea.
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  ctx.drawImage(image,0,0,64,64);
  thumb.replaceChildren(canvas);
 }
 function sync(){
  if(!clipped&&!covered){thumb?.remove();return}
  if(thumb?.isConnected)return;
  if(!thumb){
   const art=star.parentNode.querySelector('.art');
   if(!art)return;
   thumb=art.cloneNode(false);
   thumb.classList.add('leaderThumb');
   thumb.removeAttribute('data-art');
   const fallback=art.querySelector('.substitute');
   if(fallback)thumb.append(fallback.cloneNode(true));
   image=art.querySelector('img');
   if(image?.naturalWidth)draw();
   else image?.addEventListener('load',draw,{once:true});
  }
  $('bestMatch').querySelector('[data-ic="star"]').append(thumb);
 }
 function update(entries){
  const entry=entries.at(-1);
  if(entry.target!==star)return;
  clipped=entry.intersectionRatio<.99;
  sync();
 }
 function watch(node){
  if(typeof IntersectionObserver!=='function')return;
  const next=node?.querySelector('.winner');
  if(next===star)return;
  observer?.disconnect();
  image?.removeEventListener('load',draw);
  thumb?.remove();
  thumb=image=null;
  clipped=covered=false;
  star=next;
  if(!star)return;
  observer??=new IntersectionObserver(update,{root:stage,threshold:.99});
  observer.observe(star);
 }
 // IntersectionObserver detecta el recorte, pero no la portada superpuesta.
 watch.covered=on=>{
  if(!star||covered===on)return;
  covered=on;
  sync();
 };
 return watch;
})();
