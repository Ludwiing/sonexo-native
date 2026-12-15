const myOrbit=(()=>{
 const root=$('orbit'),home=$('saved'),heart=$('playerHeart');
 let kind,ranked=[],groups=[],links=null,yaw=0,pitch=0,zoom=1,panX=0,panY=0,frame=0,lastPlay,previousFocus;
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
  kind=id;links=null;panX=panY=0;zoom=1;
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
  if(!active())return;
  showTab();
  const now=currentSample?.t&&(entry(currentSample)?.key||keyOf(currentSample));
  for(const node of root.querySelectorAll('[data-point]')){
   const row=node.orbitItem;
   node.classList.toggle('sounding',!!now&&(row.key===now||row.members?.some(r=>r.key===now)));
  }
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
 function open(preferred){
  if(active())return dismiss();
  kind=tabs.includes(preferred)?preferred:tabs.find(id=>$(id).getAttribute('aria-pressed')==='true')||'songs';
  dismiss();closeSearch(true);query.blur();
  previousFocus=document.activeElement;
  root.hidden=false;app.classList.add('orbitMode');
  home.setAttribute('aria-expanded','true');
  $('stage').inert=true;
  idleOrbit.sync();
  zoom=1;panX=panY=yaw=pitch=0;
  refresh();activity();
  $('orbitClose').focus({preventScroll:true});
  for(const el of [app,$('player'),$('transportDock'),$('youtubeDock')])observer.observe(el);
 }
 function close(){
  if(!active())return;
  clearTimeout(idleTimer);observer.disconnect();cancelAnimationFrame(frame);frame=0;pointers.clear();
  root.hidden=true;root.replaceChildren();app.classList.remove('orbitMode');
  home.setAttribute('aria-expanded','false');$('stage').inert=false;
  ranked=[];groups=[];links=null;syncMapTabs(graph?.disc);idleOrbit.sync();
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
  ranked=orbitRanking(profileSession.orbit,saved);
  groups=orbitGroups(kind,ranked,saved);
  links=null;
  const total=groups.length;
  const bookmarks=button('orbitSaved','bookmark',tr('Guardados','Saved'),tr('Guardados','Saved'));
  const login=button('orbitLogin','account',tr('Iniciar sesión','Sign in'),tr('Iniciar sesión','Sign in'));
  const empty=kind==='songs'?tr('Guarda una canción o dale un corazón para verla alrededor de tu sol.','Save or like a song to see it orbit your sun.'):
   tr('Guarda música para empezar a explorar esta vista.','Save music to start exploring this view.');
  root.innerHTML='<div class="orbitBar"><div><h2>'+title()+'</h2><small>'+tabName()+' · '+total+'</small></div>'+
   (ranked.length?'<div class="orbitModes">'+button('orbitPlay','play',tr('Reproducir por afinidad','Play in affinity order'),tr('Por afinidad','By affinity'))+
   button('orbitShuffle','shuffle',tr('Reproducir una ruta aleatoria entre canciones afines','Shuffle through similar songs'),tr('Ruta afín','Affinity path'))+'</div>':'')+
   (total?button('orbitList','list',tabName()):'')+
   button('orbitClose','x',tr('Volver al mapa','Back to map'))+'</div>'+
   '<div id="orbitSky"><div id="orbitWorld"><svg id="orbitWires" aria-hidden="true"></svg>'+
   '<button id="orbitSun" aria-label="'+tr('Tu sol · Centrar','Your sun · Center')+'"><span></span><b>'+tr('Tú','You')+'</b></button>'+
   '<div id="orbitPlanets"></div></div></div>'+
   (total?'<div class="orbitFooter">'+bookmarks+'<div class="orbitZoom">'+button('orbitRotate','rotate',tr('Girar al arrastrar','Drag to rotate'))+
    button('orbitOut','minus',tr('Alejar','Zoom out'))+
    '<button id="orbitFit" aria-label="'+tr('Centrar','Center')+'">100%</button>'+button('orbitIn','plus',tr('Acercar','Zoom in'))+'</div>'+
    '<button id="orbitDiscover"></button></div>':
    '<div class="orbitEmpty"><p>'+(profileSession.name?empty:tr('Inicia sesión para crear tu órbita con tus Me gusta, búsquedas y escuchas.','Sign in to build your orbit from likes, searches and plays.'))+
    '</p><div>'+bookmarks+(profileSession.name?button('orbitSearch','search',tr('Buscar música','Find music'),tr('Buscar música','Find music')):login)+'</div></div>');
  $('orbitClose').onclick=close;
  $('orbitSun').onclick=reset;
  $('orbitSaved').onclick=()=>collection('saved');
  paintSun($('orbitSun').firstChild);
  if(ranked.length){
   $('orbitPlay').onclick=()=>play(false);
   $('orbitShuffle').onclick=()=>play(true);
  }
  if(total){
   $('orbitList').onclick=()=>kind==='songs'?list():groupList();
   $('orbitFit').onclick=reset;
   $('orbitRotate').onclick=()=>$('rotateMap').click();
   $('orbitOut').onclick=()=>scale(zoom*.76);
   $('orbitIn').onclick=()=>scale(zoom/.76);
   $('orbitDiscover').onclick=()=>{
    panX=panY=0;
    scale(zoom<=.8?1:Math.min(.6,1.48/outerRadius()));
   };
  }else if(profileSession.name)$('orbitSearch').onclick=()=>{close();openMusicSearch()};
  else $('orbitLogin').onclick=()=>profilePanel();
  gestures($('orbitSky'));measure();sync();
 }
 function groupList(){
  const rows=groups.map((g,i)=>'<div class="libraryRow"><button data-group="'+i+'">'+
    (g.entity?ic(kind):picture(g.v.a))+'<span><b>'+esc(g.name)+'</b><small>'+
    (kind==='albums'?esc(g.v.artist):mixCount(g.members.length))+'</small></span>'+ic('next')+'</button></div>').join('');
  showPanel(title()+' · '+tabName(),'myOrbit','<div class="libraryPanel orbitList">'+rows+'</div>');
  const snapshot=groups;
  for(const el of panel.querySelectorAll('[data-group]'))el.onclick=()=>explore(snapshot[+el.dataset.group]);
 }
 function explore(row){
  if(kind==='songs')return detail(row);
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
 function detail(row){
  const {v,plays,searches}=row;
  showPanel(title(),'myOrbit','<div class="libraryPanel"><div class="galaxySong">'+picture(v.a)+
   '<span><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span></div><p>'+
   (row.from?tr('Afín a ','Similar to ')+esc(row.from.name):counts(plays,searches))+'</p>'+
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
 function discoveries(compact){
  const moons=new Map(),cap=compact?4:8;
  // El anillo exterior mantiene el mismo orden al cambiar de orientación.
  const likes=kind==='songs'&&groups.some(g=>g.liked);
  const rows=orbitDiscover(kind,groups,likes?cap:8);
  if(!likes)return {compact,moons,outer:rows.slice(0,cap)};
  for(const row of rows){
   if(!moons.has(row.parent))moons.set(row.parent,[]);
   moons.get(row.parent).push(row);
  }
  return {compact,moons,outer:[]};
 }
 function pointButton(row,i,extra=''){
  const el=document.createElement('button');
  el.dataset.point=i;
  el.title=row.name+' · '+(row.entity?tabName():row.v.artist);
  el.setAttribute('aria-label',el.title+(row.from&&kind==='songs'?tr(' · Afín a ',' · Similar to ')+row.from.name:''));
  el.className=(row.entity?'orbitEntity '+kind:'orbitSong')+extra;
  el.innerHTML=(row.entity?ic(kind):picture(row.v.a))+'<span class="orbitLabel">'+esc(row.name)+'</span>';
  el.orbitItem=row;
  el.onclick=()=>explore(row);
  return el;
 }
 // La cámara mueve el centro una sola vez por grupo. Las lunas comparten
 // periodo y mantienen su separación incluso al pausar la animación.
 function moonRing(rows,parent){
  const ring=document.createElement('div');
  ring.className='orbitMoons';ring.rows=rows;
  ring.style.setProperty('--period',42+parent%5*5+'s');
  for(const [i,row] of rows.entries()){
   const slot=document.createElement('div');
   slot.className='moonSlot';
   slot.style.setProperty('--phase',(i/rows.length+.09+parent*.382)+'turn');
   const moon=pointButton(row,parent+'-'+i,' orbitMoon quietLabel');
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
   // Elegir el lado libre al detener la luna, nunca en cada fotograma.
   const placeHeart=()=>{
    const box=slot.getBoundingClientRect(),sky=$('orbitSky').getBoundingClientRect();
    slot.classList.toggle('heartLeft',box.right+40>sky.right||box.left>sky.left+40&&box.right<ring.getBoundingClientRect().left);
   };
   slot.onpointerenter=placeHeart;
   slot.addEventListener('focusin',placeHeart);
   slot.append(moon,like);
   ring.append(slot);
  }
  return ring;
 }
 function layout(){
  frame=0;
  if(!active())return;
  const sky=$('orbitSky'),world=$('orbitWorld'),planets=$('orbitPlanets');
  const w=sky.clientWidth,h=sky.clientHeight,small=w<600;
  const compact=h<270,unit=limit(Math.min(w,h)*.185,compact?40:50,142);
  const far=zoom<=.8;
  if(far&&groups.length&&links?.compact!==compact)links=discoveries(compact);
  const extra=far&&links?links.outer:[],lunar=far&&links?.moons.size>0;
  const rows=extra.length?groups.concat(extra):groups,space=explorer3d.enabled;
  const count=Math.min(8,groups.length);
  const widePair=w>h*1.25&&count<=2&&kind==='songs'&&groups.some(g=>g.liked);
  const phase=widePair?(compact?0:-.17):-Math.PI/2+.23;
  // Reservar sitio para las lunas sin apartar los planetas del sol al
  // alejar la cámara. En el siguiente tramo todo vuelve a reducirse.
  const spread=lunar?Math.min(.55,.85*(1/zoom-1)):0;
  const span=limit(Math.min(w,h)*.29,55,260);
  const rx=compact?Math.min(w*.33,240):Math.max(1,Math.min(1.75,w/Math.max(1,h)))*span;
  const height=compact&&lunar?Math.max(4,h/2-40):h;
  const ry=compact?Math.min(h*.30,height):Math.max(1,Math.min(1.55,h/Math.max(1,w)))*span;
  const outer=outerRadius(),turn=space?yaw:0,tilt=space?pitch:0;
  $('orbitSun').style.width=unit*zoom+'px';
  world.style.transform='translate('+panX+'px,'+panY+'px)';
  const slots=[],desired=new Set(),mounted=new Map([...planets.querySelectorAll(':scope > button')].map(el=>[+el.dataset.point,el]));
  const origin={x:0,y:0},wires=$('orbitWires');
  let added=false;
  if(!wires.children.length){
   wires.innerHTML=[.4,.35,.24,.14].map(alpha=>'<ellipse opacity="'+alpha+'"/>').join('');
  }
  for(const [i,r] of [.86+spread,1.2+spread,1.59+spread,outer].entries()){
   const guide=wires.children[i];
   guide.setAttribute('rx',r*rx*zoom);
   guide.setAttribute('ry',Math.abs(r*ry*zoom*Math.cos(tilt)));
  }
  rows.forEach((row,i)=>{
   const remote=i>=groups.length;
   const angle=phase+(remote?((i-groups.length+.38)*2*Math.PI/extra.length):i<count?i*2*Math.PI/count:i*2.399963);
   const radius=remote?outer:spread+(i<count ? .85+.35*i/Math.max(1,count-1):1.58+.36*(Math.sqrt(i)-Math.sqrt(8)));
   const point=space?orbitProject(angle,radius,rx,ry,turn,tilt):
    {x:rx*radius*Math.cos(angle),y:ry*radius*Math.sin(angle),gain:1,depth:0};
   slots.push(point);
   const px=point.x*zoom,py=point.y*zoom;
   if(Math.abs(px+panX)>w/2+100||Math.abs(py+panY)>h/2+80)return;
   desired.add(i);
   let el=mounted.get(i);
   if(!el){
    el=pointButton(row,i,remote?' outerSong':'');
    el.wire=document.createElementNS('http://www.w3.org/2000/svg','path');
    el.wire.setAttribute('class',remote?'outerLink':'sunLink');
    wires.append(el.wire);
    planets.append(el);added=true;
   }
   const p=slots[row.parent]||origin,ax=p.x*zoom,ay=p.y*zoom;
   el.wire.setAttribute('d','M'+ax+' '+ay+' Q'+((ax+px)*.5-(py-ay)*.14)+' '+((ay+py)*.5+(px-ax)*.14)+' '+px+' '+py);
   const moons=lunar&&links.moons.get(i);
   const size=limit(unit*(remote ? .57:.65-.15*Math.min(1,i/8))*zoom*point.gain,compact&&far?22:small?29:32,136);
   const position='translate('+px.toFixed(2)+'px,'+py.toFixed(2)+'px)';
   el.style.width=size.toFixed(1)+'px';
   el.style.transform=position+' translate(-50%,-50%)';
   el.style.zIndex=String(Math.round(40+30*point.depth));
   el.style.opacity=String(1+.38*Math.min(0,point.depth));
   if(el.moons&&el.moons.rows!==moons){el.moons.remove();el.moons=null;el.style.removeProperty('--label-gap')}
   if(moons){
    if(!el.moons){
     el.moons=moonRing(moons,i);
     el.after(el.moons);added=true;
    }
    const diameter=Math.max(compact?11:14,size*.44);
    const radius=size*(groups.length<=3||moons.length>4?1.46:1.12);
    el.moons.style.transform=position;
    el.moons.style.zIndex=el.style.zIndex;
    el.moons.style.setProperty('--moon-size',diameter.toFixed(1)+'px');
    el.moons.style.setProperty('--radius',radius.toFixed(1)+'px');
    el.style.setProperty('--label-gap',Math.round(radius+(diameter-size)/2+7)+'px');
   }
   const room=w/2-Math.min(66,w/8)-6;
   el.style.setProperty('--label-shift',limit(limit(0,-room-px-panX,room-px-panX),-26,26)+'px');
   const hideTitle=far?!remote&&(!moons||compact||groups.length>4):!row.entity&&(size<34||i>=8&&zoom<1.1);
   el.classList.toggle('quietLabel',hideTitle);
   el.classList.toggle('above',py<0&&(moons||compact||Math.abs(px)<rx*zoom*.75));
  });
  for(const [i,el] of mounted)if(!desired.has(i)){el.wire.remove();el.moons?.remove();el.remove()}
  if(groups.length){
   const percentage=Math.round(zoom*100)+'%',action=far?tr('Volver','Return'):tr('Descubrir','Discover');
   if($('orbitFit').textContent!==percentage)$('orbitFit').textContent=percentage;
   if($('orbitDiscover').textContent!==action)$('orbitDiscover').textContent=action;
   $('orbitIn').disabled=zoom>=4;$('orbitOut').disabled=zoom<=minimum();
   $('orbitRotate').hidden=!space;
   $('orbitRotate').setAttribute('aria-pressed',String(rotating()));
  }
  if(added){loadArt(planets);sync()}
 }
 function outerRadius(){return 2.26+.36*Math.max(0,Math.sqrt(groups.length)-Math.sqrt(8))}
 function rotating(){return explorer3d.enabled&&$('rotateMap').getAttribute('aria-pressed')==='true'}
 function schedule(){if(!frame&&active())frame=requestAnimationFrame(layout)}
 function minimum(){return Math.min(.33,2/Math.sqrt(groups.length||1))}
 function scale(next,x=0,y=0){
  next=limit(next,minimum(),4);
  panX=x+(panX-x)*next/zoom;panY=y+(panY-y)*next/zoom;zoom=next;schedule();
 }
 function reset(){panX=panY=yaw=pitch=0;scale(1)}
 const pointers=new Map();
 let idleTimer,lastTick=0;
 function activity(){
  clearTimeout(idleTimer);lastTick=0;
  if(active()&&groups.length&&!document.hidden&&motion.enabled&&explorer3d.enabled){
   idleTimer=setTimeout(drift,5000);
  }
 }
 function drift(){
  if(!active()||!groups.length||document.hidden||!motion.enabled||!explorer3d.enabled)return;
  if(pointers.size||!overlay.hidden||!results.hidden||root.querySelector('#orbitPlanets button:is(:hover,:focus-visible),.moonSlot:hover'))return activity();
  const now=performance.now(),dt=lastTick?Math.min(140,now-lastTick):0;
  lastTick=now;
  yaw=(yaw+dt*.000074)%(2*Math.PI);
  schedule();
  idleTimer=setTimeout(drift,groups.length>80?95:50);
 }
 function gestures(sky){
  let moved=false,twist=0,gesture,lastScroll=-Infinity;
  pointers.clear();
  const pair=()=>{
   const [a,b]=pointers.values(),x=b.x-a.x,y=b.y-a.y;
   return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(x,y),angle:Math.atan2(y,x)};
  };
  function turn(dx,dy){
   const factor=Math.PI/Math.max(300,Math.min(sky.clientWidth,sky.clientHeight));
   yaw=(yaw+dx*factor)%(Math.PI*2);pitch=(pitch-dy*factor)%(Math.PI*2);schedule();
  }
  function rotateBy(angle){
   if(!explorer3d.enabled)return;
   const diff=Math.atan2(Math.sin(angle),Math.cos(angle));
   if(twist!==null){
    twist+=diff;if(Math.abs(twist)<.12)return;
    yaw+=twist-Math.sign(twist)*.12;twist=null;
   }else yaw+=diff;
   schedule();
  }
  function zoomAt(factor,x,y){
   const r=sky.getBoundingClientRect();
   scale(zoom*factor,x-r.left-r.width/2,y-r.top-r.height/2);
  }
  sky.onwheel=e=>{
   e.preventDefault();activity();
   if(gesture||pointers.size>1)return;
   const x=e.deltaX,y=e.deltaY,now=performance.now(),pixels=e.deltaMode===0;
   const pinch=e.ctrlKey||e.metaKey,unit=e.deltaMode===1?16:pixels?1:sky.clientHeight;
   const notch=Math.abs(y)>=40&&(e.wheelDeltaY?e.wheelDeltaY%120===0:Number.isInteger(y));
   const scroll=x||pixels&&(!notch||now-lastScroll<150);
   if(!pinch&&explorer3d.enabled&&(e.altKey||rotating()&&scroll&&!e.shiftKey)){
    lastScroll=now;return turn(-x*unit,-y*unit);
   }
   if(!pinch&&(e.shiftKey||scroll)){
    lastScroll=now;
    if(e.shiftKey&&!x)panX-=y*unit;
    else{panX-=x*unit;panY-=y*unit}
    return schedule();
   }
   zoomAt(Math.exp(-limit(y*unit,-140,140)*(pinch&&pixels ? .01:.0029)),e.clientX,e.clientY);
  };
  sky.oncontextmenu=sky.ondragstart=e=>e.preventDefault();
  sky.onpointerdown=e=>{
   const right=e.button===2||e.pointerType==='mouse'&&e.ctrlKey;
   if(e.button!==0&&!right&&e.button!==1)return;
   if(right||e.button===1)e.preventDefault();
   if(!pointers.size)moved=false;
   const spin=explorer3d.enabled&&(right||e.button===0&&(e.shiftKey?!rotating():rotating()));
   pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,spin});
   if(gesture)gesture.pointer=true;
   if(pointers.size>1){
    moved=true;twist=0;
    for(const id of pointers.keys())sky.setPointerCapture(id);
   }
   activity();
  };
  sky.onpointermove=e=>{
   const p=pointers.get(e.pointerId);if(!p)return;
   const dx=e.clientX-p.x,dy=e.clientY-p.y;
   if(!moved&&Math.hypot(dx,dy)<6)return;
   if(!moved)sky.setPointerCapture(e.pointerId);
   moved=true;
   const before=pointers.size===2&&pair();
   p.x=e.clientX;p.y=e.clientY;
   if(before){
    const after=pair();
    panX+=after.x-before.x;panY+=after.y-before.y;
    if(before.d>24&&after.d>24)rotateBy(after.angle-before.angle);
    if(before.d>8&&after.d>8)zoomAt(after.d/before.d,after.x,after.y);
    else schedule();
   }else if(p.spin)turn(dx,dy);
   else{panX+=dx;panY+=dy;schedule()}
  };
  function release(e){
   if(!pointers.delete(e.pointerId))return;
   if(!pointers.size)activity();
  }
  sky.onpointerup=sky.onpointercancel=sky.onpointerleave=release;
  sky.onlostpointercapture=e=>{if(e.target===sky)release(e)};
  // Safari puede enviar el pellizco y el giro como un solo GestureEvent.
  for(const type of ['gesturestart','gesturechange','gestureend'])sky.addEventListener(type,e=>{
   e.preventDefault();activity();
   if(type==='gesturestart'){twist=0;moved=true;gesture={scale:1,angle:0,pointer:!!pointers.size}}
   if(type==='gestureend'){gesture=null;return}
   if(!gesture||gesture.pointer||pointers.size)return;
   const angle=e.rotation||0;
   rotateBy((angle-gesture.angle)*Math.PI/180);
   if(e.scale>0)zoomAt(e.scale/gesture.scale,e.clientX,e.clientY);
   gesture.angle=angle;gesture.scale=e.scale||1;
  },{passive:false});
  sky.addEventListener('click',e=>{if(moved&&e.detail){e.stopPropagation();e.preventDefault()}},true);
 }
 document.addEventListener('visibilitychange',()=>{pointers.clear();activity()});
 window.addEventListener('blur',()=>pointers.clear());
 document.addEventListener('click',e=>{
  if(!active())return;
  if(e.target.closest('#fit')){
   e.preventDefault();e.stopPropagation();reset();activity();return;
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
  if(!active()||!overlay.hidden||!results.hidden||e.target.matches('input,textarea,select'))return;
  if(e.key==='Escape')close();
  else if(e.key==='0')reset();
  else if(e.key==='+'||e.key==='=')scale(zoom/.76);
  else if(e.key==='-')scale(zoom*.76);
  else return;
  activity();e.preventDefault();e.stopImmediatePropagation();
 });
 return {open,close,showTab,played,record,liked,toggle,refresh,sync,ready,beforeLogin,translate:()=>{links=null;refresh()},get active(){return active()}};
})();
