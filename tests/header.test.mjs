import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const html=read('index.html'),header=html.match(/<header>([\s\S]*?)<\/header>/)[1];
test('El mapa queda libre de la segunda barra y conserva un solo control por acción',()=>{
 for(const id of ['home','albums','songs','genres','artists','pager','query','mobileSearch','mobileMap',
  'explore3d','shuffleAffinity','restoreAffinity','mix','lucky','tune','compare','saved','history',
  'help','language','musicAccount','mobileMore']){
  const tag='id="'+id+'"';
  assert.ok(header.includes(tag),id);
  assert.equal(html.split(tag).length,2,id);
 }
 assert.match(header,/id="lucky"[^]*?<\/button>\s*<button\s+class="round"\s+id="tune"/);
 assert.match(header,/id="artists"[^]*?<\/button>\s*<\/div>\s*<button class="icon" id="mobileSearch"/);
 assert.match(header,/id="saved" aria-label="Mi Órbita" title="Mi Órbita"\s+aria-controls="orbit" aria-expanded="false"/);
 assert.doesNotMatch(html,/id="bookmarks"/);
 assert.doesNotMatch(html,/class="map-bar"/);
 assert.match(header,/class="wordmark">sonexo</);
 assert.doesNotMatch(header,/Everything sounds connected/i);
 assert.match(html,/<\/header>\s*<div id="headerHint" aria-hidden="true" hidden>/);
 assert.match(read('main.js'),/ev\.key==='\/'[^\n]*openMusicSearch\(\)/);
});

function menu(visualViewport,phone=false,orbit=false,locale='en'){
 const calls=[],elements={},view={};
 const $=id=>elements[id]??={
  id,attrs:{},textContent:id,style:{},visible:false,click:()=>calls.push(id),
  events:{},addEventListener(type,fn){this.events[type]=fn},
  closest(selector){return selector==='button:not(#home), #language'?this:selector==='#searchZone'&&id==='clear'?$('searchZone'):
   selector==='.languagePicker'&&id==='language'?$('languagePicker'):null},
  matches(){return this.focusVisible||false},
  contains(el){return el===this},
  removeAttribute(name){this[name]=''},
  setAttribute(name,value){this.attrs[name]=value},
  getAttribute(name){return this.attrs[name]},
  getClientRects(){return this.visible?[{}]:[]},
  getBoundingClientRect(){return {width:this.visible?40:0,height:40,left:this.left??0,bottom:48}}
 };
 Object.assign($('headerHint'),{hidden:true,offsetWidth:116,offsetHeight:30});
 Object.assign($('language'),{value:'auto',attrs:{'aria-label':'Language'},options:[
  {value:'auto',textContent:'Device language'},{value:'es',textContent:'Español'},{value:'en',textContent:'English'}]});
 const bar=Object.assign($('header'),{classList:{add:c=>calls.push(c),toggle(c,v){this[c]=v}},querySelectorAll:()=>['clear','songs','artists','language','lucky','help','explore3d'].map($)});
 const env={
  $,view,myOrbit:{active:orbit},ic:id=>'['+id+']',esc:s=>s.replaceAll('<','&lt;'),tr:(es,en)=>locale==='es'?es:en,
  displayMode:{open:()=>calls.push('displayMode')},
  collection:which=>calls.push('collection:'+which),showPlaylistImport:()=>calls.push('importPlaylist'),
  limit:(n,lo,hi)=>Math.max(lo,Math.min(n,hi)),setLanguage:mode=>calls.push(mode),
  MutationObserver:class{constructor(fn){view.update=fn}observe(){}disconnect(){}},
  setTimeout(fn){view.timeout=fn;return 1},clearTimeout(){view.timeout=null},
  showPanel(title,icon,content){
   Object.assign(view,{title,icon,content,buttons:[...content.matchAll(/data-action="(\w+)"/g)].map(m=>({dataset:{action:m[1]}}))});
  },
  panel:{querySelectorAll:()=>view.buttons,querySelector:()=>view.picker={}},dismiss:()=>calls.push('close'),
  query:{addEventListener(){},focus:()=>calls.push('focus'),blur:()=>calls.push('blur')},
  document:Object.assign($('document'),{querySelector:()=>bar}),
  window:Object.assign($('window'),{innerWidth:320,innerHeight:568,visualViewport}),
  results:{hidden:true},search:()=>calls.push('search'),closeSearch:()=>calls.push('clear')
 };
 if(phone){
  const media={matches:true,addEventListener(type,fn){this[type]=fn}};
  env.window.matchMedia=query=>query.includes('max-width')?media:{matches:true,addEventListener(){}};
  env.document.documentElement={classList:{toggle(){}}};
  env.document.querySelector=selector=>selector==='header'?bar:$(selector);
  for(const id of ['.bottom','.barStart','.barEnd','.side-tools','.nav']){
   const parent=$(id);
   parent.prepend=parent.append=(...children)=>{
    parent.lastMove=children;
    for(const child of children)child.parentElement=parent;
   };
  }
  $('.barEnd').prepend($('saved'),$('.side-tools'),$('.nav'));
  $('.side-tools').prepend($('explore3d'));
  $('.barStart').prepend($('home'),$('pager'));
  $('.nav').append($('mobileMore'));
  view.resize=on=>{media.matches=on;media.change()};
 }
 Function(...Object.keys(env),read('features/mobile/menu.js'))(...Object.values(env));
 return {$,calls,view,actions:()=>view.buttons.map(b=>b.dataset.action)};
}

