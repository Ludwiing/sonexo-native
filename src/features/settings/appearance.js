// La apariencia es independiente del servicio de música y de los pesos.
const appearance=(()=>{
 const choices={theme:['classic','neon'],covers:['round','original']};
 const value=(key,id)=>choices[key].includes(id)?id:choices[key][0];
 const preference=key=>value(key,read(key,choices[key][0]));
 const prefs={theme:preference('theme'),covers:preference('covers')};
 const brand=document.querySelector('.logo img');
 const tabIcon=document.querySelector('link[rel="icon"][type="image/svg+xml"]');
 const original=brand.src;
 let currentLogo=original;
 function syncBrand(){
  const spotify=document.documentElement.dataset.music==='spotify';
  const logo=prefs.theme==='neon'?tabIcon.dataset.neon:spotify?brand.dataset.spotify:original;
  if(currentLogo===logo)return;
  currentLogo=logo;
  brand.src=logo;
  tabIcon.href=logo;
 }
 function apply(){
  for(const [key,id] of Object.entries(prefs))document.documentElement.dataset[key]=id;
  syncBrand();
 }
 apply();
 function controls(){
  function row(key,label,items){
   return '<div class="lookRow" role="group" aria-label="'+label+'"><span>'+label+'</span><div>'+
    choices[key].map((id,i)=>'<button type="button" data-look="'+key+'" data-pick="'+id+
     '" aria-pressed="'+(prefs[key]===id)+'"><i aria-hidden="true"></i>'+items[i]+'</button>').join('')+'</div></div>';
  }
  return '<div class="lookPrefs">'+row('theme',tr('Tema','Theme'),[tr('Clásico','Classic'),tr('Neón','Neon')])+
   row('covers',tr('Portadas','Covers'),[tr('Circulares','Round'),tr('Cuadradas','Square')])+'</div>';
 }
 function bind(){
  const buttons=panel.querySelectorAll('[data-look]');
  for(const btn of buttons)btn.onclick=()=>{
   const {look:key,pick:id}=btn.dataset;
   if(!Object.hasOwn(choices,key)||id!==value(key,id)||prefs[key]===id)return;
   prefs[key]=id;
   apply();
   for(const option of buttons)if(option.dataset.look===key)option.setAttribute('aria-pressed',String(option===btn));
   if(!save(key,id))notify(tr('El cambio solo durará esta sesión.','This change will last for this session only.'));
  };
 }
 return {controls,bind,syncBrand};
})();
