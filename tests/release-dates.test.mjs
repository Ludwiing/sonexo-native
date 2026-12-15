import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const src=[...engineFiles,'shared/ui.js','shared/rows.js','services/itunes.js','services/catalog.js',
 'features/library/album.js','features/library/galaxies.js','features/compare/compare.js'].map(read).join('\n');
const release={collectionId:6781080933,collectionName:'The Platinum Collection',artistName:'Queen',primaryGenreName:'Rock'};
const album={...release,wrapperType:'collection',releaseDate:'2000-01-01T00:00:00Z'};
const rock={...release,kind:'song',trackName:'We Will Rock You',releaseDate:'1977-10-07T12:00:00Z'};
const dust={...release,kind:'song',trackName:'Another One Bites The Dust',releaseDate:'1980-06-30T12:00:00Z'};

function setup(){
 const env={SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:false}),
  $:()=>({}),rememberSample(){},ic:()=>'',picture:()=>'',compositionNotes:()=>({})};
 return spanishModule(...Object.keys(env),src+`
  return {item,row,trackline,fromStore,releaseYear,match,comparisonReport,galaxies,addAlbum,musicalGenres,
   lookup(a,rows){apple=async()=>rows;return fetchTracks(a)},
   release(a,media){mb=async()=>({media});return fetchTracks(a)}};
 `)(...Object.values(env));
}

test('La lista de un álbum doble sigue el orden de disco y pista, aunque la búsqueda empiece por el final',async()=>{
 const api=setup(),last={...dust,discNumber:2,trackNumber:1};
 const a=api.fromStore(last);
 await api.lookup(a,[last,{...rock,discNumber:1,trackNumber:2},{...rock,trackName:'Intro',discNumber:1,trackNumber:1}]);
 const expected=['Intro',rock.trackName,dust.trackName];
 assert.deepEqual(a.tracks,expected);
 const mb={mbid:'12345678-1234-1234-1234-123456789012',tags:[]};
 await api.release(mb,[
  {position:2,tracks:[{position:1,title:dust.trackName}]},
  {position:1,tracks:[{position:2,title:rock.trackName},{position:1,title:'Intro'}]}
 ]);
 assert.deepEqual(mb.tracks,expected);
});

test('La búsqueda, la lista del disco y la comparación distinguen canción y recopilación en cualquier orden',()=>{
 for(const rows of [[rock,dust,album],[album,dust,rock]]){
  const api=setup();
  const [a]=rows.map(api.fromStore);
  const first=api.item(a,rock.trackName),second=api.item(a,dust.trackName);
  assert.match(api.row(api.item(a),0),/Álbum · 2000/);
  assert.match(api.row(first,1),/Canción · 1977/);
  assert.match(api.row(second,2),/Canción · 1980/);
  assert.match(api.trackline(a,dust.trackName,1,second),/1980/);
  assert.equal(api.match(first,second,true).values.era,1-3/24);
  assert.match(api.comparisonReport(first,second),/1977 y 1980/);
  const shared=setup();
  const decoded=[first,second].map(v=>shared.galaxies.decodeTrack(api.galaxies.encodeTrack(v)));
  assert.deepEqual(decoded.map(v=>shared.releaseYear(v.a,v.t)),[1977,1980]);
 }
});

test('Una galaxia compartida conserva los géneros de dos pistas del mismo disco',()=>{
 const api=setup(),receiver=setup();
 for(const [trackName,genre] of [['Pista uno','Bachata'],['Pista dos','Merengue']]){
  const a=api.fromStore({collectionId:123,artistName:'Grupo',collectionName:'Recopilación',kind:'song',trackName,primaryGenreName:genre});
  const data=api.galaxies.encodeTrack(api.item(a,trackName));
  const v=receiver.galaxies.decodeTrack(data);
  assert.deepEqual(receiver.musicalGenres(v.a,v.t),[genre.toLowerCase()]);
 }
});

test('El lookup de escritorio y el móvil completan el año del álbum sin copiar el de la primera pista',async()=>{
 for(const rows of [[album,rock,dust],[rock,dust].map(x=>({...x,collectionReleaseDate:album.releaseDate}))]){
  const api=setup(),a=api.fromStore(rock);
  assert.equal(a.year,0);
  assert.equal(api.releaseYear(a,rock.trackName),1977);
  await api.lookup(a,rows);
  assert.equal(a.year,2000);
  assert.equal(api.releaseYear(a,dust.trackName),1980);
  api.fromStore({...album,collectionId:123,releaseDate:'2019'});
  assert.equal(a.year,2000);
 }
});

test('Una recopilación antigua del historial conserva sus canciones y renueva la fecha al abrirla',async()=>{
 const api=setup();
 const a=api.addAlbum({id:String(album.collectionId),artist:album.artistName,title:album.collectionName,
  origin:'apple',complete:true,tags:['rock'],year:1977,tracks:[rock.trackName,dust.trackName],
  releaseDates:{'we will rock you':rock.releaseDate,'another one bites the dust':dust.releaseDate}});
 assert.equal(a.year,0);
 assert.equal(api.releaseYear(a,dust.trackName),1980);
 await api.lookup(a,[album,rock,dust]);
 assert.equal(a.year,2000);
 assert.equal(a.complete,true);
});
