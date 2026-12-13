function settings(){
 const sliders=Object.entries(criterionLabels).map(([k,name])=>
 '<label class="slider"><span>'+name+'<output id="n'+k+'">'+weights[k]+'</output></span><input type="range" min="0" max="100" data-w="'+k+'" value="'+weights[k]+'"></label>').join('');
 const disc=mode==='tracks';
 const count=active.length;
 const profiles=harmony.profiles(cur);
 const evidence=cur.t?(profiles.length?[profiles[0].chords,profiles[0].form].filter(Boolean).map(esc).join(' · '):'Esta canción aún no tiene ficha.'):(profiles.length+' de '+cur.a.tracks.length+' pistas con ficha.');
 const composition='<p class="compositionNote"><strong>'+evidence+'</strong><br>La secuencia compara los acordes en orden. La progresión reconoce cambios de tono. La estructura compara las secciones. En <b>Comparar</b> puedes completar las fichas.</p>';
 const rows=active.map(({v,reasons},i)=>'<button class="result detailRow" data-num="'+i+'">'+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small><small class="whyText">'+esc(reasons.slice(0,3).map(cap).join(' · '))+'</small></span></button>').join('');
 showPanel('Conexiones','tune','<div class="instructions prefs"><h3>Afinidad musical</h3><p>Elige qué pesa más al ordenar '+(disc?'las canciones similares de cada pista.':cur.t?'las canciones.':'los álbumes. El tempo del álbum es la mediana de sus pistas con datos.')+' La estrella requiere coincidencias en al menos dos criterios activos.</p><label class="motionPref"><input type="checkbox" id="moveMesh" '+(motion.enabled?'checked ':'')+(reduced.matches?'disabled':'')+'> '+(reduced.matches?'Movimiento reducido por el dispositivo':'Animar el fondo y las conexiones')+'</label>'+sliders+composition+'<div class="actions"><button id="apply" class="primary">Aplicar al mapa</button><button id="defaults">Restablecer</button></div>'+
 (cur.t?'<h3>Escuchas en común</h3><p>Explora otras grabaciones que aparecen en las mismas sesiones de escucha según ListenBrainz.</p><button id="social" class="chip">'+ic('earth')+'Explorar con ListenBrainz</button><h3>Afinidad acústica</h3><p>Reordena las sugerencias de ListenBrainz con datos de ritmo, dinámica y tonalidad de AcousticBrainz. Solo se muestran coincidencias que tengan mediciones comparables.</p><button id="sound" class="chip">'+ic('disc')+'Comparar sonido</button>':'')+'</div><div class="meta"><strong>'+count+(disc?' pistas':' conexiones directas')+'</strong><span>'+(mode==='sound'?'AcousticBrainz':mode==='community'?'ListenBrainz':'Afinidad musical')+'</span></div>'+rows);
 $('moveMesh').onchange=e=>motion.setEnabled(e.target.checked);
 const inputs=panel.querySelectorAll('input[data-w]');
 inputs.forEach(el=>el.oninput=()=>{$('n'+el.dataset.w).textContent=el.value});
 $('apply').onclick=()=>{
  const vals=Object.fromEntries(Array.from(inputs,el=>[el.dataset.w,+el.value]));
  if(!Object.values(vals).some(Boolean)){notify('Elige al menos un criterio.');return}
  const before=weights;weights=vals;const candidates=disc?albumTracks(cur.a):keepOrigin(cur,related(cur),trail[at]?.origin);
  if(!disc&&!candidates.some(m=>m.linked!==false)){weights=before;notify('Faltan datos para estos criterios. Prueba a incluir el estilo.',3500);return}
  save('weights',weights);dismiss();++renderId;mode=disc?'tracks':'style';suggestionCache=null;active=candidates;fit();draw()
 };
 $('defaults').onclick=()=>{inputs.forEach((el,i)=>{el.value=defaultWeights[el.dataset.w];el.oninput()})};
 if($('sound'))$('sound').onclick=()=>{dismiss();compareSound()};
 if($('social'))$('social').onclick=()=>{dismiss();listen(++renderId,true)};
 panel.querySelectorAll('[data-num]').forEach(el=>{
  const v=active[+el.dataset.num].v;
  el.onclick=ev=>chooseRow(ev,v,()=>go(v));
  if(!v.t)el.ondblclick=ev=>doubleCover(ev,v);
 })
}
function topMatch(){
 const p=graph.records[graph.leader];
 if(!p)return;
 const from=graph.records[p.parent]?.v||cur,v=p.v;
 const origin=from.t?'Canción de origen':'Álbum de origen';
 const basis=graph.guided?'entre las canciones nuevas disponibles para Affinity Loop':p.depth?'de este nivel':graph.disc?'entre las sugerencias de las pistas':'entre las conexiones directas';
 const matches=p.criteria.map(k=>criterionLabels[k].toLowerCase()).join(' · ');
 const why=p.reasons.map(cap).map(x=>'<span>'+esc(x)+'</span>').join('');
 const body='<div class="instructions affinity"><p>'+origin+'</p><h3>'+esc(from.title)+'</h3><p>'+esc(from.artist)+'</p>'+
  '<div class="hero">'+picture(v.a)+'<div><h3>'+esc(v.title)+'</h3><p>'+esc(v.artist)+'</p></div></div>'+
  '<p><b>'+p.criteria.length+' criterios en común</b><br>'+esc(cap(matches))+'</p><div class="pills">'+why+'</div><div class="panelBtns">'+(v.t?sampleButton(v):'')+'<button class="primary" id="followBest">'+ic('map')+'Explorar '+(v.t?'canción':'álbum')+'</button></div>'+
  '<p>Esta es la conexión con mayor afinidad '+basis+'. Cuanto más gruesa es la línea, mayor es la similitud dentro de su nivel.</p>'+
  '<button class="smallLink" id="changeWeights">Ajustar afinidad</button></div>';
 showPanel('Mayor afinidad','star',body);
 if(v.t)panel.querySelector('.sample').sampleItem=v;
 $('followBest').onclick=()=>go(v,true,null,false,!!from.t===!!v.t?from:null);
 $('changeWeights').onclick=settings;
}
$('bestMatch').onclick=topMatch;