test('El selector móvil muestra las cuatro vistas y respeta el idioma y la pestaña activa',()=>{
 const {$,view,actions,calls}=menu();
 $('mobileMap').attrs['aria-label']='Map type';
 $('artists').attrs={'aria-label':'Artists · <Trío>','aria-pressed':'true'};
 $('mobileMap').onclick();
 assert.equal(view.title,'Map type');
 assert.deepEqual(actions(),['albums','songs','genres','artists']);
 assert.match(view.content,/Artists · &lt;Trío><\/span>\[ok\]/);
 view.buttons[3].onclick();
 assert.deepEqual(calls,['close','artists']);
});

test('Más opciones recupera la navegación y la cuenta sin ofrecer controles deshabilitados',()=>{
 const {$,actions,view,calls}=menu();
 $('next').disabled=true;
 $('shuffleAffinity').hidden=$('mix').hidden=true;
 $('mobileMore').onclick();
 assert.deepEqual(actions(),['bookmarks','tune','saved','importPlaylist','prev','history','compare','restoreAffinity','lucky','explore3d','displayMode','musicAccount','help']);
 view.buttons[actions().indexOf('prev')].onclick();
 assert.deepEqual(calls,['close','prev']);
 $('saved').visible=$('musicAccount').visible=$('prev').visible=$('explore3d').visible=$('language').visible=true;
 $('shuffleAffinity').hidden=$('mix').hidden=false;
 $('restoreAffinity').hidden=true;
 $('mobileMore').onclick();
 assert.deepEqual(actions(),['bookmarks','tune','mix','importPlaylist','history','compare','shuffleAffinity','lucky','displayMode','help']);
 assert.doesNotMatch(view.content,/mobileLanguage/);
 for(const id of ['compare','mix','saved','tune','shuffleAffinity','lucky'])$(id).visible=true;
 $('mobileMore').onclick();
 assert.deepEqual(actions(),['bookmarks','importPlaylist','history','displayMode','help']);
 view.buttons[actions().indexOf('importPlaylist')].onclick();
 assert.deepEqual(calls,['close','prev','importPlaylist']);
});

