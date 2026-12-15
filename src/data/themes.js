// Etiquetas editoriales del catálogo inicial, en el orden de cada edición.
// Cada cadena representa una pista. La cadena vacía indica que no se asignó
// un tema, por ejemplo en piezas instrumentales. No se almacenan letras.
const {lyricalThemes,musicalGenres,editorialGenres}=(()=>{
 const rows=[
  // Tame Impala · Currents
  ['pop|pop psicodélico|synth pop|indie pop',[
   'cambio|aceptación','dudas','presente|incertidumbre',
   'cambio|ruptura|superación','ruptura|culpa|despedida','',
   'celos|amor no correspondido|deseo','nostalgia|reencuentro',
   'distancia|cambio','culpa|inseguridad','atracción|inseguridad',
   'celos|desconfianza|inseguridad','cambio|identidad|errores del pasado'
  ]],
  // Tame Impala · The Slow Rush
  ['pop|pop psicodélico|indie pop|disco',[
   'paso del tiempo|rutina','amor|compromiso','incertidumbre|soledad',
   'familia|duelo|perdón','confianza|calma','paso del tiempo|cambio',
   'paso del tiempo|perseverancia','nostalgia|paso del tiempo|superación',
   'amor|incertidumbre|compromiso','paso del tiempo|cambio','',
   'paso del tiempo|compromiso|despedida'
  ]],
  // MGMT · Oracular Spectacular
  ['pop|pop psicodélico|synth pop|indie pop',[
   'fama|juventud|excesos','','juventud|cambio','atracción|deseo',
   'infancia|paso del tiempo','','','','fama|dinero',''
  ]],
  // The Strokes · The New Abnormal
  ['rock|rock alternativo|indie rock|new wave',[
   'conflicto|presión social','amor|espera|sacrificio','nostalgia|amistad|soledad',
   'errores del pasado|relación conflictiva','medioambiente|negación','soledad|vulnerabilidad',
   'soledad|rutina','culpa|cambio','nostalgia|despedida'
  ]],
  // Gorillaz · Plastic Beach
  ['electrónica|pop|rock alternativo|hip hop',[
   '','medioambiente|consumismo','paz','medioambiente|consumismo',
   'amor|energía','consumismo|crítica social','sueños|rutina','',
   'naturaleza|consumismo','amor|compañía|anhelo','ruptura|distancia',
   'dinero|azar','medioambiente|consumismo','dependencia|relación conflictiva',
   'soledad|espera','medioambiente|consumismo'
  ]],
  // Arctic Monkeys · AM
  ['rock|rock alternativo|indie rock|blues rock',[
   'deseo|incertidumbre|obsesión','deseo|incertidumbre|atracción','noche|deseo',
   'atracción|admiración','deseo|nostalgia','noche|atracción|fiesta',
   'música|consuelo','nostalgia|ruptura','noche|deseo|excesos',
   'celos|amor no correspondido','nostalgia|deseo','amor|deseo|anhelo'
  ]],
  // Mac DeMarco · Salad Days
  ['rock|indie rock|indie pop|rock psicodélico',[
   'nostalgia|juventud|paso del tiempo','inseguridad|apariencia','rutina|libertad',
   'ruptura|honestidad','libertad|identidad','amor|distancia|separación',
   'fama|identidad','amor|respeto','soledad|introspección','amor|distancia',''
  ]],
  // Daft Punk · Random Access Memories
  ['electrónica|disco|funk|pop',[
   'música|baile','ruptura|desamor','música|creatividad','identidad|soledad',
   'nostalgia|amor no correspondido','baile|música','identidad|amor|anhelo',
   'fiesta|noche|atracción','amor|sueños','','nostalgia|recuerdos',
   'baile|fiesta',''
  ]],
  // Beach House · Depression Cherry
  ['pop|dream pop|indie pop|shoegaze',[
   'amor|huida','','nostalgia|desamor|consuelo','amor|desilusión','',
   'compromiso|incertidumbre','sueños|soledad','','pérdida|paso del tiempo'
  ]],
  // Juan Luis Guerra 4.40 · Bachata Rosa
  ['música tropical|bachata|merengue|música latina',[
   'amor|anhelo','amor|deseo|atracción','amor|declaración de amor',
   'desamor|nostalgia|ausencia','amor|matrimonio','enamoramiento|deseo|humor',
   'amor|deseo|anhelo','amor|ternura|naturaleza','medioambiente|naturaleza',''
  ]],
  // Aventura · We Broke the Rules
  ['música tropical|bachata|bachata urbana|música latina',[
   'obsesión|amor no correspondido|celos','','ruptura|reconciliación','',
   'familia|sacrificio|crítica social','','raíces|identidad',
   'ruptura|nostalgia|olvido','','obsesión|amor no correspondido|celos'
  ]],
  // Romeo Santos · Fórmula, Vol. 1
  ['música tropical|bachata|bachata urbana|música latina',[
   '','desamor|engaño|arrepentimiento','amor|presión social','separación|anhelo|dependencia',
   'amor|admiración','amor|compromiso|vulnerabilidad','deseo|obsesión',
   'orgullo|arrepentimiento|desamor','','desamor|ruptura','celos|amor no correspondido',
   'amor|apariencia','amor|declaración de amor','deseo|atracción',''
  ]],
  // Bad Bunny · Un Verano Sin Ti
  ['música urbana|reguetón|pop latino|música latina|merengue',[
   'deseo|atracción','fiesta|baile|deseo','atracción|coqueteo',
   'compromiso|soltería|independencia','compromiso|distancia','celos|desamor',
   'atracción|admiración','amor no correspondido|soltería|verano','fiesta|atracción',
   'deseo|atracción|excesos','fiesta|noche','deseo|atracción',
   'baile|coqueteo','enamoramiento|amor|superación','nostalgia|reencuentro',
   'raíces|identidad|crítica social','nostalgia|verano|reencuentro',
   'desamor|olvido|nostalgia','libertad|presión social|independencia',
   'libertad|calma|verano','ruptura|nostalgia|verano','verano|deseo','fiesta|libertad|noche'
  ]],
  // Bad Bunny · DeBÍ TiRAR MáS FOToS
  ['música urbana|reguetón|salsa|música latina',[
   'raíces|identidad|fiesta','fiesta|atracción','nostalgia|baile|desamor',
   'atracción|enamoramiento','verano|coqueteo','atracción|deseo',
   'fiesta|nostalgia|desamor','desamor|orgullo','desamor|recuerdos',
   'deseo|distancia','vulnerabilidad|desamor|distancia','raíces|fiesta',
   'nostalgia|ausencia|desamor','raíces|identidad|crítica social','fiesta|baile',
   'nostalgia|familia|paso del tiempo','raíces|familia|identidad'
  ]],
  // Rosalía · MOTOMAMI
  ['pop latino|reguetón|flamenco|música latina|bachata|electrónica',[
   'cambio|identidad','nostalgia|desamor','fama|ambición','raíces|identidad|orgullo',
   'lujo|dinero','deseo|amor','confianza|fama','familia|distancia|nostalgia',
   'confianza|identidad','cambio|fama','desamor|orgullo','',
   'desamor|aceptación','', 'lujo|apariencia','fama|paso del tiempo|aceptación'
  ]],
  // Rauw Alejandro · VICE VERSA
  ['música urbana|reguetón|pop latino|música latina',[
   'enamoramiento|atracción|baile','deseo|distancia','enamoramiento|amor',
   'deseo|reencuentro','deseo|atracción','amor|ternura','desamor|olvido|superación',
   'atracción|admiración','desamor|excesos','ruptura|incertidumbre','baile|nostalgia',
   '','','atracción|baile'
  ]],
  // Prince Royce · Prince Royce
  ['música tropical|bachata|pop latino|música latina',[
   'amor|compañía|apoyo','amor|apariencia|aceptación','amor|compromiso','amor|celos',
   'amor prohibido|infidelidad|culpa','ruptura|nostalgia|arrepentimiento',
   'despedida|desamor','','','amor|compañía|apoyo'
  ]],
  // Karol G · MAÑANA SERÁ BONITO
  ['música urbana|reguetón|pop latino|música latina',[
   'superación|esperanza','ruptura|deseo','deseo|atracción','amistad|fiesta',
   'desamor|orgullo|superación','ruptura|independencia|superación','enamoramiento|recuerdos',
   'fiesta|atracción','','atracción|deseo','fiesta|deseo',
   'soltería|reencuentro|verano','deseo|atracción','amistad|deseo',
   'desamor|celos|nostalgia','enamoramiento|incertidumbre','superación|esperanza|amor propio'
  ]],
  // The Weeknd · After Hours
  ['pop|synth pop|r&b|new wave',[
   'soledad|excesos|identidad','culpa|ruptura','culpa|relación conflictiva',
   'ruptura|aceptación','fama|pasado|ambición','fama|excesos|huida',
   'excesos|dinero|soledad','adicción|soledad','noche|soledad|anhelo',
   'engaño|desamor','arrepentimiento|ruptura|reencuentro','celos|dependencia',
   'arrepentimiento|soledad|reconciliación','adicción|dolor'
  ]],
  // The Weeknd · Dawn FM
  ['pop|synth pop|r&b|disco',[
   'muerte|transición','adicción|dependencia','deseo|amor no correspondido',
   'deseo|peligro','independencia|compromiso','familia|infancia|pérdida',
   'arrepentimiento|desamor|paso del tiempo','fama|compromiso',
   'amistad|deseo|compromiso','celos|desconfianza','amor|consuelo','',
   'desamor|miedo','infidelidad|engaño','culpa|arrepentimiento|inseguridad',
   'muerte|aceptación|perdón'
  ]],
  // Dua Lipa · Future Nostalgia
  ['pop|dance pop|disco|synth pop',[
   'confianza|independencia','ruptura|superación|independencia','verano|enamoramiento',
   'deseo|baile','enamoramiento|baile|atracción','deseo|calma',
   'enamoramiento|deseo','amor|superación|enamoramiento','enamoramiento|miedo|incertidumbre',
   'deseo|relación conflictiva','crítica social|presión social'
  ]],
  // Daft Punk · Discovery
  ['electrónica|house|disco|dance pop',[
   'fiesta|baile','','sueños|enamoramiento|anhelo','trabajo|perseverancia',
   '','','','','amor|anhelo|despedida','','','','conflicto|reconciliación','baile|música'
  ]],
  // M83 · Hurry Up, We're Dreaming
  ['electrónica|synth pop|dream pop|indie pop',[
   'sueños','noche|ciudad|espera','reencuentro|amor','','despedida|paso del tiempo',
   'infancia|fantasía','','','','','amistad|espera','anhelo|distancia',
   'cambio|libertad','ciudad|huida','','','','','libertad|energía',
   'recuerdos|paso del tiempo','','identidad|perseverancia'
  ]],
  // Lorde · Melodrama
  ['pop|indie pop|synth pop|electropop',[
   'ruptura|superación|desamor','fiesta|incertidumbre','fiesta|juventud',
   'enamoramiento|obsesión','soledad|inseguridad|aceptación','ruptura|desamor',
   'fiesta|soledad','ruptura|recuerdos','nostalgia|ruptura|recuerdos',
   'identidad|soledad','fiesta|juventud|excesos'
  ]],
  // Taylor Swift · 1989
  ['pop|synth pop|electropop|dance pop',[
   'ciudad|cambio|libertad','fama|relación conflictiva|ironía',
   'atracción|reencuentro|relación conflictiva','incertidumbre|miedo|recuerdos',
   'ruptura|arrepentimiento','confianza|presión social|superación','nostalgia|reconciliación',
   'amistad|traición|conflicto','amor|recuerdos|despedida','amor|reconciliación',
   'amor|reencuentro','amor|fama|huida','ruptura|superación|aceptación'
  ]],
  // Radiohead · In Rainbows
  ['rock|rock alternativo|art rock|electrónica',[
   'rutina|errores del pasado','identidad|alienación','deseo|desilusión',
   'atracción|huida','obsesión|amor no correspondido','','muerte|separación',
   'deseo|infidelidad','noche|atracción|fiesta','muerte|despedida|recuerdos'
  ]],
  // Coldplay · Parachutes
  ['rock|rock alternativo|pop rock|britpop',[
   'esperanza|consuelo','amor no correspondido|anhelo','miedo|desconfianza',
   'arrepentimiento|amor|culpa','amor|admiración|sacrificio','culpa|arrepentimiento|perdón',
   'amor|espera','incertidumbre|confianza','cambio|amistad','esperanza|perseverancia'
  ]],
  // Grimes · Art Angels
  ['pop|indie pop|electropop|electrónica',[
   '','fama|presión social','','ruptura|desilusión','','identidad|rebeldía',
   'amor|ciudad','desamor|vulnerabilidad','amistad|recuerdos','nostalgia|cambio',
   'confianza|identidad','apariencia|presión social','','cambio|libertad'
  ]],
  // Lady Gaga · The Fame
  ['pop|electropop|dance pop|synth pop',[
   'fiesta|baile|excesos','deseo|atracción','fama|obsesión|amor','deseo|engaño',
   'ruptura|enamoramiento','fiesta|dinero|lujo','fama|dinero','dinero|amor',
   'atracción|música','fiesta|atracción','independencia|negocios',
   'ruptura|nostalgia','relación conflictiva|deseo','verano|atracción|despedida'
  ]],
  // Coldplay · A Rush of Blood to the Head
  ['rock|rock alternativo|pop rock|britpop',[
   'conflicto|amor','espera|arrepentimiento','incertidumbre|culpa',
   'arrepentimiento|reconciliación|amor','paso del tiempo|incertidumbre',
   'esperanza|naturaleza','amor|admiración|apoyo','nostalgia|arrepentimiento|ausencia',
   'recuerdos|incertidumbre','conflicto|cambio','desesperación|consuelo|esperanza'
  ]]
 ];
 const catalogTopics=rows.map(([genres,tracks])=>{
  const themes=tracks.map(row=>row?row.split('|'):[]);
  const count=new Map();
  for(const tags of themes)for(const tag of tags)count.set(tag,(count.get(tag)||0)+1);
  const frequent=[...count].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([tag])=>tag);
  return {genres:genres.split('|'),themes,frequent};
 });
 // En discos que mezclan varios ritmos, cada grabación conserva su propia
 // familia. Usar el crédito y el título también en recopilaciones y reediciones.
 const recordings=new Map(),mixedAlbums=new Map([
  ['rosalia|motomami',['pop latino','música latina']],
  ['bad bunny|un verano sin ti',['música urbana','reguetón','pop latino','música latina']],
  ['bad bunny|debi tirar mas fotos',['música urbana','reguetón','música latina']]
 ]);
 function classify(artist,genres,...titles){
  if(!recordings.has(artist))recordings.set(artist,new Map());
  for(const title of titles)recordings.get(artist).set(title,genres);
 }
 classify('juan luis guerra',['merengue','música tropical','música latina'],
  'rosalia','a pedir su mano','la bilirrubina','acompaneme civil');
 classify('juan luis guerra',['bachata','bachata romántica','música tropical','música latina'],
  'como abeja al panal','estrellitas y duendes','burbujas de amor','bachata rosa');
 classify('juan luis guerra',['salsa','música tropical','música latina'],'carta de amor');
 classify('juan luis guerra',['música tropical','música latina'],'reforestame');
 classify('rosalia',['reguetón','música urbana','música latina'],
  'saoko','candy','chicken teriyaki','la combi versace');
 classify('rosalia',['dembow dominicano','música urbana','electrónica','música latina'],'bizcochito');
 classify('rosalia',['bachata','bachata romántica','música tropical','pop latino','música latina'],'la fama');
 classify('rosalia',['flamenco','música latina'],'bulerias','sakura');
 classify('bad bunny',['merengue','música tropical','música latina'],'despues de la playa');
 classify('bad bunny',['salsa','música tropical','música latina'],'baile inolvidable','la mudanza');
 classify('bad bunny',['dembow dominicano','música urbana','salsa','música tropical','música latina'],'nuevayol');
 function editorialGenres(a,t){
  if(typeof t!=='string'||!t||!a)return;
  const title=clean(t),artist=a.artists?.[title]||a.artist;
  const credit=clean(artist).replace(/^juan luis guerra (?:y )?4 ?40$/,'juan luis guerra');
  const tracks=recordings.get(credit);
  if(!tracks)return;
  return tracks.get(title)||tracks.get(affinityKey({a,t,artist}))||mixedAlbums.get(credit+'|'+clean(a.title));
 }
 const externalGenres=new WeakMap();
 function lyricalThemes(a,t=''){
  const data=catalogTopics[a?.i];
  if(!data)return a?.topicTrack && t===a.topicTrack ? a.topics : [];
  return t?data.themes[a.tracks.indexOf(t)]||[]:data.frequent;
 }
 function musicalGenres(a,t=''){
  const curated=editorialGenres(a,t);
  if(curated)return curated;
  const data=catalogTopics[a?.i];
  if(data)return data.genres;
  if(typeof t==='string'&&t&&a){
   const title=clean(t),store=a.storeGenres?.[title],tags=a.trackGenres?.[title];
   if(store||Array.isArray(tags)&&tags.length){
    const labels=[store,...(Array.isArray(tags)?tags:[])].filter(tag=>typeof tag==='string'&&tag.trim());
    if(labels.length)return unique(labels.map(tag=>tag.toLowerCase().trim()));
   }
  }
  if(a?.profileGenres)return a.profileGenres;
  if(!a?.storeGenre)return [];
  if(!externalGenres.has(a))externalGenres.set(a,[a.storeGenre.toLowerCase().trim()].filter(Boolean));
  return externalGenres.get(a);
 }
 return {lyricalThemes,musicalGenres,editorialGenres};
})();
