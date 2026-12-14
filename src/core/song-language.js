// Idioma principal de la voz. '' indica que no hay una señal suficiente
// o que la canción es bilingüe sin un idioma dominante. zxx es instrumental.
const songLanguage=(()=>{
 const cache=new WeakMap(),recordings=new Map();
 // Solo para las pistas de las ediciones locales. Las excepciones se
 // identifican por nombre para no depender del orden de las pistas.
 const spanish=new Set(['Bachata Rosa','We Broke the Rules','Fórmula, Vol. 1','Un Verano Sin Ti',
  'DeBÍ TiRAR MáS FOToS','MOTOMAMI','VICE VERSA','Prince Royce','MAÑANA SERÁ BONITO']);
 const english=new Set(['Currents','The Slow Rush','Oracular Spectacular','The New Abnormal',
  'Plastic Beach','AM','Salad Days','Random Access Memories','Depression Cherry','After Hours',
  'Dawn FM','Future Nostalgia','Discovery',"Hurry Up, We're Dreaming",'Melodrama','1989',
  'In Rainbows','Parachutes','Art Angels','The Fame','A Rush of Blood to the Head']);
 const exceptions={
  'Currents':{Gossip:'zxx'},
  'Plastic Beach':{'Orchestral Intro':'zxx'},
  'Salad Days':{"Jonny's Odyssey":'zxx'},
  'Random Access Memories':{Motherboard:'zxx'},
  'We Broke the Rules':{'I Believe':'',Gone:''},
  'Fórmula, Vol. 1':{Promise:'','All Aboard':'en'},
  'VICE VERSA':{Brazilera:''},
  'Prince Royce':{'Stand by Me':'','Stand by Me (Dance Version)':'',Crazy:'en','Rock the Pants':''},
  'Discovery':{Aerodynamic:'zxx',Nightvision:'zxx',Voyager:'zxx','Veridis Quo':'zxx','Short Circuit':'zxx'},
  "Hurry Up, We're Dreaming":{'Where the Boats Go':'zxx','Train to Pluton':'zxx','When Will You Come Home?':'zxx',
   'Another Wave from You':'zxx','Year One, One UFO':'zxx',Fountains:'zxx','Echoes of Mine':'fr','Klaus I Love You':'zxx'},
  'Art Angels':{'Scream (feat. Aristophanes)':'zh'}
 };
 function index(){
  for(const a of SEED){
   const language=spanish.has(a.title)?'es':english.has(a.title)?'en':'';
   if(!language)continue;
   for(const t of a.tracks){
    // La clave musical agrupa remixes y versiones. Una traducción no
    // debe sobrescribir la anotación de la grabación original.
    if(explicit(clean(t)))continue;
    recordings.set(recordingKey(item(a,t)),exceptions[a.title]?.[t]??language);
   }
  }
  // Las selecciones navideña y de listas solo aportan pistas concretas.
  // No extender esas etiquetas a futuras publicaciones de cada intérprete.
  for(const [artist,tracks,language='en'] of [
   ['Wham!',['Last Christmas']],['Mariah Carey',['All I Want for Christmas Is You']],
   ['Ariana Grande',['Santa Tell Me']],['Kelly Clarkson',['Underneath the Tree']],
   ['Sia',['Snowman']],['Brenda Lee',["Rockin' Around the Christmas Tree"]],['Bobby Helms',['Jingle Bell Rock']],
   ['Olivia Rodrigo',['drivers license','traitor','deja vu','good 4 u']],
   ['Morgan Wallen',['Last Night','Everything I Love','One Thing At A Time','Thinkin’ Bout Me']],
   ['Ella Langley',['nicotine','you look like you love me','paint the town blue','cowboy friends']],
   ['Ella Langley & Riley Green',['you look like you love me']],
   ['Shubh',['Ace','Bounce','Moves','Broken'],'pa'],
   ['Drake',['Make Them Cry','Dust','Whisper My Name','Janice STFU','No To Atlanta','Shabang','Make Them Pay',
    'Burning Bridges','National Treasures','B’s On The Table','What Did I Miss?','Plot Twist','2 Hard 4 The Radio',
    'Make Them Remember','Little Birdie','Don’t Worry','Firm Friends','Let Them Know','Wants and Needs',
    'God’s Plan','Hotline Bling','One Dance','Passionfruit','Nonstop','Nice for What']]
  ])for(const t of tracks)recordings.set(recordingKey({artist,t}),language);
 }
 const codes=new Map(Object.entries({
  eng:'en',english:'en',ingles:'en',spa:'es',spanish:'es',espanol:'es',castellano:'es',
  por:'pt',fra:'fr',fre:'fr',ita:'it',deu:'de',ger:'de',pan:'pa',punjabi:'pa',hin:'hi',
  kor:'ko',jpn:'ja',zho:'zh',chi:'zh',rus:'ru',ara:'ar',instrumental:'zxx',zxx:'zxx'
 }));
 function code(value){
  if(typeof value!=='string')return '';
  const token=clean(value.split(/[-_]/)[0]);
  return codes.get(token)||(/^[a-z]{2}$/.test(token)&&token!=='xx'?token:'');
 }
 function explicit(title){
  if(/\binstrumental(?: version| mix| edit)?$/.test(title))return 'zxx';
  if(/\b(?:english (?:version|remix|edit)|(?:version )?en ingles|in english)$/.test(title))return 'en';
  if(/\b(?:spanish (?:version|remix|edit)|(?:version )?en espanol|in spanish)$/.test(title))return 'es';
  return '';
 }
 // Último recurso para el catálogo externo. Descartar créditos, nombres
 // de versiones y términos ambiguos. No usar país, género ni idioma de UI.
 const en=/\b(?:the|your|you|our|them|they|what|when|wanna|need|with|without|where|why|never|love|heart|my|night|dream|every|would|again|light|want|could|girl|boy|only|song|last|time|know|give|don t|can t|let|feel|got|take|this|that|like|how|home|from|mind|world|away|back|one|two|make|cry|out|for|all|and|of)\b/g;
 const es=/\b(?:que|quiero|quieres|tengo|contigo|alguien|nunca|siempre|nuestro|nuestra|donde|cuando|como|por|porque|quien|con|sin|te|tu|tus|mi|mis|para|soy|eres|esa|ese|esta|estas|estoy|dime|vida|tiempo|noche|una|del|las|los|corazon|cancion|amor|luna|ojos|y|el|la|un|hay|amo|todo|todos|mas|vez|puedo|puedes|tiene|sabes|olvidar|vuelve|quiereme|voy|siento|solo|mejor|ti)\b/g;
 function estimate(title){
  const name=title.replace(/\s+(?:feat(?:uring)?|ft)\.?\s+.*$/i,'').replace(/\([^)]*\)|\[[^\]]*\]/g,' ').split(/\s+[-–—]\s+/)[0];
  if(/[\u0a00-\u0a7f]/.test(name))return 'pa';
  if(/[\uac00-\ud7af]/.test(name))return 'ko';
  if(/[\u3041-\u3096\u30a1-\u30fa]/.test(name))return 'ja';
  const words=clean(name);
  const spanish=new Set(words.match(es)),english=new Set(words.match(en));
  if(!english.size&&(spanish.size>=2||/\b(?:corazon|cancion|quiero|contigo|quiereme)\b/.test(words)))return 'es';
  if(!spanish.size&&english.size>=2)return 'en';
  return '';
 }
 return function songLanguage(v){
  if(typeof v?.t!=='string'||!v.t)return '';
  const title=clean(v.t);
  const language=v.lyricsLanguage||v.language||v.a?.trackLanguages?.[title];
  if(language==='mul')return '';
  const declared=code(language);
  if(declared)return declared;
  const stored=cache.get(v);
  if(stored&&stored.t===v.t&&stored.artist===v.artist&&stored.albumArtist===v.a?.artist)return stored.language;
  if(!recordings.size)index();
  const label=explicit(title)||(recordings.get(recordingKey(v))??estimate(v.t));
  cache.set(v,{t:v.t,artist:v.artist,albumArtist:v.a?.artist,language:label});
  return label;
 };
})();
