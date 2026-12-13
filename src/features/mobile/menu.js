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
  ['compare','compare','Comparar'],['mix','mix','Playlist similar'],
  ...(cur.t?[['shuffleAffinity','shuffle','Shuffle Affinity']]:[]),
  ['lucky','sparkles','Sorpréndeme'],['saved','bookmark','Guardados'],
  ['history','history','Historial'],['help','help','Cómo funciona Sonexo']
 ];
 showPanel('Sonexo','music','<div class="mobileMenu">'+items.map(([id,icon,label])=>
  '<button data-action="'+id+'">'+ic(icon)+'<span>'+label+'</span>'+ic('next')+'</button>').join('')+'</div>');
 for(const b of panel.querySelectorAll('[data-action]')){
  b.onclick=()=>{dismiss();$(b.dataset.action).click()};
 }
};
