// Los datos del catálogo y los identificadores siempre conservan su idioma.
function resolveLanguage(preference,device) {
 if(preference==='en'||preference==='es')return preference;
 for(const code of [...(device.languages||[]),device.language]){
  const lang=String(code||'').toLowerCase().split(/[-_]/)[0];
  if(lang==='en'||lang==='es')return lang;
 }
 return 'es';
}
const supportedModes=['auto','es','en'];
let languageMode=read('language','auto');
if(!supportedModes.includes(languageMode))languageMode='auto';
let language=resolveLanguage(languageMode,navigator);
function tr(es,en){return language==='en'?en:es}

const interfaceText={
 'Actualización disponible':'Update available',
 'Recarga la página para aplicar los cambios.':'Reload the page to apply the changes.',
 'Más tarde':'Later','Recargar':'Reload',
 'Guías de Sonexo':'Sonexo guides',
 'Canciones similares':'Similar songs',
 'Artistas similares':'Similar artists',
 'Apps para descubrir música':'Music discovery apps',
 'SONEXO — Mapa musical para descubrir canciones similares':'SONEXO — Discover similar songs on an interactive music map',
 'Sonexo es una app para descubrir música en un mapa 3D. Encuentra canciones y artistas similares, explora álbumes y compara ritmo, armonía y letra.':'Sonexo is a music discovery app with an interactive 3D map. Find similar songs and artists, explore albums and compare rhythm, harmony and lyrics.',
 'Sonexo conecta canciones, álbumes, artistas y géneros. Activa JavaScript para explorar el mapa y escuchar música.':'Sonexo connects songs, albums, artists and genres. Enable JavaScript to explore the map and listen to music.',
 'Mi Órbita':'My Orbit','Volver a Mi Órbita':'Back to My Orbit','Me gusta':'Like',
 'Transmitir a TV':'Cast to TV',
 'Letra':'Lyrics','Volumen':'Volume','Silenciar':'Mute','Ver álbum':'View album',
 'Acciones de la canción':'Song actions','Explorar canciones':'Explore songs','Explorar':'Explore',
 'Ver siguiente canción':'Show next song',
 'Guardar canción':'Save song','Guardar canción o galaxia':'Save song or galaxy',
 'Compartir o guardar galaxia':'Share or save galaxy',
 'Buscar':'Search','Más':'More',
 'Sonexo, otra canción de inicio':'Sonexo, another home song',
 'Buscar canción, artista o álbum':'Search for a song, artist or album',
 'Borrar búsqueda':'Clear search','Cerrar búsqueda':'Close search','Resultados musicales':'Music results',
 'Buscar música':'Search music','Comparar':'Compare','Comparar canciones o álbumes':'Compare songs or albums',
 'Guardados':'Saved','Historial':'History','Ayuda':'Help','Cómo funciona Sonexo':'How Sonexo works',
 'Reproducción':'Playback','Más opciones':'More options',
 'Idioma':'Language','Idioma del dispositivo':'Device language',
 'Mapa musical interactivo':'Interactive music map','Tipo de mapa':'Map type',
 'Álbumes':'Albums','Canciones':'Songs','Géneros':'Genres','Artistas':'Artists',
 'Mapa anterior':'Previous map','Mapa siguiente':'Next map','Explorar en 3D':'Explore in 3D',
 'Mezclar afinidades':'Shuffle Affinity',
 'Mezclar afinidades · Buscar otras canciones afines sin cambiar la central':'Shuffle Affinity · Find new matches for the same song',
 'Restaurar afinidad':'Restore affinity','Generar playlist similar':'Create a similar playlist',
 'Playlist similar':'Similar playlist','Ajustar afinidad':'Adjust affinity','Sorpréndeme':'Surprise me',
 'Por ahora faltan datos para vincular esta selección con otros títulos.':'There isn’t enough data yet to find connections for this selection.',
 'Alejar':'Zoom out','Acercar':'Zoom in','Restablecer zoom':'Reset zoom','Centrar mapa':'Center map','Compartir galaxia':'Share galaxy',
 'Girar al arrastrar':'Drag to rotate','Girar':'Rotate','Mayor afinidad':'Best match','Pantalla completa':'Full screen',
 'Imagen en imagen · Seguir viendo al cambiar de pestaña o aplicación':'Picture-in-Picture · Keep watching when switching tabs or apps',
 'Video de YouTube':'YouTube video','Imagen en imagen':'Picture-in-Picture','Otro video':'Change video','Separar video':'Pop out video','Acoplar al reproductor':'Dock in player',
 'Servicios de música':'Music services',
 'Arrastra para mover o toca para cambiar de esquina':'Drag to move or tap to switch corners',
 'Mover video con las flechas o cambiar de esquina':'Move video with the arrow keys or switch corners',
 'Mover video':'Move video','Reproducir con sonido':'Play with sound','Cerrar video':'Close video',
 'Videos disponibles':'Available videos',
 'Continuar en YouTube desde aquí':'Continue on YouTube from here',
 'Reproductor de Sonexo':'Sonexo player','Fragmento anterior':'Previous preview','Reproducir':'Play',
 'Fragmento siguiente':'Next preview','Posición del fragmento':'Preview position',
 'Escuchar más y conectar mi cuenta':'Listen more and connect my account','Escuchar más':'Listen more',
 'Activar Affinity Loop':'Enable Affinity Loop','Cerrar reproductor':'Close player'
};