test('Más siempre ofrece Transmitir pantalla en Vista y abre el panel sin cerrar el menú',()=>{
 for(const phone of [true,false])for(const visible of [true,false]){
  const {$,view,actions,calls}=menu(undefined,phone,false,phone?'es':'en');
  $('playerCast').visible=visible;
  $('mobileMore').onclick();
  assert.equal(actions().filter(id=>id==='displayMode').length,1);
  const group=phone?'Vista':'View',name=phone?'Transmitir pantalla':'Cast screen';
  assert.ok(view.content.split('data-action="displayMode"')[0].split('<h3').at(-1).includes('>'+group+'</h3>'));
  assert.ok(view.content.includes('data-action="displayMode">[cast]<span>'+name+'</span>'));
  view.buttons[actions().indexOf('displayMode')].onclick();
  assert.deepEqual(calls,['displayMode']);
 }
});

test('Reproducción aparece una vez en Ajustes y Más omite los botones de zoom',()=>{
 const {$,view,actions,calls}=menu();
 $('mobileMore').onclick();
 assert.equal(actions().filter(id=>id==='musicAccount').length,1);
 assert.match(view.content,/Settings<.h3><button data-action="musicAccount">.music.<span>Playback/);
 for(const id of ['in','out'])assert.ok(!actions().includes(id));
 view.buttons[actions().indexOf('musicAccount')].onclick();
 assert.deepEqual(calls,['musicAccount']);
});

test('Más abre Guardados desde Tu música sin exigir cuenta ni activar Mi Órbita',()=>{
 for(const phone of [false,true])for(const orbit of [false,true]){
  const {$,actions,view,calls}=menu(undefined,phone,orbit,phone?'es':'en');
  $('saved').visible=true;
  $('mobileMore').onclick();
  assert.equal(actions().filter(id=>id==='bookmarks').length,1);
  assert.ok(!actions().includes('saved'));
  const group=phone?'Tu música':'Your music',label=phone?'Guardados':'Saved';
  assert.ok(view.content.includes('<h3 class="menuSection">'+group+'</h3><button data-action="bookmarks">'));
  assert.deepEqual(actions().slice(0,2),['bookmarks','tune']);
  view.buttons[1].onclick();
  assert.equal(calls.pop(),'tune');
  assert.ok(view.content.includes('<button data-action="bookmarks">[bookmark]<span>'+label+'</span>'));
  view.buttons[actions().indexOf('bookmarks')].onclick();
  assert.deepEqual(calls,['collection:saved']);
 }
});

test('En móvil las flechas siguen al logo y Más conserva el historial sin duplicar las flechas ni Mi Órbita',()=>{
 const {$,view,actions}=menu(undefined,true),pager=$('pager');
 const shortcuts=()=>actions().filter(id=>['prev','next','saved','history'].includes(id));
 pager.hidden=false;
 assert.equal(pager.parentElement,$('.bottom'));
 assert.equal(pager.parentElement,$('home').parentElement);
 assert.deepEqual($('.bottom').lastMove.map(el=>el.id),['saved','mobileMore']);
 $('mobileMore').onclick();
 assert.deepEqual(shortcuts(),['history']);
 view.resize(false);
 assert.equal(pager.parentElement,$('.barStart'));
 assert.equal($('saved').parentElement,$('.barEnd'));
 assert.equal($('explore3d').parentElement,$('.side-tools'));
 $('mobileMore').onclick();
 assert.deepEqual(shortcuts(),['saved','prev','next','history']);
 assert.match(view.content,/data-action="saved">\[myOrbit\]/);
 $('saved').visible=true;
 $('mobileMore').onclick();
 assert.deepEqual(shortcuts(),['prev','next','history']);
 view.resize(true);
 assert.equal(pager.parentElement,$('.bottom'));
 assert.equal($('saved').parentElement,$('.bottom'));
});

