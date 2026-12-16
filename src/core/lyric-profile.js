// Perfil local por grabación. Guarda frecuencias numéricas y rasgos agregados,
// sin guardar el texto ni pasarlo por clean(), que memoriza las entradas.
const {registerLyrics,lyricLanguage,compareLyrics,lyricRevision,lyricVector,compareLyricVectors}=(()=>{
 const profiles=new Map(),maxProfiles=128;
 let revision=0;
 function key(v){
  const base=recordingKey(v);
  if(!base)return '';
  // Las ediciones remasterizadas pueden compartir perfil. Una traducción
  // o una pista de acompañamiento no debe cambiar el idioma de la original.
  const title=v.t||v.title;
  if(!/instrumental|version|versión|remix|english|spanish/i.test(title))return base;
  const name=title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if(/\binstrumental\b/.test(name))return base+'|zxx';
  if(/\b(english|ingles)\b/.test(name))return base+'|en';
  if(/\b(spanish|espanol)\b/.test(name))return base+'|es';
  return base;
 }
 // Evitar deducir un idioma de un estribillo repetido o de un anglicismo.
 // El punjabí en caracteres latinos se reconoce por partículas y formas propias.
 const markers={
  en:'the i you your my we our they their them her his these this that those and with where when why what how while would should will have has had from but never always there here was were about into under again just like for didnt dont cant wont its im youre ill out all can know want been got every',
  es:'el los las yo mi mis tus con por para que cuando como donde quien desde porque entre estoy estas tengo tienes quiero hay sin nuestra nuestro contigo conmigo pero eres siempre nunca somos vuelvo puedo nada nadie sobre mas mejor aun soy muy voy aunque otra vez ella ellos ellas nos',
  pa:'mainu tainu tenu saanu sanu ohnu ohna tusi assi sade saade mere meri mera tera tere teri vich wich naal naalo utte kive kiven kade kudi munde jatt jatti yaara rehnda karda kardi lagda lagdi kehnda soniye gall gallan karde diyan daiyan nu te ve ni ne ae aa'
 };
 const languageByWord=new Map();
 for(const [lang,words] of Object.entries(markers)){
  for(const word of words.split(' '))languageByWord.set(word,lang);
 }
 const punjabiHints=new Set('mainu tainu saanu ohnu ohna tusi assi saade vich wich naal naalo utte kive kiven kade kudi munde jatt jatti rehnda karda kardi lagda lagdi kehnda gallan karde diyan daiyan'.split(' '));
 const common=new Set('a an as are is am at be been if of on to so too do did he she it or by in go me us down up no yeah uh oh ah la de del lo al un una se su sus tu ti y o ya es en te le les da di daan je ki'.split(' '));
 function detect(words){
  if(words.length<6)return '';
  const counts={en:new Map(),es:new Map(),pa:new Map()};
  let foreign=0,gurmukhi=0,hangul=0,kana=0;
  for(const word of words){
   const lang=languageByWord.get(word);
   if(lang){
    const bucket=counts[lang];
    bucket.set(word,(bucket.get(word)||0)+1);
   }else if(/[^a-z]/.test(word)){
    foreign++;
    if(/[\u0a00-\u0a7f]/.test(word))gurmukhi++;
    if(/[\uac00-\ud7af]/.test(word))hangul++;
    if(/[\u3041-\u3096\u30a1-\u30fa]/.test(word))kana++;
   }
  }
  if(gurmukhi/words.length>.55)return 'pa';
  if(hangul/words.length>.55)return 'ko';
  if(kana/words.length>.55)return 'ja';
  if(foreign/words.length>.25)return '';
  const votes=Object.entries(counts).map(([lang,bucket])=>({
   lang,score:[...bucket.values()].reduce((sum,n)=>sum+Math.min(2,n),0)
  })).sort((a,b)=>b.score-a.score);
  const [best,next]=votes,bucket=counts[best.lang];
  if(best.score<4||bucket.size<3||best.score<2*next.score)return '';
  if(best.lang==='pa'&&![...bucket.keys()].some(w=>punjabiHints.has(w)))return '';
  // No clasificar una letra entera por unas pocas palabras prestadas.
  const hits=[...bucket.values()].reduce((sum,n)=>sum+n,0);
  return hits/words.length>=.10?best.lang:'';
 }
 // Diccionario temático sencillo. Las familias son compartidas entre
 // idiomas y se omiten del cálculo cuando faltan indicios en alguna letra.
 const topics=new Map();
 [
  'love lover lovers loving heart hearts kiss kisses desire amor amar amo enamorado corazon corazones beso besos besar deseo dil pyar pyaar ishq',
  'lonely loneliness alone goodbye miss missing gone heartbreak soledad solo sola adios extrano despedida olvido ausencia ruptura judai',
  'night nights moon midnight stars darkness noche noches luna medianoche estrellas oscuridad raat chann',
  'memories memory remember yesterday past time years recuerdos recuerdo recordar ayer pasado tiempo anos yaad',
  'dance dancing rhythm party club music beat bailar baila baile ritmo fiesta discoteca musica cancion',
  'rain ocean sea river sky wind sun water waves lluvia oceano mar rio cielo viento sol agua olas',
  'home house family mother father brother sister hogar casa familia madre padre hermano hermana ghar',
  'money wealth fame gold cash rich luxury dinero fama oro riqueza rico lujo paisa paise',
  'streets street city cars car drive road calles calle ciudad carro coche camino carretera gaddi',
  'hope dream dreams future freedom light esperanza sueno suenos futuro libertad luz',
  'fear pain tears crying cry sorrow miedo dolor lagrimas llanto llorar tristeza'
 ].forEach((list,i)=>{for(const word of list.split(' '))topics.set(word,i)});
 function hash(text){
  let value=2166136261;
  for(let i=0;i<text.length;i++)value=Math.imul(value^text.charCodeAt(i),16777619);
  return value>>>0;
 }
 function bump(map,id){map.set(id,(map.get(id)||0)+1)}
 // Los conteos logarítmicos reducen el peso de un coro muy repetido.
 function vector(counts){
  const entries=[...counts].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,160);
  const norm=Math.sqrt(entries.reduce((n,[,count])=>n+Math.log1p(count)**2,0));
  return new Map(entries.map(([id,count])=>[id,Math.log1p(count)/norm]));
 }
 function analyse(text){
  if(typeof text!=='string')return null;
  const lines=text.slice(0,40000).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g,'')
   .normalize('NFC').replace(/\[[^\]\r\n]{0,140}\]/g,' ').split(/[\r\n]+/)
   .map(s=>s.match(/\p{L}[\p{L}\p{M}]*/gu)).filter(Boolean);
  if(!lines.length)return null;
  const words=lines.flat(),language=detect(words),vocab=new Map(),themes=new Map(),phrases=new Map();
  const seen=new Set();
  for(const line of lines){
   seen.add(hash(line.join(' ')));
   let prev;
   for(const word of line){
    const topic=topics.get(word);
    if(topic!=null)bump(themes,topic);
    if(common.has(word)||languageByWord.has(word)){prev=undefined;continue}
    const id=hash(word);
    bump(vocab,id);
    if(prev!==undefined)bump(phrases,hash(prev+'|'+id));
    prev=id;
   }
  }
  if(!language&&(words.length<6||vocab.size<3))return null;
  return {language,vocab:vector(vocab),themes:vector(themes),phrases:vector(phrases),
   length:lines.length>=2?words.length/lines.length:null,
   repeat:lines.length>=3?1-seen.size/lines.length:null};
 }
 function equal(a,b){
  if(!a||a.language!==b.language||a.repeat!==b.repeat||a.length!==b.length)return false;
  for(const name of ['vocab','themes','phrases']){
   if(a[name].size!==b[name].size)return false;
   for(const [id,n] of a[name])if(b[name].get(id)!==n)return false;
  }
  return true;
 }
 function registerLyrics(v,text,instrumental=false){
  const id=key(v);
  if(!id)return false;
  const profile=instrumental?{language:'zxx',vocab:new Map(),themes:new Map(),phrases:new Map()}:analyse(text);
  if(!profile||equal(profiles.get(id),profile))return false;
  profiles.delete(id);
  if(profiles.size>=maxProfiles)profiles.delete(profiles.keys().next().value);
  profiles.set(id,profile);
  revision++;
  return true;
 }
 function lyricLanguage(v){
  return profiles.size?profiles.get(key(v))?.language||'':'';
 }
 function cosine(a,b){
  if(!a.size||!b.size)return null;
  let dot=0;
  for(const [k,n] of a)dot+=n*(b.get(k)||0);
  return Math.min(1,dot);
 }
 function lyricVector(v){
  if(!profiles.size)return;
  const profile=profiles.get(key(v));
  if(profile?.vocab.size>=3)return profile;
 }
 function compareLyrics(a,b){
  const x=lyricVector(a);
  return x?compareLyricVectors(x,lyricVector(b)):null;
 }
 function compareLyricVectors(x,y){
  if(!x||!y)return null;
  // No dar puntos por coincidir en idioma. El fraseo y la repetición
  // por sí solos tampoco alcanzan el umbral de afinidad de letra (0,40).
  let value=.45*cosine(x.vocab,y.vocab),weight=.45;
  function add(w,n){if(n!=null){value+=w*n;weight+=w}}
  add(.30,cosine(x.themes,y.themes));
  add(.10,cosine(x.phrases,y.phrases));
  if(x.length!=null&&y.length!=null)add(.075,Math.min(x.length,y.length)/Math.max(x.length,y.length));
  if(x.repeat!=null&&y.repeat!=null)add(.075,1-Math.abs(x.repeat-y.repeat));
  return Math.min(1,value/weight);
 }
 return {registerLyrics,lyricLanguage,compareLyrics,lyricVector,compareLyricVectors,lyricRevision:()=>revision};
})();
