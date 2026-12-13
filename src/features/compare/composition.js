function compositionNotes(a,b) {
 const profiles=[a,b].map(v=>harmony.profiles(v));
 if(!a.t){
  const count=field=>profiles.map((list,i)=>list.filter(p=>p[field]).length+tr(' de ',' of ')+[a,b][i].a.tracks.length).join(tr(' y ',' and '))+tr(' pistas con datos',' tracks with data');
  return {chords:count('chords'),progression:count('chords'),structure:count('form')};
 }
 const line=key=>profiles.map(list=>list[0]?.[key]||'—').join('  /  ');
 return {
  chords:line('chords'),
  progression:tr('Intervalos entre las raíces y tipo de acorde, incluso en otra tonalidad.','Intervals between roots and chord types, even in a different key.'),
  structure:line('form')
 };
}
function compositionEditor(pair,refresh){
 const slot=$('composition');
 const englishSections={I:'intro',V:'verse',P:'pre-chorus',C:'chorus',B:'bridge',S:'instrumental',O:'outro',R:'refrain',D:'drop'};
 function fields(){
  return pair.map((v,i)=>{
   const p=harmony.get(v);
   const refs=(p?.sources||[]).map((url,j)=>anchor(url,tr('Fuente ','Source ')+(j+1)+' ↗')).join('  ');
   return '<fieldset><legend>'+esc(v.title)+'</legend>'+
    '<label>'+criterionLabels.chords+'<input class="findPair" id="chords'+i+'" value="'+esc(p?.chords)+'" maxlength="240" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="C G Am F"></label>'+
    '<label>'+criterionLabels.structure+'<input class="findPair" id="form'+i+'" value="'+esc(p?.form)+'" maxlength="120" autocomplete="off" spellcheck="false" placeholder="I V C V C B C O"></label>'+
    (refs||'<small>'+(p?tr('Ficha personal','Custom profile'):tr('Sin ficha todavía','No profile yet'))+'</small>')+'</fieldset>';
  }).join('');
 }
 slot.innerHTML='<details><summary>'+tr('Ver o editar acordes y estructura','View or edit chords and structure')+'</summary>'+
  '<p class="note">'+tr('Usa un fragmento representativo de cada canción. Se comparan la raíz y el tipo de acorde. La progresión reconoce cambios de tono.',
   'Use a representative section of each song. We compare chord roots and types. Progression recognizes the same pattern in different keys.')+'</p>'+
  '<p class="note">'+Object.entries(harmony.sections).map(([code,name])=>'<b>'+code+'</b> '+tr(name,englishSections[code])).join(' · ')+'.</p>'+
  '<div id="parts">'+fields()+'</div><button class="primary" id="saveParts">'+tr('Guardar y recalcular','Save and recalculate')+'</button>'+
  '<p class="note">'+tr('Las fichas se guardan en este dispositivo y se usan en el mapa. Vacía ambos campos de una canción para recuperar la ficha original.',
   'Profiles are stored on this device and used in the map. Clear both fields for a song to restore its original profile.')+'</p>'+
  '<p class="note" id="partsStatus" role="status"></p></details>';
 $('saveParts').onclick=()=>{
  try{
   const persisted=harmony.update(pair.map((v,i)=>({v,chords:$('chords'+i).value,form:$('form'+i).value})));
   $('parts').innerHTML=fields();
   refresh();
   if(mode==='style'||mode==='tracks'){
    ++renderId;
    active=mode==='tracks'?albumTracks(cur.a):keepOrigin(cur,related(cur),trail[at]?.origin);
    suggestionCache=null;draw(false);
   }
   $('partsStatus').textContent=persisted?tr('Afinidad actualizada.','Affinity updated.'):
    tr('Afinidad actualizada para esta sesión. El almacenamiento local está bloqueado.','Affinity updated for this session. Local storage is blocked.');
   $('pairReport').scrollIntoView({block:'start'});
  }catch(error){$('partsStatus').textContent=error.message}
 };
}
