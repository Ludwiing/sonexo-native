// El árbol se lee de arriba abajo, de izquierda a derecha. Los
// enlaces del árbol solo indican posición. Las afinidades empiezan fuera.
function artistTreeMap(atlas,w,h){
 const {node,step}=atlas,hits=step.hits.slice(0,10);
 const root=networkValue('artists',node),mobile=w<681,short=h<460;
 const size=limit(Math.round(Math.min(h*.12,w*.19)),40,110);
 const cx=w/2,cy=Math.round(size/2+Math.max(10,h*.037));
 const g={cx,cy,size,label:Math.min(w*.81,340)};
 const center={x:cx,y:cy,s:size,l:g.label,depth:0};
 const pad=short?42:mobile?70:86;
 const span=Math.min(w-12,1200);
 const bottom=h-pad-(short?17:35);
 const top=cy+size/2+(short?68:mobile?129:110);
 const gap=Math.max(46,(bottom-top)/2);
 const base=limit(Math.round(Math.min(span*.125,gap*.55,h*.102)),25,86);
 // La última fila se reparte entre los cuatro padres para reducir cruces
 // al añadir la primera sugerencia de cada canción.
 const records=hits.map(({v,streams,source,date,released},i)=>{
  const row=i<2?0:i<6?1:2;
  const col=i-[0,2,6][row],count=Math.min(row?4:2,hits.length-[0,2,6][row]);
  const fraction=(col+.5)/count-.5;
  const x=cx+span*fraction*(row===0?1.07:row===1?.96:.85);
  const s=Math.round(base*(row===0?1.1:row===1?1:.88));
  return {v,streams,source,date,released,rank:i+1,x,y:top+gap*row,s,l:Math.min(230,span/count-9),
   parent:row===0?-1:row===1?Math.floor(col/2):2+Math.floor((col+.5)*4/count),
   depth:0,linked:false,reasons:[]};
 });
 return {w,h,g,center,records,root,atlas,artistTree:true,depth:0,frontier:records.map((_,i)=>i)};
}
function extendArtistTree(view){
 if(view.depth)return extendChart(view);
 const {w,h,records}=view,indices=[];
 const mobile=w<681,s=limit(Math.round(Math.min(w*.092,h*.064)),25,58);
 const rx=w/2-s*.67-8,ry=h/2-s*.62-(mobile?46:48);
 // Un hueco por pista en la misma mitad del mapa. Si varias desean la
 // misma canción, priorizar la relación más fuerte y buscar otra para el resto.
 const angles=[-2.15,-.99,-2.78,3.03,.12,-.36,2.55,1.91,1.23,.59];
 const choices=view.first.map(i=>({i,rows:related(records[i].v,32)}));
 choices.sort((a,b)=>(b.rows[0]?.score||0)-(a.rows[0]?.score||0));
 for(const {i,rows} of choices){
  const m=rows.find(r=>r.linked&&r.v.t&&!view.shown.has(keyOf(r.v)));
  if(!m)continue;
  const angle=angles[i],x=w/2+rx*Math.cos(angle),y=h/2+ry*Math.sin(angle);
  view.shown.set(keyOf(m.v),1);
  indices.push(records.length);
  records.push({...m,x,y,s,l:Math.min(153,w*.23),parent:i,depth:1});
 }
 if(!indices.length)return indices;
 view.leaders.push(weightBand(view,indices));
 view.frontier=indices;view.bands.push(indices);view.depth=1;
 return indices;
}
function artistTreeLabel(hits){
 const ranked=hits.filter(hit=>hit.streams).length;
 if(ranked===hits.length)return 'Top '+ranked+' · Spotify';
 if(ranked)return 'Top '+ranked+tr(' · Más recientes',' · Latest songs');
 return tr('Canciones recientes','Recent songs');
}
function artistRankDetail(p){
 const fmt=tr('es-DO','en-US');
 const format=date=>new Date(date+'T12:00:00Z').toLocaleDateString(fmt,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 if(!p.streams)return {affinity:p.released?tr('Lanzamiento','Released'):tr('Del catálogo','From the catalog'),
  context:p.released?.length===10?format(p.released):p.released||'',album:p.v.a.title||''};
 const date=format(p.date);
 return {affinity:'#'+p.rank+' · '+p.streams.toLocaleString(fmt)+tr(' reproducciones',' streams'),
  context:'Spotify · Kworb · '+date,album:p.v.a.title||''};
}
function loadArtistTree(atlas){
 const {node,step}=atlas;
 if(step.checked)return;
 step.checked=true;
 const dead=()=>trail[at]?.atlas!==step;
 refreshArtistHits(node,dead).then(()=>{
  if(dead())return;
  const hits=artistTreeSongs(node);
  if(!hits.length){
   if(!step.hits.length)notify(tr('No encontramos canciones de este artista.','No songs found for this artist.'),4000);
   return;
  }
  // Nunca mover un objetivo durante un gesto o sustituir una rama abierta.
  step.hits=hits;
  if(!level&&!tx&&!ty&&!quickMap&&$('trace').hidden&&overlay.hidden)draw(false);
 }).catch(()=>{if(!dead())step.checked=false});
}
