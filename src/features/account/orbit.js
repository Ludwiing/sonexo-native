const myOrbit=(()=>{
 const root=$('orbit'),home=$('saved'),heart=$('playerHeart');
 let kind,ranked=[],groups=[],links=null,yaw=0,pitch=0,zoom=1,panX=0,panY=0,frame=0,lastPlay,previousFocus;
 let time=0,moonTime=0,shear=0,width=0,height=0,hovered=null,lens,system;
 let radii=[],bonds=[],highlight=-1,visibleSongs=0,windowTimer;
 const tiltState={},pointers=new Map();
 const discover=$('orbitDiscover'),playerExplore=$('playerExplore');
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
   if(song?.t||active())sessionStorage.setItem(pendingKey,JSON.stringify({track:song?.t?galaxies.encodeTrack(song):null,time:Date.now(),kind:active()?kind:null}));
   else sessionStorage.removeItem(pendingKey);
  }catch{}
 }
 function ready(){
  if(profileSession.signIn==='linked'||profileSession.signIn==='conflict'){
   if(profileSession.name)libraryPanel();
   if(profileSession.signIn==='conflict')notify(tr('Esa cuenta de Google ya pertenece a otro perfil.','That Google account already belongs to another profile.'));
  }
  if(profileSession.signIn==='error')notify(tr('No se pudo confirmar tu identidad. Inténtalo de nuevo.','Could not verify your identity. Try again.'));
  if(profileSession.signIn==='deleted')notify(tr('Cuenta eliminada','Account deleted'));
  try{
   const intent=JSON.parse(sessionStorage.getItem(pendingKey));
   sessionStorage.removeItem(pendingKey);
   if(profileSession.name&&intent&&Date.now()-intent.time<600000){
    if(intent.track&&galaxies.validTrack(intent.track)){
     const v=galaxies.decodeTrack(intent.track);
     if(!liked(v))toggle(v);
    }
    open(intent.kind);
   }
  }catch{}
 }
 const tabs=['albums','songs','genres','artists'];
 const tabName=()=>kind==='albums'?tr('Álbumes','Albums'):kind==='songs'?tr('Canciones','Songs'):groupTitle(kind);
 function showTab(){
  for(const id of tabs){
   $(id).setAttribute('aria-pressed',String(id===kind));
   if(groupKinds.includes(id)){
    $(id).title=groupTitle(id);$(id).setAttribute('aria-label',$(id).title);
   }
  }
  $('mobileMapLabel').textContent=tabName();
 }
 function selectTab(id){
  kind=id;links=null;center();
  showTab();refresh();activity();
 }
 // El mapa y el reproductor pueden mostrar grabaciones diferentes.
 let revealed,hideTimer;
 function hideHeart(){
  clearTimeout(hideTimer);
  revealed?.classList.remove('showHeart');revealed=null;
 }
 function coverHeart(host,v,id){
  if(!host)return;
  let el=host.querySelector('.coverHeart');
  if(!v?.t){el?.remove();return}
  if(!el){
   el=document.createElement('button');el.className='icon heart coverHeart';el.id=id;
   el.innerHTML=ic('heart');
   el.onpointerdown=e=>e.stopPropagation();
   el.onclick=e=>{e.stopPropagation();cancelClick();toggle(el.song);hideHeart()};
   host.append(el);
  }
  el.song=v;
  el.setAttribute('aria-pressed',String(liked(v)));
  el.setAttribute('aria-label',label(v)+' · '+v.title);
 }
 document.addEventListener('click',e=>{
  const host=e.target.closest('#playerArt,.node.center .coverlink')?.closest('#playerArt,.unit');
  if(e.target.closest('.coverHeart'))return;
  if(!host||!host.querySelector('.coverHeart')||e.target.closest('.label')||!e.detail)return hideHeart();
  if(host===revealed)return hideHeart();
  hideHeart();revealed=host;host.classList.add('showHeart');
  hideTimer=setTimeout(hideHeart,4200);
  if(!host.matches('#playerArt')){cancelClick();e.stopPropagation()}
 },true);
 let loopFrom,loopTo;
 function markRoute(wires){
  // Al salir de una luna se ilumina también el lazo entre los planetas.
  let from=loopFrom,to=loopTo;
  if(to&&links?.systems)for(const [i,{near,outer}] of links.systems){
   for(const list of [near,outer])for(const row of list){
    if(row.key===loopFrom)from=groups[i].key;
    if(row.key===loopTo)to=groups[i].key;
   }
  }
  for(const {i,j,wire} of wires?.connections||[]){
   const on=!!to&&((groups[i].key===from&&groups[j].key===to)||
    (groups[i].key===to&&groups[j].key===from));
   wire.classList.toggle('orbitPlayingLink',on);
  }
 }
 function syncExplore(){
  const v=currentSample;
  const centered=!active()&&!graph?.atlas&&cur?.t&&v?.t&&(cur.id===v.id||keyOf(cur)===keyOf(v));
  playerExplore.hidden=!v?.t||!!centered;
  if(playerExplore.hidden)return;
  playerExplore.dataset.label=tr('Explorar','Explore');
  playerExplore.title=playerExplore.dataset.label+' · '+v.title;
  playerExplore.setAttribute('aria-label',playerExplore.title);
 }
 function sync(){
  const v=playingTrack();
  coverHeart($('playerArt'),v,'artHeart');
  coverHeart(graph?.centerEl?.querySelector('.unit'),graph?.atlas?null:cur,'mapHeart');
  heart.hidden=!v?.t;
  if(v?.t){
   heart.setAttribute('aria-pressed',String(liked(v)));
   heart.title=label(v)+' · '+v.title;
   heart.setAttribute('aria-label',heart.title);
  }
  syncExplore();
  if(!active())return;
  showTab();
  if(system)syncSystem();
  const now=currentSample?.t&&(entry(currentSample)?.key||keyOf(currentSample));
  const personal=loopOn&&!!personalLoop;
  const loop=$('orbitLoop');
  if(loop){
   loop.setAttribute('aria-pressed',String(personal));
   loop.title=(personal?tr('Desactivar','Disable'):tr('Activar','Enable'))+' Affinity Loop · '+title();
   loop.setAttribute('aria-label',loop.title);
  }
  const next=personal&&loopSeed?.id===currentSample?.id&&loopCandidate();
  const to=next&&(entry(next)?.key||keyOf(next));
  if((loopTo||to)&&(loopFrom!==now||loopTo!==to))schedule();
  loopFrom=now;
  loopTo=to;
  markRoute($('orbitWires'));
  for(const node of root.querySelectorAll('[data-point]')){
   const row=node.orbitItem;
   node.classList.toggle('sounding',orbitSounding(row,now));
   node.classList.toggle('orbitNext',orbitSounding(row,loopTo));
  }
  for(const [id,mode] of [['orbitPlay','rank'],['orbitShuffle','path']]){
   const el=$(id);
   if(!el)continue;
   const on=queueId==='orbit:'+mode;
   const icon=on&&isRunning()?'pause':mode==='rank'?'play':'shuffle';
   el.setAttribute('aria-pressed',String(on&&isRunning()));
   const action=icon==='pause'?tr('Pausar','Pause'):tr('Reproducir','Play');
   el.title=action+' · '+(mode==='rank'?tr('Por afinidad','By affinity'):tr('Ruta afín','Affinity path'));
   el.setAttribute('aria-label',el.title);
   if(el.dataset.icon!==icon){el.dataset.icon=icon;el.firstElementChild.outerHTML=ic(icon)}
  }
 }
 heart.onclick=()=>toggle(playingTrack());
 playerExplore.onclick=()=>openGalaxy(currentSample,$('playerArt'));
 function openGalaxy(v,cover){
  if(!v?.t)return;
  const rect=cover?.getBoundingClientRect();
  // Centrar la galaxia sin cambiar la cola ni iniciar otra reproducción.
  go(v,true,rect?.width?rect:null,false,null,true);
 }
 home.onclick=()=>active()?close():open();
 function open(preferred){
  if(active())return dismiss();
  kind=tabs.includes(preferred)?preferred:tabs.find(id=>$(id).getAttribute('aria-pressed')==='true')||'songs';
  dismiss();closeSearch(true);query.blur();
  previousFocus=document.activeElement;
  root.hidden=false;app.classList.add('orbitMode');
  home.setAttribute('aria-expanded','true');
  $('stage').inert=true;
  $('zoomVal').title=tr('Restablecer zoom','Reset zoom');
  center();
  refresh();idleOrbit.setPersonal(camera);
  if(loopOn)syncLoop();
  $('orbitClose').focus({preventScroll:true});
  for(const el of [app,$('player'),$('transportDock'),$('youtubeDock')])observer.observe(el);
 }
 function close(){
  if(!active())return;
  observer.disconnect();clearTimeout(windowTimer);cancelAnimationFrame(frame);frame=0;pointers.clear();hovered=null;
  root.hidden=true;root.replaceChildren();app.classList.remove('orbitMode','orbitSideControls');
  app.style.removeProperty('--orbit-floor');
  discover.hidden=true;$('out').disabled=false;syncMapZoom();syncExplore();
  home.setAttribute('aria-expanded','false');$('stage').inert=false;
  ranked=[];groups=[];links=null;radii=[];bonds=[];highlight=-1;syncMapTabs(graph?.disc);idleOrbit.setPersonal(null);
  loopFrom=loopTo=system=null;
  if(loopOn)syncLoop();
  explorer3d.restoreBackground();
  if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
 }
 function play(path){
  const id=path?'orbit:path':'orbit:rank';
  if(queueId===id&&currentSample)return toggleAudio();
  const songs=path?orbitPath(ranked):ranked.map(r=>r.v);
  playQueue(songs,id);
 }
 function songRoute(activate=false){
  if(!ranked.length)return;
  if(kind!=='songs'&&activate)selectTab('songs');
  if(kind!=='songs')return;
  // La misma ventana de recomendaciones sirve para el dibujo y la cola.
  if(!links)loadSystems(initialWindow());
  return links.route??=orbitLoopRoute(groups,bonds,links.systems);
 }
 function refresh(){
  if(!active())return sync();
  const focus=root.contains(document.activeElement)?document.activeElement.id:'';
  hovered=null;
  ranked=orbitRanking(profileSession.orbit,saved);
  groups=orbitGroups(kind,ranked,saved);
  links=null;
  const total=groups.length;
  if(system){
   if(groups.some(g=>g.key===system.selected.key))system.key=system.selected.key;
   system.index=groups.findIndex(g=>g.key===system.key);
   if(system.index<0)system=null;
   else if(system.selected.key===system.key)system.selected=groups[system.index];
  }
  radii=kind==='songs'?orbitRadii(groups):[];
  bonds=radii.length?orbitBonds(groups):[];
  highlight=-1;
  const login=button('orbitLogin','account',tr('Iniciar sesión','Sign in'),tr('Iniciar sesión','Sign in'));
  const empty=kind==='songs'?tr('Guarda una canción, dale Me gusta o escúchala 21 veces para verla en tu órbita.','Save a song, like it or play it 21 times to see it in your orbit.'):
   tr('Guarda música para empezar a explorar esta vista.','Save music to start exploring this view.');
  root.innerHTML='<div class="orbitBar" role="group" aria-label="'+title()+'"><div id="orbitGeneral"><div class="orbitTitle"><h2>'+title()+'</h2><small>'+tabName()+' · '+total+'</small></div>'+
   (ranked.length?'<div class="orbitModes">'+button('orbitPlay','play',tr('Reproducir por afinidad','Play in affinity order'),tr('Por afinidad','By affinity'))+
   button('orbitShuffle','shuffle',tr('Reproducir una ruta aleatoria entre canciones afines','Shuffle through similar songs'),tr('Ruta afín','Affinity path'))+
   button('orbitLoop','infinity','Affinity Loop · '+title())+'</div>':'')+
   (total?button('orbitList','list',tr('Ver lista','View list')+' · '+tabName())+
    button('orbitStory','share',tr('Compartir Mi Órbita en redes','Share My Orbit on social media')):'')+
   '</div><div id="orbitActions" hidden>'+
   button('orbitLike','heart',tr('Me gusta','Like'))+
   button('orbitMap','map',tr('Explorar canción','Explore song'))+'</div>'+
   button('orbitClose','x',tr('Volver al mapa','Back to map'))+'</div>'+
   '<div id="orbitSky"><div id="orbitWorld"><svg id="orbitWires" aria-hidden="true"></svg>'+
   '<button id="orbitSun" aria-label="'+tr('Tu sol · Centrar','Your sun · Center')+'"><span></span><b>'+tr('Tú','You')+'</b></button>'+
   '<div id="orbitPlanets" data-depth="1"></div>'+button('orbitSingle','play',tr('Reproducir','Play'))+'</div>'+
   button('orbitBack','prev',tr('Volver a Mi Órbita','Back to My Orbit'),'<span>'+title()+'</span>')+
   '<div id="orbitCaption" aria-live="polite" hidden></div></div>'+
   (total?'':
    '<div class="orbitEmpty"><p>'+(profileSession.name?empty:tr('Inicia sesión para crear tu órbita con tus Me gusta y tus canciones más escuchadas.','Sign in to build your orbit from your likes and most played songs.'))+
    '</p><div>'+(profileSession.name?button('orbitSearch','search',tr('Buscar música','Find music'),tr('Buscar música','Find music')):login)+'</div></div>');
  $('orbitClose').onclick=close;
  $('orbitBack').onclick=returnToOrbit;
  $('orbitSingle').onclick=()=>playSample(system.selected.v);
  $('orbitLike').classList.add('heart');
  $('orbitLike').onclick=()=>toggle(system.selected.v);
  $('orbitMap').onclick=()=>openGalaxy(system.selected.v,root.querySelector('[data-point][aria-pressed=true]'));
  $('orbitSun').onclick=reset;
  paintSun($('orbitSun').firstChild);
  if(ranked.length){
   $('orbitPlay').onclick=()=>play(false);
   $('orbitShuffle').onclick=()=>play(true);
   $('orbitLoop').onclick=()=>toggleLoop(currentSample||cur);
  }
  showSystem(!!system);
  if(total){
   $('orbitList').onclick=()=>kind==='songs'?list():groupList();
   $('orbitStory').setAttribute('aria-haspopup','dialog');
   $('orbitStory').onclick=()=>storyShare.open(storyData.orbit(kind,groups,ranked,links?.systems,bonds,currentSample));
  }else if(profileSession.name)$('orbitSearch').onclick=()=>{close();openMusicSearch()};
  else $('orbitLogin').onclick=()=>profilePanel();
  gestures($('orbitSky'));measure();sync();
  if(focus)$(focus)?.focus({preventScroll:true});
 }
 discover.onclick=()=>{
  if(system)return zoomSystem((system.travel?.target??system.scale)<.92?1:system.minimum);
  scale(zoom<=.8?1:kind==='songs'?Math.min(.36,1.42/outerRadius()):Math.min(.6,1.48/outerRadius()));
 };
 function groupList(){
  const rows=groups.map((g,i)=>'<div class="libraryRow"><button data-group="'+i+'">'+
    (g.entity?ic(kind):picture(g.v.a))+'<span><b>'+esc(g.name)+'</b><small>'+
    (kind==='albums'?esc(g.v.artist):mixCount(g.members.length))+'</small></span>'+ic('next')+'</button></div>').join('');
  showPanel(title()+' · '+tabName(),'myOrbit','<div class="libraryPanel orbitList">'+rows+'</div>');
  const snapshot=groups;
  for(const el of panel.querySelectorAll('[data-group]'))el.onclick=()=>explore(snapshot[+el.dataset.group]);
 }
 function explore(row){
  if(kind==='songs')return selectSong(row);
  const current=kind;
  dismiss();close();
  if(current==='albums')return go(row.v);
  enterNetwork(current,row.entity.key,0,current==='artists',row.v);
 }
 function list(){
  const rows=ranked.map(({v,plays,searches,liked,bookmark},i)=>
   '<div class="libraryRow"><button data-orbit-play="'+i+'">'+picture(v.a)+'<span><b>'+(i+1)+'. '+esc(v.title)+'</b><small>'+esc(v.artist)+'</small><small>'+
   (bookmark?tr('Guardada · ','Saved · '):'')+counts(plays,searches)+'</small></span>'+ic('play')+'</button>'+
   '<button class="icon heart" data-orbit-like="'+i+'" aria-label="'+esc(label(v)+' · '+v.title)+'" aria-pressed="'+liked+'">'+ic('heart')+'</button></div>').join('');
  showPanel(title(),'myOrbit','<div class="libraryPanel orbitList">'+rows+'</div>');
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
 function showSystem(on){
  $('orbitGeneral').hidden=on;
  for(const id of ['orbitActions','orbitCaption','orbitBack','orbitSingle'])$(id).hidden=!on;
  if(on){
   root.querySelector('[data-point="'+system.index+'"]')?.classList.add('systemCenter');
   paintOrbitBack($('orbitBack'));
  }
  const sky=$('orbitSky');
  sky.classList.toggle('inSystem',on);
  if(!on){
   sky.classList.remove('isolated');
   sky.style.removeProperty('--rest-opacity');
  }
  discover.hidden=!groups.length;
 }
 function syncSystem(){
  const row=system.selected,{v}=row,caption=$('orbitCaption');
  if(caption.song!==row){
   caption.song=row;
   const info=row.from?connectionLabel(row)+' · '+Math.round(100*row.score/24)+'%':counts(row.plays,row.searches);
   caption.innerHTML='<b>'+esc(v.title)+'</b><span>'+esc(v.artist)+'</span><small>'+esc(info)+'</small>';
   caption.title=v.title+' · '+v.artist+' · '+info;
  }
  const playing=currentSample?.id===v.id&&isRunning();
  const play=$('orbitSingle'),like=$('orbitLike'),map=$('orbitMap');
  const icon=playing?'pause':'play';
  if(play.dataset.icon!==icon){play.dataset.icon=icon;play.innerHTML=ic(icon)}
  play.title=(playing?tr('Pausar','Pause'):tr('Reproducir','Play'))+' · '+v.title;
  like.title=label(v)+' · '+v.title;
  map.title=tr('Explorar canción','Explore song')+' · '+v.title;
  for(const el of [play,like,map])el.setAttribute('aria-label',el.title);
  like.setAttribute('aria-pressed',String(liked(v)));
  play.setAttribute('aria-pressed',String(playing));
 }
 function selectSong(row){
  if(system?.back)return;
  const keyboard=document.activeElement?.matches('[data-point]:focus-visible');
  if(!system){
   const key=(row.from||row).key,index=groups.findIndex(g=>g.key===key);
   if(index<0)return;
   clearTimeout(windowTimer);
   system={key,index,start:performance.now(),startPosition:0,position:0,scale:1,minimum:.38};
   if(!links?.systems.has(index))loadSystems(initialWindow());
   showSystem(true);
  }
  system.selected=row;
  hovered=null;highlight=-1;
  if(keyboard)$('orbitBack').focus({preventScroll:true});
  syncSystem();schedule();activity();
 }
 function returnToOrbit(){
  if(!system||system.back)return;
  system.back=true;
  system.travel=null;
  system.start=performance.now();
  system.startPosition=system.position;
  hovered=null;highlight=-1;
  schedule();activity();
 }
 function zoomSystem(next){
  if(system.back)return;
  const target=limit(next,system.minimum,1);
  system.travel={start:performance.now(),from:system.scale,target};
  schedule();activity();
 }
 function positionBack(point,focus,mix){
  // Guardar el lado del sol en la proyección inicial, antes de centrar
  // el planeta. No depende del arrastre de la vista ni del nuevo zoom.
  system.side??=point.x>0?-1:1;
  const back=$('orbitBack');
  back.classList.toggle('right',system.side>0);
  back.style.setProperty('--sun',focus.sun+'px');
  back.style.left='calc(50% + '+(system.side*focus.backX)+'px)';
  back.style.top='calc(50% + '+(focus.backY+12.5)+'px)';
  back.style.opacity=Math.min(1,mix*2);
 }
 function positionPlay(x,y,size,moon,mix){
  const play=$('orbitSingle');
  const diameter=moon?limit(size*.44,16,28):limit(size*.30,Math.min(23,Math.max(17,size*.5)),36);
  const offset=Math.max(size*.35,diameter*.43);
  play.style.width=diameter+'px';
  play.style.transform='translate('+(x+offset).toFixed(2)+'px,'+(y+offset).toFixed(2)+'px) translate(-50%,-50%)';
  play.style.opacity=Math.max(0,2*mix-1);
  play.style.pointerEvents=mix<.55?'none':'auto';
 }
 function measure(){
  if(!active())return;
  const rect=app.getBoundingClientRect();
  // Sin canciones, el aviso junto al sol no necesita una fila de zoom.
  const minSpace=!groups.length&&innerWidth>=480&&innerHeight<=500?90:135;
  let floor=rect.bottom,margin=Infinity;
  for(const el of [$('player'),$('transportDock'),$('youtubeDock')]){
   if(el.hidden||el.classList.contains('detached')||el.classList.contains('floating'))continue;
   const r=el.getBoundingClientRect();
   if(r.width&&r.left<rect.left+rect.width*.75&&r.bottom>=rect.bottom-90&&r.top>rect.top+minSpace){
    floor=Math.min(floor,r.top);
    margin=Math.min(margin,r.left-rect.left,rect.right-r.right);
   }
  }
  app.classList.toggle('orbitSideControls',floor<rect.bottom&&margin>=324);
  app.style.setProperty('--orbit-floor',Math.max(0,rect.bottom-floor)+'px');
  if(frame)cancelAnimationFrame(frame);
  layout();
 }
 const observer=new ResizeObserver(measure);
 function initialWindow(){
  const indices=groups.slice(0,orbitWindowSize).map((_,i)=>i);
  if(system&&system.index>=indices.length)indices[indices.length-1]=system.index;
  return indices;
 }
 function songLinks(indices){
  const systems=orbitSongSystems(groups,indices);
  return {arms:orbitArms(systems,groups.length),systems};
 }
 function loadSystems(indices){
  const snapshot=links=songLinks(indices);
  const dead=()=>!active()||links!==snapshot;
  expandOrbitCatalog(groups,snapshot.systems,dead).then(changed=>{
   if(!changed||dead())return;
   links=songLinks(indices);
   // Si la órbita aún no tenía otra canción, incorporar las sugerencias
   // recién recibidas sin sustituir una pista que ya se anunció.
   if(personalLoop&&!loopCandidate()){
    personalLoop=songRoute();
    sync();loopMotion.sync();
   }
   schedule();
  });
 }
 function updateWindow(slots){
  // El arrastre mueve las portadas existentes. Recalcular recomendaciones
  // solo al terminar el gesto, no por cada fotograma del giro automático.
  const snapshot=links;
  clearTimeout(windowTimer);
  windowTimer=setTimeout(()=>{
   if(!active()||snapshot!==links||pointers.size)return;
   const indices=orbitWindow(slots,panX,panY,width,height,highlight);
   if(indices.some(i=>!links.systems.has(i))){
    loadSystems(indices);schedule();
   }
  },160);
 }
 function connectionLabel(row){
  return (row.best?tr('Mayor afinidad con ','Best match for '):tr('Afín a ','Similar to '))+row.from.name;
 }
 function pointButton(row,i,extra=''){
  const el=document.createElement('button');
  el.dataset.point=i;
  el.title=row.name+' · '+(row.entity?tabName():row.v.artist);
  el.setAttribute('aria-label',el.title+(row.from&&kind==='songs'?' · '+connectionLabel(row):''));
  el.className=(row.entity?'orbitEntity '+kind:'orbitSong')+extra;
  const artist=!row.entity&&!row.from?'<small>'+esc(row.v.artist)+'</small>':'';
  el.innerHTML=(row.entity?ic(kind):picture(row.v.a))+'<span class="orbitLabel">'+esc(row.name)+artist+'</span>';
  if(row.best){
   el.classList.add('best');
   el.insertAdjacentHTML('beforeend','<span class="winner'+(row.starEligible?'':' relativeMatch')+'" aria-hidden="true">'+ic('star')+'</span>');
  }
  el.orbitItem=row;
  el.onclick=()=>explore(row);
  return el;
 }
 function moonSlot({row,soft},i){
  const slot=document.createElement('div');
  slot.className=soft?'moonSlot softMoon':'moonSlot';
  const moon=pointButton(row,row.parent+'-'+i,' orbitMoon quietLabel');
  const like=document.createElement('button');
  like.className='heart moonHeart';
  like.innerHTML=ic('heart');
  like.setAttribute('aria-label',label(row.v)+' · '+moon.title);
  like.onclick=e=>{
   e.stopPropagation();cancelClick();toggle(row.v);
   if(!e.detail&&!like.isConnected){
    const key=entry(row.v)?.key,index=groups.findIndex(g=>g.key===key);
    (root.querySelector('[data-point="'+index+'"]')||$('orbitDiscover'))?.focus({preventScroll:true});
   }
  };
  const placeHeart=()=>{
   const box=slot.getBoundingClientRect(),sky=$('orbitSky').getBoundingClientRect();
   slot.classList.toggle('heartLeft',box.right+40>sky.right);
  };
  slot.onpointerenter=placeHeart;
  slot.addEventListener('focusin',placeHeart);
  slot.append(moon,like);
  return slot;
 }
 // Usar el reloj de la cámara también durante la vista de una canción.
 function drawSystem(el,arm,point,size,scene){
  const {parent}=arm[0].row;
  const {view,projection,rx,ry,phase,unfold,small,compact,focus,mix}=scene;
  const near=links.systems.get(parent).near.length;
  // Una sugerencia exterior elegida desde Descubrir viaja con su grupo.
  const extra=system?.extra,innerCount=near+(extra?1:0);
  const layers=focus?.layers||[];
  // Al acercar, incorporar la luna seleccionada a la elipse interior
  // antes de que se retire su capa, conservando la selección y el play.
  const selectedLayer=layers.find(l=>system.outerIndex>=l.start&&system.outerIndex<l.end);
  const pin=selectedLayer?1-selectedLayer.opacity:system?.outerIndex>=0?1:0;
  const spacing=2*Math.PI/(innerCount+pin);
  const plane=satellitePlane(parent,point.angle+yaw,pitch);
  let radius=size*(groups.length<=3?1.31:1.13);
  let diameter=limit(size*.46,compact?10:groups.length>8?11:14,52);
  if(focus){
   radius+=(focus.radius-radius)*mix;
   diameter+=(focus.moon-diameter)*mix;
  }
  let ring=el.moons;
  if(!ring){
   ring=el.moons=document.createElement('div');
   ring.className='orbitMoons';
   ring.guide=document.createElement('span');
   ring.guide.className='orbitEllipse';
   ring.append(ring.guide);
   ring.layers=[];
   ring.arm=arm;
   ring.slots=new Map();
   el.after(ring);
  }
  const z=+el.style.zIndex;
  ring.guide.style.opacity=1-unfold;
  if(unfold<1){
   ring.guide.style.inset=-radius+'px';
   ring.guide.style.transform='translate('+point.x+'px,'+point.y+'px) rotate('+plane.angle+'rad) scaleY('+plane.ratio+')';
  }
  for(let k=0;k<Math.max(layers.length,ring.layers.length);k++){
   const band=layers[k];
   let guide=ring.layers[k];
   if(!band?.opacity){if(guide)guide.hidden=true;continue}
   if(!guide){
    guide=ring.layers[k]=document.createElement('span');
    guide.className='orbitEllipse outerEllipse';ring.prepend(guide);
   }
   guide.hidden=false;
   guide.style.opacity=band.opacity*mix;
   guide.style.inset=-band.radius+'px';
   guide.style.transform=ring.guide.style.transform;
  }
  const extent=radius*Math.hypot(plane.sin,plane.ratio*plane.cos);
  const labelGap=Math.max(7,Math.round(extent+(diameter-size)/2+8));
  el.style.setProperty('--label-gap',labelGap+'px');
  const turn=.8+parent*2.4-moonTime*(.39+.04*(parent%4));
  let outerIndex=-1;
  for(const [i,spot] of arm.entries()){
   const {row,layer}=spot;
   const local=spot.local||row.key===extra;
   if(!local)outerIndex++;
   const band=!local&&layers.find(l=>outerIndex>=l.start&&outerIndex<l.end);
   const selected=focus&&row.key===system.selected.key;
   const reveal=!local&&selected?mix:(band?.opacity||0)*mix;
   const opacity=local?1:Math.max(reveal,Math.min(unfold,orbitReveal(zoom,1.12-layer*.12,1.02-layer*.12)));
   let slot=ring.slots.get(i);
   if(!opacity){
    if(slot){slot.remove();ring.slots.delete(i)}
    continue;
   }
   let orbit=local&&unfold<1?satellitePoint(plane,radius,turn+(spot.local?i:near)*spacing):null;
   if(reveal&&!band)orbit=satellitePoint(plane,radius,turn+innerCount*spacing);
   else if(reveal){
    const theta=turn/(1+.28*band.level)+band.level*2.4+(outerIndex-band.start)*2*Math.PI/(band.end-band.start);
    const delta=turn+innerCount*spacing-theta;
    const blend=selected?pin:0;
    orbit=satellitePoint(plane,band.radius+(radius-band.radius)*blend,
     theta+Math.atan2(Math.sin(delta),Math.cos(delta))*blend);
   }
   let x=point.x+(orbit?.x||0),y=point.y+(orbit?.y||0),depth=orbit?.z||0;
   let gain=(row.best?1.15:1)*(1+.21*depth);
   if(reveal)gain*=.76+.24*(selected?pin:0);
   const trace=loopTo&&(row.key===loopTo||row.key===loopFrom);
   if(unfold){
    const mix=orbit?unfold:1;
    const angle=row.best&&groups.length<=8?point.angle+.28:phase+spot.angle-time*.21+.08*Math.sin(layer-time*.16);
    const distance=scene.inner+scene.step*layer+spot.jitter;
    const target=orbitProject(angle,distance,rx,ry,projection,layer+1);
    x+=(target.x-x)*mix;y+=(target.y-y)*mix;
    depth+=(target.depth-depth)*mix;
    const edge=(row.best?1.12:Math.max(.47,.83-layer*.065))*scene.unit*zoom*target.gain*.58;
    const minSize=(compact?7:small?11:14)*(row.best?1.5:1);
    gain+=(Math.max(minSize,edge)/diameter-gain)*mix;
    // Durante la transición el enlace sigue a la portada interpolada.
    const path=mix<1?connection(point,{x,y},null,view):connection(point,target,projection,view);
    if(trace)scene.trace+=path;
    if(row.best)scene.gold+=path;
    else scene.blue+=path;
   }else if(trace)scene.trace+=connection(point,{x,y},null,view);
   if(x<view.left-36||x>view.right+36||y<view.top-36||y>view.bottom+36){
    if(slot){slot.remove();ring.slots.delete(i)}
    continue;
   }
   if(!slot){
    slot=moonSlot(spot,i);ring.slots.set(i,slot);
    ring.append(slot);scene.added=true;
   }
   markSelection(slot.firstChild,row);
   visibleSongs++;
   // Interpolar pequeños cambios con la transformación de posición.
   // Recalcular el tamaño de los controles solo al cambiar de escala.
   const width=reveal?Math.max(Math.min(16,focus.span*.125),diameter*gain):diameter*gain;
   if(selected)positionPlay(x,y,width,true,mix);
   if(!slot.diameter||Math.abs(width-slot.diameter)>.1*slot.diameter){
    slot.diameter=width;
    slot.style.width=width.toFixed(2)+'px';
   }
   slot.style.transform='translate('+x.toFixed(2)+'px,'+y.toFixed(2)+'px) translate(-50%,-50%) scale('+(width/slot.diameter).toFixed(3)+')';
   const alpha=Math.round(opacity*(1+Math.min(0,depth)*.34)*100);
   const order=row.best?72:unfold>.5?10+Math.round(8*depth):z+(depth>=0?1:-1);
   if(slot.alpha!==alpha){slot.alpha=alpha;slot.style.opacity=alpha/100}
   if(slot.order!==order){slot.order=order;slot.style.zIndex=order}
  }
  return labelGap;
 }
 // Una curva proyectada compartida. Las lunas solo tienen sus elipses
 // locales, nunca añaden guías alrededor del sol.
 function guides(wires,projection,rx,ry,outer,spread){
  if(!wires.children.length){
   const lanes=radii.length?radii:[.86,1.2,1.59,outer];
   const stride=Math.max(1,Math.ceil((lanes.length-8)/24));
   wires.style.setProperty('--line-alpha',Math.max(.32,Math.min(1,12/(radii.length||4))));
   wires.style.setProperty('--track-alpha',Math.max(.075,Math.min(.18,1.6/lanes.length)));
   wires.innerHTML='<defs><path id="orbitGuide" vector-effect="non-scaling-stroke"/></defs>'+
    lanes.map((r,i)=>radii.length?(i<8||(i-8)%stride===0?'<use class="planetTrack" data-i="'+i+'" href="#orbitGuide"/>':''):
     '<use class="orbitTrack" href="#orbitGuide" transform="scale('+r+')" opacity="'+[.4,.35,.24,.14][i]+'"/>').join('')+
    '<g class="orbitBonds"></g><path class="sunLink"/><path class="outerLink"/><path class="bestLink"/><path class="orbitPlayingLink"/>';
   wires.peers=wires.querySelector('.orbitBonds');
   wires.sun=wires.querySelector('.sunLink');
   wires.outer=wires.querySelector('.outerLink');
   wires.gold=wires.querySelector('.bestLink');
   wires.trace=wires.querySelector('.orbitPlayingLink');
  }
  if(wires.spread!==spread){
   wires.spread=spread;
   for(const track of wires.querySelectorAll('.planetTrack')){
    track.setAttribute('transform','scale('+orbitLane(radii[+track.dataset.i],spread)+')');
   }
  }
  const points=[];
  for(let i=0;i<48;i++)points.push(orbitProject(i*Math.PI/24,1,rx,ry,projection));
  const mid=(a,b)=>((a.x+b.x)/2).toFixed(1)+' '+((a.y+b.y)/2).toFixed(1);
  let path='M'+mid(points.at(-1),points[0])+' Q';
  points.forEach((p,i)=>{path+=p.x.toFixed(1)+' '+p.y.toFixed(1)+' '+mid(p,points[(i+1)%points.length])+' '});
  $('orbitGuide').setAttribute('d',path+'Z');
 }
 const coordinatePair=p=>p.x.toFixed(1)+' '+p.y.toFixed(1);
 function drawBonds(wires,slots,projection,rx,ry,count){
  if(wires.focusIndex!==highlight){
   wires.focusIndex=highlight;
   wires.classList.toggle('inspecting',highlight>=0);
   const pairs=highlight<0?bonds:orbitBonds(groups,highlight);
   wires.peers.replaceChildren();
   wires.connections=pairs.map(({i,j,score})=>{
    const wire=document.createElementNS('http://www.w3.org/2000/svg','path');
    wire.setAttribute('data-between',i+' '+j);
    wire.setAttribute('opacity',.48+.46*score/24);
    wires.peers.append(wire);
    return {i,j,wire};
   });
   markRoute(wires);
  }
  for(const {i,j,wire} of wires.connections){
   const a=slots[i],b=slots[j];
   // Curvar hacia el interior, dejando el sol libre. Si las portadas se
   // oponen, conservar el lado del arco mientras oscilan a distinta velocidad.
   const turns=j<count?(j-i)/count:(b.angle-a.angle)/(2*Math.PI);
   const middle=(a.angle+b.angle)/2-Math.PI*Math.round(turns);
   const control=orbitProject(middle,.44*(a.radius+b.radius),rx,ry,projection);
   wire.setAttribute('d','M'+coordinatePair(a)+' Q'+coordinatePair(control)+' '+coordinatePair(b));
  }
 }
 function connection(a,b,projection,view){
  const controls=projection?.curve?projection.curve(a,b,{}).map(coordinatePair).join(' '):
   flatArc(view,a,b,false).map(n=>n.toFixed(1)).join(' ');
  return 'M'+coordinatePair(a)+' C'+controls+' '+coordinatePair(b);
 }
 function markSelection(el,row){
  const selected=system?row.key===system.selected.key:undefined;
  if(el.selected===selected)return;
  el.selected=selected;
  if(system)el.setAttribute('aria-pressed',String(selected));
  else el.removeAttribute('aria-pressed');
 }
 function layout(automatic=false){
  frame=0;
  if(!active())return;
  const sky=$('orbitSky'),world=$('orbitWorld'),planets=$('orbitPlanets');
  const rect=sky.getBoundingClientRect(),{width:w,height:h}=rect,small=w<600;
  if(!w||!h)return;
  if(width&&height&&(w!==width||h!==height)){
   panX*=w/width;panY*=h/height;
   tiltState.phase=null;
  }
  width=w;height=h;
  let mix=0,focus=null,restoreIndex=-1;
  if(system){
   mix=orbitSystemProgress(system,performance.now(),motion.enabled);
   if(system.back&&!mix){
    if($('orbitActions').contains(document.activeElement)||document.activeElement===$('orbitBack')||
       document.activeElement===$('orbitSingle'))restoreIndex=system.index;
    system=null;showSystem(false);
   }else{
    if(system.travel){
     const {start,from,target}=system.travel;
     const t=motion.enabled?orbitReveal(performance.now()-start,640,0):0;
     system.scale=target+(from-target)*t;
     if(!t)system.travel=null;
     else schedule();
    }
    focus=orbitSystemFrame(w,h,system.scale);
    const caption=$('orbitCaption');
    caption.classList.toggle('side',focus.side);
    caption.classList.toggle('compact',focus.compact);
    caption.style.setProperty('--radius',focus.span+'px');
    caption.style.opacity=Math.max(0,2*mix-1);
    sky.style.setProperty('--rest-opacity',Math.max(0,1-3*mix));
    sky.classList.toggle('isolated',mix>=1/3);
    if(mix!==(system.back?0:1))schedule();
   }
  }
  const view=orbitViewport(rect,panX,panY,innerWidth,innerHeight);
  zoom=limit(zoom,minimum(),maxMagnification());
  const compact=h<270,density=limit(Math.sqrt(8/(radii.length||1)),.76,1);
  const unit=limit(Math.min(w,h)*.185,compact?40:50,142)*density;
  const far=zoom<=.8;
  const songs=kind==='songs'&&groups.length>0;
  const unfold=songs?orbitReveal(zoom,.91,.74)*(1-mix):0;
  // Reducir solo las lunas cercanas. Al desplegar la galaxia cada
  // recomendación recupera su tamaño de lectura sin mover su órbita.
  const moonScale=.65+.35*(mix+unfold);
  if(songs&&planets.moonScale!==moonScale){
   planets.moonScale=moonScale;
   planets.style.setProperty('--moon-scale',moonScale);
  }
  if(songs)orbitAtmosphere(sky,planets,zoom+(1-zoom)*mix,motion);
  if(songs&&!links)loadSystems(initialWindow());
  if(!songs&&far&&groups.length&&!links)links=orbitDiscover(kind,groups);
  const extra=!songs&&far&&links?links.slice(0,compact?4:8):[];
  const rows=extra.length?groups.concat(extra):groups,space=explorer3d.enabled;
  const count=Math.min(8,groups.length);
  const widePair=w>h*1.25&&count<=2&&songs;
  const phase=widePair?(compact?0:-.17):-Math.PI/2+(songs&&count>2?.04:.23);
  const spread=songs?(groups.length>8?.09:.16)*(1-unfold):0;
  const fit=groups.length>8?Math.max(.72,1.31/outerPoint(groups.length-1)):1;
  const rx=w*(songs?(widePair?.258:small?.267:.28):small?.28:.32)*fit;
  const ry=compact?Math.min(h*.29,Math.max(4,h/2-25)):h*(songs?.294:h<400?.255:.29)*fit;
  const outer=outerRadius(),projection=space?orbitDisk(w,h,yaw,pitch,shear):flatOrbitMatrix(w,h,orbitPhase(time));
  if(motion.enabled){
   motion.move(panX,panY);
   motion.orient(yaw,pitch,zoom);
  }
  const sun=$('orbitSun'),diameter=unit*zoom;
  sun.style.width=diameter+'px';
  // Dejar espacio para el margen y la línea de texto bajo el sol.
  sun.classList.toggle('innerLabel',h<diameter+60);
  world.style.transform='translate('+panX+'px,'+panY+'px)';
  const slots=[],desired=new Set(),mounted=new Map([...planets.querySelectorAll(':scope > button')].map(el=>[+el.dataset.point,el]));
  const origin={x:0,y:0},wires=$('orbitWires');
  let added=false;
  if(groups.length&&!system)guides(wires,projection,rx*zoom,ry*zoom,outer,spread);
  const lights=motion.limited?0:motion.lightweight?2:4;
  let sunLinks='',outerLinks='';
  const expansion=orbitReveal(zoom,.76,.39);
  const inner=1.68+expansion*.14+limit((groups.length-8)/24,0,1)*.65;
  const step=(3.34+expansion*1.08-inner)/5;
  const scene={view,projection,rx:rx*zoom/fit,ry:ry*zoom/fit,phase,unfold,unit,small,compact,inner,step,focus,mix,added:false,gold:'',blue:'',trace:''};
  visibleSongs=0;
  planets.classList.toggle('galactic',!!songs&&far&&!system);
  const withArtists=!far&&w>=720&&h>=410&&groups.length<=8;
  planets.classList.toggle('withArtists',withArtists);
  rows.forEach((row,i)=>{
   if(system&&i!==system.index)return;
   const remote=i>=groups.length;
   const angle=phase+(remote?(i-groups.length+.38)*2*Math.PI/extra.length:
    songs?orbitBearing(i,groups.length):i<count?i*2*Math.PI/count:i*2.399963);
   const ring=radii[i]??(i<count ? .85+.35*i/Math.max(1,count-1):outerPoint(i));
   const radius=remote?outer:orbitLane(ring,spread);
   const depth=remote?1:Math.floor(Math.sqrt(i/8));
   const movement=planetMotion(time,i,depth,remote?extra.length:count);
   const onTrack=i<radii.length;
   const point=orbitProject(angle+movement.turn,onTrack?radius:radius*movement.radius,rx*zoom,ry*zoom,projection,onTrack?0:depth);
   if(onTrack){point.angle=angle+movement.turn;point.radius=radius}
   slots.push(point);
   // Un trazo puede cruzar la ventana aunque su portada quede fuera.
   // Reunir las curvas en dos rutas SVG y montar solo las portadas cercanas.
   const path=connection(slots[row.parent]||origin,point,projection,view);
   if(remote)outerLinks+=path;
   else sunLinks+=path;
   // El mundo conserva su desplazamiento, ángulo y zoom mientras la
   // canción se acerca al centro del espacio libre sobre el reproductor.
   if(system){
    positionBack(point,focus,mix);
    point.x-=(point.x+panX)*mix;
    point.y-=(point.y+panY)*mix;
   }
   const px=point.x,py=point.y;
   const arm=songs&&links.arms.get(i);
   const margin=arm?.length?Math.max(220,Math.max(scene.rx,scene.ry)*5*unfold):140;
   if(!system&&(px<view.left-margin||px>view.right+margin||py<view.top-margin||py>view.bottom+margin))return;
   desired.add(i);
   let el=mounted.get(i);
   if(!el){
    el=pointButton(row,i,remote?' outerSong':'');
    planets.append(el);added=true;
   }
   if(i<lights&&!remote&&motion.enabled){
    if(!el.light){
     const light=el.light=document.createElement('i');
     light.className='signalLight goldenLight';
     light.style.animationDuration=(4+i%3*.7)+'s';
     light.style.animationDelay=(-.65-i*1.27)+'s';
     world.append(light);
    }
    el.light.style.offsetPath='path("'+path+'")';
   }else if(el.light){el.light.remove();el.light=null}
   const factor=songs?(groups.length<=3?.58:.49-.055*Math.min(1,i/8)):remote?.57:.65-.15*Math.min(1,i/8);
   const baseSize=compact?21:groups.length>8?25:31;
   const minSize=songs?baseSize*(1-.40*unfold):compact&&far?22:small?29:32;
   let size=limit(unit*factor*zoom*point.gain,minSize,136);
   el.classList.toggle('systemCenter',!!system);
   if(system){
    size+=(focus.size-size)*mix;
    if(system.arm!==arm){
     system.arm=arm;
     const spot=arm?.find(s=>s.row.key===system.selected.key);
     system.extra=spot&&!spot.local?spot.row.key:null;
     system.outer=arm?.filter(s=>!s.local&&s.row.key!==system.extra).map(s=>s.row.key)||[];
     if(system.selected.from){
      system.selected=spot?.row||row;
      syncSystem();
     }
    }
    system.outerIndex=system.outer?.indexOf(system.selected.key)??-1;
    focus.layers=orbitSystemLayers(system.outer?.length||0,focus.span,system.scale);
    system.minimum=focus.layers.at(-1)?.target??.70;
    discover.hidden=!focus.layers.length;
    if(row.key===system.selected.key)positionPlay(px,py,size,false,mix);
   }
   markSelection(el,row);
   const position='translate('+px.toFixed(2)+'px,'+py.toFixed(2)+'px)';
   el.style.setProperty('--orbit-size',size.toFixed(1)+'px');
   const blur=space?coverDefocus(point.depth,px,py,(unit*zoom+size)/2):(zoom<.5 ? .4:0);
   focusCover(el,el.paint??={},blur*(1-mix));
   el.style.transform=position+' translate(-50%,-50%)';
   el.style.zIndex=String(Math.round(40+30*point.depth));
   el.style.opacity=String(1+.38*Math.min(0,point.depth)*(1-mix));
   if(el.moons&&el.moons.arm!==arm){el.moons.remove();el.moons=null;el.style.removeProperty('--label-gap')}
   const labelGap=arm?.length?drawSystem(el,arm,point,size,scene):7;
   if(system)return;
   // Acercar el título al área libre cuando la portada pasa por debajo
   // de la barra o el reproductor, sin mover la portada de su trayectoria.
   const pad=Math.min(78,w/8)+6,y=py+panY;
   el.style.setProperty('--label-shift',Math.round(limit(limit(0,view.left+pad-px,view.right-pad-px),-pad,pad))+'px');
   const hideTitle=far?songs||!remote:!row.entity&&(size<(songs?28:34)||i>=8&&zoom<1.1);
   const outside=px<view.left||px>view.right||py<view.top||py>view.bottom;
   el.classList.toggle('quietLabel',hideTitle||outside);
   const room=h/2-size/2-labelGap-(withArtists?43:21);
   const above=Math.abs(y)>room?y>0:py<0&&(arm||compact||Math.abs(px)<rx*zoom*.75);
   el.classList.toggle('above',above);
  });
  syncZoom();
  if(system){
   if(added||scene.added){loadArt(planets);sync()}
   return;
  }
  if(restoreIndex>=0)planets.querySelector('[data-point="'+restoreIndex+'"]')?.focus({preventScroll:true});
  if(songs&&groups.length>orbitWindowSize&&!pointers.size&&!automatic)updateWindow(slots);
  if(groups.length){
   wires.sun.setAttribute('d',sunLinks);
   wires.outer.setAttribute('d',outerLinks+scene.blue);
   wires.gold.setAttribute('d',scene.gold);
   if(scene.trace)wires.trace.setAttribute('d',scene.trace);
   else if(wires.trace.hasAttribute('d'))wires.trace.removeAttribute('d');
   wires.outer.style.opacity=songs?unfold*(groups.length>8?.25:.42):'';
   wires.gold.style.opacity=unfold;
   if(radii.length)drawBonds(wires,slots,projection,rx*zoom,ry*zoom,count);
  }
  for(const [i,el] of mounted)if(!desired.has(i)){el.light?.remove();el.moons?.remove();el.remove()}
  if(added||scene.added){loadArt(planets);sync()}
 }
 function syncZoom(){
  const value=system?.scale??zoom;
  const far=system?(system.travel?.target??value)<.92:zoom<=.8;
  const percentage=Math.round(value*100)+'%';
  const action=far?(system?tr('Acercar','Zoom in'):tr('Volver','Return')):tr('Descubrir','Discover');
  if($('zoomVal').textContent!==percentage)$('zoomVal').textContent=percentage;
  if(discover.textContent!==action){
   discover.innerHTML=ic(far?'restore':'sparkles')+'<span>'+action+'</span>';
   discover.title=far?(system?tr('Acercar la canción','Zoom in on song'):tr('Volver a Mi Órbita','Return to My Orbit')):tr('Descubrir afinidades','Discover similar music');
   discover.setAttribute('aria-label',discover.title);
  }
  const max=value>=(system?1:maxMagnification())-1e-5,min=value<=(system?.minimum??minimum())+1e-5;
  if($('in').disabled!==max)$('in').disabled=max;
  if($('out').disabled!==min)$('out').disabled=min;
 }
 function outerPoint(i){return 1.58+.36*Math.max(0,Math.sqrt(i)-Math.sqrt(8))}
 function outerRadius(){return outerPoint(groups.length)+.68}
 function rotating(){return explorer3d.enabled&&$('rotateMap').getAttribute('aria-pressed')==='true'}
 function schedule(){if(!frame&&active())frame=requestAnimationFrame(()=>layout())}
 function minimum(){return Math.min(.33,2/Math.sqrt(groups.length||1))}
 function scale(next,x=0,y=0){
  if(!Number.isFinite(next))return;
  if(system){
   system.travel=null;
   system.scale=limit(next,system.minimum??.38,1);
   return schedule();
  }
  next=limit(next,minimum(),maxMagnification());
  const ratio=next/zoom;
  panX=x+(panX-x)*ratio;panY=y+(panY-y)*ratio;
  zoom=next;lens=null;schedule();
 }
 function step(direction){
  const value=system?.travel?.target??system?.scale??zoom;
  const next=layerScale(0,zoomStepLevel(direction,levelFor(value),value));
  if(system)zoomSystem(next);
  else scale(next);
 }
 function center(){
  system=null;
  panX=panY=yaw=pitch=shear=time=moonTime=0;tiltState.phase=null;zoom=1;lens=null;
 }
 function reset(){if(system)return zoomSystem(1);center();schedule()}
 // El reloj del mapa se ocupa de la rampa, el tempo y el presupuesto de
 // dibujo. Esta cámara conserva su fase sin tocar la red que quedó detrás.
 const camera={
  get count(){return (system?1:groups.length)+visibleSongs},
  get area(){return width*height},
  get playing(){return !!currentSample&&isRunning()},
  get canMove(){
   return groups.length&&!pointers.size&&
    !document.activeElement?.matches('#orbitPlanets button:focus-visible');
  },
  advance(seconds,dt,amount,duration){
   moonTime+=seconds;
   if(system)return;
   const before=orbitPhase(time);
   time+=seconds;
   // El zoom manual fija el punto de regreso. Al pausar una pista se
   // conserva su encuadre mientras los planetas siguen girando.
   lens??={base:zoom,elapsed:0};
   if(amount!=null||!currentSample||lens.track!==currentSample){
    lens.track=amount==null?null:currentSample;
    zoom=personalOrbitZoom(lens,zoom,dt,amount,duration,width<=680,minimum());
   }
   if(!explorer3d.enabled)return;
   const [turn,,slope]=orbitWaves(orbitPhase(time),before);
   const base=initialTilt(height);
   yaw=(yaw+turn)%(2*Math.PI);
   pitch=advanceTilt(tiltState,base+pitch,seconds*.6)-base;
   shear=limit(shear+slope,-.22,.22);
  },
  draw(){if(!frame)layout(true)}
 };
 function activity(){if(active())idleOrbit.activity()}
 function inspect(point){
  if(system)return;
  const i=point?.orbitItem?.parent??Number(point?.dataset.point);
  const next=i>=0&&i<radii.length?i:-1;
  if(highlight!==next){highlight=next;schedule()}
 }
 function holdPoint(point){
  if(hovered===point)return;
  hovered=point;inspect(point);
 }
 root.addEventListener('focusin',e=>{
  if(e.target.matches(':focus-visible'))inspect(e.target);
  activity();
 });
 root.addEventListener('focusout',()=>queueMicrotask(()=>{
  if(!root.contains(document.activeElement))inspect(hovered);
  activity();
 }));
 function gestures(sky){
  let moved=false,twist=0,gesture,lastScroll=-Infinity,rect;
  pointers.clear();
  const pair=()=>{
   const [a,b]=pointers.values(),x=b.x-a.x,y=b.y-a.y;
   return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(x,y),angle:Math.atan2(y,x)};
  };
  function turn(dx,dy){
   if(system)return;
   const factor=Math.PI/Math.max(300,Math.min(width,height));
   if(dy)tiltState.phase=null;
   yaw=(yaw+dx*factor)%(Math.PI*2);pitch=(pitch-dy*factor)%(Math.PI*2);schedule();
  }
  function rotateBy(angle){
   if(system||!explorer3d.enabled)return;
   const diff=Math.atan2(Math.sin(angle),Math.cos(angle));
   if(twist!==null){
    twist+=diff;if(Math.abs(twist)<.12)return;
    yaw+=twist-Math.sign(twist)*.12;twist=null;
   }else yaw+=diff;
   schedule();
  }
  function zoomAt(factor,x,y){
   const r=pointers.size||gesture?(rect??=sky.getBoundingClientRect()):sky.getBoundingClientRect();
   const ratio=layerScale(0,limit(levelFor(factor),-2,2));
   scale((system?.scale??zoom)*ratio,Number.isFinite(x)?x-r.left-r.width/2:0,Number.isFinite(y)?y-r.top-r.height/2:0);
  }
  sky.onwheel=e=>{
   e.preventDefault();activity();
   if(gesture||pointers.size>1)return;
   holdPoint(null);
   const x=e.deltaX,y=e.deltaY,now=performance.now(),pixels=e.deltaMode===0;
   const pinch=e.ctrlKey||e.metaKey,unit=e.deltaMode===1?16:pixels?1:sky.clientHeight;
   const notch=Math.abs(y)>=40&&(e.wheelDeltaY?e.wheelDeltaY%120===0:Number.isInteger(y));
   const scroll=x||pixels&&(!notch||now-lastScroll<150);
   if(!system&&!pinch&&explorer3d.enabled&&(e.altKey||rotating()&&scroll&&!e.shiftKey)){
    lastScroll=now;return turn(-x*unit,-y*unit);
   }
   if(!system&&!pinch&&(e.shiftKey||scroll)){
    lastScroll=now;
    if(e.shiftKey&&!x)panX-=y*unit;
    else{panX-=x*unit;panY-=y*unit}
    return schedule();
   }
   zoomAt(Math.exp(-limit(y*unit,-140,140)*(pinch&&pixels ? .01:.0029)),e.clientX,e.clientY);
  };
  sky.oncontextmenu=sky.ondragstart=e=>e.preventDefault();
  sky.onpointerdown=e=>{
   const mouse=e.pointerType==='mouse',right=explorer3d.enabled&&mouse&&(e.button===2||e.ctrlKey);
   if(e.button!==0&&!right&&e.button!==1)return;
   if(right||e.button===1)e.preventDefault();
   if(!pointers.size)moved=false;
   const spin=explorer3d.enabled&&(right||e.button===0&&(mouse&&e.shiftKey?!rotating():rotating()));
   pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,spin});
   // Un arrastre sobre el fondo puede cruzar un control desde el primer
   // píxel. Las portadas y el sol conservan su clic hasta detectar arrastre.
   if(e.target===sky)sky.setPointerCapture(e.pointerId);
   if(!mouse)inspect(pointers.size===1?e.target.closest('[data-point]'):null);
   if(gesture)gesture.pointer=true;
   if(pointers.size>1){
    moved=true;twist=0;
    for(const id of pointers.keys())sky.setPointerCapture(id);
   }
   activity();
  };
  sky.onpointermove=e=>{
   const p=pointers.get(e.pointerId);
   if(!p){
    if(e.pointerType!=='touch')holdPoint(e.target.closest('.moonSlot,[data-point]'));
    return;
   }
   const dx=e.clientX-p.x,dy=e.clientY-p.y;
   if(!moved&&Math.hypot(dx,dy)<6)return;
   if(!moved){
    sky.setPointerCapture(e.pointerId);
    hovered=null;inspect(null);cancelClick();
    if(sky.contains(document.activeElement))document.activeElement.blur();
   }
   moved=true;
   const before=pointers.size===2&&pair();
   p.x=e.clientX;p.y=e.clientY;
   if(before){
    const after=pair();
    if(!system){panX+=after.x-before.x;panY+=after.y-before.y}
    if(before.d>24&&after.d>24)rotateBy(after.angle-before.angle);
    if(before.d>8&&after.d>8)zoomAt(after.d/before.d,after.x,after.y);
    else schedule();
   }else if(p.spin)turn(dx,dy);
   else if(!system){panX+=dx;panY+=dy;schedule()}
  };
  function release(e){
   if(!pointers.delete(e.pointerId))return;
   if(e.pointerType!=='mouse')inspect(null);
   if(!pointers.size){rect=null;if(gesture?.pointer)gesture=null;activity();if(groups.length>orbitWindowSize)schedule()}
  }
  sky.onpointerup=sky.onpointercancel=release;
  sky.onpointerleave=e=>{holdPoint(null);if(!sky.hasPointerCapture(e.pointerId))release(e)};
  sky.onlostpointercapture=e=>{if(e.target===sky)release(e)};
  // Safari puede enviar el pellizco y el giro como un solo GestureEvent.
  for(const type of ['gesturestart','gesturechange','gestureend'])sky.addEventListener(type,e=>{
   e.preventDefault();activity();
   if(type==='gesturestart'){twist=0;moved=true;gesture={scale:1,angle:0,pointer:!!pointers.size}}
   if(type==='gestureend'){gesture=rect=null;return}
   if(!gesture||gesture.pointer||pointers.size)return;
   const angle=e.rotation||0;
   rotateBy((angle-gesture.angle)*Math.PI/180);
   if(e.scale>0)zoomAt(e.scale/gesture.scale,e.clientX,e.clientY);
   gesture.angle=angle;gesture.scale=e.scale||1;
  },{passive:false});
  sky.addEventListener('click',e=>{if(moved&&e.detail){e.stopPropagation();e.preventDefault()}},true);
 }
 function releaseAll(){pointers.clear();hovered=null;inspect(null);if(active())idleOrbit.sync()}
 document.addEventListener('visibilitychange',releaseAll);
 window.addEventListener('blur',releaseAll);
 document.addEventListener('click',e=>{
  if(!active())return;
  const control=e.target.closest('#fit,#zoomVal,#in,#out');
  if(control){
   e.preventDefault();e.stopPropagation();activity();
   if(control.id==='in'||control.id==='out')step(control.id==='in'?1:-1);
   else reset();
   return;
  }
  const tab=e.target.closest('header .segmented button');
  if(tab&&tabs.includes(tab.id)){
   e.preventDefault();e.stopPropagation();selectTab(tab.id);return;
  }
  if(e.target.closest('#home,#prev,#next,#lucky,#shuffleAffinity,#restoreAffinity'))return close();
  activity();
 },true);
 for(const id of ['explore3d','rotateMap'])$(id).addEventListener('click',()=>{
  if(active()){schedule();activity()}
 });
 document.addEventListener('keydown',e=>{
  if(!active()||!overlay.hidden||!results.hidden||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.target.matches('input,textarea,select'))return;
  if(e.key==='Escape')system?returnToOrbit():close();
  else if(e.key==='0')reset();
  else if(e.key==='+'||e.key==='=')step(1);
  else if(e.key==='-')step(-1);
  else if(!system&&e.key.startsWith('Arrow')&&(root.contains(e.target)||e.target===document.body)){
   const step=e.shiftKey?90:36;
   if(e.key==='ArrowLeft')panX-=step;
   if(e.key==='ArrowRight')panX+=step;
   if(e.key==='ArrowUp')panY-=step;
   if(e.key==='ArrowDown')panY+=step;
   schedule();
  }
  else return;
  activity();e.preventDefault();e.stopImmediatePropagation();
 });
 return {open,close,showTab,played,record,liked,toggle,refresh,sync,ready,beforeLogin,songRoute,translate:()=>{links=null;refresh()},get active(){return active()}};
})();
