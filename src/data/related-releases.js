// Muestras editoriales para ampliar los mapas de rock y metal. El álbum sigue
// abierto a que Apple complete la lista y los créditos al consultarlo.
function indexRelatedReleases(){
 // Fichas de Apple Music de cuatro discos de rock venezolano. Se mantienen
 // abiertas para cargar el disco entero cuando se consulte la lista de pistas.
 const latinRock=[
  ["Frisbee", 2002, "1198607077", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/07/f5/7b/07f57b11-1b68-310c-af82-55362bd41a88/792278028922.png/512x512bb.jpg", [["Sanitarios", 1198607079], ["El Mar", 1198607080], ["Retrovisor", 1198607081], ["Las Notas", 1198607082], ["El Último Polvo", 1198607083], ["Surfer Girl", 1198607084], ["La Terraza", 1198607085]]],
  ["Caramelos de Cianuro", 2010, "1198622532", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/d7/0f/1b/d70f1be0-8a5f-3107-d839-6b266676c87c/CDC_FRONT.jpg/512x512bb.jpg", [["Verano", 1198622538], ["Rubia Sol Morena Luna", 1198622540], ["La Casa", 1198622542], ["2 Caras 2 Corazones", 1198622543], ["Adiós Amor", 1198622547]]],
  ["Miss Mujerzuela", 2000, "1198681438", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/1b/02/e8/1b02e8ee-c7d1-1941-b4a2-5290335dcdc8/792278028939.png/512x512bb.jpg", [["Asunto Sexual", 1198681495], ["El Flaco", 1198681497], ["Las Estrellas", 1198681499], ["Veronica", 1198681504]]],
  ["8", 2015, "1198632499", "https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/cd/b6/a6/cdb6a68c-6c4c-9e50-bbe7-056fdc1354ee/8.jpg/512x512bb.jpg", [["Secreto", 1198632504], ["Tu Eres de Esas", 1198632513], ["El Instante Paso", 1198632514], ["Abismo", 1198632678]]]
 ];
 for(const [title,year,id,cover,tracks] of latinRock){
  addAlbum({id,title,artist:'Caramelos de Cianuro',year,storeArtist:74344267,cover,origin:'apple',complete:false,
   tracks:tracks.map(([t])=>t),storeIds:Object.fromEntries(tracks.map(([t,k])=>[clean(t),k])),
   url:'https://music.apple.com/us/album/'+id,tags:['rock latino','rock alternativo','guitarras'],
   profileGenres:['rock latino','rock alternativo']});
 }
 // Referencias de rock en español para diversificar la primera órbita
 // aun cuando el catálogo remoto no haya respondido.
 const rockEnEspanol=[
  ["Soda Stereo","Canción Animal","De Música Ligera",1990,"321882757",321882958,302907,"https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/60/18/68/601868f7-68ba-9416-af42-b26b2f68035f/mzi.qyqtvoxs.jpg/512x512bb.jpg","rock alternativo"],
  ["Los Enanitos Verdes","Contrarreloj","La Muralla Verde",1986,"321742450",321742561,132403,"https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/cb/e9/b0/cbe9b038-cedc-dc00-2467-e11cbd49c9da/mzi.ypruxoeg.jpg/512x512bb.jpg","pop rock"],
  ["La Ley","Uno","Aquí",2000,"280674364",280674400,2143112,"https://is1-ssl.mzstatic.com/image/thumb/Music/e3/b6/5e/mzi.jjylcskb.jpg/512x512bb.jpg","rock alternativo"],
  ["Aterciopelados","El Dorado","Boléro Falaz",1995,"254792925",254793125,296208,"https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/4f/37/5a/4f375ac6-03b8-2c7f-fc72-b5ecaa11be12/743212620429.jpg/512x512bb.jpg","rock alternativo"],
  ["Caifanes","El Nervio del Volcán","Afuera",1994,"205385037",205385055,168944293,"https://is1-ssl.mzstatic.com/image/thumb/Features115/v4/a9/d2/d2/a9d2d2cd-1be4-f8b0-574d-cd994aedd277/dj.yduzfbus.jpg/512x512bb.jpg","rock gótico"],
  ["Zoé","Memo Rex Commander y el Corazón Atómico de la Vía Láctea","Vía Láctea",2006,"1472299930",1472299942,180563153,"https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/c9/c1/90/c9c19091-b959-5ed8-7f1d-090e1baa137b/194491001506.jpg/512x512bb.jpg","rock alternativo"],
  ["Maná","Sueños Líquidos","Clavado en un Bar",1997,"306124292",306124358,89034,"https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/a3/39/fd/a339fdf6-e8f6-0a88-8799-b1db02c3aee9/mzi.nvqsivqv.jpg/512x512bb.jpg","pop rock"],
  ["Babasónicos","Infame","Irresponsables",2003,"403659432",403659455,142116459,"https://is1-ssl.mzstatic.com/image/thumb/Music2/v4/15/ad/ad/15adad7d-6786-dc25-7a18-c79169b3f842/dj.vcmgfipy.jpg/512x512bb.jpg","rock alternativo"]
 ];
 for(const [artist,title,t,year,id,track,storeArtist,cover,genre] of rockEnEspanol){
  addAlbum({id,title,artist,year,storeArtist,cover,origin:'apple',complete:false,
   tracks:[t],storeIds:{[clean(t)]:track},url:'https://music.apple.com/us/album/'+id,
   tags:['rock latino',genre,'guitarras'],profileGenres:['rock latino',genre]});
 }
 // Conservar la edición local completa aunque el perfil solo traiga una pista.
 const editions=new Map([
  ['1487438250',[["Theme",1487438626],["Aggressive Evolution",1487438633],["Broken Vision Rhythm",1487438637],["Two-Way Mirror",1487438771],["451 Days",1487438777],["New Faces in the Dark",1487438780],["Red Room",1487438783],["Screaming",1487438787],["Is It Really You?",1487438791],["Gored",1487438794],["Heavy Is the Head That Falls with the Weight of a Thousand Thoughts",1487439057],["A Sad Cartoon",1487439060],["A Sad Cartoon (Reprise)",1487439186],["I Let It in and It Took Everything...",1487439196]]],
  ['1584622643',[["Sun Killer",1584622645],["Hurt You",1584622646],["Yellowjacket (feat. Sam Carter)",1584622647],["The Summit",1584622648],["Secret Garden",1584622649],["Silk In the Strings",1584622650],["Holy Roller",1584622651],["Eternal Blue",1584622652],["We Live In a Strange World",1584622653],["Halcyon",1584622654],["Circle With Me",1584622655],["Constance",1584622806]]],
  ['1761570808',[["Absence Persistent",1761570809],["Shade Astray",1761570810],["Labyrinthine",1761570811],["Without a Whisper",1761570812],["False Meridian",1761570813],["Reverie",1761570814],["Immolation of Night",1761570815],["Purity Weeps",1761570816],["Void Surfacing",1761570817],["Emberglow",1761570818],["Elysium",1761570819]]],
  ['1762964038',[["Snowblood",1762964039],["Gungrave",1762964040],["Divisionary",1762964041],["House of Glass",1762964042],["Shadow Autonomous",1762964043],["Electric Twilight",1762964044],["Scorpion Hymn",1762964045],["Lunar Halo",1762964046],["Vanish Canvas",1762964047],["Eidolon",1762964048],["Remnant",1762964049],["Memory Fiction",1762964050],["Sol Absentia",1762964051],["Psalm of Sedition",1762964052],["Nigh to Silence",1762964053],["Vanish Canvas (feat. Courtney LaPlante) [Alternate Version]",1762964054],["Stockholm Syndrome",1762964056],["Light My Way",1762964058],["Heresy",1762964270]]]
 ]);
 const releases=[
  ["Thornhill","The Dark Pool","Where We Go When We Die",2019,"1761395746",1761396058,255330831,"https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/72/e2/78/72e278af-8abf-05a7-d6e2-e8d3206c3276/194491178291.png/400x400bb.jpg","metal alternativo",["atmósfera etérea","distorsión","desarrollo progresivo"]],
  ["Loathe","I Let It in and It Took Everything","Two-Way Mirror",2020,"1487438250",1487438771,377883434,"https://is1-ssl.mzstatic.com/image/thumb/Music123/v4/96/00/0d/96000d08-9403-fcfa-a865-178160a13313/cover.jpg/400x400bb.jpg","metal alternativo",["atmósfera etérea","distorsión","shoegaze"]],
  ["Invent Animate","Heavener","Without a Whisper",2023,"1761570808",1761570812,505183798,"https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/67/53/b5/6753b5d8-6d70-6d9b-f7ef-05f17677cdae/197187359233.png/400x400bb.jpg","metal progresivo",["atmósfera etérea","desarrollo progresivo"]],
  ["Spiritbox","Eternal Blue","Circle With Me",2021,"1584622643",1584622655,1293047384,"https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/6a/dc/82/6adc8230-3041-26c5-9d8f-d5b97acc09d0/4050538694772.jpg/400x400bb.jpg","metal alternativo",["distorsión","contraste vocal"]],
  ["ERRA","ERRA","Vanish Canvas",2021,"1762964038",1762964047,408917738,"https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/4a/44/b2/4a44b267-a1fa-00a1-a33a-da047f463e95/196626035042.png/400x400bb.jpg","metal progresivo",["distorsión","desarrollo progresivo"]],
 ];
 for(const [artist,title,t,year,id,track,storeArtist,cover,genre,profile] of releases){
  const a=addAlbum({id,title,artist,year,storeArtist,cover,origin:'apple',complete:false,
   tracks:[t],storeIds:{[clean(t)]:track},url:'https://music.apple.com/us/album/'+id,
   tags:['metalcore',genre,'guitarras','rock alternativo'],profileGenres:['rock',genre,'metalcore']});
  const edition=editions.get(id);
  if(edition&&!a.complete){
   a.tracks=unique([...edition.map(([name])=>name),...a.tracks]);
   a.storeIds={...Object.fromEntries(edition.map(([name,key])=>[clean(name),key])),...a.storeIds};
  }
  trackTags.set(idFor(a,t),profile);
 }
 const pool=byId.get('1761395746');
 const edition=[["Views from the Sun", 1761395747], ["Nurture", 1761395748], ["The Haze", 1761396049], ["Red Summer", 1761396050], ["In My Skin", 1761396051], ["All the Light We Don't See", 1761396053], ["Lily & the Moon", 1761396054], ["Coven", 1761396055], ["Human", 1761396056], ["Netherplace", 1761396057], ["Where We Go When We Die", 1761396058]];
 pool.tracks=edition.map(([track])=>track);
 pool.storeIds=Object.fromEntries(edition.map(([track,id])=>[clean(track),id]));
 trackTags.set(idFor(SEED.find(a=>a.artist==='Thornhill'&&a.title==='Heroine'),'Arkangel'),['atmósfera etérea','distorsión']);
}
