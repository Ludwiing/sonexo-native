// Composición vertical compartida por el JPG y el video. Se dibuja a
// petición del usuario, fuera del bucle de animación del mapa.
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
  if(model.kind==='orbit'&&!solarLayers)await solarReady;
  if(model.expand)model={...model,branches:await model.expand()};
  const outer=new Set((model.branches||[]).flat());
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
  async function render(index){
   const canvas=document.createElement('canvas');
   canvas.width=1080;canvas.height=1920;
   const scene=render.scene(index);
   try{
    const ctx=canvas.getContext('2d',{alpha:false});
    scene.draw(ctx,0,false);
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error()),'image/jpeg',.94));
   }finally{
    // Liberar la memoria del lienzo aunque falle la codificación.
    scene.dispose();canvas.width=canvas.height=0;
   }
  }
  render.scene=(index,credit)=>makeScene(model,covers,brand,key,themes[index],credit);
  return render;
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
 const turn=r=>2.55*Math.log((r+100)/470)-.65;
 const bands=[408,494,549,604],columns=[0,-1,1];
 // Cuando solo unas ramas tienen muchas lunas, separarlas en el disco.
 // Mantener los índices de los lazos y el orden de la lista de afinidad.
 function placeBranches(main){
  const n=main.length,slots=main.map((_,i)=>i);
  const sizes=main.map(p=>p.children.length);
  if(n<4||Math.max(...sizes)-Math.min(...sizes)<3)return slots;
  const order=slots.slice().sort((i,j)=>sizes[j]-sizes[i]);
  const placed=[],lanes=[];
  for(const index of order){
   let best=0,distance=-1;
   for(const [k,slot] of slots.entries()){
    const spacing=Math.min(...placed.map(other=>{
     const delta=Math.abs(other-slot);
     return Math.min(delta,n-delta);
    }));
    if(spacing>distance){best=k;distance=spacing}
   }
   const [slot]=slots.splice(best,1);
   placed.push(slot);
   lanes[index]=(slot+1)%n;
  }
  return lanes;
 }
 // Ocupar dos o tres radios antes de completar la hilera interior.
 const sparseSlots=[0,3,5,7,8,1,6,2];
 const tilt=-.52,flatten=.64,cos=Math.cos(tilt),sin=Math.sin(tilt);
 const rise=Math.sqrt(1-flatten*flatten);
 function project(angle,r){
  const x=r*Math.cos(angle),y=r*Math.sin(angle);
  return {x:cx+x*cos-y*flatten*sin,y:cy+x*sin+y*flatten*cos,z:y*rise};
 }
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
 const discRadius=750;
 function nebula(ctx,theme,rand){
  const fog=document.createElement('canvas');
  // A un tercio de escala hay detalle suficiente para la nube difusa.
  fog.width=fog.height=2*discRadius/3;
  const mist=fog.getContext('2d',{alpha:false});
  const frame=mist.createImageData(fog.width,fog.height),pixels=frame.data;
  const noise=cloudNoise(rand);
  const rgb=color=>color.slice(1).match(/../g).map(n=>parseInt(n,16));
  const [cool,accent,light]=[theme.cool,theme.accent,theme.light].map(rgb);
  const base=[5,5,17];
  let k=0;
  for(let j=0;j<fog.height;j++){
   const y=3*j-discRadius;
   for(let i=0;i<fog.width;i++){
    const x=3*i-discRadius;
    const r=Math.sqrt(x*x+y*y);
    const a=Math.atan2(y,x)-turn(r);
    const cloud=noise(x/133,y/133)+.55*noise(x/59,y/59)+.29*noise(x/24,y/24)+.16*noise(x/9,y/9);
    const phase=a+.36*cloud;
    const lane=Math.sin(phase),arm=1/(1+lane*lane*12);
    const streak=Math.sin(phase+.34+.12*cloud);
    const veil=1/(1+streak*streak*85);
    const depth=clamp((discRadius-r)/250)*clamp(1-r/1040);
    const density=depth*(.32+cloud*.43);
    const edge=density*(.2+arm*.42+veil*.36);
    const fire=density*(.15+arm*arm*1.04)*clamp(1.85-r/465);
    const core=depth*clamp(1-r/405)**2;
    const glow=core*.25+fire*.22+veil*density*.12;
    for(let c=0;c<3;c++)pixels[k++]=base[c]+edge*cool[c]+fire*accent[c]+glow*light[c];
    pixels[k++]=255;
   }
  }
  mist.putImageData(frame,0,0);
  ctx.drawImage(fog,0,0,2*discRadius,2*discRadius);
  fog.width=fog.height=0;
 }
 function spiral(ctx,theme,rand){
  nebula(ctx,theme,rand);
  const colors=[theme.light,theme.cool,theme.accent,'#ffebdf','#a6caff'];
  ctx.save();
  ctx.globalCompositeOperation='lighter';
  ctx.translate(discRadius,discRadius);
  // Hilos estrechos intercalados con una nube de partículas más abierta.
  for(let i=0;i<14500;i++){
   const r=130+rand()*(discRadius-130),phase=turn(r)+(i%2?Math.PI:0);
   const arm=phase+(i%5===0?-.34:0)+(rand()+rand()+rand()-1.5)*(.09+.59*rand());
   const x=Math.cos(arm)*r,y=Math.sin(arm)*r;
   const d=rand()**6*2.4+.85;
   ctx.globalAlpha=(.05+.46*rand())*clamp((discRadius-r)/510);
   ctx.fillStyle=colors[i%5];ctx.fillRect(x,y,d,1.25*d);
  }
  ctx.restore();
 }
 function stars(ctx,theme,rand){
  ctx.save();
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
 function badge(ctx,x,y,r){
  circle(ctx,x,y,r);
  ctx.fillStyle=gold;ctx.fill();
  ctx.strokeStyle='#351d23';ctx.lineWidth=2.2;ctx.stroke();
  ctx.beginPath();
  for(let i=0;i<10;i++){
   const angle=i*tau/10-Math.PI/2,d=r*(i%2?.37:.73);
   ctx[i?'lineTo':'moveTo'](x+d*Math.cos(angle),y+d*Math.sin(angle));
  }
  ctx.fillStyle='#261b29';ctx.fill();
 }
 // Preparar una sola vez los recortes, el polvo y los textos. El mapa
 // recalcula posiciones y curvas en cada fotograma, sin girar las carátulas.
 function makeScene(model,covers,brand,key,theme,credit){
  const sheets=[];
  function sheet(w,h=w){
   const canvas=document.createElement('canvas');
   canvas.width=w;canvas.height=h;sheets.push(canvas);
   return canvas;
  }
  // Una tira por portada, con tres planos de foco. En video se interpolan
  // dos recortes contiguos sin aplicar filtros durante la animación.
  const tiny=sheet(1);
  function sprite(p,r,color,depth=false){
   const side=2*r+16,canvas=sheet(side),ctx=canvas.getContext('2d');
   artwork(ctx,p,covers.get(p),side/2,side/2,r);
   circle(ctx,side/2,side/2,r+1.5);
   ctx.lineWidth=r>32?4:2;ctx.strokeStyle=color;ctx.stroke();
   if(!depth)return canvas;
   const strip=sheet(side*3,side),lens=strip.getContext('2d');
   lens.drawImage(canvas,0,0);
   for(const [level,blur] of [[1,1.8],[2,4.6]]){
    if('filter' in lens){
     lens.filter='blur('+blur+'px)';
     lens.drawImage(canvas,level*side,0);
    }else{
     // En WebKit sin filtros, reducir primero a una miniatura.
     tiny.width=tiny.height=Math.round(side/(2*blur));
     const low=tiny.getContext('2d');
     low.imageSmoothingQuality='high';
     low.drawImage(canvas,0,0,tiny.width,tiny.height);
     lens.drawImage(tiny,level*side,0,side,side);
    }
   }
   canvas.width=canvas.height=0;
   return strip;
  }
  const disc=sheet(2*discRadius),bg=sheet(1080,1920),base=bg.getContext('2d');
  const orbit=model.kind==='orbit',n=model.items.length;
  const centerSize=n?106:190;
  const center=orbit?null:sprite(model.center,centerSize,theme.accent);
  const rand=randomSource(key);
  spiral(disc.getContext('2d',{alpha:false}),theme,rand);
  stars(base,theme,rand);
  glow(base,cx,cy,298,orbit?'#ed80134d':theme.accent+'42');
  lettering(base,model,brand,covers,theme);
  if(credit==='incompetech'){
   const song=orbit?model.soundtrack:model.center;
   text(base,song.title+' · Kevin MacLeod (incompetech.com)',cx,1751,26,935,'#e2deec',600);
   text(base,tr('Fragmento','Excerpt')+' · CC BY 4.0 · creativecommons.org/licenses/by/4.0/',cx,1786,24,935,'#cec8d8');
  }
  const palette=orbit?'#ff879d':theme.light;
  const main=model.items.map((p,i)=>{
   const leader=p.lead,rad=leader?56:orbit?37:44;
   const children=(model.branches?.[i]||[]).map((q,j)=>{
    const r=q.lead?36:Math.round(20+2*Math.sin(4*i+j*2));
    return {lead:q.lead,r,tile:sprite(q,r,q.lead?gold:'#bed3ffa6',true)};
   });
   return {p,r:rad,tile:sprite(p,rad,leader?gold:palette),children};
  });
  const lanes=placeBranches(main);
  const origin={x:cx,y:cy};
  const band=15/Math.max(1,model.highlights.length);
  function draw(ctx,t=0,animate=true){
   ctx.save();
   // Acercamiento suave durante los 15 s, con el centro fijo y sin
   // ampliar la tipografía, la lista ni las estrellas de fondo.
   const progress=animate?clamp(t/15):0;
   const zoom=1+.06*progress*progress*(3-2*progress);
   // En Canvas el eje Y crece hacia abajo. La fase negativa gira el polvo
   // y las portadas en sentido antihorario antes de proyectar el disco.
   const phase=-t*(turn(510)-turn(275))/15;
   ctx.fillStyle='#050511';ctx.fillRect(0,0,1080,1920);
   ctx.save();
   ctx.translate(cx,cy);ctx.rotate(tilt);ctx.scale(zoom,zoom*flatten);ctx.rotate(phase);
   ctx.drawImage(disc,-discRadius,-discRadius);
   ctx.restore();
   ctx.drawImage(bg,0,0);
   ctx.save();
   ctx.translate(cx,cy);ctx.scale(zoom,zoom);ctx.translate(-cx,-cy);
   const index=Math.floor(t/band)%Math.max(1,model.highlights.length);
   const selected=animate&&model.highlights[index];
   const pulse=.5+.5*Math.sin(t*3.2);
   const planets=main.map(({p,r,tile,children},i)=>{
    const lane=lanes[i]*tau/n+phase;
    const radius=288+12*Math.sin(2.8*i+.55)+4*Math.sin(t*.6+i);
    const angle=lane+turn(radius);
    const pos=project(angle,radius);
    const parent={...pos,p,r:r*(1+.075*pos.z/240),tile,lead:p.lead,alpha:1,children:[]};
    // Una canción destacada por rama y varios filamentos secundarios.
    // Las curvas y las portadas comparten el ángulo logarítmico del polvo.
    const width=Math.min(1.32,tau/n);
    for(const [j,child] of children.entries()){
     const slot=children.length<9?sparseSlots[j]:j;
     const layer=Math.floor(slot/3),column=columns[slot%3];
     const d=bands[layer]+4*Math.sin(j*2.35+i)+2*Math.sin(t*.47+i+j);
     const offset=width*(column*(layer?.32:.345)+.018*Math.sin(j*1.77+i+layer));
     const a=lane+turn(d)+offset;
     const point=project(a,d);
     const fade=clamp((421-zoom*Math.abs(point.y-cy))/61)*clamp((571-zoom*Math.abs(point.x-cx))/66);
     if(!fade)continue;
     const depth=point.z/490,outer=clamp((d-380)/250);
     const focus=child.lead?.26*Math.abs(depth):Math.min(2,.86*outer+1.48*depth*depth);
     const alpha=fade*(child.lead?1:.87-.22*outer+.13*depth);
     const size=child.r*(1+.12*depth-.12*outer);
     const mid=(radius+d)/2;
     const via=project(lane+turn(mid)+offset*.55,mid);
     parent.children.push({...point,...child,r:size,alpha,focus,via});
    }
    return parent;
   });
   function wire(a,b,bend,color,width,signal){
    const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
    const x=b.via?2*b.via.x-mx:mx-bend*(b.y-a.y);
    const y=b.via?2*b.via.y-my:my+bend*(b.x-a.x);
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.quadraticCurveTo(x,y,b.x,b.y);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    if(signal!=null){
     const u=(t*.42+signal)%1,v=1-u;
     const px=v*v*a.x+2*u*v*x+u*u*b.x,py=v*v*a.y+2*u*v*y+u*u*b.y;
     star(ctx,px,py,7+3*pulse,theme.light);
    }
   }
   for(const [i,p] of planets.entries()){
    if(p.p.linked)wire(origin,p,.13,p.lead?gold:orbit?'#ffbd6580':theme.light+'ad',p.lead?5:2.6,
     p.lead||p.p===selected?i*.32:null);
    for(const child of p.children){
     ctx.globalAlpha=child.alpha;
     wire(p,child,0,child.lead?'#ffda88ef':'#a3beed70',child.lead?3.6:2.2,child.lead?i*.317:null);
    }
    ctx.globalAlpha=1;
   }
   for(const {i,j} of model.bonds||[])wire(planets[i],planets[j],.08,'#adcfffcc',3.4);
   function stamp(p){
    const {x,y,r,tile,alpha,lead}=p;
    ctx.globalAlpha=alpha;
    if(lead||p.p===selected){
     glow(ctx,x,y,r*1.85,gold+'4d');
     if(p.p===selected){
      circle(ctx,x,y,r+10+4*pulse);ctx.lineWidth=3;ctx.strokeStyle=gold;ctx.stroke();
     }
    }
    const w=2*r+16;
    if(p.focus==null)ctx.drawImage(tile,x-w/2,y-w/2,w,w);
    else{
     const side=tile.height,lo=Math.floor(p.focus),mix=p.focus-lo;
     const paint=level=>ctx.drawImage(tile,level*side,0,side,side,x-w/2,y-w/2,w,w);
     // Mantener el alfa combinado de las dos pasadas en la opacidad original.
     if(mix<.98){
      ctx.globalAlpha=alpha*(1-mix)/(1-alpha*mix);
      paint(lo);
     }
     if(mix>.02){ctx.globalAlpha=alpha*mix;paint(lo+1)}
    }
    if(lead){
     ctx.globalAlpha=alpha;
     badge(ctx,x+.76*r,y-.76*r,p.focus==null?22:18);
    }
   }
   const byDepth=(a,b)=>a.z-b.z;
   for(const child of planets.flatMap(p=>p.children).sort(byDepth))stamp(child);
   for(const p of planets.sort(byDepth))stamp(p);
   ctx.globalAlpha=1;
   if(orbit){
    const r=137+4*pulse;
    glow(ctx,cx,cy,170,'#ff9a11cf');
    for(const layer of [solarLayers[0],solarLayers.at(-1)])ctx.drawImage(layer,cx-r,cy-r,2*r,2*r);
    text(ctx,tr('Tú','You'),cx,cy+119,34,136,'#fff6d7',700);
   }else{
    const r=centerSize+8;
    ctx.drawImage(center,cx-r,cy-r,r*2,r*2);
    circle(ctx,cx,cy,r+4+4*pulse);
    ctx.strokeStyle=theme.light+'85';ctx.lineWidth=2.5;ctx.stroke();
   }
   ctx.restore();
   if(selected){
    const top=1320+(3-model.highlights.length)*45;
    const y=top+80+index*98;
    ctx.fillStyle=gold;ctx.fillRect(67,y-28,4,56);
    circle(ctx,202,y,41);ctx.strokeStyle=gold;ctx.lineWidth=3;ctx.stroke();
    ctx.beginPath();ctx.arc(202,y,46,-tau/4,tau*((t/band)%1-.25));
    ctx.lineWidth=2;ctx.strokeStyle=theme.light;ctx.stroke();
   }
   ctx.restore();
  }
  function dispose(){
   for(const canvas of sheets)canvas.width=canvas.height=0;
   sheets.length=0;
  }
  return {draw,dispose};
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
