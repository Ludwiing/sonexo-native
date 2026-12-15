function comparisonReport(a,b,words=null,loading=false){
 const m=match(a,b,true,words);
 const same=tags=>tags.length?tags.map(musicTerm).map(cap).join(' · '):tr('Sin etiquetas en común','No shared tags');
 const notes=compositionNotes(a,b);
 const both=tr(' y ',' and ');
 const captions={
  style:[criterionLabels.style,same(unique([...m.specific,...m.tags]))],
  genre:[criterionLabels.genre,same(m.genre)],
  tempo:[criterionLabels.tempo,a.bpm+both+b.bpm+' BPM'],
  lyrics:words!=null?[tr('Vocabulario de las letras','Lyric vocabulary'),tr('Frecuencia de las palabras','Word frequency')]:
   m.lyricScore!=null?[criterionLabels.lyrics+' · LRCLIB',tr('Palabras, temas, fraseo y repetición de versos','Words, themes, phrasing and repeated lines')]:
   [criterionLabels.lyrics,same(m.themes)],
  era:[criterionLabels.era,releaseYear(a.a,a.t)+both+releaseYear(b.a,b.t)],
  chords:[criterionLabels.chords,notes.chords],
  progression:[criterionLabels.progression,notes.progression],
  structure:[criterionLabels.structure,notes.structure]
 };
 const included=Object.keys(captions).filter(k=>weights[k]&&m.values[k]!==null);
 const percent=m.percent;
 const lyricNote=words!=null?tr('Los textos se comparan en este dispositivo.','Your texts are compared on this device.'):
  !weights.lyrics?'':
  m.lyricScore!=null?tr('Sonexo analiza las letras de LRCLIB en este dispositivo.','Sonexo analyzes lyrics from LRCLIB on this device.'):
  loading?tr('Buscando letras en LRCLIB. Por ahora se usan las etiquetas editoriales disponibles.','Checking LRCLIB for lyrics. Available editorial tags are used for now.'):
  a.t?tr('Falta texto para comparar las dos letras. Se usan las etiquetas editoriales disponibles.','There is too little text to compare the lyrics. Available editorial tags are used.'):
  tr('Los temas de las letras son etiquetas editoriales.','Lyric themes are editorial tags.');
 return '<div class="scoreCard"><b>'+(percent===null?'—':percent+'%')+'</b><div><strong>'+tr('Afinidad estimada','Estimated affinity')+'</strong><small>'+included.length+tr(' de ',' of ')+Object.keys(captions).length+tr(' criterios disponibles y activos',' criteria available and enabled')+'</small></div></div>'+
 Object.entries(captions).map(([k,[name,why]])=>{
  const n=m.values[k]===null?null:Math.round(m.values[k]*100);
  return '<div class="criterion"><div><strong>'+name+'</strong><b>'+(n===null?tr('Sin datos','No data'):!weights[k]?tr('Desactivado','Off'):n+'%')+'</b></div>'+
   (n!==null&&weights[k]?'<div class="meter"><i style="width:'+n+'%"></i></div><small>'+esc(why)+'</small>':'')+'</div>';
 }).join('')+
 '<p class="note">'+tr('Promedio ponderado según tus ajustes. Los criterios sin datos se excluyen. ','A weighted average based on your settings. Criteria without data are excluded. ')+
 (a.t?tr('Los acordes representan una sección de cada tema. ','Chords represent one section of each song. '):tr('Los factores de composición usan las pistas con ficha de cada álbum. ','Composition scores use tracks with profiles on each album. '))+
 lyricNote+'</p>';
}
function comparePanel(){
 let songs=Boolean(cur.t||graph.disc);
 const selectedSong=cur.t?cur:cur.a.tracks.length?item(cur.a,cur.a.tracks[0]):null;
 const pairs=[[item(cur.a),null],[selectedSong,null]];
 const view=showPanel(tr('Comparar','Compare'),'compare','<div class="compareBox"><div class="segmented"><button id="pairSongs">'+tr('Canciones','Songs')+'</button><button id="pairAlbums">'+tr('Álbumes','Albums')+'</button></div><div id="pairBody"></div></div>');
 let seq=0,timer;
 function render(){
  ++seq;clearTimeout(timer);
  const pair=pairs[+songs],kind=songs?tr('canción','song'):tr('álbum','album');
  $('pairSongs').setAttribute('aria-pressed',String(songs));$('pairAlbums').setAttribute('aria-pressed',String(!songs));
  $('pairBody').innerHTML=pair.map((v,i)=>'<div class="pairSlot">'+(v?
   '<div class="picked">'+sampleButton(v)+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span><button class="icon" aria-label="'+tr('Cambiar ','Change ')+kind+' '+(i+1)+'" data-switch="'+i+'">'+ic('x')+'</button></div>':
   '<label>'+cap(kind)+' '+(i+1)+'<input class="findPair" type="search" data-side="'+i+'" autocomplete="off" placeholder="'+(songs?tr('Buscar canción o artista','Search for a song or artist'):tr('Buscar álbum o artista','Search for an album or artist'))+'"></label><div class="choices"></div>')+'</div>').join('')+
   '<div id="pairReport" aria-live="polite"></div><div id="composition"></div><div id="textOption"></div>';
  loadArt($('pairBody'));
  function pick(i,v){
   if(pair[1-i]&&pair[1-i].id===v.id){notify(tr('Elige dos títulos diferentes.','Choose two different titles.'));return}
   pair[i]=v;render();
  }
  function resultsFor(input){
   const i=+input.dataset.side,term=input.value.trim(),id=++seq;
   const dest=input.closest('.pairSlot').querySelector('.choices');
   for(const x of panel.querySelectorAll('.choices'))x.replaceChildren();
   const dead=()=>view!==panelVersion||seq!==id;
   const other=pair[1-i];
   // Si ya hay una referencia, mostrar solo afinidades reales. Una lista
   // corta no se completa con el historial ni con las primeras pistas.
   const choices=term?searchLocal(term):other?related(other,10).map(m=>m.v):
    SEED.map(a=>songs?item(a,a.tracks[0]):item(a));
   function display(rows,loading=false){
    if(dead())return;
    const list=chart(rows.filter(v=>v&&!!v.t===songs&&( !other|| (term ? other.id!==v.id : keyOf(other)!==keyOf(v))))).slice(0,10);
    dest.innerHTML=(list.length?'<div class="sectionTitle">'+(term?tr('Resultados','Results'):tr('Sugerencias','Suggestions'))+'</div>'+list.map((v,n)=>row(v,n)).join(''):'<p class="note">'+(loading?tr('Buscando…','Searching…'):tr('No se encontraron coincidencias.','No matches found.'))+'</p>');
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
  const id=seq,stale=()=>view!==panelVersion||seq!==id;
  let words=null,loading=songs&&weights.lyrics&&compareLyrics(...pair)==null;
  const compare=()=>{
   if(!stale())$('pairReport').innerHTML=comparisonReport(...pair,words,loading);
  };
  async function loadPairLyrics(){
   for(const v of pair){
    if(stale())return;
    try{await getLyrics(v,stale)}catch{/* Conservar la comparación editorial si falla el proveedor. */}
   }
   loading=false;
   if(words==null)compare();
  }
  if(songs){
   compositionEditor(pair,compare);
   $('textOption').innerHTML='<details><summary>'+tr('Comparar mis textos','Compare my texts')+'</summary><p class="note">'+
    tr('Pega los dos textos para calcular la afinidad de las letras según la frecuencia de las palabras. No se guardan ni se envían.',
     'Paste both texts to calculate the lyrics score using their vocabulary. The texts stay on your device and are never saved.')+'</p>'+
    pair.map((v,i)=>'<label>'+esc(v.title)+'<textarea spellcheck="false" autocomplete="off" maxlength="40000" id="lyric'+(i?'B':'A')+'"></textarea></label>').join('')+
    '<button class="primary" id="compareWords">'+tr('Calcular con mis textos','Calculate with my texts')+'</button></details>';
   $('compareWords').onclick=()=>{
    words=wordAffinity($('lyricA').value,$('lyricB').value);
    if(words===null){notify(tr('Escribe los dos textos para compararlos.','Enter both texts to compare them.'));return}
    compare();$('pairReport').scrollIntoView({block:'start'});
   };
   panel.querySelectorAll('textarea').forEach(t=>t.oninput=()=>{if(words!=null){words=null;compare()}});
  }
  compare();
  if(loading)loadPairLyrics();
 }
 $('pairSongs').onclick=()=>{if(!songs){songs=true;render()}};
 $('pairAlbums').onclick=()=>{if(songs){songs=false;render()}};
 render();
}
$('compare').onclick=comparePanel;
