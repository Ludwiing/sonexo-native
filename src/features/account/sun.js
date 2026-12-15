// Se calcula una sola textura de la fotosfera y una capa de plasma. El
// compositor anima las llamaradas sin redibujar píxeles en cada cuadro.
let solarLayers;
function paintSun(host){
 if(!solarLayers){
  let seed=42;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const field=Float32Array.from({length:65536},random);
  const mix=(a,b,f)=>a+(b-a)*f*f*(3-2*f);
  function noise(x,y){
   const u=Math.floor(x),v=Math.floor(y),fx=x-u,fy=y-v;
   const value=(i,j)=>field[(i&255)+((j&255)<<8)];
   return mix(mix(value(u,v),value(u+1,v),fx),mix(value(u,v+1),value(u+1,v+1),fx),fy);
  }
  const layer=()=>{
   const c=document.createElement('canvas');
   c.width=c.height=512;
   return c;
  };
  const sphere=layer(),plasma=layer(),surface=sphere.getContext('2d'),flame=plasma.getContext('2d');
  const image=surface.createImageData(512,512),pixels=image.data;
  for(let y=0;y<512;y++)for(let x=0;x<512;x++){
   const dx=x-256,dy=y-256,r=Math.sqrt(dx*dx+dy*dy)/146;
   if(r>1)continue;
   const u=x+12*noise(x/35,y/35),v=y+13*noise(y/29,x/27);
   const texture=.42*noise(u/22,v/20)+.27*noise(u/8,v/7)+.20*noise(u/3,v/3)+.11*random();
   const heat=texture+Math.sqrt(1-r*r)*.30+.1*Math.sin(u/41)*Math.sin(v/34);
   const i=(y*512+x)*4;
   pixels[i]=255;pixels[i+1]=60+heat*205;pixels[i+2]=Math.max(0,heat-.62)*365;
   pixels[i+3]=Math.min(1,(1-r)*146)*255;
  }
  surface.putImageData(image,0,0);
  flame.translate(256,256);
  flame.globalCompositeOperation='lighter';
  // El tope de 253 px deja margen para el trazo dentro de la textura.
  for(let i=0;i<4800;i++){
   const angle=random()*Math.PI*2;
   const height=145+random()**3*(18+90*noise(Math.cos(angle)*18,Math.sin(angle)*18));
   flame.save();flame.rotate(angle);
   flame.strokeStyle='rgba(255,116,15,'+(.05+random()*.15)+')';
   flame.lineWidth=.6+random()*2;
   flame.beginPath();flame.moveTo(139,0);
   flame.quadraticCurveTo(149,random()*7-3,height,random()*12-6);flame.stroke();flame.restore();
  }
  for(const [angle,h,w] of [[-.7,75,25],[.16,30,23],[1.62,28,18],[2.8,53,16],[4.2,41,29],[3.7,22,15]]){
   flame.save();flame.rotate(angle);
   for(let i=0;i<94;i++){
    const tip=146+h*(.55+random()*.82),span=w*(.65+random()*.5);
    flame.strokeStyle=i%5?'rgba(255,75,4,.065)':'rgba(255,179,55,.13)';
    flame.lineWidth=.4+random()*1.5;
    flame.beginPath();flame.moveTo(141,-span*.65);
    flame.bezierCurveTo(tip,-span*1.9,tip+random()*9,span*2.1,140,span*.9);flame.stroke();
   }
   flame.restore();
  }
  // Filamentos que nacen en las mismas prominencias de la corona. Cada
  // arco se pinta una vez y luego se expande y se desprende por separado.
  const waves=[[-.7,13,-5],[.16,17,-13],[2.8,15,-4],[4.2,19,-11]].map(([angle,period,delay])=>{
   const wave=document.createElement('canvas');
   wave.width=224;wave.height=256;wave.className='solarWave';
   wave.style.setProperty('--angle',angle+'rad');
   wave.style.setProperty('--period',period+'s');
   wave.style.setProperty('--start',delay+'s');
   const pen=wave.getContext('2d');
   pen.globalCompositeOperation='lighter';
   const ramp=pen.createLinearGradient(12,0,206,0);
   ramp.addColorStop(0,'#ff560000');ramp.addColorStop(.65,'#ff5c1a');
   ramp.addColorStop(.84,'#ffb82e');ramp.addColorStop(1,'#fff2ac');
   pen.strokeStyle=ramp;
   const lean=22*(random()-.5);
   for(let i=0;i<105;i++){
    const spread=52+random()*32,tip=157+random()*44;
    pen.globalAlpha=i<18 ? .017:.042;
    pen.lineWidth=i<18?15:random()*2+.65;
    pen.beginPath();
    pen.moveTo(14+random()*20,128-spread*.55);
    pen.bezierCurveTo(86,128-spread*1.47,tip-3,128-spread,tip,128+lean);
    pen.bezierCurveTo(tip+3,128+spread,80,128+spread*1.34,16,128+spread*.42);
    pen.stroke();
   }
   pen.fillStyle='#ffc865';
   for(let i=0;i<80;i++){
    const y=(random()-.5)*181;
    pen.globalAlpha=.12+random()*.6;
    pen.beginPath();pen.arc(201-y*y*.011+random()*19,128+y,.5+random()*1.8,0,Math.PI*2);pen.fill();
   }
   return wave;
  });
  solarLayers=[plasma,...waves,sphere];
 }
 host.replaceChildren(...solarLayers);
}

// La miniatura de regreso comparte la textura del sol y no necesita
// otros lienzos animados ni generar de nuevo la superficie.
function paintOrbitBack(button){
 if(button.querySelector('canvas')||!solarLayers)return;
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=256;
 canvas.setAttribute('aria-hidden','true');
 const ctx=canvas.getContext('2d');
 if(!ctx)return;
 for(const layer of [solarLayers[0],solarLayers.at(-1)])ctx.drawImage(layer,0,0,256,256);
 button.append(canvas);
}