// Registrar una sola vez el marcado inicial, antes de insertar portadas o
// resultados. No se observa el DOM ni se recorre el mapa durante los gestos.
function staticLabels(root){
 const bindings=[];
 function bindLink(link,es,en){
  bindings.push(()=>link.setAttribute('href',tr(es,en)));
 }
 function bind(node,field,value){
  if(!Object.hasOwn(interfaceText,value))return;
  const en=interfaceText[value];
  if(field)bindings.push(()=>node.setAttribute(field,tr(value,en)));
  else bindings.push(()=>{node.nodeValue=tr(value,en)});
 }
 for(const el of root.querySelectorAll('*')){
  const englishLink=el.getAttribute('data-href-en');
  if(englishLink)bindLink(el,el.getAttribute('href'),englishLink);
  for(const field of ['aria-label','title','placeholder'])bind(el,field,el.getAttribute(field));
  for(const child of el.childNodes)if(child.nodeType===3)bind(child,null,child.nodeValue);
 }
 const description=document.head?.querySelector('meta[name="description"]');
 if(description)bind(description,'content',description.content);
 return ()=>{
  document.documentElement.lang=language;
  for(const apply of bindings)apply();
  $('languageCode').textContent=language.toUpperCase();
  $('language').value=languageMode;
 };
}
const applyLanguage=staticLabels(document.body);
applyLanguage();

function setLanguage(mode){
 if(!supportedModes.includes(mode))return;
 if(mode!==languageMode){
  languageMode=mode;
  save('language',mode);
 }
 const next=resolveLanguage(mode,navigator);
 if(language===next)return;
 language=next;
 applyLanguage();
 $('toast').hidden=true;
 if(!results.hidden)closeSearch();
 if(graph)draw(false,visibleDepth,graph);
 syncServiceLabels();
 refreshPlayerLanguage();
 if(typeof myOrbit!=='undefined')myOrbit.translate();
}
$('language').onchange=e=>setLanguage(e.target.value);
window.addEventListener('languagechange',()=>{
 if(languageMode!=='auto')return;
 // No destruir una ficha, una comparación o una playlist a medio editar.
 if(overlay.hidden)setLanguage('auto');
 else pendingLanguage=true;
});
let pendingLanguage=false;
function resumeLanguage(){
 if(!pendingLanguage)return;
 pendingLanguage=false;
 if(languageMode==='auto')setLanguage('auto');
}
