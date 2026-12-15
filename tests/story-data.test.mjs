import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {localizedModule} from './localized-module.mjs';

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
function setup(language='es',apple,navigator={},catalogRows){
 const source=[...engineFiles,'shared/ui.js','shared/artwork.js','features/playlist/mix.js',
  'features/library/galaxies.js','features/share/story-data.js','services/itunes.js','data/seasonal.js'].map(read).join('\n');
 return localizedModule({language},'SEED','matchMedia','apple','navigator','catalogRows',[source,
  read('core/orbit.js').replace('export function','function'),
  `function rememberSample(){}
  function sleighRide(){
   for(const a of seasonalTracks)addAlbum({...a,topicTrack:a.tracks[0]});
   const row={kind:'song',trackName:'Sleigh Ride',artistName:'The Ronettes',collectionArtistName:'Various Artists',
    collectionName:'A Christmas Gift For You From Phil Spector',collectionId:336036941,
    primaryGenreName:'Christmas: Classic',releaseDate:'1963-11-22'};
   return item(fromStore(row),row.trackName);
  }
  return {storyData,related,item,match,orbitRanking,orbitGroups,orbitSongSystems,orbitBonds,albums,
   minOrbitAffinity,sleighRide,songs:SEED.map(a=>item(a,a.tracks[0]))}`
 ].join('\n'))(JSON.parse(read('data/catalog.json')),()=>({matches:false}),apple,navigator,catalogRows);
}

test('La historia conserva el centro y la estrella del mapa, sin alterar el orden de reproducción',()=>{
 const {storyData,related,songs,match,item,albums,minOrbitAffinity}=setup();
 const root=songs[0],edges=related(root),original=edges.slice();
 const story=storyData.galaxy(root,edges,{lead:3});
 assert.equal(story.kind,'galaxy');
 assert.equal(story.title,root.title);
 assert.equal(story.subtitle,root.artist);
 assert.equal(story.center.seedId,root.a.id);
 assert.equal(story.center.art[0],root.a.cover);
 assert.equal(story.items.length,8);
 assert.deepEqual(story.highlights,story.items.slice(0,3));
 assert.equal(story.highlights[0].title,edges[2].v.title);
 assert.equal(story.highlights[0].percent,match(root,edges[2].v,true).percent);
 assert.equal(story.items.filter(p=>p.lead).length,1);
 assert.equal(story.stats[0],'8 conexiones');
 const parents=story.items.map(p=>edges.find(row=>row.v.title===p.title).v);
 const degree=parents.map(()=>0);
 assert.ok(story.bonds.length>0);
 for(const {i,j} of story.bonds){
  assert.ok(i<j&&j<parents.length);
  const link=match(parents[i],parents[j]);
  assert.ok(link.linked&&link.score>=minOrbitAffinity);
  assert.ok(++degree[i]<=2&&++degree[j]<=2);
 }
 assert.equal(story.branches.length,story.items.length);
 const all=[story.center,...story.items,...story.branches.flat()];
 assert.equal(new Set(all.map(p=>p.title)).size,all.length);
 assert.equal(story.branches.flat().length,96);
 for(const [i,branch] of story.branches.entries()){
  const parent=parents[i];
  assert.equal(branch.length,12);
  assert.ok(branch[0].lead&&branch.slice(1).every(m=>!m.lead&&m.percent<=branch[0].percent));
  for(const moon of branch){
   const song=item(albums.find(a=>a.id===moon.seedId),moon.title);
   assert.equal(moon.percent,match(parent,song,true).percent);
   assert.ok(match(parent,song).linked);
  }
 }
 assert.deepEqual(story.branches,storyData.galaxy(root,edges,{lead:3}).branches);
 assert.deepEqual(edges,original);
});

test('Sleigh Ride reparte 72 canciones afines entre sus seis ramas sin alterar los totales directos',()=>{
 const {storyData,related,match,sleighRide,item,albums}=setup();
 const root=sleighRide(),edges=related(root,6),story=storyData.galaxy(root,edges,{lead:1});
 assert.deepEqual(story.stats,['6 conexiones','7 artistas']);
 assert.deepEqual(story.branches.map(b=>b.length),[12,12,12,12,12,12]);
 const all=[story.center,...story.items,...story.branches.flat()];
 assert.equal(new Set(all.map(p=>p.title)).size,all.length);
 for(const [i,branch] of story.branches.entries()){
  const parent=edges.find(e=>e.v.title===story.items[i].title).v;
  for(const moon of branch){
   const v=item(albums.find(a=>a.tracks.includes(moon.title)),moon.title);
   const comparison=match(parent,v,true);
   assert.ok(comparison.linked);
   assert.equal(moon.percent,comparison.percent);
  }
 }
 assert.deepEqual(story.branches,storyData.galaxy(root,edges,{lead:1}).branches);
});

