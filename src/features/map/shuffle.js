// Una sesión breve de descubrimiento por grabación y configuración. Al
// cambiar de canción se puede volver con Anterior sin perder la selección.
const shuffleHistory=new Map();
let pendingShuffle;
function shuffleMemory(seed){
 const k=JSON.stringify([keyOf(seed),weights,affinityLanguage]);
 const seen=shuffleHistory.get(k)||new Set();
 shuffleHistory.delete(k);
 shuffleHistory.set(k,seen);
 if(shuffleHistory.size>48)shuffleHistory.delete(shuffleHistory.keys().next().value);
 return seen;
}
// El primer mapa de cada serie se conserva incluso si se descartan del
// historial los grafos intermedios. La instantánea solo contiene relaciones.
function mapSelection(){
 const picked=trail[at]?.selection;
 return picked?.weights===weights&&picked.active===active?picked:null;
}
function duringMix(){
 return loopOn&&currentSample?.id===cur.id&&previewPlan&&audio.duration-audio.currentTime<=3;
}
function restoreAffinity(){
 const choice=mapSelection();
 if(!choice)return;
 if(duringMix()){notify(tr('Espera a que termine el fundido.','Wait for the crossfade to finish.'));return}
 const base=choice.restore,origin=trail[at].origin;
 cancelClick();++renderId;loopMotion.release();
 pushMapStep(cur,false,origin);
 if(base){
  active=base.active;mode=base.mode;
  if(base.group)trail[at].selection=base;
 }else{
  mode='style';active=keepOrigin(cur,related(cur),origin);
 }
 draw(false);
 notify(base?tr('Afinidad original restaurada','Original matches restored'):tr('Filtro eliminado','Filter cleared'));
}
$('restoreAffinity').onclick=restoreAffinity;
async function refreshAffinity(){
 if(!cur?.t||pendingShuffle===renderId)return;
 const seed=cur;
 const crossing=duringMix;
 if(crossing()){
  notify(tr('El fundido ya empezó. Puedes mezclar al terminar la transición.','The crossfade has started. You can shuffle when it ends.'));return;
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
   notify(tr('Buscando otras canciones afines…','Looking for more similar songs…'),4500);
   const extra=await neighbors(seed,dead).catch(()=>[]);
   if(dead())return;
   if(extra.length)next=choose(extra);
  }
  if(dead())return;
  if(!next.length){
   notify(tr('No encontré otras canciones con estos criterios. Prueba a ajustar la afinidad.','No other songs match these criteria. Try adjusting affinity.'),3600);return;
  }
  if(crossing()){notify(tr('El fundido ya empezó. Se conserva la siguiente canción.','The crossfade has started. The next song is already queued.'));return}
  const previous=new Set(active.map(m=>keyOf(m.v)));
  const count=next.filter(m=>!previous.has(keyOf(m.v))).length;
  loopMotion.release();
  const choice=mapSelection();
  const restore=choice?.restore||choice||{active,mode,weights};
  pushMapStep(seed,false,origin);
  mode='style';active=keepOrigin(seed,next,origin);
  trail[at].selection={active,mode,weights,restore};
  // No reiniciar el reproductor, el zoom, el ángulo ni el recorrido del loop.
  draw(false);
  if(motion.enabled){
   const group=graph.mounted.get(0)?.group;
   group?.animate?.([{opacity:.15},{opacity:1}],{duration:320,easing:'ease-out'});
  }
  const message=count===1?tr('1 canción nueva','1 new song'):count+tr(' canciones nuevas',' new songs');
  $('live').textContent=tr('Mezclar afinidades. ','Shuffle Affinity. ')+message+tr(' para ',' for ')+seed.title+'.';
  notify(message+tr(' para «',' for “')+seed.title+tr('»','”'),2200);
 }finally{
  if(pendingShuffle===id){
   pendingShuffle=undefined;
   button.removeAttribute('aria-busy');
  }
 }
}
$('shuffleAffinity').onclick=refreshAffinity;