test('Mi Órbita conserva los controles comunes de cámara en Más en el teléfono',()=>{
 const {$,actions}=menu(undefined,true,true);
 $('explore3d').setAttribute('aria-pressed','true');
 $('mobileMore').onclick();
 for(const id of ['fit','explore3d','rotateMap','tune'])assert.equal(actions().filter(a=>a===id).length,1);
 for(const id of ['in','out','shuffleAffinity','restoreAffinity','compare','mix','lucky'])assert.ok(!actions().includes(id));
});
test('Más ofrece los controles del mapa en móvil y reserva el giro para la vista 3D',()=>{
 const {$,view,actions,calls}=menu(undefined,true);
 $('explore3d').setAttribute('aria-pressed','true');
 $('rotateMap').setAttribute('aria-pressed','false');
 $('mobileMore').onclick();
 assert.match(view.content,/data-action="explore3d" aria-pressed="true"[^<]*<span>3D view/);
 assert.match(view.content,/data-action="rotateMap" aria-pressed="false"[^<]*<span>Drag to rotate/);
 for(const id of ['explore3d','rotateMap','fit']){
  assert.equal(actions().filter(action=>action===id).length,1);
  view.buttons[actions().indexOf(id)].onclick();
 }
 assert.deepEqual(calls,['close','explore3d','close','rotateMap','close','fit']);
 $('explore3d').setAttribute('aria-pressed','false');
 $('mobileMore').onclick();
 assert(!actions().includes('rotateMap'));
 assert(actions().includes('explore3d')&&actions().includes('fit'));
});

test('El selector de idioma oculto sigue disponible sin duplicar su identificador',()=>{
 const {$,actions,view,calls}=menu();
 $('pager').hidden=true;
 $('mobileMore').onclick();
 assert.ok(!actions().includes('prev')&&!actions().includes('next'));
 assert.match(view.content,/mobileLanguage.*Language.*Device language.*Español.*English/);
 assert.doesNotMatch(view.content,/\bid=/);
 assert.equal(view.picker.value,'auto');
 view.picker.value='es';view.picker.onchange();
 assert.equal($('language').value,'es');
 assert.deepEqual(calls,['es','close']);
});

test('En pantallas estrechas, abrir la búsqueda habilita el campo antes de darle el foco',()=>{
 const {$,calls}=menu();
 $('mobileSearch').focus=()=>calls.push('return');
 $('mobileSearch').onclick();
 assert.equal($('cancelFind').getAttribute('aria-label'),'Cancel');
 $('cancelFind').onclick();
 assert.deepEqual(calls,['finding','focus','search','clear','blur','return']);
 $('cancelFind').visible=true;
 $('searchZone').events.keydown({key:'Escape',preventDefault(){},stopPropagation(){calls.push('stop')}});
 assert.deepEqual(calls.slice(-4),['stop','clear','blur','return']);
});

test('Solo tocar el fondo del buscador cierra la lista y devuelve el foco',()=>{
 const {$,calls}=menu();
 $('mobileSearch').focus=()=>calls.push('return');
 const zone=$('searchZone');
 zone.events.click({target:$('matches'),currentTarget:zone});
 assert.deepEqual(calls,[]);
 zone.events.click({target:zone,currentTarget:zone});
 assert.deepEqual(calls,['clear','blur','return']);
});

test('La lupa sigue al teclado móvil sin desplazar el mapa y deja de hacerlo al cerrar',()=>{
 const events={},viewport={height:568,offsetTop:0,addEventListener:(name,fn)=>events[name]=fn};
 const {$}=menu(viewport),bar=$('header'),css={};
 bar.style.setProperty=(name,value)=>css[name]=value;
 bar.classList.contains=()=>false;
 events.resize();
 assert.deepEqual(css,{});
 $('mobileSearch').onclick();
 assert.deepEqual(css,{'--visible-height':'568px','--keyboard':'0px'});
 bar.classList.contains=name=>name==='finding';
 viewport.height=308;
 events.resize();
 assert.equal(bar.classList.shortSearch,true);
 assert.deepEqual(css,{'--visible-height':'308px','--keyboard':'260px'});
 viewport.offsetTop=80;
 events.scroll();
 assert.equal(css['--keyboard'],'180px');
 viewport.height=568;
 events.resize();
 assert.equal(bar.classList.shortSearch,false);
 assert.equal(css['--keyboard'],'0px');
 bar.classList.contains=()=>false;
 viewport.height=250;
 events.resize();
 assert.equal(css['--visible-height'],'568px');
});