test('Las canciones de capas profundas se vuelven a comparar con el planeta que se dibuja',()=>{
 const {storyData,item,match,songs:[root,parent]}=setup();
 const edges=[{v:parent,depth:0,parent:-1,score:8,linked:true}];
 const v=item(parent.a,'Órbita nueva'),local=match(parent,v,true);
 assert.ok(local.linked);
 const deep={v,depth:2,parent:1,score:.999,seedBpm:110,linked:true};
 const records=[...edges,{v:item(parent.a,'Conector'),parent:0,depth:1,score:8,linked:true},deep,
  {...deep,v:item({id:'a',title:'a',artist:'Otro',tracks:[],tags:[]},'Sin evidencia')},
  {...deep,v:item(parent.a,'Rama rota'),parent:99}];
 const [branch]=storyData.galaxy(root,edges,null,records).branches;
 assert.equal(branch.find(m=>m.title===v.title)?.percent,local.percent);
 assert.ok(!branch.some(m=>m.title==='Sin evidencia'||m.title==='Rama rota'));
});

test('Las ramas conservan su padre aunque la estrella cambie el orden. Otras canciones del mismo disco son válidas',()=>{
 const {storyData,songs,related,item}=setup();
 const root=songs[0],edges=related(root).map(row=>({...row,depth:0,parent:-1}));
 const parent=edges[2].v;
 const moon=t=>({v:item(parent.a,t),depth:1,parent:2,score:12,linked:true});
 const records=[...edges,moon('Isla violeta'),moon('Isla violeta (Live)'),moon('Agua azul'),
  {...moon('Inexistente'),linked:false},moon(root.title),{...moon('Sin origen'),parent:500}];
 const story=storyData.galaxy(root,edges,{lead:3},records);
 assert.equal(story.items[0].title,parent.title);
 for(const title of ['Isla violeta','Agua azul']){
  assert.ok(story.branches[0].some(p=>p.title===title&&p.seedId===parent.a.id));
 }
 assert.ok(!story.branches.flat().some(p=>[root.title,'Isla violeta (Live)','Inexistente','Sin origen'].includes(p.title)));
 assert.equal(story.stats[0],'8 conexiones');
});

test('Sin pista o sin coincidencias no se explora el catálogo para decorar el fondo',()=>{
 const {storyData,songs:[root,a],item,albums}=setup();
 albums.push({get tracks(){throw Error('consulta innecesaria')}});
 assert.equal(storyData.galaxy(item(root.a),[]),null);
 assert.deepEqual(storyData.galaxy(root,[]).branches,[]);
 assert.deepEqual(storyData.galaxy(root,[{v:a,linked:false,score:18}]).branches,[[]]);
 assert.deepEqual(storyData.galaxy(root,[{v:a,score:0}]).branches,[[]]);
});

test('En una sesión larga la búsqueda de portadas se acota al catálogo local y la ventana reciente',()=>{
 const {storyData,songs:[root],related,albums}=setup(),edges=related(root);
 const old={get tracks(){throw Error('se examinó un álbum fuera de la ventana')}};
 albums.push(...Array(100).fill(old),{tracks:Array(1600).fill('')});
 const {branches}=storyData.galaxy(root,edges);
 assert.ok(branches.flat().length>0&&branches.flat().length<=96);
});

test('La afinidad usa la escala del proveedor y excluye versiones repetidas y orígenes sin vínculo',()=>{
 const {storyData,songs:[root,a,b,c],match}=setup('en');
 const story=storyData.galaxy(root,[{v:root,score:500},{v:b,score:0,origin:true,linked:false},
  {v:a,score:.857,seedBpm:120},{v:a,score:.8,seedBpm:120},{v:c,score:20,depth:1}]);
 assert.equal(story.heading,'Acoustic affinity');
 assert.equal(story.stats[0],'1 connection');
 assert.deepEqual(story.highlights.map(p=>p.percent),[86]);
 assert.equal(story.items.length,2);
 assert.equal(story.items[1].linked,false);
 assert.equal(story.items[1].percent,null);
 const local=storyData.galaxy(root,[{v:b,score:500,reasons:['ListenBrainz']}]);
 assert.equal(local.highlights[0].percent,match(root,b,true).percent);
 assert.deepEqual(storyData.galaxy(root,[]).highlights,[]);
});

