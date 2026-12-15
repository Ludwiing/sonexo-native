// La historia es una composición vertical del mapa musical. Solo se
// dibuja al abrir o cambiar el color, nunca en el bucle de animación del mapa.
const storyPoster=(()=>{
 const tau=2*Math.PI,cx=540,cy=854,gold='#ffd383';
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
  const outer=new Set(model.outer||[]);
  const tracks=[model.center,...model.items,...outer].filter(Boolean);
  const branding=Promise.all(['sonexo-header','sonexo-wordmark'].map(name=>load('/assets/'+name+'.svg',2000)));
  let seeds;
  if(tracks.some(p=>p.seedId)&&navigator.onLine!==false){
   seedCovers();
   seeds=await quickArt;
  }
  const requests=new Map(),covers=new Map();
  await Promise.all(tracks.map(async p=>{
   const sources=unique([seeds?.get(p.seedId),...p.art]).filter(validUrl);
   // Para los planos desenfocados basta una miniatura, sin reintentos.
   const far=outer.has(p);
   for(const src of sources.slice(0,far?1:2)){
    const url=p===model.center?src:branchCover(src,far?1:0);
    if(!requests.has(url))requests.set(url,load(url,far?950:1800));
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
 // Dos brazos logarítmicos. La misma proyección coloca el polvo fino y las
 // nubes, sin hornear una imagen fija ni descargar una textura por color.
 const turn=r=>3.55*Math.log((r+100)/470)-.65;
 const tilt=-.52,flatten=.76;
 const clamp=x=>Math.min(1,Math.max(0,x));
 function cloudNoise(rand){
  const values=Float32Array.from({length:128*128},()=>rand()-.5);
  const at=(x,y)=>values[(y&127)*128+(x&127)];
  return (x,y)=>{
   const i=Math.floor(x),j=Math.floor(y);
   let u=x-i,v=y-j;
   u*=u*(3-2*u);v*=v*(3-2*v);
   return (at(i,j)*(1-u)+at(i+1,j)*u)*(1-v)+(at(i,j+1)*(1-u)+at(i+1,j+1)*u)*v;
  };
 }
 function nebula(ctx,theme,rand){
  const fog=document.createElement('canvas');
  // A un tercio de escala hay detalle suficiente para la nube difusa.
  fog.width=360;fog.height=640;
  const mist=fog.getContext('2d',{alpha:false});
  const frame=mist.createImageData(fog.width,fog.height),pixels=frame.data;
  const noise=cloudNoise(rand),cos=Math.cos(tilt),sin=Math.sin(tilt);
  const rgb=color=>color.slice(1).match(/../g).map(n=>parseInt(n,16));
  const [cool,accent,light]=[theme.cool,theme.accent,theme.light].map(rgb);
  const base=[5,5,17];
  let k=0;
  for(let j=0;j<fog.height;j++){
   const dy=3*j-cy,fade=clamp((880-Math.abs(dy))/540);
   for(let i=0;i<fog.width;i++){
    const dx=3*i-cx,x=dx*cos+dy*sin,y=(dy*cos-dx*sin)/flatten;
    const r=Math.sqrt(x*x+y*y);
    const a=Math.atan2(y,x)-turn(r);
    const cloud=noise(x/133,y/133)+.55*noise(x/59,y/59)+.29*noise(x/24,y/24)+.16*noise(x/9,y/9);
    const phase=a+.36*cloud;
    const lane=Math.sin(phase),arm=1/(1+lane*lane*12);
    const streak=Math.sin(phase+.34+.12*cloud);
    const veil=1/(1+streak*streak*85);
    const depth=fade*clamp(1-r/1040);
    const density=depth*(.68+cloud*.7);
    const edge=density*(.2+arm*.42+veil*.36);
    const fire=density*(.15+arm*arm*1.04)*clamp(1.85-r/465);
    const core=depth*clamp(1-r/405)**2;
    const glow=core*1.55+fire*.38+veil*density*.16;
    for(let c=0;c<3;c++)pixels[k++]=base[c]+edge*cool[c]+fire*accent[c]+glow*light[c];
    pixels[k++]=255;
   }
  }
  mist.putImageData(frame,0,0);
  ctx.drawImage(fog,0,0,1080,1920);
  fog.width=fog.height=0;
 }
 function sky(ctx,theme,rand){
  nebula(ctx,theme,rand);
  const colors=[theme.light,theme.cool,theme.accent,'#ffebdf','#a6caff'];
  ctx.save();
  ctx.globalCompositeOperation='lighter';
  ctx.save();
  ctx.translate(cx,cy);ctx.rotate(tilt);ctx.scale(1,flatten);
  // Hilos estrechos intercalados con una nube de partículas más abierta.
  for(let i=0;i<14500;i++){
   const r=130+rand()*740,phase=turn(r)+(i%2?Math.PI:0);
   const arm=phase+(i%5===0?-.34:0)+(rand()+rand()+rand()-1.5)*(.09+.59*rand());
   const x=Math.cos(arm)*r,y=Math.sin(arm)*r;
   const d=rand()**6*2.4+.85;
   ctx.globalAlpha=(.2+.78*rand())*clamp(1.28-r/700);
   ctx.fillStyle=colors[i%5];ctx.fillRect(x,y,d,1.25*d);
  }
  ctx.restore();
  for(let i=0;i<1750;i++){
   const x=rand()*1080,y=rand()*1920,r=.65+rand()**6*2.8;
   ctx.globalAlpha=(.22+rand()*.78)*Math.max(.15,1-Math.abs(y-cy)/780);
   ctx.fillStyle=i%4?'#ffffff':theme.light;
   ctx.fillRect(x,y,r,r);
   if(r>2.8)glow(ctx,x,y,r*3,theme.light+'82');
  }
  ctx.globalAlpha=1;
  for(const [x,y,r] of [[271,481,12],[906,739,14],[776,1037,10],[317,720,16],[78,984,13],[787,1241,15],[655,568,9],[416,1172,7]])
   star(ctx,x,y,r,theme.light);
  ctx.restore();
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
 // Posiciones relativas al centro, ordenadas por protagonismo. El disco
 // principal queda libre incluso con ocho portadas y dos líneas de título.
 const innerPlaces=[
  [242,-209,97],[-253,184,80],[142,278,75],[-192,-267,64],
  [368,56,63],[-366,-73,59],[28,-353,52],[-91,353,50]
 ];
 const distantPlaces=[
  [-410,181,46],[366,-291,45],[347,270,40],[-338,-315,35],
  [148,-366,35],[-236,349,39],[463,-97,35],[-462,28,31],
  [-454,-210,47],[465,179,54],[-105,-388,30],[65,389,29],
  [281,-385,40],[-378,370,42],[-523,362,86],[535,-331,74]
 ];
 function outskirts(ctx,model,covers,theme){
  if(!model.outer?.length)return;
  // En mapas pequeños, dejar también sugerencias entre las órbitas vacías.
  const vacant=innerPlaces.slice(model.items.length).map(([x,y])=>[x,y,44]);
  const places=vacant.concat(distantPlaces);
  const tile=document.createElement('canvas');
  tile.width=tile.height=128;
  const layer=tile.getContext('2d');
  // El filtro trabaja sobre una miniatura, nunca sobre los dos millones
  // de píxeles de la historia. Reutilizar ambos lienzos para toda la corona.
  const sample=document.createElement('canvas');
  sample.width=sample.height=128;
  const soft=sample.getContext('2d');
  for(let i=model.outer.length-1;i>=0;i--){
   const p=model.outer[i],[dx,dy,r]=places[i];
   const x=cx+dx,y=cy+dy;
   const depth=clamp((Math.hypot(dx,dy)-340)/285);
   const blur=1.6+depth**1.6*15;
   const opacity=.84-.57*depth;
   layer.clearRect(0,0,128,128);
   artwork(layer,p,covers.get(p),64,64,32);
   circle(layer,64,64,32);layer.strokeStyle=theme.light+'b8';layer.lineWidth=1.7;layer.stroke();
   ctx.save();
   ctx.globalAlpha=opacity;
   glow(ctx,x,y,r*1.75,theme.light+'32');
   if('filter' in soft){
    soft.clearRect(0,0,128,128);
    soft.filter='blur('+(blur*32/r).toFixed(1)+'px)';
   }else{
    // En WebKit sin filtros se pierde detalle al reducir la resolución
    // de cada portada antes de ampliarla con interpolación.
    const side=Math.round(4*r/(2*blur));
    sample.width=sample.height=side;
    soft.imageSmoothingQuality=ctx.imageSmoothingQuality='high';
   }
   soft.drawImage(tile,0,0,sample.width,sample.height);
   ctx.drawImage(sample,x-2*r,y-2*r,4*r,4*r);
   ctx.restore();
  }
  tile.width=tile.height=sample.width=sample.height=0;
 }
 function constellation(ctx,model,covers,theme){
  const orbit=model.kind==='orbit',n=model.items.length;
  const points=model.items.map((p,i)=>{
   const [dx,dy,r]=innerPlaces[i];
   return {p,x:cx+dx,y:cy+dy,r:r+(n<3?9:0)};
  });
  // Las órbitas se pierden entre el polvo y vuelven a aparecer en los bordes.
  const haze=ctx.createLinearGradient(0,410,0,1300);
  for(const [stop,color] of [[0,'#ffffff00'],[.2,'#ffffff56'],[.5,'#ffffff13'],[.8,'#ffffff56'],[1,'#ffffff00']])
   haze.addColorStop(stop,color);
  ctx.save();
  for(const scale of [.82,1,1.24,1.55]){
   ctx.beginPath();ctx.ellipse(cx,cy,434*scale,291*scale,tilt,0,tau);
   ctx.lineWidth=scale===1?2.4:1.45;ctx.strokeStyle=haze;ctx.stroke();
  }
  ctx.setLineDash([2,11]);
  ctx.beginPath();ctx.ellipse(cx,cy,455,307,tilt,0,tau);
  ctx.lineWidth=2.5;ctx.strokeStyle=haze;ctx.stroke();
  ctx.restore();
  outskirts(ctx,model,covers,theme);
  for(const {p,x,y} of points){
   if(!p.linked)continue;
   const color=p.lead?gold:orbit?'#ffe7af':theme.light;
   const dx=x-cx,dy=y-cy,bend=orbit?.30:.21;
   ctx.beginPath();ctx.moveTo(cx,cy);
   ctx.quadraticCurveTo(cx+.5*dx-bend*dy,cy+.5*dy+bend*dx,x,y);
   ctx.strokeStyle=color+(orbit?'14':'2b');ctx.lineWidth=p.lead?14:8;ctx.stroke();
   ctx.strokeStyle=p.lead?gold:color+(orbit?'75':'af');ctx.lineWidth=p.lead?5:2.5;ctx.stroke();
   if(!orbit)star(ctx,cx+.64*dx-.46*bend*dy,cy+.64*dy+.46*bend*dx,p.lead?13:6,color);
  }
  if(orbit){
   // Compartir las texturas de la vista activa sin mover sus canvas.
   glow(ctx,cx,cy,333,'#ff8c12d4');
   glow(ctx,cx,cy,196,'#fff898');
   for(const layer of [solarLayers[0],solarLayers.at(-1)])
    ctx.drawImage(layer,cx-242,cy-242,484,484);
  }else{
   planet(ctx,model.center,covers.get(model.center),cx,cy,n?181:229,theme.accent,true);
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
   text(ctx,title,cx,297,98,950,'white',800,'center',-3);
   text(ctx,subtitle,cx,375,44,906,'#ece8fc',500);
   return;
  }
  // Repartir el título entre dos líneas antes de acortarlo.
  ctx.font=font(800,62);
  ctx.letterSpacing='-1px';
  const target=Math.min(950,ctx.measureText(title).width/2);
  let split=1;
  while(split<words.length-1&&ctx.measureText(words.slice(0,split+1).join(' ')).width<=target)split++;
  text(ctx,words.slice(0,split).join(' '),cx,266,60,950,'white',800,'center',-1);
  text(ctx,words.slice(split).join(' '),cx,330,60,950,'white',800,'center',-1);
  text(ctx,subtitle,cx,394,39,906,'#ece8fc',500);
 }
 function lettering(ctx,model,[icon,word],covers,theme){
  const {title,subtitle,stats,highlights,heading}=model;
  const orbit=model.kind==='orbit',count=highlights.length;
  if(icon)ctx.drawImage(icon,77,154,70,70);
  if(word)ctx.drawImage(word,160,170,222,37);
  else text(ctx,'sonexo',160,190,53,220,'white',800,'left',-2);
  const label=orbit?new Date().toLocaleDateString(tr('es-DO','en-US'),{day:'numeric',month:'short',year:'numeric'}):
   tr('Mi galaxia','My galaxy');
  text(ctx,label.toUpperCase(),999,191,29,540,theme.light,700,'right',4);
  headline(ctx,title,subtitle);
  const top=1320+(3-count)*45;
  if(count){
   text(ctx,heading.toUpperCase(),89,top,29,orbit?850:464,theme.light,700,'left',3);
   if(!orbit)text(ctx,stats.join(' · '),990,top,30,426,'#e3deef',500,'right');
   highlights.forEach((p,i)=>{
    const y=top+80+i*98;
    const faded=p.lead?gold:'#aca5c7';
    text(ctx,'0'+(i+1),91,y,32,56,faded,700,'left');
    artwork(ctx,p,covers.get(p),202,y,37);
    const hasValue=p.percent!=null,width=hasValue?565:707;
    text(ctx,p.title,270,y-17,42,width,'white',700,'left',-.7);
    text(ctx,p.artist,270,y+24,31,width,'#d6cfe6',500,'left');
    if(hasValue)text(ctx,p.percent+'%',992,y,43,143,p.lead?gold:theme.light,700,'right',-1);
   });
  }else if(stats.length)text(ctx,stats.join(' · '),cx,top,46,900,'#efeaff',600);
  const y=1692;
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
