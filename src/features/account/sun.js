// La primera apertura puede dibujar el mapa mientras se calcula la textura.
// Las aperturas siguientes y las historias reutilizan los mismos seis lienzos.
let solarLayers,solarReady;
function solarCanvas(width,height){
 const canvas=document.createElement('canvas');
 canvas.width=width;canvas.height=height;
 return canvas;
}
function solarTexture(){
 if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined')return Promise.reject();
 return new Promise((resolve,reject)=>{
  const worker=new Worker(solarWorkerUrl);
  function stop(){
   clearTimeout(timer);
   worker.terminate();
  }
  const timer=setTimeout(()=>{stop();reject()},8000);
  worker.onerror=worker.onmessageerror=()=>{stop();reject()};
  worker.onmessage=({data})=>{
   stop();
   try{
    if(data.length!==solarWaves.length+2)throw Error();
    resolve(data.map(bitmap=>{
     const canvas=solarCanvas(bitmap.width,bitmap.height);
     canvas.getContext('2d').drawImage(bitmap,0,0);
     return canvas;
    }));
   }catch(error){reject(error)}
   finally{for(const bitmap of data)bitmap.close()}
  };
 });
}
// La caché solo debe conservar los seis lienzos. Si quedan montados,
// sus padres retienen también las lunas, los eventos y las carátulas.
function detachSun(){
 for(const layer of solarLayers||[])layer.remove();
}
function paintSun(host){
 if(solarLayers){host.replaceChildren(...solarLayers);return}
 solarReady??=solarTexture().catch(()=>drawSolarLayers(solarCanvas)).then(layers=>{
  solarWaves.forEach(([angle,period,delay],i)=>{
   const wave=layers[i+1];
   wave.className='solarWave';
   wave.style.setProperty('--angle',angle+'rad');
   wave.style.setProperty('--period',period+'s');
   wave.style.setProperty('--start',delay+'s');
  });
  solarLayers=layers;
 });
 solarReady.then(()=>{if(host.isConnected)host.replaceChildren(...solarLayers)});
}
