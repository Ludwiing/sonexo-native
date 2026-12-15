// El catálogo, las claves de grupo y los resultados en caché conservan sus
// etiquetas originales. Solo la interfaz traduce los términos conocidos.
const englishMusicTerms={
 // Relaciones y datos musicales.
 'misma progresión':'same progression','progresión similar':'similar progression',
 'misma secuencia de acordes':'same chord sequence','acordes similares':'similar chords',
 'misma estructura':'same structure','estructura similar':'similar structure',
 'mismo artista':'same artist','época cercana':'similar era','mismo álbum':'same album',
 'conexión de origen':'original connection','escuchas en común':'shared listening sessions',
 'misma tonalidad':'same key','perfil rítmico':'rhythmic profile',
 // Géneros, instrumentación y estilos.
 'acústico':'acoustic','atmósfera etérea':'ethereal sound',
 'bachata romántica':'romantic bachata','bachata urbana':'urban bachata',
 'baile':'dance','bajo':'bass','bajo melódico':'melodic bass','balada':'ballad',
 'campanas':'bells','coros':'backing vocals','desarrollo progresivo':'gradual build',
 'dembow dominicano':'Dominican dembow',
 'electrónica':'electronic','guitarra rítmica':'rhythm guitar','guitarras':'guitars',
 'melancolía':'melancholy','música latina':'Latin music','música navideña':'Christmas music',
 'música tropical':'tropical music','música urbana':'urban music','otros':'other',
 'percusión':'percussion','percusión caribeña':'Caribbean percussion',
 'pop latino':'Latin pop','pop psicodélico':'psychedelic pop','pop tropical':'tropical pop',
 'psicodelia':'psychedelia','r&b':'R&B','reguetón':'reggaeton','ritmo urbano':'urban beat',
 'metal alternativo':'alternative metal','rock alternativo':'alternative rock','rock psicodélico':'psychedelic rock',
 'romántico':'romantic','saxofón':'saxophone','sintetizadores':'synths',
 'sintetizadores retro':'retro synths','urbano':'urban',
 // Temas de las letras.
 'aceptación':'acceptance','adicción':'addiction','admiración':'admiration','alienación':'alienation',
 'ambición':'ambition','amistad':'friendship','amor':'love','amor no correspondido':'unrequited love',
 'amor prohibido':'forbidden love','amor propio':'self-love','anhelo':'longing',
 'apariencia':'appearances','apoyo':'support','arrepentimiento':'regret',
 'atracción':'attraction','ausencia':'absence','azar':'chance','calma':'calm',
 'cambio':'change','celos':'jealousy','ciudad':'city life','compañía':'companionship',
 'compromiso':'commitment','confianza':'trust','conflicto':'conflict','consuelo':'comfort',
 'consumismo':'consumerism','coqueteo':'flirting','creatividad':'creativity',
 'crítica social':'social commentary','culpa':'guilt','declaración de amor':'declaration of love',
 'dependencia':'dependence','desamor':'heartbreak','desconfianza':'distrust','deseo':'desire',
 'desesperación':'despair','desilusión':'disappointment','despedida':'farewell',
 'dinero':'money','distancia':'distance','dolor':'pain','dudas':'doubt','duelo':'grief',
 'enamoramiento':'falling in love','energía':'energy','engaño':'deception',
 'errores del pasado':'past mistakes','espera':'waiting','esperanza':'hope','excesos':'excess',
 'fama':'fame','familia':'family','fantasía':'fantasy','fiesta':'partying','honestidad':'honesty',
 'huida':'escape','identidad':'identity','incertidumbre':'uncertainty','independencia':'independence',
 'infancia':'childhood','infidelidad':'infidelity','inseguridad':'insecurity','introspección':'introspection',
 'ironía':'irony','juventud':'youth','libertad':'freedom','lujo':'luxury','matrimonio':'marriage',
 'medioambiente':'the environment','miedo':'fear','muerte':'death','música':'music',
 'naturaleza':'nature','navidad':'Christmas','negación':'denial','negocios':'business',
 'noche':'night','obsesión':'obsession','olvido':'forgetting','orgullo':'pride','pasado':'the past',
 'paso del tiempo':'passage of time','paz':'peace','peligro':'danger','pérdida':'loss',
 'perdón':'forgiveness','perseverancia':'perseverance','presente':'the present',
 'presión social':'social pressure','raíces':'roots','rebeldía':'rebellion',
 'reconciliación':'reconciliation','recuerdos':'memories','reencuentro':'reunion',
 'relación conflictiva':'troubled relationship','respeto':'respect','ruptura':'breakup',
 'rutina':'routine','sacrificio':'sacrifice','separación':'separation','soledad':'loneliness',
 'soltería':'single life','sueños':'dreams','superación':'overcoming adversity',
 'ternura':'tenderness','trabajo':'work','traición':'betrayal','transición':'transition',
 'verano':'summer','vulnerabilidad':'vulnerability'
};
function musicTerm(text){
 if(!text||tr('es','en')==='es')return text;
 const key=text.toLowerCase();
 const english=key.startsWith('letra · ')?'lyrics · '+musicTerm(text.slice('letra · '.length)):
  Object.hasOwn(englishMusicTerms,key)?englishMusicTerms[key]:null;
 if(!english)return text;
 return text[0]===key[0]?english:english[0].toUpperCase()+english.slice(1);
}
