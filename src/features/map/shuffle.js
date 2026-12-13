// Una sesión breve de descubrimiento por grabación y configuración. Al
// cambiar de canción se puede volver con Anterior sin perder la selección.
const shuffleHistory=new Map();
let pendingShuffle;
function shuffleMemory(seed){
 const k=JSON.stringify([keyOf(seed),weights]);
 const seen=shuffleHistory.get(k)||new Set();
 shuffleHistory.delete(k);
 shuffleHistory.set(k,seen);
 if(shuffleHistory.size>48)shuffleHistory.delete(shuffleHistory.keys().next().value);
 return seen;
}
async function refreshAffinity(){
 if(!cur?.t||pendingShuffle===renderId)return;
 const seed=cur;
 const crossing=()=>loopOn&&currentSample?.id===seed.id&&previewPlan&&
  audio.duration-audio.currentTime<=3;
 if(crossing()){
  notify('El fundido ya empezó. Puedes mezclar al terminar la transición.');return;
 }
 cancelClick();
 const id=++renderId,button=$('shuffleAffinity');
 const dead=()=>renderId!==id||cur!==seed;
 const origin=trail[at]?.origin;
 const capacity=geometry(graph.w,graph.h,8).spots.length-(origin?1:0);
 const seen=shuffleMemory(seed);
 const choose=extra=>shuffleAffinity(seed,active,seen,capacity,Math.random,extra);
 pendingShuffle=id;
 button.setAttribute('aria-busy','true');
 try{
  let next=choose([]);
  // Si faltan opciones locales, buscar grabaciones de escucha compartida.
  // La decisión y las puntuaciones siguen usando los ajustes de Sonexo.
  if(!next.length&&navigator.onLine!==false){
   notify('Buscando otras canciones afines…',4500);
   const extra=await neighbors(seed,dead).catch(()=>[]);
   if(dead())return;
   if(extra.length)next=choose(extra);
  }
  if(dead())return;
  if(!next.length){
   notify('No encontré otras canciones con estos criterios. Prueba a ajustar la afinidad.',3600);return;
  }
  if(crossing()){notify('El fundido ya empezó. Se conserva la siguiente canción.');return}
  const previous=new Set(active.map(m=>keyOf(m.v)));
  const count=next.filter(m=>!previous.has(keyOf(m.v))).length;
  loopMotion.release();
  pushMapStep(seed,false,origin);
  mode='style';active=keepOrigin(seed,next,origin);
  // No reiniciar el reproductor, el zoom, el ángulo ni el recorrido del loop.
  draw(false);
  if(motion.enabled){
   const group=graph.mounted.get(0)?.group;
   group?.animate?.([{opacity:.15},{opacity:1}],{duration:320,easing:'ease-out'});
  }
  const message=count===1?'1 canción nueva':count+' canciones nuevas';
  $('live').textContent='Shuffle Affinity. '+message+' para '+seed.title+'.';
  notify(message+' para «'+seed.title+'»',2200);
 }finally{
  if(pendingShuffle===id){
   pendingShuffle=undefined;
   button.removeAttribute('aria-busy');
  }
 }
}
$('shuffleAffinity').onclick=refreshAffinity;
