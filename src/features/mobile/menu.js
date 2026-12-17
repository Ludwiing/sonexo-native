// También conservar el campo al estrechar la ventana con una búsqueda abierta.
function showSearchField(){
 const header=document.querySelector('header');
 header.classList.add('finding');
 $('cancelFind').setAttribute('aria-label',tr('Cancelar','Cancel'));
 fitSearchViewport(header);
}
// En iOS y Android el teclado puede reducir solo el área visible. Mover
// el buscador, sin redimensionar el mapa en cada paso de la animación.
function fitSearchViewport(header){
 const viewport=window.visualViewport;
 if(!viewport)return;
 const height=viewport.height;
 const bottom=Math.max(0,window.innerHeight-height-viewport.offsetTop);
 header.style.setProperty('--visible-height',Math.round(height)+'px');
 header.style.setProperty('--keyboard',Math.round(bottom)+'px');
 header.classList.toggle('shortSearch',height<340);
}
if(window.visualViewport){
 const header=document.querySelector('header');
 const resizeSearch=()=>{if(header.classList.contains('finding'))fitSearchViewport(header)};
 window.visualViewport.addEventListener('resize',resizeSearch);
 window.visualViewport.addEventListener('scroll',resizeSearch);
}
query.addEventListener('focus',showSearchField);
function openMusicSearch(){
 showSearchField();
 query.focus({preventScroll:true});
 if(results.hidden)search();
}
$('mobileSearch').onclick=openMusicSearch;
function dismissMusicSearch(clear=false){
 closeSearch(clear);query.blur();$('mobileSearch').focus({preventScroll:true});
}
$('cancelFind').onclick=()=>dismissMusicSearch(true);
// El fondo táctil pertenece al buscador. Cerrarlo al completar el toque
// evita que la misma pulsación alcance una portada o el zoom del mapa.
$('searchZone').addEventListener('click',ev=>{
 if(ev.target===ev.currentTarget)dismissMusicSearch();
});
$('searchZone').addEventListener('keydown',ev=>{
 if(ev.key!=='Escape'||ev.isComposing||!$('cancelFind').getClientRects().length)return;
 ev.preventDefault();ev.stopPropagation();
 dismissMusicSearch();
});

// Conservar los mismos controles al girar el dispositivo, sin duplicar
// acciones ni recrear el campo de búsqueda mientras tiene el foco.
const phoneTabs=window.matchMedia?.('(max-width: 680px), (pointer: coarse) and (max-height: 500px)');
if(phoneTabs){
 const touch=window.matchMedia('(any-pointer: coarse), (pointer: coarse)');
 const home=$('home'),pager=$('pager'),savedButton=$('saved'),more=$('mobileMore');
 const start=home.parentElement,end=savedButton.parentElement,nav=more.parentElement;
 const row=document.querySelector('.bottom');
 function arrangeToolbar(){
  const phone=phoneTabs.matches;
  const tactile=phone||touch.matches||navigator.maxTouchPoints>1;
  document.documentElement.classList.toggle('touchNav',tactile);
  if(phone){
   row.prepend(home,pager);
   row.append(savedButton,more);
  }else{
   start.prepend(home,pager);
   end.prepend(savedButton);
   nav.append(more);
  }
 }
 arrangeToolbar();
 phoneTabs.addEventListener('change',arrangeToolbar);
 touch.addEventListener('change',arrangeToolbar);
}