test('La etiqueta queda sobre la barra móvil incluso con zona segura y bajo la barra de escritorio',()=>{
 const {$}=menu(),hint=$('headerHint'),button=$('songs');
 button.visible=true;
 button.events.pointerenter({pointerType:'mouse'});
 assert.equal(hint.style.top,'56px');
 button.getBoundingClientRect=()=>({top:488,bottom:528,left:90,width:40,height:40});
 $('header').events.click({target:button,pointerType:'touch'});
 assert.equal(hint.style.top,'450px');
});

test('La etiqueta sigue al botón y a su idioma sin duplicar el título nativo',()=>{
 const {$,view}=menu(),hint=$('headerHint'),control=$('explore3d');
 assert.equal($('clear').events.pointerenter,undefined);
 control.visible=true;
 control.left=280;
 control.title=control.attrs['aria-label']='Explore in 3D';
 control.events.pointerenter({pointerType:'mouse'});
 assert.equal(hint.hidden,false);
 assert.equal(hint.textContent,'Explore in 3D');
 assert.equal(control.title,'');
 assert.equal(hint.style.left,'196px');
 control.title=control.attrs['aria-label']='Volver al mapa 2D';
 view.update();
 assert.equal(hint.textContent,'Volver al mapa 2D');
 control.events.pointerleave({pointerType:'mouse'});
 assert.equal(hint.hidden,true);
 assert.equal(control.title,'Volver al mapa 2D');
});

test('Las pestañas muestran su nombre corto con teclado y el toque se desvanece solo',()=>{
 const {$,view}=menu(),hint=$('headerHint'),artists=$('artists');
 artists.textContent='Artistas';
 artists.attrs['aria-label']='Artistas · Grupo · Ver el top 3 de Billboard';
 artists.visible=true;
 artists.events.focus();assert.equal(hint.hidden,true);
 artists.focusVisible=true;
 artists.events.focus();
 assert.equal(hint.textContent,'Artistas');
 assert.equal(hint.style.left,'8px');
 artists.events.blur();assert.equal(hint.hidden,true);
 artists.events.pointerenter({pointerType:'touch'});assert.equal(hint.hidden,true);
 $('header').events.click({target:artists,pointerType:'touch'});assert.equal(hint.hidden,false);
 view.timeout();assert.equal(hint.hidden,true);
 $('document').events.pointerdown({target:artists,pointerType:'touch'});
 $('header').events.click({target:artists});
 $('document').events.pointerdown({target:$('lucky')});assert.equal(hint.hidden,true);
 assert.equal(view.timeout,null);
 artists.events.focus();
 $('window').events.resize();assert.equal(hint.hidden,true);
});

test('El clic que abre un panel permite leer el nombre y el aviso se cierra con Escape',()=>{
 const {$,view}=menu(),help=$('help');
 help.visible=true;
 help.attrs['aria-label']='Help';
 $('header').inert=true;
 $('header').events.click({target:help,pointerType:'mouse'});
 assert.equal($('headerHint').textContent,'Help');
 assert.equal(typeof view.timeout,'function');
 $('document').events.keydown({key:'Escape'});
 assert.equal($('headerHint').hidden,true);
 assert.equal(view.timeout,null);
});

