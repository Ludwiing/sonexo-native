// Cada pestaña presenta su propia red y conserva la cola del oyente.
const groupKinds=['genres','artists'];
function groupTitle(kind){
 return kind==='genres'?tr('Géneros','Genres'):tr('Artistas','Artists');
}
function groupHeading(kind){
 return kind==='genres'?tr('Géneros afines','Related genres'):tr('Artistas afines','Related artists');
}
function groupLabel(kind,name){
 return kind==='genres'?musicTerm(name):name;
}
function syncMapTabs(disc){
 const selection=mapSelection(),group=graph.atlas||selection?.group;
 $('albums').setAttribute('aria-pressed',String(!group&&!cur.t&&!disc));
 $('songs').setAttribute('aria-pressed',String(!group&&(!!cur.t||disc)));
 for(const kind of groupKinds){
  const button=$(kind),on=group&&mode===kind,title=groupTitle(kind);
  const label=title;
  button.querySelector('.tabValue').textContent=label;
  button.setAttribute('aria-pressed',String(!!on));
  button.title=on&&graph.atlas?title+' · '+graph.atlas.node.name:groupHeading(kind);
  if(on&&graph.atlas?.node.key&&!graph.atlas.step.week&&!networkReference(kind)){
   button.title+=' · '+(kind==='artists'?tr('Ver el top 3 de Billboard','Show Billboard top 3'):
    tr('Ver todos los géneros','Show all genres'));
  }
  button.setAttribute('aria-label',on?button.title:title);
 }
 const current=document.querySelector('header .segmented [aria-pressed=true]');
 $('mobileMapLabel').textContent=current.textContent;
 const reset=$('restoreAffinity');
 reset.hidden=!selection;
 reset.title=selection?.restore?tr('Restaurar afinidad','Restore affinity'):tr('Quitar filtro','Clear filter');
 reset.setAttribute('aria-label',reset.title);
}
function showAffinityGroup(seed,kind,group){
 if(cur!==seed||!group?.matches.length)return;
 if(duringMix()){notify(tr('Espera a que termine el fundido.','Wait for the crossfade to finish.'));return}
 const origin=trail[at]?.origin;
 const rows=group.matches.slice(0,8).map(m=>origin&&keyOf(m.v)===keyOf(origin)?{...m,origin:true}:m);
 dismiss();++renderId;loopMotion.release();
 pushMapStep(seed,false,origin);
 mode=kind;active=rows;suggestionCache=null;
 trail[at].selection={weights,mode,active,group:{key:group.key,name:group.name}};
 level=tx=ty=0;
 draw();
 const count=graph.bands[0].length;
 notify(groupLabel(kind,group.name)+' · '+count+(count===1?tr(' conexión',' connection'):tr(' conexiones',' connections')));
}
// La edición incluida coincide con las tres fichas iniciales. La fecha se
// conserva incluso cuando no se puede consultar la lista desde el servidor.
const artistListURL='https://www.billboard.com/charts/artist-100/';
let artistWeek,checkingWeek;
function initialWeek(){
 return {source:artistListURL,date:'2026-12-12',artists:chartArtists.map(a=>a.artist),snapshot:true};
}
function validWeek(row){
 return row?.source===artistListURL&&/^\d{4}-\d\d-\d\d$/.test(row.date)&&Number.isFinite(Date.parse(row.date))&&
  row.date>='2026-12-12'&&Array.isArray(row.artists)&&row.artists.length===3&&
  row.artists.every(s=>typeof s==='string'&&s.trim().length&&s.length<=160)&&new Set(row.artists.map(clean)).size===3;
}
async function checkArtistWeek(step){
 const endpoint=location.hostname.endsWith('.chatgpt.site')?'https://sonexo-music.vercel.app/api/artists':'./api/artists';
 try{
  checkingWeek??=fetch(endpoint,{credentials:'omit',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():null);
  const data=await checkingWeek;
  if(!validWeek(data)||data.date<artistWeek.date)return;
  const changed=data.date!==step.week.date||data.artists.join('|')!==step.week.artists.join('|');
  artistWeek=data;
  if(!changed){
   if(trail[at]?.atlas===step){
    step.week=data;
    const badge=$('artistWeek');
    if(badge)badge.textContent=weekLabel(step);
   }
   return;
  }
  const current=()=>trail[at]?.atlas===step&&!tx&&!ty&&!level&&overlay.hidden&&results.hidden;
  if(!current())return;
  const name=data.artists[step.rank];
  if(!graph.atlas.net.list.some(n=>n.key===clean(name)))await searchApple(name,()=>!current());
  if(!current()||!musicNetwork('artists').list.some(n=>n.key===clean(name)))return;
  Object.assign(step,{week:data,key:clean(name)});
  draw(false);
 }catch{checkingWeek=null}
}
function networkReference(kind){
 // El reproductor puede avanzar en una cola o sonar desde otro mapa.
 const song=currentSample?.t&&isRunning()?currentSample:
  cur.t&&!trail[at]?.suggested?cur:null;
 const atlas=graph?.atlas;
 // Una segunda pulsación abre el índice solo si ya se ve esa canción.
 if(atlas?.kind===kind&&atlas.step.reference?.id===song?.id)return null;
 return song;
}
function enterNetwork(kind,key,rank=0,expand=kind==='artists'&&!!key,selectedTrack=null){
 if(!groupKinds.includes(kind)||!cur)return;
 if(duringMix()){notify(tr('Espera a que termine el fundido.','Wait for the crossfade to finish.'));return}
 for(const a of chartArtists)addAlbum(a);
 cancelClick();dismiss();closeSearch(true);query.blur();
 ++renderId;opening=null;loopMotion.release();
 artistWeek??=initialWeek();
 // Las búsquedas, las ramas del mapa y el top 3 eligen su propio nodo.
 const reference=key===undefined?networkReference(kind):selectedTrack;
 const ranked=kind==='artists'&&!key&&!reference;
 const step={kind,key:key||'',reference,expand};
 if(ranked){
  const week=artistWeek,who=week.artists[rank];
  Object.assign(step,{rank,week,key:clean(who)});
 }
 pushMapStep(cur,false,null);
 trail[at].atlas=step;
 mode=kind;level=tx=ty=0;suggestionCache=null;
 draw();
 if(step.week)checkArtistWeek(step);
 if(reference&&kind==='genres'&&!step.key)notify(tr('Sin género identificado. Explora todas las familias.','No genre identified. Explore all genres.'));
}
function weekLabel(step){
 const date=new Date(step.week.date+'T12:00:00Z').toLocaleDateString(tr('es-DO','en-US'),{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 return '#'+(step.rank+1)+' Billboard Artist 100 · '+date+(step.week.snapshot?tr(' · archivo',' · archive'):'');
}
// El mapa conserva la canción del oyente. Las entidades de navegación tienen
// claves propias para que no lleguen al reproductor ni se guarden como pistas.
function networkValue(kind,node){
 const v=node.tracks[0],id=kind+'|'+node.key;
 const artist=kind==='genres'&&!node.tracks.length?tr('Explorar género','Explore genre'):networkTrackCount(node.tracks.length);
 return {id,key:id,node,title:node.name,t:'',artist,
  a:v?.a||{id,title:node.name,artist:'',tags:[],tracks:[]}};
}
function networkLink(kind,link){
 return {v:networkValue(kind,link.node),score:link.score,relation:link.label,reasons:[link.label],
  criteria:link.criteria||[],starEligible:!!link.starEligible,linked:true};
}
function buildNetwork(step,w,h){
 const {kind}=step,net=musicNetwork(kind,step.reference);
 let node=step.key?net.list.find(n=>n.key===step.key):net.focus;
 if(node)step.key=node.key;
 if(kind==='artists'&&!node){
  const week=initialWeek();
  node=net.list.find(n=>n.key===clean(week.artists[step.rank??0]))||net.list[0];
  Object.assign(step,{key:node.key,week,rank:week.artists.findIndex(n=>clean(n)===node.key)});
  if(step.rank<0)delete step.week;
 }
 if(!node)node={key:'',name:groupTitle(kind),tracks:[...new Set(net.roots.flatMap(n=>n.tracks))]};
 if(kind==='artists'&&step.expand){
  step.hits??=artistTreeSongs(node);
  if(step.hits.length)return artistTreeMap({kind,net,node,step,more:[]},w,h);
 }
 const children=node.key?net.neighbors(node):net.roots.map(n=>({node:n,score:20,label:tr('Familia','Family')}));
 const rows=children.map(c=>networkLink(kind,c));
 const g=geometry(w,h,rows.length),root=networkValue(kind,node);
 const view=chartRoot(g,root,rows,w,h);
 view.g=g;
 view.atlas={kind,net,node,step,more:rows.slice(view.records.length)};
 return view;
}
function extendNetwork(view){
 if(view.artistTree)return extendArtistTree(view);
 const {atlas,records,w,h}=view,{net,kind}=atlas;
 const depth=view.depth+1,indices=[],levelSpots=branchSlots(w,h,depth);
 // Completar antes los hermanos de la raíz que no cabían en la pantalla.
 // A continuación abrir una generación por vez, sin ciclos ni duplicados.
 const queue=atlas.more.splice(0).map(row=>({row,parent:-1}));
 for(const index of view.bands[depth-1]){
  if(kind==='artists')continue;
  const origin=records[index].v.node;
  for(const link of net.neighbors(origin)){
   if(!view.shown.has(kind+'|'+link.node.key))queue.push({row:networkLink(kind,link),parent:index});
  }
 }
 for(const {row,parent} of queue){
  if(view.shown.has(row.v.key))continue;
  if(!levelSpots.length){
   if(parent===-1)atlas.more.push(row);
   continue;
  }
  const from=projectPoint(view,parent<0?view.center:records[parent],depth);
  const d=p=>Math.hypot(p.x-from.x,p.y-from.y);
  let k=0;
  for(let j=1;j<levelSpots.length;j++)if(d(levelSpots[j])<d(levelSpots[k]))k=j;
  const [slot]=levelSpots.splice(k,1);
  view.shown.set(row.v.key,depth);
  indices.push(records.length);
  records.push({...slot,...row,parent});
 }
 if(!indices.length)return indices;
 view.bands.push(indices);view.leaders.push(weightBand(view,indices));view.depth=depth;
 return indices;
}
function networkArt(kind,v){
 if(kind==='artists')return picture(v.a);
 // Un espectro determinista distinto para cada familia. SVG minúsculo,
 // sin simulación ni filtros por fotograma.
 let seed=18;
 for(const c of v.key)seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
 const hue=v.node.key?seed%360:348;
 let wave='';
 for(let i=-7;i<=7;i++){
  const size=3+(1-Math.abs(i)/8)*21*(.6+.4*Math.cos(i*.94+seed%8));
  wave+='M'+(50+4*i)+' '+(50-size).toFixed(1)+'v'+(2*size).toFixed(1);
 }
 return '<span class="art spectrum" aria-hidden="true" style="--tone:'+hue+'"><svg viewBox="0 0 100 100" fill="none" stroke="currentColor"><circle cx="50" cy="50" r="43" opacity=".24"/><path d="'+wave+'" stroke-width="2.5" stroke-linecap="round"/></svg></span>';
}
function networkBox(i,x,y,size,width){
 const center=i<0,p=graph.records[i],v=center?graph.root:p.v,{kind,step}=graph.atlas;
 const subtitle=graph.artistTree?artistTreeLabel(step.hits):v.artist;
 const label=center?subtitle:kind==='artists'?Math.round(p.score*100/24)+tr('% de afinidad','% affinity'):p.relation;
 const badge=center&&step.week?'<a id="artistWeek" class="chartBadge" href="'+artistListURL+'" target="_blank" rel="noopener noreferrer">'+esc(weekLabel(step))+'</a>':'';
 const more=step.week?'<button class="icon" id="nextChartArtist" aria-label="'+tr('Siguiente del top 3','Next top 3 artist')+'">'+ic('next')+'</button>':'';
 const toggle=kind==='artists'?'<button class="chip" id="showArtistTree">'+(graph.artistTree?groupHeading(kind):'Top 10')+'</button>':'';
 const action='<div class="focus-actions">'+toggle+'<button class="chip" id="openEntityTracks">'+ic('music')+tr('Canciones','Songs')+'</button>'+more+'</div>';
 return '<div class="node entity '+(center?'center':'')+'" data-i="'+i+'" style="--s:'+size+'px;--lw:'+width+'px;left:'+x+'px;top:'+y+'px;--delay:'+((i+1)%9*18)+'ms"><div class="unit">'+badge+
  '<button class="coverlink" aria-label="'+esc(v.title+' · '+label)+'">'+networkArt(kind,v)+'<span class="label"><strong>'+esc(v.title)+'</strong><span>'+esc(label)+'</span></span></button>'+
  (center?action:'')+'</div></div>';
}
function bindNetworkActions(atlas){
 const {step,node,kind}=atlas;
 if(kind==='artists'){
  $('showArtistTree').onclick=()=>enterNetwork(kind,node.key,0,!graph.artistTree,step.reference);
  if(step.expand)loadArtistTree(atlas);
 }else if(node.key&&!node.tracks.length){
  lookupGenre(atlas);
 }
 $('openEntityTracks').onclick=openNetworkTracks;
 if(step.week)$('nextChartArtist').onclick=()=>enterNetwork('artists','',(step.rank+1)%3);
}
function networkDetails(view,p,source){
 const artist=view.atlas.kind==='artists';
 return {affinity:artist?Math.round(100*p.score/24)+tr('% de afinidad musical','% musical affinity'):p.relation,
  context:(artist?p.relation+' · ':'')+tr('Con «','With “')+source.title+tr('»','”'),album:''};
}
function inspectArtistMatch(p){
 const {node,net}=graph.atlas;
 const picks=net.neighbors(node).filter(row=>row.node!==p.v.node&&row.score<=p.score).slice(0,5);
 const body='<div class="instructions"><p>'+esc(node.name)+'</p><h3>'+esc(p.v.title)+' · '+Math.round(100*p.score/24)+'%</h3><p>'+esc(p.relation)+'</p>'+
  '<p>'+tr('Se comparan hasta seis canciones por artista, en ambos sentidos.','Up to six tracks per artist are compared in both directions.')+'</p>'+
  '<button class="primary" id="followBest">'+tr('Explorar artista','Explore artist')+'</button></div>'+
  picks.map(({node,score},i)=>'<button class="result" data-artist-index="'+i+'">'+picture(node.tracks[0].a)+'<span class="desc"><b>'+esc(node.name)+'</b></span>'+Math.round(100*score/24)+'%</button>').join('');
 showPanel(groupHeading('artists'),'star',body);loadArt(panel);
 $('followBest').onclick=()=>enterNetwork('artists',p.v.node.key);
 panel.querySelectorAll('[data-artist-index]').forEach(el=>el.onclick=()=>enterNetwork('artists',picks[+el.dataset.artistIndex].node.key));
}
for(const kind of groupKinds)$(kind).onclick=()=>enterNetwork(kind);
