// La historia es una composición vertical de la primera órbita. Solo se
// dibuja al abrir o cambiar el color, nunca en el bucle de animación del mapa.
const storyPoster=(()=>{
 const tau=2*Math.PI,cx=540,cy=852,gold='#ffd383';
 const themes=[
  {light:'#ff957e',accent:'#ff416a',cool:'#734cfa'},
  {light:'#7ef3fc',accent:'#318fff',cool:'#9c50ff'},
  {light:'#ffcf7a',accent:'#ff712f',cool:'#c52a70'}
 ];
 function randomSource(text){
  let seed=0;
  for(const ch of text)seed=Math.imul(seed,31)+ch.codePointAt(0);
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 }
 // Cargar por separado de los <img> del mapa. Si una portada no permite
 // CORS, nunca debe contaminar el lienzo ni invalidar la caché del mapa.
 function load(url,timeout){
  return new Promise(resolve=>{
   const image=new Image();
   function finish(result){
    image.onload=image.onerror=null;
    clearTimeout(timer);
    if(!result)image.removeAttribute('src');
    resolve(result);
   }
   const timer=setTimeout(()=>finish(null),timeout);
   image.crossOrigin='anonymous';
   image.referrerPolicy='no-referrer';
   image.onload=()=>finish(image.naturalWidth?image:null);
   image.onerror=()=>finish(null);
   image.src=url;
  });
 }
 async function prepare(model){
  const tracks=[model.center,...model.items].filter(Boolean);
  const branding=Promise.all(['sonexo-header','sonexo-wordmark'].map(name=>load('/assets/'+name+'.svg',2000)));
  let seeds;
  if(tracks.some(p=>p.seedId)&&navigator.onLine!==false){
   seedCovers();
   seeds=await quickArt;
  }
  const requests=new Map(),covers=new Map();
  await Promise.all(tracks.map(async p=>{
   const sources=unique([seeds?.get(p.seedId),...p.art]).filter(validUrl);
   for(const src of sources.slice(0,2)){
    const url=p===model.center?src:branchCover(src,0);
    if(!requests.has(url))requests.set(url,load(url,1800));
    const img=await requests.get(url);
    if(img){covers.set(p,img);break}
   }
  }));
  const brand=await branding;
  const key=tracks.map(p=>p.title+p.artist).join('|');
  return async index=>{
   const canvas=document.createElement('canvas');
   canvas.width=1080;canvas.height=1920;
   try{
    const ctx=canvas.getContext('2d',{alpha:false});
    const theme=themes[index];
    sky(ctx,theme,randomSource(key));
    constellation(ctx,model,covers,theme);
    lettering(ctx,model,brand,covers,theme);
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error()),'image/jpeg',.94));
   }finally{
    // Liberar la memoria del lienzo aunque falle la codificación.
    canvas.width=canvas.height=0;
   }
  };
 }
 function glow(ctx,x,y,r,color){
  const gradient=ctx.createRadialGradient(x,y,0,x,y,r);
  gradient.addColorStop(0,color);
  gradient.addColorStop(1,color.slice(0,7)+'00');
  ctx.fillStyle=gradient;
  ctx.fillRect(x-r,y-r,2*r,2*r);
 }
 function star(ctx,x,y,r,color){
  glow(ctx,x,y,r*1.8,color+'46');
  ctx.fillStyle='#fff';
  ctx.beginPath();ctx.moveTo(x,y-r);
  for(const d of [1,-1]){
   ctx.quadraticCurveTo(x+d*r*.12,y-d*r*.1,x+d*r*.8,y);
   ctx.quadraticCurveTo(x+d*r*.12,y+d*r*.1,x,y+d*r);
  }
  ctx.fill();
 }
 // Una espiral de polvo de dos brazos con nubes en varios tamaños. El
 // resplandor se calcula por manchas y las estrellas se pintan a resolución final.
 function sky(ctx,theme,rand){
  const colors=[theme.light,theme.cool,theme.accent,'#ffebdf','#95adff'];
  function point(spread){
   const r=90+rand()*770,phase=r*.0052-2.4+(rand()<.5?Math.PI:0);
   const jitter=()=>(rand()+rand()+rand()-1.5)*spread;
   return [Math.cos(phase)*r+jitter(),Math.sin(phase)*r+jitter(),r];
  }
  // Los degradados difusos solo necesitan un noveno de los píxeles.
  const fog=document.createElement('canvas');
  fog.width=360;fog.height=640;
  const mist=fog.getContext('2d',{alpha:false});
  mist.scale(1/3,1/3);
  mist.fillStyle='#070714';mist.fillRect(0,0,1080,1920);
  mist.globalCompositeOperation='lighter';
  glow(mist,200,500,870,theme.cool+'26');
  glow(mist,910,1230,840,theme.accent+'1e');
  mist.translate(cx,cy);mist.rotate(-.36);mist.scale(1,.66);
  glow(mist,0,0,830,theme.cool+'44');
  glow(mist,0,0,540,theme.accent+'70');
  for(let i=0;i<320;i++){
   const [x,y,r]=point(175);
   mist.globalAlpha=.135*(1-r/870);
   glow(mist,x,y,35+rand()*170,colors[i%3]);
  }
  ctx.drawImage(fog,0,0,1080,1920);
  fog.width=fog.height=0;
  ctx.globalCompositeOperation='lighter';
  ctx.save();
  ctx.translate(cx,cy);ctx.rotate(-.36);ctx.scale(1,.66);
  for(let i=0;i<10500;i++){
   const [x,y,r]=point(75+rand()*245),d=rand()**5*2.8+1;
   ctx.globalAlpha=(.12+.75*rand())*(1-r/910);
   ctx.fillStyle=colors[i%5];ctx.fillRect(x,y,d,1.45*d);
  }
  ctx.restore();
  for(let i=0;i<1900;i++){
   const x=rand()*1080,y=rand()*1920,r=.6+rand()**5*2.6;
   ctx.globalAlpha=(.2+rand()*.8)*Math.max(.24,1-Math.abs(y-cy)/840);
   ctx.fillStyle=i%4?'#ffffff':theme.light;
   ctx.fillRect(x,y,r,r);
   if(r>2.8)glow(ctx,x,y,r*3,theme.light+'72');
  }
  ctx.globalAlpha=1;
  for(const [x,y,r] of [[125,536,17],[969,493,10],[790,1090,16],[286,705,12],[60,1000,11],[901,1162,9],[367,547,7]])
   star(ctx,x,y,r,theme.light);
  ctx.globalCompositeOperation='source-over';
 }
 function circle(ctx,x,y,r){
  ctx.beginPath();ctx.arc(x,y,r,0,tau);
 }
 // Sin portada utilizable se genera un planeta con los colores y las
 // iniciales de la canción. Se repite el mismo motivo en la lista inferior.
 function artwork(ctx,p,image,x,y,r){
  ctx.save();
  circle(ctx,x,y,r);
  ctx.clip();
  if(image){
   const w=image.naturalWidth,h=image.naturalHeight,s=Math.min(w,h);
   ctx.drawImage(image,(w-s)/2,(h-s)/2,s,s,x-r,y-r,r*2,r*2);
  }else{
   const rand=randomSource(p.title+p.artist),hue=Math.floor(rand()*360);
   const g=ctx.createRadialGradient(x-r*.38,y-r*.52,0,x-r*.38,y-r*.52,r*1.56);
   g.addColorStop(0,'hsl('+hue+' 95% 81%)');
   g.addColorStop(.44,'hsl('+(hue+32)+' 78% 51%)');
   g.addColorStop(.88,'hsl('+(hue+72)+' 82% 11%)');
   g.addColorStop(1,'#0a091c');
   ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
   ctx.save();
   ctx.translate(x,y);ctx.rotate(rand()-.5);
   for(let i=0;i<36;i++){
    const offset=(rand()*2-1)*r;
    ctx.beginPath();ctx.moveTo(-r,offset);
    ctx.quadraticCurveTo(0,offset+.54*r,r,offset);
    ctx.lineWidth=(.006+rand()**4*.09)*r;
    ctx.strokeStyle=i%2?'#ffffff21':'#0b07371f';ctx.stroke();
   }
   ctx.restore();
   const initials=p.title.trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toUpperCase();
   ctx.shadowColor='#05041788';ctx.shadowBlur=r*.15;
   text(ctx,initials,x,y,r*.77,r*1.55,'white',800);
  }
  ctx.restore();
 }
 function planet(ctx,p,image,x,y,r,color,core=false){
  const strong=core||p.lead;
  glow(ctx,x,y,r*1.8,color+(strong?'9a':'4a'));
  circle(ctx,x,y,r+5);
  ctx.fillStyle='#0c091c';ctx.fill();
  ctx.lineWidth=strong?5:2.2;ctx.strokeStyle=color;ctx.stroke();
  artwork(ctx,p,image,x,y,r);
  circle(ctx,x,y,r-1);ctx.strokeStyle='#ffffff66';ctx.lineWidth=2;ctx.stroke();
  if(strong)star(ctx,x+.8*(r+5),y-.6*(r+5),core?29:18,color);
 }
 function constellation(ctx,model,covers,theme){
  const orbit=model.kind==='orbit',n=model.items.length;
  const tilt=orbit?-.37:-.27,rx=398,ry=262;
  const cos=Math.cos(tilt),sin=Math.sin(tilt);
  function ring(scale,alpha){
   const fade=ctx.createLinearGradient(0,456,0,1230);
   for(const stop of [0,1])fade.addColorStop(stop,'#ffffff00');
   for(const stop of [.22,.78])fade.addColorStop(stop,'#fff'+alpha);
   ctx.beginPath();ctx.ellipse(cx,cy,rx*scale,ry*scale,tilt,0,tau);
   ctx.lineWidth=1.8;ctx.strokeStyle=fade;ctx.stroke();
  }
  for(const s of [.72,1,1.29,1.64])ring(s,s===1?'6':'2');
  ctx.setLineDash([2,10]);ring(.92,'8');ring(1.37,'5');ctx.setLineDash([]);
  const points=model.items.map((p,i)=>{
   const angle=-.52+i*tau/n;
   const scale=orbit ? .85+.21*i/Math.max(1,n-1):1;
   const a=rx*Math.cos(angle)*scale,b=ry*Math.sin(angle)*scale;
   const x=cx+a*cos-b*sin,y=cy+b*cos+a*sin;
   const r=(n<3?12:0)+(i===0?86:i<3?72:53+(i%3)*5);
   if(orbit)ring(scale,'4');
   else if(p.linked){
    const color=p.lead?gold:theme.light;
    const dx=x-cx,dy=y-cy;
    ctx.beginPath();ctx.moveTo(cx,cy);
    ctx.quadraticCurveTo(cx+.5*dx-.2*dy,cy+.5*dy+.2*dx,x,y);
    ctx.strokeStyle=color+'38';ctx.lineWidth=p.lead?16:9;ctx.stroke();
    ctx.strokeStyle=p.lead?gold:color+'c4';ctx.lineWidth=p.lead?6:3;ctx.stroke();
    star(ctx,cx+.63*dx-.093*dy,cy+.63*dy+.093*dx,p.lead?13:7,color);
   }
   return {p,x,y,r};
  });
  if(orbit){
   // Compartir las texturas de la vista activa sin mover sus canvas.
   glow(ctx,cx,cy,322,'#ff8c12d4');
   glow(ctx,cx,cy,178,'#fff898');
   for(const layer of [solarLayers[0],solarLayers.at(-1)])
    ctx.drawImage(layer,cx-190,cy-190,380,380);
  }else{
   planet(ctx,model.center,covers.get(model.center),cx,cy,n?154:224,theme.accent,true);
  }
  for(const {p,x,y,r} of points)planet(ctx,p,covers.get(p),x,y,r,p.lead?gold:'#eeeaff');
 }
 const font=(weight,px)=>weight+' '+px+'px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
 function text(ctx,value,x,y,size,width,color,weight=500,align='center',spacing=0){
  ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color;
  ctx.letterSpacing=spacing+'px';
  ctx.font=font(weight,size);
  const length=ctx.measureText(value).width;
  if(length>width)ctx.font=font(weight,Math.max(size*.7,Math.floor(size*width/length)));
  if(ctx.measureText(value).width>width){
   const chars=Array.from(value);
   let lo=0,hi=chars.length;
   while(lo<hi){
    const mid=Math.ceil((lo+hi)/2);
    if(ctx.measureText(chars.slice(0,mid).join('')+'…').width<=width)lo=mid;
    else hi=mid-1;
   }
   value=chars.slice(0,lo).join('').trimEnd()+'…';
  }
  ctx.fillText(value,x,y,width);
 }
 function headline(ctx,title,subtitle){
  ctx.font=font(800,74);
  ctx.letterSpacing='-3px';
  const words=title.trim().split(/\s+/);
  if(words.length===1||ctx.measureText(title).width<=950){
   text(ctx,title,cx,340,106,950,'white',800,'center',-3);
   text(ctx,subtitle,cx,429,46,906,'#ece8fc',500);
   return;
  }
  // Repartir el título entre dos líneas antes de acortarlo.
  ctx.font=font(800,62);
  ctx.letterSpacing='-1px';
  const target=Math.min(950,ctx.measureText(title).width/2);
  let split=1;
  while(split<words.length-1&&ctx.measureText(words.slice(0,split+1).join(' ')).width<=target)split++;
  text(ctx,words.slice(0,split).join(' '),cx,302,62,950,'white',800,'center',-1);
  text(ctx,words.slice(split).join(' '),cx,369,62,950,'white',800,'center',-1);
  text(ctx,subtitle,cx,438,41,906,'#ece8fc',500);
 }
 function lettering(ctx,model,[icon,word],covers,theme){
  const {title,subtitle,stats,highlights,heading}=model;
  const orbit=model.kind==='orbit',count=highlights.length;
  if(icon)ctx.drawImage(icon,77,186,72,72);
  if(word)ctx.drawImage(word,160,202,222,37);
  else text(ctx,'sonexo',160,222,53,220,'white',800,'left',-2);
  const label=orbit?new Date().toLocaleDateString(tr('es-DO','en-US'),{day:'numeric',month:'short',year:'numeric'}):
   tr('Mi galaxia','My galaxy');
  text(ctx,label.toUpperCase(),999,225,29,540,theme.light,700,'right',4);
  headline(ctx,title,subtitle);
  const top=1262+(3-count)*45;
  if(count){
   text(ctx,heading.toUpperCase(),89,top,29,orbit?850:464,theme.light,700,'left',3);
   if(!orbit)text(ctx,stats.join(' · '),990,top,30,426,'#e3deef',500,'right');
   highlights.forEach((p,i)=>{
    const y=top+83+i*102;
    const faded=p.lead?gold:'#aca5c7';
    text(ctx,'0'+(i+1),91,y,32,56,faded,700,'left');
    artwork(ctx,p,covers.get(p),202,y,37);
    const hasValue=p.percent!=null,width=hasValue?565:707;
    text(ctx,p.title,270,y-17,42,width,'white',700,'left',-.7);
    text(ctx,p.artist,270,y+24,31,width,'#d6cfe6',500,'left');
    if(hasValue)text(ctx,p.percent+'%',992,y,43,143,p.lead?gold:theme.light,700,'right',-1);
   });
  }else if(stats.length)text(ctx,stats.join(' · '),cx,top,46,900,'#efeaff',600);
  const y=1656;
  text(ctx,'sonexo.app',cx,y,35,320,'#f4f0ff',650,'center',.8);
  for(const side of [-1,1]){
   const x=cx+side*155;
   const line=ctx.createLinearGradient(x,y,x+side*302,y);
   line.addColorStop(0,theme.light+'88');line.addColorStop(1,theme.light+'00');
   ctx.fillStyle=line;ctx.fillRect(x,y,side*302,2);
   star(ctx,x,y,10,theme.light);
  }
 }
 return {prepare};
})();
