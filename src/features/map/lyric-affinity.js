// Primero mostramos el catálogo. Con la vista estable, consultar solo la
// selección y sus primeros vecinos. No hay búsquedas por nodo durante un giro.
const scheduleLyricAffinity=(()=>{
 let timer,previous,refresh,busy,pending;
 const offscreen=()=>document.hidden||(typeof motion!=='undefined'&&motion.backgrounded);
 function refreshWhenIdle(id,revision,view=active){
  clearTimeout(refresh);
  function update(){
   if(offscreen())return;
   pending=null;
   if(id!==renderId||view!==active||revision===lyricRevision()||graph.atlas||mode!=='style')return;
   if(busy===view||quickMap||mapFrame||floatingVideo.interacting||stage.classList.contains('drag')||!$('trace').hidden||duringMix()||
     !results.hidden||!overlay.hidden||nodes.contains(document.activeElement)){
    pending=update;
    refresh=setTimeout(update,650);return;
   }
   const selection=mapSelection(),origin=trail[at]?.origin;
   if(selection){
    const rows=active.filter(m=>allowsSong(cur,m.v)).map(m=>match(cur,m.v)).filter(m=>m.linked);
    rows.sort((a,b)=>Number(b.starEligible)-Number(a.starEligible)||b.score-a.score);
    active=keepOrigin(cur,rows,origin);
    selection.active=active;
   }else active=keepOrigin(cur,related(cur),origin);
   // Un cambio en el orden no debe lanzar otra ronda de consultas.
   previous=active;
   draw(false,visibleDepth);
  }
  pending=update;
  if(!offscreen())refresh=setTimeout(update,100);
 }
 function schedule(){
  if(!graph||!cur?.t||graph.atlas||mode!=='style'||(!weights.lyrics&&affinityLanguage==='any')||offscreen())return;
  if(previous===active)return;
  previous=active;
  const seed=cur,id=renderId,view=active;
  clearTimeout(timer);
  if(navigator.onLine===false||navigator.connection?.saveData)return;
  const dead=()=>renderId!==id||cur!==seed||mode!=='style'||view!==active;
  timer=setTimeout(async()=>{
   timer=0;
   if(dead()||offscreen())return;
   const revision=lyricRevision();
   busy=view;
   try{
    const text=await getLyrics(seed,dead);
    if(dead()||!text||text.instrumental||!weights.lyrics)return;
    // Si el idioma del centro era desconocido, la letra puede abrir vecinos.
    const rows=view.length?view:related(seed);
    const count=weights.lyrics>=80?8:3;
    for(const {v} of rows.filter(m=>m.v.t&&allowsSong(seed,m.v)).slice(0,count)){
     if(dead()||offscreen())break;
     await getLyrics(v,dead);
    }
   }catch{} // La comparación editorial sigue disponible sin conexión.
   finally{
    if(busy===view)busy=null;
    if(!dead()&&revision!==lyricRevision())refreshWhenIdle(id,revision);
   }
  },weights.lyrics>=80?450:1600);
 }
 // Esperar el aviso de regreso en lugar de consultar la pestaña cada 650 ms.
 schedule.visibility=hidden=>{
  if(hidden){
   clearTimeout(refresh);
   if(timer){clearTimeout(timer);timer=0;previous=null}
  }else{
   if(pending)refresh=setTimeout(pending,100);
   schedule();
  }
 };
 // Abrir una letra o usar Comparar también puede aclarar el idioma o el orden.
 schedule.changed=v=>{
  if(!cur?.t||graph?.atlas||mode!=='style'||busy===active||(!weights.lyrics&&affinityLanguage==='any'))return;
  if(cur.id===v.id||active.some(row=>row.v.id===v.id))refreshWhenIdle(renderId,lyricRevision()-1);
 };
 return schedule;
})();
