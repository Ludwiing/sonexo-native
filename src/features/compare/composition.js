function compositionNotes(a,b) {
 const profiles=[a,b].map(v=>harmony.profiles(v));
 if(!a.t){
  const count=field=>profiles.map((list,i)=>list.filter(p=>p[field]).length+' de '+[a,b][i].a.tracks.length).join(' y ')+' pistas con datos';
  return {chords:count('chords'),progression:count('chords'),structure:count('form')};
 }
 const line=key=>profiles.map(list=>list[0]?.[key]||'—').join('  /  ');
 return {
  chords:line('chords'),
  progression:'Intervalos entre las raíces y tipo de acorde, incluso en otra tonalidad.',
  structure:line('form')
 };
}
function compositionEditor(pair,refresh){
 const slot=$('composition');
 function fields(){
  return pair.map((v,i)=>{
   const p=harmony.get(v);
   const refs=(p?.sources||[]).map((url,j)=>anchor(url,'Fuente '+(j+1)+' ↗')).join('  ');
   return '<fieldset><legend>'+esc(v.title)+'</legend>'+
    '<label>Secuencia de acordes<input class="findPair" id="chords'+i+'" value="'+esc(p?.chords)+'" maxlength="240" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="C G Am F"></label>'+
    '<label>Estructura<input class="findPair" id="form'+i+'" value="'+esc(p?.form)+'" maxlength="120" autocomplete="off" spellcheck="false" placeholder="I V C V C B C O"></label>'+
    (refs||'<small>'+(p?'Ficha personal':'Sin ficha todavía')+'</small>')+'</fieldset>';
  }).join('');
 }
 slot.innerHTML='<details><summary>Ver o editar acordes y estructura</summary>'+
  '<p class="note">Usa un fragmento representativo de cada canción. Se comparan la raíz y el tipo de acorde. La progresión reconoce cambios de tono.</p>'+
  '<p class="note">'+Object.entries(harmony.sections).map(([code,name])=>'<b>'+code+'</b> '+name).join(' · ')+'.</p>'+
  '<div id="parts">'+fields()+'</div><button class="primary" id="saveParts">Guardar y recalcular</button>'+
  '<p class="note">Las fichas se guardan en este dispositivo y se usan en el mapa. Vacía ambos campos de una canción para recuperar la ficha original.</p>'+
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
   $('partsStatus').textContent=persisted?'Afinidad actualizada.':'Afinidad actualizada para esta sesión. El almacenamiento local está bloqueado.';
   $('pairReport').scrollIntoView({block:'start'});
  }catch(error){$('partsStatus').textContent=error.message}
 };
}