// Una sola etiqueta para el ratón y el teclado. Los lectores de pantalla
// ya tienen el nombre de cada control.
function setupHeaderHints(){
 const header=document.querySelector('header'),hint=$('headerHint');
 let active,anchor,originalTitle,timer,touch;
 const observer=new MutationObserver(update);
 function hide(){
  observer.disconnect();
  clearTimeout(timer);
  if(originalTitle&&!anchor.title)anchor.title=originalTitle;
  active=anchor=originalTitle=null;
  hint.hidden=true;
 }
 function update(){
  if(!active)return;
  const rect=anchor.getBoundingClientRect();
  if(!rect.width||!rect.height||active.disabled)return hide();
  // La acción puede cambiar de nombre mientras el puntero sigue encima.
  // Se restaura el título más reciente al salir, sin dos avisos a la vez.
  if(anchor.title){originalTitle=anchor.title;anchor.removeAttribute('title')}
  const mode=['albums','songs','genres','artists'].includes(active.id);
  const label=mode?active.textContent:active.getAttribute('aria-label')||active.textContent;
  if(!label.trim())return hide();
  hint.textContent=label.trim();
  hint.hidden=false;
  const x=rect.left+(rect.width-hint.offsetWidth)/2;
  hint.style.left=Math.round(limit(x,8,window.innerWidth-hint.offsetWidth-8))+'px';
  const y=rect.bottom>window.innerHeight/2?rect.top-hint.offsetHeight-8:rect.bottom+8;
  hint.style.top=Math.round(limit(y,8,window.innerHeight-hint.offsetHeight-8))+'px';
 }
 function show(control,brief=false){
  if(phoneTabs?.matches&&header.contains(control))return hide();
  if(active!==control){
   hide();
   active=control;
   anchor=control.closest('.languagePicker')||control;
   observer.observe(anchor,{attributes:true,subtree:anchor!==control,
    attributeFilter:['title','aria-label','hidden','disabled']});
  }
  clearTimeout(timer);
  update();
  if(brief&&active)timer=setTimeout(hide,1300);
 }
 for(const control of header.querySelectorAll('button:not(#home), #language')){
  if(control.closest('#searchZone'))continue;
  control.addEventListener('pointerenter',ev=>{if(ev.pointerType!=='touch')show(control)});
  control.addEventListener('pointerleave',ev=>{if(ev.pointerType!=='touch'&&active===control)hide()});
  control.addEventListener('focus',()=>{if(control.matches(':focus-visible'))show(control)});
  control.addEventListener('blur',()=>{if(active===control)hide()});
 }
 // Evitar que la etiqueta de toque se quede flotando al girar el teléfono.
 header.addEventListener('click',ev=>{
  const control=ev.target.closest('button:not(#home), #language');
  if(!control||control.closest('#searchZone'))return;
  if((touch||ev.pointerType==='touch')&&control.closest('.segmented')&&
     window.matchMedia?.('(pointer: coarse) and (max-height: 500px)').matches)return hide();
  show(control,header.inert||touch||ev.pointerType==='touch'||!control.matches(':hover,:focus-visible'));
 });
 document.addEventListener('pointerdown',ev=>{
  touch=ev.pointerType==='touch';
  if(anchor&&!anchor.contains(ev.target))hide();
 });
 document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&active)hide()});
 query.addEventListener('focus',hide);
 window.addEventListener('blur',hide);
 window.addEventListener('resize',hide);
}
setupHeaderHints();