test('Mi Órbita y Más tienen el mismo diámetro que el alto del grupo de 3D',()=>{
 const css=read('styles/header.css');
 assert.match(css,/\.barEnd :is\(#saved,#mobileMore,\.side-tools\) \{ height: var\(--tool-size\)/);
 assert.match(css,/\.barEnd :is\(#saved,#mobileMore\) \{[^}]*width: var\(--tool-size\);[^}]*flex-basis: var\(--tool-size\)/);
});

test('La barra móvil separa el botón circular de Buscar de la cápsula con las cuatro vistas',()=>{
 const compact=read('features/mobile/compact.css');
 const bar=header.match(/<div class="mapSwitcher">([\s\S]+?)<\/div>\s*<button id="mobileMap"/)[1];
 assert.deepEqual([...bar.matchAll(/<button[^>]+id="(\w+)"/g)].map(m=>m[1]),
  ['albums','songs','genres','artists','mobileSearch']);
 assert.match(bar,/class="segmented" role="group"[^]*?<\/div>\s*<button class="icon" id="mobileSearch"/);
 assert.match(read('styles/header.css'),/\.mapSwitcher \{ display: contents \}/);
 const nav=compact.slice(0,compact.indexOf('main .bottom'));
 const row=nav.match(/\.mapSwitcher \{([^}]+)\}/)[1];
 assert.match(row,/grid-template-columns: minmax\(0,1fr\) var\(--control\);[^]*gap: 8px;[^]*height: var\(--control\)/);
 assert.doesNotMatch(row,/background|border|box-shadow/);
 assert.match(nav,/\.segmented,\s*header:not\(\.finding\) #mobileSearch \{[^}]*height: 100%;[^}]*margin: 0;[^}]*background: var\(--player-glass\)/);
 assert.match(nav,/#mobileSearch \{[^}]*width: 100%;[^}]*border-radius: 50%/);
 for(const block of nav.matchAll(/#mobileSearch \{([^}]+)\}/g))assert.doesNotMatch(block[1],/corner-shape/);
 assert.match(nav,/\.segmented \{[^}]*repeat\(4, minmax\(0,1fr\)\)[^}]*padding: var\(--tab-inset\)/);
 assert.match(nav,/\.segmented::before \{[^}]*width: calc\(\(100% - 2 \* var\(--tab-inset\)\) \/ 4\)/);
 for(const [i,id] of ['songs','genres','artists'].entries()){
  assert.ok(nav.includes(`#${id}[aria-pressed=true])::before { transform: translateX(${100*(i+1)}%) }`));
 }
 assert.match(compact,/\.bottom :is\(#saved,#mobileMore\) \{[^}]*width: 44px;[^}]*height: 44px;[^}]*border-radius: 50%/);
});

test('La barra y el reproductor comparten curva y descuentan el espacio interior de la selección y la portada',()=>{
 const compact=read('features/mobile/compact.css'),dock=read('features/player/transport-dock.css');
 assert.match(compact,/--mobile-curve: superellipse\(1\.\d+\)/);
 assert.match(compact,/--control: calc\(2 \* var\(--mobile-radius\)\)/);
 assert.match(compact,/--tab-radius: calc\(var\(--mobile-radius\) - 1px - var\(--tab-inset\)\)/);
 assert.match(compact,/\.segmented \{[^}]*border-radius: var\(--mobile-radius\);\s*corner-shape: var\(--mobile-curve\)/);
 assert.match(compact,/\.segmented button,\s*header \.segmented::before \{\s*border-radius: var\(--tab-radius\);\s*corner-shape: inherit/);
 assert.match(read('features/player/music-services.css'),/#player\.withSong, #player\.servicesOnly\.withSong \{[^}]*border-radius: var\(--mobile-radius,20px\);\s*corner-shape: var\(--mobile-curve,round\)/);
 assert.match(dock,/--cover-radius: calc\(var\(--mobile-radius,22px\) - var\(--cover-inset\)\)/);
 for(const selector of ['#playerArt .art','#youtubeDock.floating']){
  assert.ok(dock.split(selector+' {').slice(1).some(block=>block.split('}')[0].includes('border-radius: var(--cover-radius)')));
 }
});

test('El video y la letra se unen sin redondear la separación entre ambos',()=>{
 assert.match(read('features/player/lyric-dock.css'),/#youtubeDock:not\(\.floating\):has\(~ #lyricDock:not\(\[hidden\]\)\) \{\s*border-radius: var\(--mobile-radius\) var\(--mobile-radius\) 0 0/);
 assert.match(read('features/player/floating-video.css'),/~ #lyricDock \{[^}]*border-radius: 0 0 var\(--mobile-radius\) var\(--mobile-radius\)/);
});

test('El reproductor, los paneles, la letra y el video siguen los márgenes de navegación en vertical',()=>{
 const compact=read('features/mobile/compact.css');
 assert.match(compact,/--mobile-edge: max\(clamp\([^)]+\), env\(safe-area-inset-left, 0px\), env\(safe-area-inset-right, 0px\)\)/);
 assert.match(compact,/header \{[^}]*padding-inline: var\(--mobile-edge\)/);
 assert.match(compact,/--player-width: calc\(100% - 2 \* var\(--mobile-edge\)\)/);
 assert.match(compact,/#pipGuide, #panel \{ width: var\(--player-width\)/);
 assert.match(read('features/player/music-services.css'),/#player \{[^}]*width: var\(--player-width,/);
 assert.match(read('features/player/floating-video.css'),/#mediaDock:has\([^{}]+\) \{[^}]*width: var\(--player-width\)/);
 assert.match(read('features/player/lyric-dock.css'),/#mediaDock > #lyricDock \{ width: var\(--player-width\)/);
});

test('En horizontal la navegación y el buscador ocupan ambas columnas incluso con la letra abierta',()=>{
 const header=read('styles/header.css'),lyrics=read('features/player/lyric-dock.css');
 assert.match(header,/grid-template-areas: "map video" "player video" "bar bar"/);
 assert.doesNotMatch(lyrics,/grid-template-areas:[^;]*"(bar video|video bar)"/);
 assert.match(header,/header\.finding #searchZone \{ max-width: none \}/);
 assert.match(header,/#youtubeDock\.opposite \{[^}]*margin: 0 var\(--mobile-edge\)/);
 assert.match(lyrics,/#lyricDock \{[^}]*grid-area: video;[^}]*margin: 4px var\(--mobile-edge,/);
});

test('En vertical la cápsula descuenta el centrado de la fila para seguir el contorno inferior',()=>{
 const compact=read('features/mobile/compact.css');
 const portrait=compact.match(/@media \(max-width: 680px\) and \(orientation: portrait\) \{([^]*?)\n\}/)[1];
 assert.match(portrait,/--nav-gap: calc\(\(var\(--height\) - var\(--control\)\) \/ 2\)/);
 assert.match(portrait,/--nav-bottom: clamp\(var\(--nav-safe-bottom\) - 22px, var\(--mobile-edge\) - var\(--nav-gap\), var\(--nav-safe-bottom\)\)/);
});

test('En horizontal se conserva la zona segura y el buscador compensa el teclado con el margen de la barra',()=>{
 const css=read('styles/header.css'),search=read('features/search/network-search.css');
 assert.match(css,/--nav-safe-bottom: env\(safe-area-inset-bottom, 0px\)/);
 assert.match(css,/--nav-bottom: var\(--nav-safe-bottom\)/);
 assert.match(css,/height: calc\(var\(--height\) \+ var\(--nav-bottom\)\);\s*padding-block: 0 var\(--nav-bottom\)/);
 assert.match(css,/header\.finding \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
 assert.match(search,/min\(var\(--keyboard, 0px\), var\(--nav-bottom\)\)/);
 assert.match(search,/max\(0px, var\(--nav-bottom\) - var\(--keyboard, 0px\)\)/);
});
