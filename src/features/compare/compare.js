function comparisonReport(a,b,words){
 const m=match(a,b,true,words);
 const same=(tags)=>tags.length?tags.map(cap).join(' · '):'Sin etiquetas en común';
 const notes=compositionNotes(a,b);
 const captions={
  style:['Estilo e instrumentos',same(unique([...m.specific,...m.tags]))],
  genre:['Género',same(m.genre)],
  tempo:['Ritmo y tempo',a.bpm+' y '+b.bpm+' BPM'],
  lyrics:[words===null?'Temas de la letra':'Vocabulario de las letras',words===null?same(m.themes):'Frecuencia de las palabras'],
  era:['Época',a.a.year+' y '+b.a.year],
  chords:['Secuencia de acordes',notes.chords],
  progression:['Progresión armónica',notes.progression],
  structure:['Estructura',notes.structure]
 };
 const included=Object.keys(captions).filter(k=>weights[k]&&m.values[k]!==null);
 const percent=m.percent;
 return '<div class="scoreCard"><b>'+(percent===null?'—':percent+'%')+'</b><div><strong>Afinidad estimada</strong><small>'+included.length+' de '+Object.keys(captions).length+' criterios disponibles y activos</small></div></div>'+
 Object.entries(captions).map(([k,[name,why]])=>{
  const n=m.values[k]===null?null:Math.round(m.values[k]*100);
  return '<div class="criterion"><div><strong>'+name+'</strong><b>'+(n===null?'Sin datos':!weights[k]?'Desactivado':n+'%')+'</b></div>'+
   (n!==null&&weights[k]?'<div class="meter"><i style="width:'+n+'%"></i></div><small>'+esc(why)+'</small>':'')+'</div>';
 }).join('')+
 '<p class="note">Promedio ponderado según tus ajustes. Los criterios sin datos se excluyen. '+(a.t?'Los acordes representan una sección de cada tema. ':'Los factores de composición usan las pistas con ficha de cada álbum. ')+(words===null?'Los temas de las letras son etiquetas editoriales.':'Los textos se comparan en este dispositivo.')+'</p>';
}
function comparePanel(){
 let songs=Boolean(cur.t||graph.disc);
 const selectedSong=cur.t?cur:cur.a.tracks.length?item(cur.a,cur.a.tracks[0]):null;
 const pairs=[[item(cur.a),null],[selectedSong,null]];
 const view=showPanel('Comparar','compare','<div class="compareBox"><div class="segmented"><button id="pairSongs">Canciones</button><button id="pairAlbums">Álbumes</button></div><div id="pairBody"></div></div>');
 let seq=0,timer;
 function render(){
  ++seq;clearTimeout(timer);
  const pair=pairs[+songs],kind=songs?'canción':'álbum';
  $('pairSongs').setAttribute('aria-pressed',String(songs));$('pairAlbums').setAttribute('aria-pressed',String(!songs));
  $('pairBody').innerHTML=pair.map((v,i)=>'<div class="pairSlot">'+(v?
   '<div class="picked">'+sampleButton(v)+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span><button class="icon" aria-label="Cambiar '+kind+' '+(i+1)+'" data-switch="'+i+'">'+ic('x')+'</button></div>':
   '<label>'+cap(kind)+' '+(i+1)+'<input class="findPair" type="search" data-side="'+i+'" autocomplete="off" placeholder="Buscar '+kind+' o artista"></label><div class="choices"></div>')+'</div>').join('')+
   '<div id="pairReport" aria-live="polite"></div><div id="composition"></div><div id="textOption"></div>';
  loadArt($('pairBody'));
  function pick(i,v){
   if(pair[1-i]&&pair[1-i].id===v.id){notify('Elige dos títulos diferentes.');return}
   pair[i]=v;render();
  }
  function resultsFor(input){
   const i=+input.dataset.side,term=input.value.trim(),id=++seq;
   const dest=input.closest('.pairSlot').querySelector('.choices');
   for(const x of panel.querySelectorAll('.choices'))x.replaceChildren();
   const dead=()=>view!==panelVersion||seq!==id;
   const other=pair[1-i];
   const nearby=other?related(other,8).map(m=>m.v):[];
   const choices=term?searchLocal(term):[...nearby,...recent,...SEED.map(a=>songs?item(a,a.tracks[0]):item(a))];
   function display(rows,loading=false){
    if(dead())return;
    const list=chart(rows.filter(v=>v&&!!v.t===songs&&( !other|| (term ? other.id!==v.id : keyOf(other)!==keyOf(v))))).slice(0,10);
    dest.innerHTML=(list.length?'<div class="sectionTitle">'+(term?'Resultados':'Sugerencias')+'</div>'+list.map((v,n)=>row(v,n)).join(''):'<p class="note">'+(loading?'Buscando…':'No se encontraron coincidencias.')+'</p>');
    loadArt(dest);
    dest.querySelectorAll('[data-num]').forEach(el=>el.onclick=()=>pick(i,list[+el.dataset.num]));
    input.onkeydown=e=>{if(e.key==='Enter'&&list[0])pick(i,list[0])};
   }
   clearTimeout(timer);
   display(choices,term.length>=2);
   if(term.length>=2)timer=setTimeout(async()=>{
    if(dead())return;
    let external=[];
    try{external=await searchApple(term,dead)}catch{}
    if(!dead())display(orderByQuery([...choices,...external],term));
   },600);
  }
  for(const el of panel.querySelectorAll('[data-switch]')){
   const i=+el.dataset.switch;
   el.onclick=()=>{pair[i]=null;render();panel.querySelector('[data-side="'+i+'"]').focus()};
   el.parentNode.querySelector('.sample').sampleItem=pair[i];
  }
  syncPlayer();
  for(const input of panel.querySelectorAll('.findPair'))input.oninput=input.onfocus=()=>resultsFor(input);
  if(!pair.every(Boolean)){const input=panel.querySelector('.findPair');resultsFor(input);return}
  const compare=()=>{
   $('pairReport').innerHTML=comparisonReport(...pair,wordAffinity($('lyricA')?.value||'',$('lyricB')?.value||''));
  };
  if(songs){
   compositionEditor(pair,compare);
   $('textOption').innerHTML='<details><summary>Comparar mis textos</summary><p class="note">Pega los dos textos para sustituir los temas editoriales por la similitud de vocabulario. No se guardan ni se envían.</p>'+
    pair.map((v,i)=>'<label>'+esc(v.title)+'<textarea spellcheck="false" autocomplete="off" maxlength="40000" id="lyric'+(i?'B':'A')+'"></textarea></label>').join('')+
    '<button class="primary" id="compareWords">Calcular con mis textos</button></details>';
   $('compareWords').onclick=()=>{
    if(wordAffinity($('lyricA').value,$('lyricB').value)===null){notify('Escribe los dos textos para compararlos.');return}
    compare();$('pairReport').scrollIntoView({block:'start'});
   };
   panel.querySelectorAll('textarea').forEach(t=>t.oninput=()=>{$('pairReport').innerHTML=comparisonReport(...pair,null)});
  }
  compare();
 }
 $('pairSongs').onclick=()=>{if(!songs){songs=true;render()}};
 $('pairAlbums').onclick=()=>{if(songs){songs=false;render()}};
 render();
}
$('compare').onclick=comparePanel;