test('Un título sin portada ni evidencia musical no recibe una afinidad inventada',()=>{
 const {storyData,item}=setup();
 const song=title=>item({id:title,title,artist:'Grupo',tracks:[title],tags:[],cover:'data:text/plain,privado'},title);
 const story=storyData.galaxy(song('Luna'),[{v:song('Sol'),score:1800}]);
 assert.deepEqual(story.center.art,[]);
 assert.deepEqual(story.items[0].art,[]);
 assert.equal(story.items[0].percent,null);
 assert.deepEqual(story.stats,['1 conexión','1 artista']);
 assert.deepEqual(story.branches,[[]]);
});

test('Mi Órbita conserva el orden y el total completo sin divulgar registros de actividad',()=>{
 const {storyData,songs,orbitRanking,orbitGroups}=setup();
 const ranked=orbitRanking([],songs.slice(0,12));
 Object.assign(ranked[0],{plays:124,searches:88,key:'private',liked:true});
 const groups=orbitGroups('songs',ranked);
 const story=storyData.orbit('songs',groups,ranked);
 assert.equal(story.title,'Mi Órbita');
 assert.equal(story.center,null);
 assert.equal(story.stats[0],'12 canciones');
 assert.equal(story.items.length,8);
 assert.deepEqual(story.highlights.map(p=>p.title),groups.slice(0,3).map(g=>g.name));
 assert.ok(story.items.every(p=>p.percent===null&&p.art.length<=2));
 assert.ok(story.branches.every(branch=>branch.length>0));
 assert.ok(!story.branches.flat().some(m=>groups.some(g=>g.name===m.title)));
 assert.doesNotMatch(JSON.stringify(story),/plays|searches|private|liked|bookmark|members|score/);
 assert.equal(storyData.orbit('songs',[],[]),null);
});

test('Mi Órbita usa las lunas de cada planeta y solo los lazos de las canciones incluidas',()=>{
 const {storyData,songs,orbitRanking,orbitGroups,orbitSongSystems,orbitBonds,match}=setup();
 const ranked=orbitRanking([],songs.slice(0,12)),groups=orbitGroups('songs',ranked);
 const systems=orbitSongSystems(groups),before=JSON.stringify([...systems]);
 const bonds=orbitBonds(groups);
 const story=storyData.orbit('songs',groups,ranked,systems,bonds);
 assert.equal(story.branches.length,8);
 assert.deepEqual(story.bonds,bonds.filter(({i,j})=>i<8&&j<8).map(({i,j})=>({i,j})));
 assert.ok(story.bonds.length>0);
 for(const [i,branch] of story.branches.entries()){
  const {near,outer}=systems.get(i);
  assert.ok(branch.length>=1&&branch.length<=12);
  assert.equal(branch[0].title,near[0].v.title);
  assert.ok(branch[0].lead&&branch.slice(1).every(m=>!m.lead));
  for(const moon of branch){
   const row=near.concat(outer).find(r=>r.v.title===moon.title);
   assert.equal(moon.percent,match(groups[i].v,row.v,true).percent);
  }
 }
 assert.equal(story.branches.flat().length,96);
 assert.equal(story.stats[0],'12 canciones');
 assert.equal(JSON.stringify([...systems]),before);
 assert.doesNotMatch(JSON.stringify(story),/plays|searches|liked|bookmark|members|score/);
});

test('La banda sonora personal usa una favorita o luna en reproducción y omite canciones externas',()=>{
 const {storyData,songs,orbitRanking,orbitGroups,orbitSongSystems}=setup();
 const ranked=orbitRanking([],songs.slice(0,7)),groups=orbitGroups('songs',ranked);
 const systems=orbitSongSystems(groups),moon=systems.get(3).near[0].v;
 const sound=v=>storyData.orbit('songs',groups,ranked,systems,[],v).soundtrack;
 const data=({title,artist,a})=>({title,artist,album:a.title});
 assert.deepEqual(sound(songs[2]),data(songs[2]));
 assert.deepEqual(sound(moon),data(moon));
 assert.deepEqual(sound({...songs[0],key:'external',title:'No revelar'}),data(songs[0]));
 assert.deepEqual(sound(null),data(songs[0]));
});

