function openMusicSearch(){
 if(matchMedia('(max-width: 680px)').matches)document.querySelector('header').classList.add('finding');
 query.focus();
 if(results.hidden)search();
}
$('mobileSearch').onclick=openMusicSearch;
$('cancelFind').onclick=()=>{
 closeSearch(true);query.blur();$('mobileSearch').focus({preventScroll:true});
};
$('mobileMore').onclick=()=>{
 const items=[
  ['compare','compare',tr('Comparar','Compare')],['mix','mix',tr('Playlist similar','Similar playlist')],
  ...(cur.t?[['shuffleAffinity','shuffle','Shuffle Affinity']]:[]),
  ...(mapSelection()?[['restoreAffinity','restore',mapSelection().restore?tr('Restaurar afinidad','Restore affinity'):tr('Quitar filtro','Clear filter')]]:[]),
  ['tune','tune',tr('Ajustar afinidad','Adjust affinity')],['lucky','sparkles',tr('Sorpréndeme','Surprise me')],['saved','bookmark',tr('Guardados','Saved')],
  ['history','history',tr('Historial','History')],['help','help',tr('Cómo funciona Sonexo','How Sonexo works')]
 ];
 showPanel('Sonexo','music','<div class="mobileMenu">'+items.map(([id,icon,label])=>
  '<button data-action="'+id+'">'+ic(icon)+'<span>'+label+'</span>'+ic('next')+'</button>').join('')+'</div>');
 for(const b of panel.querySelectorAll('[data-action]')){
  b.onclick=()=>{dismiss();$(b.dataset.action).click()};
 }
};
