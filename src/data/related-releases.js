// Muestras editoriales para ampliar el catálogo de metal. El álbum sigue
// abierto a que Apple complete la lista y los créditos al consultarlo.
function indexRelatedReleases(){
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
  trackTags.set(idFor(a,t),profile);
 }
 const pool=byId.get('1761395746');
 const edition=[["Views from the Sun", 1761395747], ["Nurture", 1761395748], ["The Haze", 1761396049], ["Red Summer", 1761396050], ["In My Skin", 1761396051], ["All the Light We Don't See", 1761396053], ["Lily & the Moon", 1761396054], ["Coven", 1761396055], ["Human", 1761396056], ["Netherplace", 1761396057], ["Where We Go When We Die", 1761396058]];
 pool.tracks=edition.map(([track])=>track);
 pool.storeIds=Object.fromEntries(edition.map(([track,id])=>[clean(track),id]));
 trackTags.set(idFor(SEED.find(a=>a.artist==='Thornhill'&&a.title==='Heroine'),'Arkangel'),['atmósfera etérea','distorsión']);
}