// Las acciones exclusivas del menú se ejecutan directamente. Las demás
// conservan la disponibilidad y el estado del botón de la barra.
function toolbarMenu(title,icon,items,withLanguage=false){
 const actions=new Map();
 let section;
 const buttons=items.map(([id,glyph,label,group,run])=>{
  const button=run?null:$(id);
  if(button?.hidden||button?.disabled)return '';
  actions.set(id,run||(()=>button.click()));
  const heading=group&&section!==group?'<h3 class="menuSection">'+esc(group)+'</h3>':'';
  section=group;
  const state=button?.getAttribute('aria-pressed'),active=state==='true';
  const name=label||button.getAttribute('aria-label')||button.textContent;
  const pressed=state!=null?' aria-pressed="'+active+'"':'';
  if(id==='in'||id==='out')return heading+'<button data-action="'+id+'">'+ic(glyph)+'<span>'+esc(name)+'</span></button>';
  return heading+'<button data-action="'+id+'"'+pressed+'>'+ic(glyph)+'<span>'+esc(name)+'</span>'+ic(active?'ok':'next')+'</button>';
 });
 const language=$('language');
 if(withLanguage){
  if(section!==tr('Ajustes','Settings'))buttons.push('<h3 class="menuSection">'+tr('Ajustes','Settings')+'</h3>');
  const options=Array.from(language.options,o=>'<option value="'+esc(o.value)+'">'+esc(o.textContent)+'</option>');
  buttons.push('<label class="mobileLanguage">'+ic('earth')+'<span>'+esc(language.getAttribute('aria-label'))+
   '</span><select>'+options.join('')+'</select></label>');
 }
 const account=icon==='more'&&typeof accountEntry==='function'?accountEntry():'';
 showPanel(title,icon,'<div class="mobileMenu">'+account+buttons.join('')+'</div>',{reopen:icon==='more'?showMoreMenu:null});
 if(account)$('openProfile').onclick=()=>profilePanel();
 if(withLanguage){
  const picker=panel.querySelector('.mobileLanguage select');
  picker.value=language.value;
  picker.onchange=()=>{language.value=picker.value;setLanguage(picker.value);dismiss()};
 }
 for(const b of panel.querySelectorAll('[data-action]')){
  const run=actions.get(b.dataset.action);
  b.onclick=()=>{
   // Los submenús sustituyen el contenido del diálogo. Las acciones del mapa lo cierran.
   const id=b.dataset.action;
   if(!['in','out','bookmarks','mix','importPlaylist','history','compare','tune','displayMode','musicAccount','help'].includes(id))dismiss();
   run();
  };
 }
}
$('mobileMap').onclick=()=>toolbarMenu($('mobileMap').getAttribute('aria-label'),'map',[
 ['albums','disc'],['songs','music'],['genres','genres'],['artists','artists']
]);
function showMoreMenu(){
 const offscreen=id=>!$(id).getClientRects().length;
 const group=(name,items)=>items.filter(([id])=>offscreen(id)).map(([id,glyph,label])=>[id,glyph,label,name]);
 const orbit=typeof myOrbit!=='undefined'&&myOrbit.active;
 const phone=phoneTabs?.matches;
 const camera=phone?[
  ['explore3d','cube',tr('Vista 3D','3D view')],
  ...($('explore3d').getAttribute('aria-pressed')==='true'?[['rotateMap','rotate',tr('Girar al arrastrar','Drag to rotate')]]:[]),
  ['fit','focus',tr('Volver al centro','Recenter')]
 ]:[['explore3d','cube']];
 const music=tr('Tu música','Your music');
 const items=[
  ['bookmarks','bookmark',tr('Guardados','Saved'),music,()=>collection('saved')],
  ...group(music,[
   ...(!phone?[['saved','myOrbit']]:[]),...(!orbit?[['mix','mix',tr('Playlist similar','Similar playlist')]]:[])
  ]),
  ['importPlaylist','youtube',tr('Importar playlist de YouTube','Import YouTube playlist'),music,showPlaylistImport],
  ...group(tr('Explorar','Explore'),[
   ...(phone||$('pager').hidden?[]:[['prev','prev'],['next','next']]),['history','history'],
   ...(!orbit?[['compare','compare'],['shuffleAffinity','shuffle'],['restoreAffinity','restore'],['lucky','sparkles']]:[])
  ]),
  ...group(tr('Vista','View'),[
   ...camera,['tune','tune'],['in','plus'],['out','minus'],
   ...(document.fullscreenEnabled?[['full',document.fullscreenElement?'shrink':'full']]:[])
  ]),
  ...(offscreen('playerCast')?[['displayMode','cast',tr('Transmitir pantalla','Cast screen'),tr('Vista','View'),()=>displayMode.open()]]:[]),
  ...group(tr('Ajustes','Settings'),[['musicAccount','music',tr('Reproducción','Playback')],['help','help',$('help').title]])
 ];
 toolbarMenu(tr('Más opciones','More options'),'more',items,offscreen('language'));
}
$('mobileMore').onclick=showMoreMenu;
