function box(v,j,x,y,size,width,reasons=[],via=''){
 if(graph.atlas&&(!graph.artistTree||j<0))return networkBox(j,x,y,size,width);
 const rank=j>=0&&graph.records[j].streams&&graph.records[j].rank;
 const badge=rank?'<span class="hitRank">#'+rank+'</span>':'';
 const center=j<0,txt=(rank?'#'+rank+' · ':'')+v.title+' · '+v.artist;
 const shownTempo=center&&mode==='sound'?active[0]?.seedBpm:v.bpm;
 const note=center&&v.t&&shownTempo?' · '+shownTempo+' BPM':center&&!v.t&&v.a.year?' · '+v.a.year:'';
 const info=[via?tr('Vía ','Via ')+via:'',...reasons.slice(0,via?1:2).map(musicTerm).map(cap)].filter(Boolean).join(' · ');
 const lyricLabel=tr('Letra','Lyrics');
 const lyrics=center&&v.t?'<button id="showLyrics" class="chip" aria-label="'+lyricLabel+'" title="'+lyricLabel+'">'+ic('lyrics')+lyricLabel+'</button>':'';
 const albumAction=v.t?tr('Ver álbum','View album'):mode==='tracks'?tr('Ver lista','View list'):tr('Ver canciones','View songs');
 const song=center&&v.t&&!graph.disc;
 const light=song?'<span class="songLight" aria-hidden="true"></span>':'';
 const share=song?'<button class="icon" id="shareMap" aria-haspopup="dialog">'+ic('share')+'</button>':'';
 const source=center?'<span id="activeSource" role="status" hidden></span>':'';
 return '<div class="node '+(center?'center':y<160?'up':'')+'" style="--s:'+size+'px;--lw:'+width+'px;left:'+x+'px;top:'+y+'px;--delay:'+((j+1)%9*23)+'ms" data-i="'+j+'"><div class="unit">'+light+(center?chartBadge(v):'')+
 '<button class="coverlink" aria-label="'+esc(txt+(info?' · '+info:''))+'">'+picture(v.a.origin==='kworb'?{...v.a,title:v.title}:v.a)+badge+'<span class="label"><strong>'+esc(v.title)+'</strong><span>'+esc(v.artist+note)+'</span></span></button>'+
 (center?'<div class="focus-actions">'+sampleButton(v)+source+lyrics+(v.t?'<button class="icon loopButton" id="centerLoop" title="Affinity Loop" aria-label="Affinity Loop" aria-pressed="false">'+ic('infinity')+'</button>':'')+(v.a.origin==='kworb'?'':'<button class="chip" id="seeTracks" title="'+albumAction+'" aria-label="'+albumAction+'">'+ic(v.t?'disc':'list')+albumAction+'</button>')+share+fav(cur)+'</div>':(graph.records[j].depth===0?sampleButton(v,'coverPlay'):''))+'</div></div>'
}
function lightPath(i){
 const chain=new Set();
 for(let j=i;j>=0&&graph.records[j]?.el;j=graph.records[j].parent)chain.add(j);
 if(graph.disc)for(const n of nodes.querySelectorAll('.trackPoint'))n.classList.toggle('path',chain.has(+n.dataset.i));
 for(const edge of $('wires').querySelectorAll('.branch')){
  const near=edge.dataset.between.split(' ').includes(String(i));
  edge.classList.toggle('near',near);
  edge.classList.toggle('muted',i>=0&&!near);
 }
 for(const wire of $('wires').querySelectorAll('.wire')){
  const selected=chain.has(+wire.dataset.line)||(i>=0&&graph.records[+wire.dataset.line]?.parent===i);
  wire.classList.toggle('muted',chain.size>0&&!selected);
  wire.querySelector('.route').classList.toggle('lit',selected);
 }
}
function affinityPercentLabel(percent,acoustic){
 return percent+(acoustic?tr('% de afinidad acústica','% acoustic affinity'):tr('% de afinidad','% affinity'));
}
// Cada enlace compara sus dos extremos. La ficha también puede mostrar
// la afinidad de una recomendación indirecta con el centro del mapa.
function branchDetails(net,i){
 const p=net.records[i],v=p.v,source=net.records[p.parent]?.v||net.root;
 if(p.rank)return artistRankDetail(p);
 if(net.atlas&&!net.artistTree)return networkDetails(net,p,source);
 const acoustic=Number.isFinite(p.seedBpm)&&Number.isFinite(p.score);
 // Las pistas numeradas pertenecen al álbum, no son recomendaciones.
 // ListenBrainz puede devolver solo un orden, usar el comparador local.
 const percent=p.number?null:acoustic?Math.round(100*p.score):match(source,v,true).percent;
 const affinity=p.number?tr('Pista ','Track ')+p.number:percent===null?tr('Sin datos de afinidad','No affinity data'):
  affinityPercentLabel(percent,acoustic);
 const count=p.criteria?.length;
 const reasons=count?[count===1?tr('1 criterio en común','1 shared criterion'):count+tr(' criterios en común',' shared criteria')]:
  p.reasons.slice(0,p.parent>=0?1:2).map(musicTerm).map(cap);
 if(count&&p.parent<0)reasons.push(p.criteria.slice(0,2).map(k=>criterionLabels[k].toLowerCase()).join(tr(' y ',' and '))+(count>2?'…':''));
 if(p.parent>=0)reasons.unshift(tr('Con «','With “')+source.title+tr('»','”'));
 if(Number.isFinite(p.lyricScore)&&weights.lyrics)reasons.push(tr('Letra','Lyrics')+' · '+Math.round(p.lyricScore*100)+'%');
 if(p.catalogOnly)reasons.unshift(tr('Según datos del catálogo','Based on catalog metadata'));
 const context=reasons.join(' · ');
 let reference='';
 if(p.parent>=0&&!net.disc&&!net.artistTree&&!!net.root.t===!!v.t){
  const n=match(net.root,v,true).percent;
  if(n!=null)reference=n+tr('% con «','% with “')+net.root.title+tr('»','”');
 }
 return {affinity,context,reference,album:v.t&&v.a.title?tr('Álbum · ','Album · ')+v.a.title:''};
}
function branchPosition(rect,area,width,height,controls=[]){
 const pad=9,gap=15;
 const left=rect.left-area.left,top=rect.top-area.top;
 const x=limit(left+(rect.width-width)/2,pad,area.width-width-pad);
 const y=limit(top+(rect.height-height)/2,pad,area.height-height-pad);
 const choices=[[x,top-height-gap],[x,top+rect.height+gap],
  [left+rect.width+gap,y],[left-width-gap,y]];
 const fits=([a,b])=>a>=pad&&a+width<=area.width-pad&&b>=pad&&b+height<=area.height-pad;
 const clear=([a,b])=>controls.every(c=>Math.abs(a+width/2-c.x)>c.a+width/2||
  Math.abs(b+height/2-c.y)>c.b+height/2);
 const valid=choices.filter(fits);
 const nearby=valid.find(clear);
 if(nearby)return nearby;
 // En un móvil el reproductor y la barra de acciones pueden dejar hueco
 // para una ficha solo en el extremo opuesto de la pantalla.
 const xs=[x,pad,area.width-pad-width],ys=[pad,area.height-pad-height];
 for(const c of controls)ys.push(c.y+c.b+5,c.y-c.b-5-height);
 for(const b of ys)for(const a of xs){
  if(a<left+rect.width&&a+width>left&&b<top+rect.height&&b+height>top)continue;
  if(fits([a,b])&&clear([a,b]))return [a,b];
 }
 return valid[0]||[x,limit(top>area.height/2?choices[0][1]:choices[1][1],pad,area.height-height-pad)];
}
function queueNextButton(v){
 if(!canQueueNext(v))return '';
 const remove=queuedNext?.id===v.id;
 const label=remove?tr('Quitar de la cola','Remove from queue'):
  loopOn?tr('Siguiente en cola','Play next'):tr('Siguiente en Affinity Loop','Play next in Affinity Loop');
 return '<button type="button" class="queueSong" aria-label="'+esc(label+' · '+v.title+' · '+v.artist)+'">'+
  ic(remove?'x':'mix')+label+'</button>';
}
// El ratón puede atravesar el espacio entre una portada y su ficha.
let traceTimer;
function leaveTrace(){
 const trace=$('trace');
 if(!trace.classList.contains('withQueue')){trace.hidden=true;return}
 clearTimeout(traceTimer);
 traceTimer=setTimeout(()=>{trace.hidden=true},350);
}
function describeBranch(i,btn,touch=false){
 const p=graph.records[i],trace=$('trace');
 const {affinity,album,context,reference}=branchDetails(graph,i);
 const hint=touch&&(!graph.atlas||graph.artistTree)?tr('Toca otra vez para centrar la canción','Tap again to center this song'):'';
 const action=queueNextButton(p.v);
 clearTimeout(traceTimer);
 trace.classList.toggle('withQueue',!!action);
 trace.setAttribute('aria-hidden',String(!action));
 trace.classList.toggle('bestTrace',graph.leader===i);
 trace.innerHTML='<strong>'+esc(p.v.title)+'</strong><span>'+esc(p.v.artist)+'</span>'+
  (album?'<span>'+esc(album)+'</span>':'')+'<small><b>'+esc(reference||affinity)+'</b>'+
  (reference?'<span>'+esc(affinity)+tr(' en esta rama',' on this branch')+'</span>':'')+
  (context?'<span>'+esc(context)+'</span>':'')+(hint?'<span>'+hint+'</span>':'')+'</small>'+action;
 const shortcut=action&&!touch?tr('Mayús + Intro para cambiar la cola','Shift + Enter to edit the queue'):'';
 btn.setAttribute('aria-description',[album,reference,affinity,context,shortcut].filter(Boolean).join(' · '));
 if(action){
  const button=trace.querySelector('.queueSong');
  button.onclick=()=>{
   if(!btn.isConnected||graph.records[i]!==p)return;
   cancelClick();trace.hidden=true;
   p.el?.classList.remove('on');lightPath(-1);
   toggleQueuedNext(p.v);
  };
  trace.onpointerenter=()=>clearTimeout(traceTimer);
  trace.onpointerleave=e=>{if(e.pointerType==='mouse')trace.hidden=true};
 }
 trace.hidden=false;
 const area=app.getBoundingClientRect(),controls=[...(graph.controls||[])];
 if(touch)$('live').textContent=[p.v.title,p.v.artist,album,reference,affinity,context,hint].filter(Boolean).join('. ');
 if(touch||action){
  for(const el of [app.querySelector('.focus-actions'),$('player'),$('youtubeDock')]){
   if(!el||el.hidden)continue;
   const r=el.getBoundingClientRect();
   if(r.width&&r.height)controls.push({x:r.left-area.left+r.width/2,y:r.top-area.top+r.height/2,a:r.width/2,b:r.height/2});
  }
 }
 // La órbita solo actualiza la posición. El contenido y el porcentaje
 // se calculan una vez al entrar, incluso cuando cambia el zoom.
 function place(bounds){
  const [x,y]=branchPosition(btn.getBoundingClientRect(),bounds,trace.offsetWidth,trace.offsetHeight,controls);
  trace.style.left=x+'px';trace.style.top=y+'px';
 }
 place(area);
 graph.followTrace=touch&&!action?null:()=>{
  if(!btn.isConnected){
   trace.hidden=true;graph.followTrace=null;return;
  }
  if(!touch&&(!action||btn.matches(':hover,:focus-visible')))place(app.getBoundingClientRect());
 };
}
function addBranch(depth,indices,animate=true){
 if(!indices.length)return;
 const group=document.createElement('div');
 group.className=quickMap?'band instantBand':'band';
 group.dataset.depth=depth;
 if(depth&&animate&&!quickMap)group.classList.add('newBand');
 group.innerHTML=indices.map(i=>{
  const p=graph.records[i],parent=graph.records[p.parent];
  if(p.number)return trackButton(p,i);
  const html=box(p.v,i,p.x,p.y,p.s,p.l,p.reasons,parent?.v.title);
  const kind=p.suggestion?'suggestion':p.v.t&&!cur.t&&!graph.disc?'mixedTrack':'';
  return kind?html.replace('class="node ','class="node '+kind+' '):html;
 }).join('');
 nodes.append(group);
 $('wires').insertAdjacentHTML('beforeend','<g data-depth="'+depth+'" class="'+(quickMap?'instantBand':depth&&animate?'newBand':'')+'">'+routes(graph,indices)+'</g>');
 const lines=$('wires').lastElementChild;
 if(depth){
  // Se calcula una sola vez por anillo, sin modificar el haz ni la estrella.
  const air=(.74+.26*.5**depth).toFixed(3);
  lines.style.setProperty('--ringAir',air);
  group.style.setProperty('--ringAir',air);
 }
 graph.mounted.set(depth,{group,lines,collapsed:false});
 loadArt(group);
 for(const node of group.children){
  const record=graph.records[+node.dataset.i];record.el=node;
  if(graph.disc&&!depth&&animate&&!reduced.matches){
   const a=graph.records[record.parent]||graph.center;
   node.style.setProperty('--origin-x',(a.x-record.x)+'px');
   node.style.setProperty('--origin-y',(a.y-record.y)+'px');
  }
  const btn=node.querySelector('button');
  const play=node.querySelector('[data-sample]');
  if(play)play.sampleItem=record.v;
  if(record.origin){
   node.classList.add('via');
   btn.insertAdjacentHTML('beforeend','<span class="originTag">'+tr('Origen','Origin')+'</span>');
  }
  const highlight=on=>{
   if(!on&&!node.classList.contains('on'))return;
   node.classList.toggle('on',on);
   lightPath(on?+node.dataset.i:-1);
   if(on)describeBranch(+node.dataset.i,btn);
   else leaveTrace();
  };
  node.onpointerenter=e=>{if(e.pointerType==='mouse'&&!e.buttons)highlight(true)};
  // El dedo sale del nodo al levantarse, incluso tras una pulsación válida.
  node.onpointerleave=e=>{if(e.pointerType!=='touch')highlight(false)};
  btn.onfocus=()=>{if(btn.matches(':focus-visible'))highlight(true)};
  btn.onblur=e=>{if(!$('trace').contains(e.relatedTarget))highlight(false)};
  btn.onkeydown=e=>{
   if(e.key==='Escape'&&!$('trace').hidden){e.stopPropagation();highlight(false);$('trace').hidden=true}
   if(e.shiftKey&&e.key==='Enter'&&canQueueNext(record.v)){
    e.preventDefault();cancelClick();highlight(false);$('trace').hidden=true;
    if(!e.repeat)toggleQueuedNext(record.v);
   }
  };
 }
}
function unmount(depth){
 const {group,lines}=graph.mounted.get(depth);
 group.remove();lines.remove();
 for(const i of graph.bands[depth])delete graph.records[i].el;
 graph.mounted.delete(depth);
}
// Liberar espacio para las órbitas al alejar la cámara. Un teléfono tiene
// portadas más pequeñas, incluso cuando vuelve a llenar la pantalla.
function minimumLabelSize(p,best,base,scale,width){
 if(best||p.number)return base;
 return base+Math.max(0,.84-scale)*(width<681?16:32);
}
function overviewLabels(level,first,depth){
 const {w,h,records,center}=graph;
 const rects=[],list=[];
 const box=(x,y,a,b)=>({x,y,a,b});
 const free=q=>!rects.some(r=>Math.abs(q.x-r.x)<r.a+q.a&&Math.abs(q.y-r.y)<r.b+q.b);
 const cz=Math.max(.32,zoom),cy=h/2+(center.y-h/2)*Math.min(1,zoom);
 rects.push(box(w/2,cy+16,Math.max(center.s*cz/2+3,70),center.s*cz/2+24));
 const controls=graph.controls;
 for(const r of controls)rects.push(box(r.x-tx,r.y-ty,r.a+4,r.b+3));
 for(let d=depth;d>=first;d--){
  for(const i of graph.bands[d]){
   const p=records[i],o=projectPoint(graph,p,level);
   list.push({p,o});
   rects.push(box(o.x,o.y,o.s/2+3,o.s/2+3));
  }
 }
 const measure=graph.measure;
 if(!measure)return;
 measure.font='600 13px Arial';
 for(const {p,o} of list){
  const el=p.el;if(!el)continue;
  let tagWidth=0,above=false;
  if(o.s>=minimumLabelSize(p,p===records[graph.leader],p.number?19:w<681?27:24,zoom,w)){
   const width=p.titleWidth??=Math.ceil(measure.measureText(p.v.title).width)+10;
   const max=Math.min(width,p.l*(p.number?1.25:1),2*Math.min(o.x+tx-4,w-o.x-tx-4));
   for(const k of [1,-1]){
    const y=o.y+k*(o.s/2+14);
    if(y+ty<11||y+ty>h-11)continue;
    for(let a=max;a>=Math.min(width,58);a-=12){
     if(!free(box(o.x,y,a/2,10)))continue;
     tagWidth=Math.floor(a);above=k<0;
     rects.push(box(o.x,y,a/2+4,10));break;
    }
    if(tagWidth)break;
   }
  }
  el.classList.toggle('tagged',!!tagWidth);el.classList.toggle('labelAbove',above);
  if(tagWidth)el.style.setProperty('--tagW',tagWidth+'px');
 }
}
// La estrella siempre responde a la referencia elegida. Si la primera
// capa ya no está montada, conservar una miniatura junto al centro.
function showLeader(depth,force=false){
 const guided=graph.loopIndex!==undefined&&!graph.atlas;
 const manual=guided&&graph.manualNext;
 const next=graph.records[graph.loopIndex];
 // Una elección explícita puede ser el origen u otra rama ya escuchada.
 const i=manual?graph.loopIndex:guided?(next&&!next.origin&&(qualifies(next)||directSongMatch(next))?graph.loopIndex:-1)
  :(graph.leaders[graph.artistTree&&depth?1:0]??-1);
 const p=graph.records[i],old=graph.records[graph.leader];
 const badge=$('bestMatch');
 const pin=graph.centerEl?.querySelector?.('.bestPin');
 if(!force&&pin&&old===p&&!p?.el&&graph.guided===guided)return;
 pin?.remove();
 if(old?.el?.classList.contains("best")){
  if(!force&&old===p&&graph.guided===guided)return;
  old.el.classList.remove('best');
  old.el.querySelector('.winner')?.remove();
  const btn=old.el.querySelector('.coverlink');
  btn.setAttribute('aria-label',btn.dataset.originalLabel);
 }
 $('wires').querySelector('.wire.best')?.classList.remove('best');
 graph.guided=guided;graph.leader=i;
 badge.hidden=!p;
 const relative=!!p&&!manual&&!qualifies(p);
 badge.classList?.toggle('relativeMatch',relative);
 if(!p){
  if(typeof watchLeader==='function')watchLeader(null);
  return;
 }
 const label=manual?tr('Siguiente en cola','Up next'):guided?tr('Siguiente en Affinity Loop','Up next in Affinity Loop'):
  relative?tr('Mayor afinidad disponible','Best available match'):tr('Mayor afinidad','Best match');
 const star='<span aria-hidden="true" class="winner'+(relative?' relativeMatch':'')+'">'+ic('star')+'</span>';
 if(p.el){
  const btn=p.el.querySelector('.coverlink');
  btn.dataset.originalLabel=btn.getAttribute('aria-label');
  btn.setAttribute('aria-label',btn.dataset.originalLabel+' · '+label);
  p.el.classList.add('best');
  btn.insertAdjacentHTML('beforeend',star);
  $('wires').querySelector('[data-line="'+i+'"]').classList.add('best');
 }else if(graph.centerEl){
  const b=document.createElement('button');
  b.className='bestPin';
  b.innerHTML=picture(p.v.a)+star;
  b.setAttribute('aria-label',label+' · '+p.v.title);
  b.onclick=()=>{ $('trace').hidden=true;topMatch() };
  b.onpointerenter=e=>{if(e.pointerType==='mouse'&&!e.buttons)describeBranch(i,b)};
  b.onpointerleave=b.onblur=leaveTrace;
  b.onfocus=()=>{if(b.matches(':focus-visible'))describeBranch(i,b)};
  graph.centerEl.append(b);loadArt(b);
 }
 if(badge.lastChild?.nodeType===3)badge.lastChild.textContent=manual?label:guided?tr('Siguiente más afín','Next best match'):tr('Mayor afinidad','Best match');
 badge.title=label+' · '+p.v.title+' · '+p.v.artist;
 badge.setAttribute('aria-label',badge.title);
 if(typeof watchLeader==='function')watchLeader(graph.root?.t&&p.v.t?p.el:null);
}
// En 3D el centro de la cámara puede estar sobre una órbita lejana. La
// distancia en radios de órbita permite estimar su nivel sin recorrer el
// catálogo. Conservar un margen de salida evita desmontar la rama justo
// debajo del puntero al acercarla. El límite de capas montadas no cambia.
function cameraDepth(){
 const target=Math.max(0,Math.floor(level+.56));
 if(graph.orbitLens){
  const depth=graph.orbitLens.depth;
  // Al regresar desde una vista lejana, retirar los anillos que ya no caben.
  if(graph.orbitLens.returning&&target<depth)return target;
  // A mitad de pista el móvil llega al 50 % y caben dos anillos nuevos.
  // El ahorro de datos evita descargar portadas durante el recorrido.
  const extra=motion.saving?0:graph.w<681&&!motion.limited?2:1;
  return Math.max(depth,Math.min(depth+extra,target));
 }
 if(Math.abs(tx)<graph.w*.035&&Math.abs(ty)<graph.h*.035)return target;
 const previous=Math.max(visibleDepth,target,graph.restoreDepth??-1);
 if(!explorer3d.enabled)return Math.min(target+2,previous);
 const radius=Math.hypot(tx/(graph.w*.44),ty/(graph.h*.36));
 const ring=distance=>Math.floor(level-levelFor(distance)+.56);
 return Math.max(target,ring(radius+.66),Math.min(previous,ring(radius+1.8)));
}
// Fundir los nuevos planetas y enlaces con el zoom, incluso al rebobinar.
// La opacidad se aplica a cada nodo para conservar el orden 3D entre anillos.
function revealOrbitBand(band,d,base){
 const mobile=graph.w<681&&graph.orbitLens&&d>graph.orbitLens.depth;
 const t=mobile?limit((base-d+.56)/.56,0,1):1;
 const alpha=Math.round(100*t*t*(3-2*t))/100;
 if((band.alpha??1)===alpha)return;
 band.alpha=alpha;
 band.lines.style.opacity=alpha===1?'':alpha;
 for(const i of graph.bands[d]){
  const node=graph.records[i].el;
  node.style.opacity=alpha===1?'':alpha;
  node.style.visibility=alpha<.05?'hidden':'';
 }
}
function showBranches(continuous=false,automatic=false){
 let depth=Math.min(cameraDepth(),graph.orbitLens?.limit??Infinity);
 graph.restoreDepth=-1;
 // Al agotarse una consulta, no se dibujan capas vacías.
 while(graph.depth<depth){
  if(graph.awaiting||!(graph.atlas?extendNetwork(graph):extendChart(graph)).length){
   depth=graph.depth;
   if(graph.orbitLens)graph.orbitLens.limit=depth;
   // Si la siguiente canción tiene pocos datos, conservar la escala
   // recibida sin inventar capas. Limitar solo las nuevas ampliaciones.
   if(!graph.orbitLens&&level>depth+.3&&level>(graph.inheritedLevel||0)){
    level=Math.max(depth,graph.inheritedLevel||0);
    zoom=layerScale(0,Math.min(level,retained+1));
    if(!graph.awaiting&&!graph.atlas){
     graph.awaiting=true;
     discoverMore(graph,depth,true);
    }
   }
   break;
  }
  // Un pellizco brusco puede pedir varias capas antes del próximo cuadro.
  // Dar oportunidad al navegador de dibujar entre ampliaciones del catálogo.
  if((quickMap||continuous)&&graph.depth<depth){
   depth=graph.depth;
   scheduleMapTransform(true);
   break;
  }
 }
 const first=Math.max(0,depth-retained),changed=visibleDepth!==depth;
 const far=level>.4||depth>0&&!explorer3d.enabled;
 // Al mover solamente el plano, la posición relativa de todas las ramas
 // se conserva. No tocar sus matrices SVG ni reiniciar el recorrido activo.
 const reproject=changed||graph.appliedLevel!==level||graph.applied3d!==explorer3d.enabled||graph.appliedQuick!==quickMap;
 if(reproject){
  // En 2D la capa mueve también los extremos de Affinity Loop. Mientras
  // ambas portadas comparten escala, no hay que volver a medir la curva.
  const reuseLoop=graph.orbitLens&&!changed&&!explorer3d.enabled&&!graph.applied3d&&
   graph.appliedLevel<levelFor(.32)&&zoom>=.32;
  // En 3D la proyección actualiza los extremos sin desmontar la llegada.
  const moving3d=automatic&&!changed&&graph.applied3d&&explorer3d.enabled;
  if(!reuseLoop&&!moving3d)loopMotion.release();
  graph.appliedLevel=level;
  graph.applied3d=explorer3d.enabled;
  graph.appliedQuick=quickMap;
  plane.classList.toggle('wide',zoom<.966);
  plane.classList.toggle('closeSong',zoom>1.2);
  plane.classList.toggle('distant',zoom<.66);
  plane.classList.toggle('far',far);
  plane.classList.toggle('orbitFocus',far&&graph.orbitLens?.base<=.4);
  plane.classList.toggle('deep',level>2.6);
  const c=graph.center,cz=limit(zoom,.32,1),center=graph.centerEl;
  center.style.top=graph.h/2+(c.y-graph.h/2)*Math.min(1,zoom)+'px';
  if(!explorer3d.enabled)plane.style.setProperty('--orbit-center',center.style.top);
  center.style.transform='translate(-50%,-50%) scale('+cz+')';
 }
 if(changed){
  for(const d of graph.mounted.keys())if(d<first||d>depth)unmount(d);
  for(let d=first;d<=depth;d++){
   if(!graph.mounted.has(d))addBranch(d,graph.bands[d],d>visibleDepth&&visibleDepth>=0);
   const band=graph.mounted.get(d);
   if(!band)continue;
   const collapsed=!!d&&d===first;
   if(band.collapsed!==collapsed){
    band.lines.innerHTML=routes(graph,graph.bands[d],collapsed);
    band.collapsed=collapsed;
   }
  }
  visibleDepth=depth;
  if(graph.manualNext&&graph.loopIndex===-1&&queuedNext){
   graph.loopIndex=graph.records.findIndex(p=>p.v.id===queuedNext.id);
  }
  showLeader(depth);
  if(quickMap){
   graph.deferredMotion=true;
   if(typeof motion!=='undefined')motion.refreshLights?.();
  }
  else lightPath(-1);
  if(depth&&!graph.atlas&&!graph.orbitLens)discoverMore(graph,depth);
 }
 if(!quickMap&&(changed||graph.deferredMotion)){
  graph.deferredMotion=false;
  refreshMotion();
 }
 const base=Math.max(0,level);
 for(const [d,band] of graph.mounted)if(d)revealOrbitBand(band,d,base);
 if(reproject&&(!quickMap||!explorer3d.enabled))for(const [d,{group,lines}] of graph.mounted){
  const z=layerScale(d,base);
  // La franja interior acumula más cruces. Atenuar por capa, sin
  // recorrer los enlaces individuales ni afectar la estrella.
  if(!quickMap)lines.style.setProperty('--bandLight',(.90+.10*Math.min(1,z)).toFixed(3));
  if(!explorer3d.enabled)group.style.transform='scale('+z+')';
  if((!quickMap||d===graph.records[graph.leader]?.depth)&&(!automatic||!explorer3d.enabled)){
   group.style.setProperty('--bandInverse',automatic?Math.round(200/z)/200:1/z);
  }
  group.classList.toggle('tiny',z<.42);
  if(!explorer3d.enabled)lines.setAttribute('transform','translate('+graph.w/2*(1-z)+' '+graph.h/2*(1-z)+') scale('+z+')');
 }
 if(!quickMap&&!explorer3d.enabled&&far){
  const labelKey=[Math.round(level*25),Math.round(tx/6),Math.round(ty/6)].join('|');
  if(changed||graph.labelKey!==labelKey){
   graph.labelKey=labelKey;
   overviewLabels(base,first,depth);
  }
 }
 if(reproject&&!explorer3d.enabled&&!graph.planetTime)loopMotion.project();
 if(!changed)return;
 const records=graph.bands.slice(first,depth+1).flat().map(i=>graph.records[i]);
 if(graph.atlas){
  const {kind,node}=graph.atlas;
  if(graph.artistTree){
   const hits=graph.atlas.step.hits;
   const source=hits.every(hit=>hit.streams)?'Spotify · Kworb · ':'';
   $('hint').textContent=source+(depth?tr('Canciones afines','Related songs'):tr('Aléjate para ver canciones afines','Zoom out for related songs'));
   $('live').textContent=node.name+' · '+artistTreeLabel(hits);
   return;
  }
  $('hint').innerHTML=ic(kind)+records.length+' '+groupTitle(kind).toLowerCase()+' · '+tr('Selecciona una rama para explorar','Select a branch to explore');
  $('live').textContent=groupTitle(kind)+' · '+node.name+' · '+records.length;
  return;
 }
 const count=records.length,songs=records.filter(p=>p.v.t).length+Number(!!cur.t),discs=count+1-songs;
 const sources=mode==='community'?'ListenBrainz':mode==='sound'?'AcousticBrainz':'';
 const summary=first?(graph.bands[depth].at(-1)+1).toLocaleString(tr('es-DO','en-US'))+tr(' conexiones exploradas',' connections explored'):[
  discs&&(!graph.disc||discs>1)?discs+(discs===1?tr(' álbum',' album'):tr(' álbumes',' albums')):'',
  songs?songs+(songs===1?tr(' canción',' song'):tr(' canciones',' songs')):''
 ].filter(Boolean).join(' · ');
 $('hint').innerHTML=graph.disc&&!depth?ic('music')+graph.trackCount+(graph.trackCount===1?tr(' pista',' track'):tr(' pistas',' tracks'))+
  '<i></i>'+tr('Elige una canción para explorar','Pick a song to explore'):depth?ic('map')+summary:
  sources?ic('disc')+sources:ic('mouse')+(cur.t?tr('Clic para explorar','Click to explore'):tr('Doble clic para ver canciones','Double-click to view songs'))+
  '<i></i>'+tr('Aléjate para descubrir más','Zoom out to discover more');
 $('live').textContent=tr('Mapa de ','Map of ')+cur.title+tr(' de ',' by ')+cur.artist+'. '+count+
  (count===1?tr(' conexión visible. ',' visible connection. '):tr(' conexiones visibles. ',' visible connections. '))+tr('Nivel ','Level ')+depth+'.';
}
function draw(animate=true,depth=-1,stored=null){
 if(motion.backgrounded)animate=false;
 // Reserve the song bar before projecting the first orbit, including on reload.
 if(!graph&&cur.t&&!trail[at]?.atlas&&phoneTabs?.matches){
  syncPlayer();
  measureMapStage();
 }
 const w=app.clientWidth,h=stage.clientHeight||app.clientHeight,disc=mode==='tracks';
 let g;
 const atlas=trail[at]?.atlas;
 const transition=!!(animate&&motion.enabled&&!stored&&!disc&&!atlas&&cur.t&&
  graph?.root?.t&&graph.root.id!==cur.id&&!graph.disc&&!graph.atlas);
 // Guardar la portada antes de liberar la rama que acaba de llegar al centro.
 // Reutilizar el elemento ya decodificado evita un destello del sustituto.
 const landed=transition&&plane.classList.contains('loopFading')&&
  graph.records[graph.loopIndex]?.v.id===cur.id&&nodes.querySelector('.loopIncoming .art');
 const previous=transition&&!landed&&nodes.querySelector('.center .art img.ready:not(.previousCover)');
 const carryOrbit=transition&&idleOrbit.moving;
 loopMotion.release();
 const lens=!stored&&!disc&&!atlas&&graph?.root===cur&&graph.orbitLens;
 const previousHeight=graph?.h;
 const planets=(carryOrbit||graph?.root===cur)&&graph.planetTime;
 if(atlas){
  graph=buildNetwork(atlas,w,h);g=graph.g;
 }else if(stored){
  graph=stored;g=graph.g;
  // Cambiar de idioma reutiliza la red visible. Sus elementos se volverán
  // a crear en el idioma nuevo sin alterar la cámara ni los vecinos.
  for(const depth of graph.mounted.keys())unmount(depth);
  graph.labelKey=null;
 }else if(disc){
  suggestionCache??=songBranches(active,cur.a);
  graph=albumLayout(w,h,active,suggestionCache,cur);g=graph.g;
 }else{
  g=geometry(w,h,active.length);
  graph=chartRoot(g,cur,active,w,h,cur.id===currentSample?.id?queuedNext?.id:null);
 }
 graph.g=g;visibleDepth=-1;
 if(carryOrbit)graph.carryOrbit=true;
 if(planets&&!disc&&!atlas)graph.planetTime=planets;
 graph.tempo=mode==='sound'?active.find(p=>p.seedBpm)?.seedBpm||cur.bpm:cur.bpm;
 if(lens){
  // El visor, la letra y las barras de Safari pueden redimensionar el
  // mapa. Mantener la misma fase y recalcular el anclaje con la nueva altura.
  const offset=(graph.center.y-h/2)*(layerScale(0,Math.min(lens.base,retained+1))-zoom);
  ty+=offset-lens.offset*h/previousHeight;
  graph.orbitLens={...lens,offset,limit:undefined};
 }
 graph.inheritedLevel=!atlas&&cur.t?Math.max(0,level):0;
 plane.classList.toggle('artistTree',!!graph.artistTree);
 plane.classList.toggle('discMap',disc);
 plane.classList.toggle('slimDisc',!!graph.slim);
 plane.classList.toggle('tightDisc',!!graph.tight);
 plane.classList.toggle('compactDisc',!!graph.compact);
 initLayers(graph);
 graph.lyricsRevision=typeof lyricRevision==='function'?lyricRevision():0;
 graph.restoreDepth=depth;
 $('bestMatch').hidden=graph.leaders[0]<0;
 graph.measure=document.createElement('canvas').getContext('2d');
 plane.classList.toggle('songTransition',transition);
 // Solo reiniciar una animación previa. La primera vista no necesita
 // forzar un cálculo de diseño antes de insertar sus portadas.
 if(plane.classList.contains('enter')){
  plane.classList.remove('enter');
  if(animate&&motion.enabled)void plane.offsetWidth;
 }
 if(animate)plane.classList.add('enter');
 $('wires').replaceChildren();
 nodes.innerHTML=box(cur,-1,g.cx,g.cy,g.size,g.label);
 graph.centerEl=nodes.querySelector('.center');
 if(loopOn&&cur.id===currentSample?.id)graph.centerEl.classList.add('loopLanded');
 if(landed){
  graph.centerEl.querySelector('.art').replaceWith(landed);
  const img=landed.querySelector('img[data-full-cover]');
  if(img){
   const full=img.dataset.fullCover,thumb=img.src;
   delete img.dataset.fullCover;
   img.onerror=()=>{img.onerror=null;img.src=thumb};
   img.src=full;
  }
 }
 loadArt(nodes);
 if(previous){
  // En un salto manual solo se conserva una imagen durante el fundido.
  previous.classList.add('previousCover');
  graph.centerEl.querySelector('.art').append(previous);
  const fade=previous.animate([{opacity:1},{opacity:0}],{duration:480,easing:'ease-in-out'});
  fade.onfinish=fade.oncancel=()=>previous.remove();
 }
 if(depth<=retained)addBranch(0,graph.bands[0],animate);
 if($('showLyrics'))$('showLyrics').onclick=()=>openLyricReader(cur);
 if($('centerLoop'))$('centerLoop').onclick=()=>toggleLoop(cur);
 syncPlayer();
 syncMapTabs(disc);
 if(typeof myOrbit!=='undefined'&&myOrbit.active)myOrbit.showTab();
 syncFullscreenLabel();
 syncRotationLabel(stage.classList.contains('rotating'));
 explorer3d.syncLabel();
 $('pager').hidden=trail.length<2;$('prev').disabled=at<=0;$('next').disabled=at>=trail.length-1;
 $('shuffleAffinity').hidden=!!atlas||!cur.t;
 $('mix').hidden=!!atlas;
 const share=$('shareMap');
 if(share){
  share.onclick=()=>galaxies.panelView();
  share.title=tr('Compartir o guardar galaxia','Share or save galaxy');
  share.setAttribute('aria-label',share.title);
 }
 query.placeholder=!atlas?tr('Buscar canción, artista o álbum','Search for a song, artist or album'):
  atlas.kind==='artists'?tr('Buscar artista','Search artists'):tr('Buscar género','Search genres');
 query.setAttribute('aria-label',query.placeholder);
 if(atlas)bindNetworkActions(graph.atlas);
 const languageActive=affinityLanguage!=='any';
 $('tune').classList.toggle('adjusted',mode==='community'||mode==='sound'||languageActive);
 $('tune').title=mode==='sound'?tr('Perfiles acústicos de AcousticBrainz','Acoustic profiles from AcousticBrainz'):mode==='community'?tr('Escuchas en común de ListenBrainz','Shared listening on ListenBrainz'):tr('Ajustar afinidad','Adjust affinity');
 document.title=atlas?graph.root.title+' · SONEXO':cur.id===topSong?.id?
  document.querySelector('main h1').textContent:cur.title+' · '+cur.artist+' — SONEXO';
 $('noMatch').hidden=!!atlas||active.length>0;
 if(!$('noMatch').hidden)$('noMatch').textContent=languageActive&&cur.t?
  tr('Sin coincidencias para ese idioma. Prueba «General» en Ajustar afinidad.','No matches in that language. Try “General” in Adjust affinity.'):
  tr('Por ahora faltan datos para vincular esta selección con otros títulos.','There isn’t enough data yet to find connections for this selection.');
 const top=app.getBoundingClientRect().top;
 if(typeof scheduleLyricAffinity==='function')scheduleLyricAffinity();
 graph.controls=[...app.querySelectorAll('.mapNav,.bottom .round,.hint,#bestMatch')].map(el=>{
  const r=el.getBoundingClientRect();
  if(el.id==='hint'&&getComputedStyle(el).display!=='none'){
   return {x:r.left+r.width/2,y:r.top-top+r.height/2,a:144,b:15};
  }
  return {x:r.left+r.width/2,y:r.top-top+r.height/2,a:r.width/2,b:r.height/2};
 }).filter(r=>r.a>0);
 setTransform();
 if(carryOrbit)delete graph.carryOrbit;
}
