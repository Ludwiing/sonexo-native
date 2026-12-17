// Una miniatura guarda solo la posición de las portadas y la rama dorada.
// Los datos para abrir o compartir la galaxia siguen siendo independientes.
const galaxyCards=(()=>{
 const count=n=>n+tr(n===1?' conexión':' conexiones',n===1?' connection':' connections');
 const titles=[
  ['Eclipse de neón','Neon Eclipse'],['Órbita de cristal','Crystal Orbit'],
  ['Satélites de invierno','Winter Satellites'],['Ecos de Andrómeda','Echoes of Andromeda'],
  ['Nebulosa de ámbar','Amber Nebula'],['Aurora carmesí','Crimson Aurora'],
  ['Polvo de luna','Moondust'],['Constelación violeta','Violet Constellation'],
  ['Marea de estrellas','Stellar Tide'],['El lado azul de Marte','The Blue Side of Mars'],
  ['Sol de medianoche','Midnight Sun'],['Horizonte de Orión','Orion Horizon']
 ];
 function suggestion(data,list){
  let seed=0;
  for(const ch of JSON.stringify(data))seed=(Math.imul(seed,31)+ch.codePointAt(0))>>>0;
  const used=new Set(list.map(x=>x.title));
  for(let i=0;i<=list.length;i++){
   const name=tr(...titles[(seed+i)%titles.length]);
   const label=name+(i>=titles.length?' '+(1+Math.floor(i/titles.length)):'');
   if(!used.has(label))return label;
  }
 }
 function records(){
  const maps=read('galaxies');
  return Array.isArray(maps)?maps.filter(m=>typeof m?.title==='string'&&galaxies.valid(m.data)):[];
 }
 function capture(){
  const edges=graph.records.filter(p=>p.depth===0&&p.v.t).slice(0,8);
  const lead=edges.indexOf(graph.records[graph.leaders[0]])+1;
  const centers=[graph.centerEl,...edges.map(p=>p.el)].map(el=>{
   const rect=el?.querySelector('.coverlink .art')?.getBoundingClientRect();
   return rect?.width?[rect.left+rect.width/2,rect.top+rect.height/2]:null;
  });
  if(centers.some(p=>!p))return {lead};
  // Ajustar la primera órbita al encuadre sin cambiar el orden de los nodos.
  const [cx,cy]=centers[0];
  const dx=Math.max(1,...centers.map(([x])=>Math.abs(x-cx)));
  const dy=Math.max(1,...centers.map(([,y])=>Math.abs(y-cy)));
  const points=centers.map(([x,y])=>[Math.round(120+97*(x-cx)/dx),Math.round(76+54*(y-cy)/dy)]);
  return {points,lead};
 }
 function art(track){
  const a=byId.get(track[0]);
  if(a)return artSources(a)[0];
  if(track[5])return 'https://'+track[5];
 }
 function preview({data,layout}){
  const [root,edges]=data,tracks=[root,...edges.map(e=>e[0])];
  const {points,lead}=galaxyLayout(data,layout);
  const lines=edges.map((edge,i)=>{
   if(!edge[5])return '';
   return '<path d="'+galaxyCurve(points[0],points[i+1])+
    '" stroke="'+(lead===i+1?'#ffd372':'var(--red)')+'" stroke-width="'+(lead===i+1?4:2.5)+'"/>';
  }).join('');
  const covers=tracks.map((track,i)=>{
   const [x,y]=points[i],url=art(track),hue=(track[1].codePointAt(0)*27+i*59)%360;
   return '<span class="miniCover'+(!i?' core':lead===i?' lead':'')+'" style="left:'+x/2.4+'%;top:'+y/1.52+'%;--hue:'+hue+'">'+
    (url?'<img loading="lazy" decoding="async" alt="" referrerpolicy="no-referrer" src="'+esc(url)+'">':'')+'</span>';
  }).join('');
  return '<span class="galaxyShot" aria-hidden="true"><svg viewBox="0 0 240 152" fill="none">'+
    '<ellipse cx="120" cy="76" rx="97" ry="54" stroke="#fff3" stroke-dasharray="3 4"/>'+lines+'</svg>'+covers+'</span>';
 }
 function maps(compact=false,remove=false){
  const list=records();
  const label=tr('Mis galaxias','My galaxies');
  const empty=tr('Guarda un mapa desde Compartir, junto al marcador de la canción.','Save a map with Share next to the song bookmark.');
  return '<div class="shelfTitle"><b>'+label+'</b><span>'+list.length+'</span></div>'+
   (!list.length?'<p class="shelfEmpty">'+empty+'</p>':'<div class="galaxyGrid'+(compact?' scrollCards':'')+'">'+
    list.slice(0,compact?6:list.length).map((map,i)=>{
     const [root,edges]=map.data;
     const artist=root[2]||byId.get(root[0])?.artist||'';
     return '<div class="galaxyCard"><button class="openMap" data-open-map="'+i+'">'+preview(map)+
      '<span class="mapText"><b>'+esc(map.title)+'</b><small>'+esc(root[1]+' · '+artist)+'</small></span></button>'+
      '<div class="mapFoot"><span>'+count(edges.length)+'</span><button class="icon" data-edit-map="'+i+'" aria-label="'+tr('Renombrar ','Rename ')+esc(map.title)+'">'+ic('edit')+'</button>'+
      (remove?'<button class="icon" data-remove-map="'+i+'" aria-label="'+tr('Quitar ','Remove ')+esc(map.title)+'">'+ic('x')+'</button>':'')+
      '</div></div>';
    }).join('')+'</div>');
 }
 function libraryRows(){
  return savedLibraryRows(profileSession.name?profileSession.orbit:[],saved);
 }
 let tracks=[];
 function songs(){

  tracks=libraryRows().filter(r=>r.v.t).map(r=>r.v);
  return '<div class="shelfTitle"><b>'+tr('Canciones guardadas','Saved songs')+'</b><span>'+tracks.length+'</span>'+(tracks.length>8?'<button class="smallLink" data-all-saved>'+tr('Ver todas','View all')+'</button>':'')+'</div>'+
   (tracks.length?'<div class="savedStrip">'+tracks.slice(0,8).map((v,i)=>
    '<button data-library-song="'+i+'">'+picture(v.a)+'<span class="desc"><b>'+esc(v.title)+'</b><small>'+esc(v.artist)+'</small></span></button>'
   ).join('')+'</div>':'<p class="shelfEmpty">'+tr('Toca el corazón o el marcador para guardar una canción.','Tap the heart or bookmark to save a song.')+'</p>');
 }
 function overview(){
  return '<section class="musicShelf">'+songs()+maps(true)+
   '<button class="smallLink" data-all-saved>'+tr('Ver todos los guardados','View all saved items')+ic('next')+'</button></section>';
 }
 function edit(index,back){
  const list=records(),map=list[index];
  if(!map)return;
  showPanel(tr('Renombrar galaxia','Rename galaxy'),'edit','<div class="libraryPanel">'+preview(map)+
   '<form id="renameGalaxy"><label>'+tr('Nombre de la galaxia','Galaxy name')+
   '<input name="title" maxlength="80" required value="'+esc(map.title)+'"></label>'+
   '<button class="primary" type="submit">'+tr('Guardar cambios','Save changes')+'</button>'+
   '<button type="button" id="cancelRename">'+tr('Cancelar','Cancel')+'</button></form></div>');
  bindImages();
  const form=$('renameGalaxy');
  $('cancelRename').onclick=back;
  form.onsubmit=async e=>{
   e.preventDefault();
   const title=form.elements.title.value.trim();
   if(!title){form.elements.title.focus();return}
   const ok=save('galaxies',list.map((row,i)=>index===i?{...row,title}:row));
   if(!ok)return notify(tr('No se pudo guardar el nombre.','Could not save the name.'));
   back();
   await profileSession.flush();
  };
 }
 function bindImages(){
  for(const image of panel.querySelectorAll('.miniCover img'))image.onerror=()=>image.remove();
 }
 function bind(back){
  bindImages();
  const list=records();
  for(const el of panel.querySelectorAll('[data-open-map]'))el.onclick=()=>galaxies.open(list[+el.dataset.openMap].data);
  for(const el of panel.querySelectorAll('[data-library-song]'))el.onclick=()=>go(tracks[+el.dataset.librarySong]);
  for(const el of panel.querySelectorAll('[data-edit-map]'))el.onclick=()=>edit(+el.dataset.editMap,back);
  for(const el of panel.querySelectorAll('[data-remove-map]'))el.onclick=()=>{
   if(save('galaxies',list.filter((_,i)=>i!==+el.dataset.removeMap)))back();
  };
  for(const el of panel.querySelectorAll('[data-all-saved]'))el.onclick=()=>collection('saved');
 }
 return {libraryRows,capture,suggestion,maps,overview,bind,bindImages,preview,records,songs};
})();
