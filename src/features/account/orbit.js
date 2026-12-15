const myOrbit=(()=>{
 const root=$('orbit'),home=$('orbitHome'),heart=$('playerHeart');
 let ranked=[],links=[],zoom=1,panX=0,panY=0,frame=0,lastPlay,previousFocus;
 const active=()=>!root.hidden;
 const playingTrack=()=>currentSample||(!graph?.atlas&&cur);
 const title=()=>tr('Mi Órbita','My Orbit');
 const entry=v=>v?.t&&orbitEntry(profileSession.orbit,keyOf(v),galaxies.encodeTrack(v));
 const liked=v=>!!entry(v)?.liked;
 const label=v=>liked(v)?tr('Quitar Me gusta','Unlike'):tr('Me gusta','Like');
 const counts=(plays,searches)=>plays+(plays===1?tr(' escucha',' play'):tr(' escuchas',' plays'))+
  ' · '+searches+(searches===1?tr(' búsqueda',' search'):tr(' búsquedas',' searches'));
 const button=(id,glyph,name,text='')=>'<button id="'+id+'" title="'+esc(name)+'" aria-label="'+esc(name)+'">'+ic(glyph)+text+'</button>';
 const pendingKey='sonexo.orbit.intent';
 function record(v,kind,like){
  if(!profileSession.name||!v?.t)return false;
  const track=galaxies.encodeTrack(v);
  if(!galaxies.validTrack(track))return false;
  return profileSession.record({key:keyOf(v),track,kind,liked:like});
 }
 function played(v,request,restored){
  if(!v?.t||lastPlay===request)return;
  lastPlay=request;
  if(!restored&&record(v,'play'))refresh();
 }
 function toggle(v){
  if(!v?.t)return;
  if(!profileSession.name){
   profilePanel(false,v);return;
  }
  const on=!liked(v);
  if(!record(v,'like',on))return notify(tr('No se pudo guardar esta canción.','Could not save this song.'));
  refresh();
  notify(on?tr('Me gusta · Mi Órbita','Liked · My Orbit'):tr('Me gusta eliminado','Like removed'));
 }
 function beforeLogin(song){
  try{
   if(song?.t)sessionStorage.setItem(pendingKey,JSON.stringify({track:galaxies.encodeTrack(song),time:Date.now()}));
   else sessionStorage.removeItem(pendingKey);
  }catch{}
 }
 function ready(){
  if(profileSession.signIn==='error')notify(tr('No se pudo confirmar tu identidad. Inténtalo de nuevo.','Could not verify your identity. Try again.'));
  if(profileSession.signIn==='deleted')notify(tr('Cuenta eliminada','Account deleted'));
  try{
   const intent=JSON.parse(sessionStorage.getItem(pendingKey));
   sessionStorage.removeItem(pendingKey);
   if(profileSession.name&&intent&&Date.now()-intent.time<600000&&galaxies.validTrack(intent.track)){
    const v=galaxies.decodeTrack(intent.track);
    if(!liked(v))toggle(v);
    open();
   }
  }catch{}
 }
 function sync(){
  const v=playingTrack();
  heart.hidden=!v?.t;
  if(v?.t){
   heart.setAttribute('aria-pressed',String(liked(v)));
   heart.title=label(v)+' · '+v.title;
   heart.setAttribute('aria-label',heart.title);
  }
  if(!active())return;
  const now=currentSample?.t&&(entry(currentSample)?.key||keyOf(currentSample));
  for(const node of root.querySelectorAll('.orbitSong'))node.classList.toggle('sounding',node.songKey===now);
  for(const [id,mode] of [['orbitPlay','rank'],['orbitShuffle','path']]){
   const el=$(id);
   if(!el)continue;
   const on=queueId==='orbit:'+mode;
   const icon=on&&isRunning()?'pause':mode==='rank'?'play':'shuffle';
   el.setAttribute('aria-pressed',String(on&&isRunning()));
   if(el.dataset.icon!==icon){el.dataset.icon=icon;el.firstElementChild.outerHTML=ic(icon)}
  }
 }
 heart.onclick=()=>toggle(playingTrack());
 home.onclick=()=>active()?close():open();
 function open(){
  if(!profileSession.name)return profilePanel();
  dismiss();closeSearch(true);query.blur();
  previousFocus=document.activeElement;
  root.hidden=false;app.classList.add('orbitMode');
  home.setAttribute('aria-pressed','true');
  $('stage').inert=true;
  idleOrbit.sync();
  zoom=1;panX=panY=0;
  refresh();
  $('orbitClose').focus({preventScroll:true});
  for(const el of [app,$('player'),$('transportDock'),$('youtubeDock')])observer.observe(el);
 }
 function close(){
  if(!active())return;
  observer.disconnect();cancelAnimationFrame(frame);frame=0;pointers.clear();
  root.hidden=true;root.replaceChildren();app.classList.remove('orbitMode');
  home.setAttribute('aria-pressed','false');$('stage').inert=false;
  ranked=[];links=[];idleOrbit.sync();
  if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
 }
 function play(path){
  const id=path?'orbit:path':'orbit:rank';
  if(queueId===id&&currentSample)return toggleAudio();
  const songs=path?orbitPath(ranked):ranked.map(r=>r.v);
  playQueue(songs,id);
 }
 function refresh(){
  if(!active())return sync();
  const old=ranked.map(r=>r.key);
  ranked=orbitRanking(profileSession.orbit);
  if(old.length!==ranked.length||old.some((key,i)=>key!==ranked[i]?.key))links=[];
  const total=ranked.length;
  root.innerHTML='<div class="orbitBar"><div><h2>'+title()+'</h2><small>'+mixCount(total)+'</small></div>'+
   (total?'<div class="orbitModes">'+button('orbitPlay','play',tr('Reproducir por afinidad','Play in affinity order'),tr('Por afinidad','By affinity'))+
   button('orbitShuffle','shuffle',tr('Reproducir una ruta aleatoria entre canciones afines','Shuffle through similar songs'),tr('Ruta afín','Affinity path'))+'</div>'+
   button('orbitList','list',tr('Ver todas las canciones','View all songs')):'')+
   button('orbitClose','x',tr('Volver al mapa','Back to map'))+'</div>'+
   '<div id="orbitSky"><div id="orbitWorld"><svg id="orbitWires" aria-hidden="true"></svg>'+
   '<button id="orbitSun" aria-label="'+tr('Tu sol · Centrar','Your sun · Center')+'"><span></span><b>'+tr('Tú','You')+'</b></button>'+
   '<div id="orbitPlanets"></div></div></div>'+
   (total?'<div class="orbitFooter"><div class="orbitZoom">'+button('orbitOut','minus',tr('Alejar','Zoom out'))+
    '<button id="orbitFit" aria-label="'+tr('Centrar','Center')+'">100%</button>'+button('orbitIn','plus',tr('Acercar','Zoom in'))+'</div>'+
    '<button id="orbitDiscover"></button></div>':
    '<div class="orbitEmpty"><p>'+tr('Dale un corazón a una canción o búscala y escúchala tres veces en total.','Like a song or reach three searches and plays combined to start your orbit.')+'</p>'+
    button('orbitSearch','search',tr('Buscar música','Find music'),tr('Buscar música','Find music'))+'</div>');
  $('orbitClose').onclick=close;
  $('orbitSun').onclick=reset;
  paintSun($('orbitSun').firstChild);
  if(total){
   $('orbitPlay').onclick=()=>play(false);
   $('orbitShuffle').onclick=()=>play(true);
   $('orbitList').onclick=list;
   $('orbitFit').onclick=reset;
   $('orbitOut').onclick=()=>scale(zoom*.76);
   $('orbitIn').onclick=()=>scale(zoom/.76);
   $('orbitDiscover').onclick=()=>{if(zoom<=.8)reset();else{panX=panY=0;scale(Math.min(.50,1.38/(2.74+.36*Math.max(0,Math.sqrt(ranked.length)-Math.sqrt(8)))))}};
  }else $('orbitSearch').onclick=()=>{close();openMusicSearch()};
  gestures($('orbitSky'));measure();sync();
 }
 function list(){
  const rows=ranked.map(({v,plays,searches,liked},i)=>
   '<div class="libraryRow"><button data-orbit-play="'+i+'">'+picture(v.a)+'<span><b>'+(i+1)+'. '+esc(v.title)+'</b><small>'+esc(v.artist)+'</small><small>'+
   counts(plays,searches)+'</small></span>'+ic('play')+'</button>'+
   '<button class="icon heart" data-orbit-like="'+i+'" aria-label="'+esc(label(v)+' · '+v.title)+'" aria-pressed="'+liked+'">'+ic('heart')+'</button></div>').join('');
  showPanel(title(),'sun','<div class="libraryPanel orbitList">'+rows+'</div>');
  const snapshot=ranked;
  for(const el of panel.querySelectorAll('[data-orbit-play]'))el.onclick=()=>{
   dismiss();playQueue(snapshot.map(r=>r.v),'orbit:list:'+crypto.randomUUID(),+el.dataset.orbitPlay);
  };
  for(const el of panel.querySelectorAll('[data-orbit-like]'))el.onclick=()=>{
   const scroll=$('details').scrollTop;
   toggle(snapshot[+el.dataset.orbitLike].v);
   if(!ranked.length)return dismiss();
   list();$('details').scrollTop=scroll;
  };
 }
 function detail(row){
  const {v,plays,searches}=row;
  showPanel(title(),'sun','<div class="libraryPanel"><div class="galaxySong">'+picture(v.a)+
   '<span><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span></div><p>'+
   (row.from?tr('Afín a ','Similar to ')+esc(row.from.title):counts(plays,searches))+'</p>'+
   button('orbitSingle','play',tr('Reproducir','Play'),tr('Reproducir','Play'))+
   button('orbitLike','heart',label(v),label(v))+button('orbitMap','map',tr('Explorar canción','Explore song'),tr('Explorar canción','Explore song'))+'</div>');
  for(const el of panel.querySelectorAll('.libraryPanel button'))el.className='chip';
  $('orbitSingle').className='primary';
  $('orbitSingle').onclick=()=>{dismiss();playSample(v)};
  $('orbitLike').classList.add('heart');
  $('orbitLike').setAttribute('aria-pressed',String(liked(v)));
  $('orbitLike').onclick=()=>{dismiss();toggle(v)};
  $('orbitMap').onclick=()=>{dismiss();close();go(v)};
 }
 // Las sugerencias se calculan al alejarse. Cada trío sale de la misma
 // recomendación musical, sin añadir sus elementos a la cola personal.
 function discover(){
  const seen=new Set(ranked.map(r=>r.key)),found=[];
  for(const [i,{v}] of ranked.slice(0,8).entries()){
   const choices=related(v,14);
   for(const choice of choices){
    const song=choice.v,key=keyOf(song);
    if(!song.t||!choice.linked||seen.has(key)||seen.has(entry(song)?.key))continue;
    seen.add(key);
    found.push({v:song,key,from:v,parent:i});
    if(found.length>=Math.min(8,(i+1)*Math.max(1,Math.ceil(4/ranked.length))))break;
   }
  }
  for(const row of found.slice(0,8)){
   links.push(row);
   for(const kind of ['artists','genres']){
    const entity=musicNetwork(kind,row.v).focus;
    const key=kind+'|'+entity?.key;
    if(!entity||seen.has(key))continue;
    seen.add(key);
    links.push({kind,key,entity,parent:ranked.length+links.indexOf(row),v:row.v});
   }
  }
 }
 function measure(){
  if(!active())return;
  const rect=app.getBoundingClientRect();
  let floor=rect.bottom;
  for(const el of [$('player'),$('transportDock'),$('youtubeDock')]){
   if(el.hidden||el.classList.contains('detached'))continue;
   const r=el.getBoundingClientRect();
   if(r.width&&r.left<rect.left+rect.width*.75&&r.bottom>=rect.bottom-90&&r.top>rect.top+135)floor=Math.min(floor,r.top);
  }
  root.style.bottom=Math.max(0,rect.bottom-floor)+'px';
  layout();
 }
 const observer=new ResizeObserver(measure);
 function layout(){
  frame=0;
  if(!active())return;
  const sky=$('orbitSky'),world=$('orbitWorld'),planets=$('orbitPlanets');
  const w=sky.clientWidth,h=sky.clientHeight,small=w<600;
  const compact=h<270,unit=limit(Math.min(w,h)*.185,compact?40:50,142);
  const far=zoom<=.8;
  if(far&&ranked.length&&!links.length)discover();
  // Con el visor grande en un teléfono quedan unos 180 px de altura.
  // Reservar los lados para dos ramas completas y el centro para la música.
  let branches=far?links:[];
  if(compact&&far){
   const end=links.indexOf(links.filter(r=>!r.kind)[2]);
   if(end>0)branches=links.slice(0,end);
  }
  const rows=far?[...ranked,...branches]:ranked;
  const sun=$('orbitSun');
  sun.style.width=unit*zoom+'px';
  const span=limit(Math.min(w,h)*.29,55,260);
  const maxX=compact?Math.min(w*.33,240):Math.max(1,Math.min(1.75,w/Math.max(1,h)))*span;
  const maxY=compact?h*.30:Math.max(1,Math.min(1.55,h/Math.max(1,w)))*span;
  const first=Math.min(ranked.length,8);
  const phase=-Math.PI/2+.23;
  const slots=ranked.map((row,i)=>{
   const angle=phase+(i<first?i*2*Math.PI/first:i*2.399963);
   const radius=i<first ? .85+.35*i/Math.max(1,first-1) : 1.58+.36*(Math.sqrt(i)-Math.sqrt(8));
   return {x:maxX*radius*Math.cos(angle),y:maxY*radius*Math.sin(angle)};
  });
  const more=branches.filter(r=>!r.kind);
  const outer=Math.max(1.89,ranked.length>8?1.97+.36*(Math.sqrt(ranked.length)-Math.sqrt(8)):0);
  const spread=compact ? .81 : .18;
  let index=0;
  for(const row of branches){
   const parent=slots[row.parent];
   const angle=row.kind?parent.angle+(row.kind==='artists'?-spread:spread):(compact?0:phase)+2*Math.PI*index++/more.length;
   const radius=row.kind?outer+.77:outer;
   slots.push({x:maxX*radius*Math.cos(angle),y:maxY*radius*Math.sin(angle),angle});
  }
  const origin={x:0,y:0};
  world.style.transform='translate('+panX+'px,'+panY+'px)';
  const wire=(s,t,cls)=>'<path class="'+cls+'" d="M'+s.x*zoom+' '+s.y*zoom+' Q'+
   ((s.x+t.x)*.5-(t.y-s.y)*.14)*zoom+' '+((s.y+t.y)*.5+(t.x-s.x)*.14)*zoom+' '+t.x*zoom+' '+t.y*zoom+'"/>';
  let lines='';
  const desired=new Set();
  rows.forEach((row,i)=>{
   const {x,y}=slots[i],px=x*zoom,py=y*zoom;
   if(Math.abs(px+panX)>w/2+110||Math.abs(py+panY)>h/2+90)return;
   desired.add(i);
   const parent=slots[row.parent]||origin;
   lines+=wire(parent,slots[i],row.kind?'entityLink':row.from?'outerLink':'sunLink');
   let el=planets.querySelector('[data-point="'+i+'"]');
   if(!el){
    el=document.createElement('button');el.dataset.point=i;
    const name=row.kind?row.entity.name:row.v.title;
    const sub=row.kind?groupTitle(row.kind):row.v.artist;
    el.title=name+' · '+sub;
    el.setAttribute('aria-label',el.title);
    el.className=row.kind?'orbitEntity '+row.kind:'orbitSong'+(row.from?' outerSong':'');
    el.innerHTML=(row.kind?ic(row.kind):picture(row.v.a))+'<span class="orbitLabel">'+esc(name)+'</span>';
    el.songKey=row.key;
    el.onclick=()=>{
     if(row.kind){close();enterNetwork(row.kind,row.entity.key,0,row.kind==='artists',row.v)}
     else detail(row);
    };
    planets.append(el);
   }
   const size=limit(unit*(row.kind ? .46 : row.from ? .56 : .65-.15*Math.min(1,i/8))*zoom,compact&&far?21:small?27:32,136);
   el.style.width=size+'px';
   el.style.left=px+'px';el.style.top=py+'px';
   if(row.kind){
    // Separar los rótulos que nacen juntos en los extremos de la elipse.
    const side=Math.abs(Math.sin(slots[i].angle))>.8?(row.kind==='artists'?-1:1)*-Math.sign(y):0;
    const room=w/2-Math.min(66,w/8)-6;
    el.style.setProperty('--label-shift',limit(limit(side*26,-room-px-panX,room-px-panX),-26,26)+'px');
   }
   el.classList.toggle('quietLabel',!row.kind&&(size<34||i>=8&&zoom<1.1));
   el.classList.toggle('above',y<0&&(compact||Math.abs(x)<maxX*.65));
  });
  for(const el of [...planets.children])if(!desired.has(+el.dataset.point))el.remove();
  $('orbitWires').innerHTML=[.86,1.2,1.59,outer].map((r,i)=>
   '<ellipse rx="'+(r*maxX*zoom)+'" ry="'+(r*maxY*zoom)+'" opacity="'+[.4,.35,.24,.14][i]+'"/>').join('')+lines;
  if(ranked.length){
   $('orbitFit').textContent=Math.round(zoom*100)+'%';
   $('orbitDiscover').textContent=far?tr('Volver a mis canciones','Back to my songs'):tr('Alejar para descubrir','Zoom out to discover');
   $('orbitIn').disabled=zoom>=2.6;$('orbitOut').disabled=zoom<=minimum();
  }
  loadArt(planets);sync();
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(layout)}
 function minimum(){return Math.min(.33,2/Math.sqrt(ranked.length||1))}
 function scale(next){
  next=limit(next,minimum(),2.6);
  panX*=next/zoom;panY*=next/zoom;zoom=next;schedule();
 }
 function reset(){panX=panY=0;scale(1)}
 const pointers=new Map();
 function gestures(sky){
  let moved=false,dist=0;
  pointers.clear();
  const distance=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)};
  sky.onwheel=e=>{e.preventDefault();scale(zoom*Math.exp(-limit(e.deltaY,-160,160)*.0025))};
  sky.onpointerdown=e=>{
   if(e.button!==0)return;
   if(!pointers.size)moved=false;
   pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(pointers.size===2){moved=true;dist=distance()}
  };
  sky.onpointermove=e=>{
   const p=pointers.get(e.pointerId);if(!p)return;
   const dx=e.clientX-p.x,dy=e.clientY-p.y;
   if(!moved&&Math.hypot(dx,dy)<5)return;
   moved=true;sky.setPointerCapture(e.pointerId);
   p.x=e.clientX;p.y=e.clientY;
   if(pointers.size===2){
    const next=distance();
    if(dist&&next)scale(zoom*next/dist);
    dist=next;
   }else{panX+=dx;panY+=dy;schedule()}
  };
  sky.onpointerup=sky.onpointercancel=sky.onpointerleave=e=>pointers.delete(e.pointerId);
  sky.addEventListener('click',e=>{if(moved&&e.detail){e.stopPropagation();e.preventDefault()}},true);
 }
 document.addEventListener('click',e=>{
  if(active()&&e.target.closest('#albums,#songs,#artists,#genres,#home,#prev,#next,#lucky,#shuffleAffinity,#restoreAffinity,#explore3d'))close();
 },true);
 document.addEventListener('keydown',e=>{
  if(!active()||!overlay.hidden||!results.hidden||e.target.matches('input,textarea,select'))return;
  if(e.key==='Escape')close();
  else if(e.key==='0')reset();
  else if(e.key==='+'||e.key==='=')scale(zoom/.76);
  else if(e.key==='-')scale(zoom*.76);
  else return;
  e.preventDefault();e.stopImmediatePropagation();
 });
 return {open,close,played,record,refresh,sync,ready,beforeLogin,translate:()=>{links=[];refresh()},get active(){return active()}};
})();
