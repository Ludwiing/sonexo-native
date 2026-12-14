const query=$('query'),results=$('results'),matches=$('matches');
let options=[],index=-1,job=0,later,pending=false,enterAfterSearch=false;
function syncInput(){
 $('clear').hidden=!query.value;$('slash').hidden=!!query.value;
 query.setAttribute('aria-expanded',String(!results.hidden));query.removeAttribute('aria-activedescendant');
}
function closeSearch(clear=false){
 job++;clearTimeout(later);pending=false;enterAfterSearch=false;results.hidden=true;
 document.querySelector('header').classList.remove('finding');
 if(clear)query.value='';index=-1;syncInput();
}
function choose(v){
 if(!v)return;
 closeSearch(true);
 if(v.networkKind){
  query.blur();
  enterNetwork(v.networkKind,v.node.key);
 }else go(v);
}
function display(vs,caption,info='',extra='',network=false){
 const previous=options[index]?.id;
 options=network?vs:chart(vs);index=-1;results.hidden=false;syncInput();
 matches.innerHTML=(options.length?'<div class="sectionTitle">'+esc(caption)+'</div>'+options.map((v,i)=>network?networkOption(v,i):row(v,i,true)).join(''):'<div class="empty">'+esc(caption)+'</div>');
 if(!previous)matches.scrollTop=0;
 $('searchMsg').hidden=!info&&!extra;$('searchMsg').innerHTML=esc(info)+(extra?'<button class="smallLink" id="otherSource">'+esc(extra)+'</button>':'');
 loadArt(matches);
 if(previous){const idx=options.findIndex(x=>x.id===previous);if(idx!==-1)highlight(idx)}
}
function highlight(n){
 if(!options.length)return;
 index=(n+options.length)%options.length;query.setAttribute('aria-activedescendant','opt'+index);
 matches.querySelectorAll('[data-num]').forEach((el,i)=>{el.classList.toggle('hi',i===index);el.setAttribute('aria-selected',String(i===index))});
 $('opt'+index).scrollIntoView({block:'nearest'})
}
function groups(vs){
 const first=vs.slice(0,3),tracks=vs.filter(v=>v.t).slice(0,12),albs=vs.filter(v=>!v.t).slice(0,8);
 return chart([...first,...albs.slice(0,3),...tracks,...albs]).slice(0,20)
}
function orderByQuery(vs,term){
 const q=clean(term),tokens=q.split(' ');
 const score=v=>{
  const s=clean(v.title),a=clean(v.artist),both=s+' '+a;
  return (s===q?120:both===q||a+' '+s===q?155:s.startsWith(q)?85:a===q?60:0)+(v.t?0:q!==s&&q!==a&&q.includes(s)?-3:6)+tokens.filter(t=>both.includes(t)).length*11+(v.a.i!=null?4:0)
 };
 return chart(vs).sort((a,b)=>score(b)-score(a));
}
function search(force=''){
 const current=++job;clearTimeout(later);enterAfterSearch=false;index=-1;
 const term=query.value.trim().slice(0,140),q=clean(term);pending=false;
 if(graph?.atlas)return searchNetwork(graph.atlas,term,current);
 if(!q){
  const suggestions=[item(SEED[9],SEED[9].tracks[6]),item(SEED[0],SEED[0].tracks[6]),item(SEED[18],SEED[18].tracks[8]),item(SEED[12]),item(SEED[7]),item(SEED[25])];
  display(chart([...(recent.length>1?recent.slice(0,3):[]),...suggestions]).slice(0,7),recent.length>1?tr('Recientes y sugerencias','Recent and suggested'):tr('Explora estas conexiones','Explore these connections'));return;
 }
 const base=groups(searchLocal(term));
 if(q.length<2&&!force){display(base,base.length?tr('En Sonexo','On Sonexo'):tr('Escribe al menos dos letras para buscar en línea.','Type at least two letters to search online.'));return}
 const dead=()=>current!==job||results.hidden;
 const engine=force||'iTunes';
 pending=true;
 display(base,base.length?tr('En Sonexo','On Sonexo'):tr('Buscando «','Searching for “')+term+tr('»…','”…'),tr('Consultando ','Checking ')+engine+'…');
 async function run(){
  if(dead())return;
  let external=[],message='',next=engine==='MusicBrainz'?'iTunes':'MusicBrainz';
  try{
   external=engine==='MusicBrainz'?await searchMB(term,dead):await searchApple(term,dead);
   if(!dead()&&!external.length&&!base.length&&engine==='iTunes'&&!force){
    external=await searchMB(term,dead);next='iTunes'
   }
  }catch{
   if(!dead()&&!base.length&&engine==='iTunes'&&!force){
    try{external=await searchMB(term,dead);next='iTunes'}catch{message=tr('Sin acceso a los catálogos en línea.','Online catalogs are unavailable.')}
   }else message=engine+tr(' no está disponible ahora.',' is currently unavailable.');
  }
  if(dead())return;
  pending=false;
  const sorted=groups(orderByQuery([...base,...external],term));
  if(enterAfterSearch&&sorted.length){choose(sorted[0]);return}
  display(sorted,sorted.length?tr('Resultados','Results'):tr('No se encontraron coincidencias para «','No matches found for “')+term+tr('».','”.'),message||(external.length?tr('Datos de ','Data from ')+(next==='MusicBrainz'?'iTunes':'MusicBrainz'):tr('Sin más resultados.','No more results.')),tr('Buscar en ','Search on ')+next);
  $('otherSource').onclick=()=>search(next);
 }
 later=setTimeout(run,force?0:620);
}
matches.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-num]');if(!el)return;
 const v=options[+el.dataset.num];
 if(v?.networkKind)choose(v);
 else chooseRow(ev,v,()=>choose(v));
});
matches.addEventListener('dblclick',ev=>{
 const el=ev.target.closest('[data-num]'),v=el&&options[+el.dataset.num];
 if(v&&!v.t&&!v.networkKind)doubleCover(ev,v);
});
query.addEventListener('input',()=>{cancelClick();search()});query.addEventListener('focus',()=>{if(results.hidden)search()});
query.onclick=()=>{if(results.hidden)search()};
$('clear').onclick=()=>{query.value='';query.focus();search()};
query.onkeydown=ev=>{
 if(ev.isComposing)return;
 if(['ArrowDown','ArrowUp'].includes(ev.key)){ev.preventDefault();if(results.hidden)search();highlight(index<0?(ev.key==='ArrowDown'?0:options.length-1):index+(ev.key==='ArrowDown'?1:-1))}
 if(ev.key==='Enter'){ev.preventDefault();if(options.length&&!results.hidden)choose(options[Math.max(0,index)]);else if(pending)enterAfterSearch=true;else if(results.hidden)search()}
};
document.addEventListener('pointerdown',ev=>{if(!results.hidden&&!$('searchZone').contains(ev.target))closeSearch()});
document.addEventListener('focusin',ev=>{if(!results.hidden&&!$('searchZone').contains(ev.target))closeSearch()});
