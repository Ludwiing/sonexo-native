// También conservar el campo al estrechar la ventana con una búsqueda abierta.
function showSearchField(){document.querySelector('header').classList.add('finding')}
query.addEventListener('focus',showSearchField);
function openMusicSearch(){
 showSearchField();
 query.focus();
 if(results.hidden)search();
}
$('mobileSearch').onclick=openMusicSearch;
$('cancelFind').onclick=()=>{
 closeSearch(true);query.blur();$('mobileSearch').focus({preventScroll:true});
};

// La barra y los menús disparan las mismas acciones. Las opciones ocultas
// por el estado del mapa no aparecen en el menú al reducir la pantalla.
function toolbarMenu(title,icon,items){
 const rows=items.filter(([id])=>!$(id).hidden&&!$(id).disabled);
 const buttons=rows.map(([id,glyph,label])=>{
  const button=$(id),active=button.getAttribute('aria-pressed')==='true';
  const name=label||button.getAttribute('aria-label')||button.textContent;
  return '<button data-action="'+id+'">'+ic(glyph)+'<span>'+esc(name)+'</span>'+ic(active?'ok':'next')+'</button>';
 });
 showPanel(title,icon,'<div class="mobileMenu">'+buttons.join('')+'</div>');
 for(const b of panel.querySelectorAll('[data-action]')){
  b.onclick=()=>{dismiss();$(b.dataset.action).click()};
 }
}
$('mobileMap').onclick=()=>toolbarMenu($('mobileMap').getAttribute('aria-label'),'map',[
 ['albums','disc'],['songs','music'],['genres','genres'],['artists','artists']
]);
$('mobileMore').onclick=()=>{
 const showPager=!$('pager').hidden&&!$('pager').getClientRects().length;
 toolbarMenu('Sonexo','music',[
  ...(showPager?[['prev','prev'],['next','next']]:[]),
  ...($('musicAccount').getClientRects().length?[]:[['musicAccount','account']]),
  ['compare','compare'],['mix','mix',tr('Playlist similar','Similar playlist')],
  ['shuffleAffinity','shuffle'],['restoreAffinity','restore'],['lucky','sparkles'],['tune','tune'],
  ['saved','bookmark'],['history','history'],['help','help',$('help').title]
 ]);
};