test('Las pestañas personales muestran sus propios grupos, incluso con un único álbum guardado',()=>{
 const {storyData,songs,item,orbitRanking,orbitGroups}=setup('en');
 const album=item(songs[0].a);
 const story=storyData.orbit('albums',orbitGroups('albums',[],[album]),[]);
 assert.equal(story.subtitle,'1 album · 1 artist');
 assert.equal(story.highlights[0].title,album.title);
 assert.deepEqual(story.branches,[[]]);
 assert.equal(story.soundtrack,null);
 const ranked=orbitRanking([],songs.slice(0,2));
 for(const kind of ['albums','artists','genres']){
  const groups=orbitGroups(kind,ranked);
  const data=storyData.orbit(kind,groups,ranked);
  assert.equal(data.title,'My Orbit');
  assert.equal(data.stats[1],kind==='albums'?'1 artist':'2 songs');
  assert.deepEqual(data.bonds,[]);
  assert.ok(data.branches.flat().length>0);
  for(const [i,branch] of data.branches.entries())for(const moon of branch){
   assert.ok(groups[i].members.some(r=>r.v.title===moon.title));
   assert.equal(moon.percent,null);
  }
  if(kind==='albums')continue;
  assert.equal(data.items[0].title,groups[0].name);
  assert.equal(data.items[0].artist,groups[0].members.length===1?'1 song':'2 songs');
 }
});

test('Una galaxia con pocas coincidencias consulta solo el género público y conserva cada rama sin duplicados',async()=>{
 const requests=[],rows=Array.from({length:110},(_,i)=>({kind:'song',trackName:'Theme '+i,collectionId:2000000+i,
  primaryGenreName:'Christmas',artistName:'Singer '+i,collectionName:'Season '+i,
  artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/season'+i+'/100x100bb.jpg'}));
 const navigator={onLine:true},lookup=async(path,params)=>{requests.push({path,params});return [...rows,rows[0]]};
 const {storyData,item,albums}=setup('es',lookup,navigator);
 const track=i=>item({id:'rare'+i,origin:'apple',title:'Snow '+i,artist:'Performer '+i,
  storeGenre:'Christmas',tags:['christmas','navidad','música navideña'],tracks:['Snow '+i]},'Snow '+i);
 const root=track(0),edges=Array.from({length:8},(_,i)=>({v:track(i+1),linked:true,score:20}));
 const story=storyData.galaxy(root,edges),original=JSON.stringify(story.branches),count=albums.length;
 assert.equal(requests.length,0);
 const expanded=await story.expand();
 assert.equal(requests.length,1);
 assert.deepEqual(requests[0],{path:'search',params:{term:'Christmas',entity:'song',limit:150}});
 assert.equal(expanded.flat().length,96);
 assert.equal(new Set(expanded.flat().map(p=>p.title)).size,96);
 assert(expanded.every(branch=>branch.filter(song=>song.lead).length===1));
 assert.equal(albums.length,count);
 assert.equal(JSON.stringify(story.branches),original);
 navigator.onLine=false;
 assert.equal(await story.expand(),story.branches);
 assert.equal(requests.length,1);
});

test('La lista de género cubre una búsqueda fallida sin consultar el título ni repetir grabaciones',async()=>{
 const queries=[],navigator={onLine:true};
 const backup=async params=>{
  queries.push(params);
  return ['Snow','New star','New star (Live)','Winter sky'].map((trackName,i)=>({
   kind:'song',collectionId:2300+i,artistName:'Band',collectionName:'Disc',trackName,primaryGenreName:'christmas music'
  }));
 };
 const {storyData,item}=setup('es',async()=>{throw Error('offline provider')},navigator,backup);
 const track=t=>item({origin:'apple',id:t,title:t,artist:'Singer',tracks:[t],
  storeGenre:'Christmas: Pop',tags:['navidad','música navideña']},t);
 const story=storyData.galaxy(track('Snow'),[{v:track('Winter'),score:9,linked:true}]);
 navigator.connection={saveData:true};
 assert.equal(await story.expand(),story.branches);
 assert.equal(queries.length,0);
 navigator.connection.saveData=false;
 const expanded=await story.expand();
 assert.deepEqual(queries,[{genre:'christmas music'}]);
 assert.deepEqual(expanded[0].map(p=>p.title),['New star','Winter sky']);
});
