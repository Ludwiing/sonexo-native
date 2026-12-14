import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
const archive=JSON.parse(read('data/stream-reports.json'));
const src=[...engineFiles,'services/itunes.js','features/search/network-search.js','features/search/artist-hits.js'].map(read).join('\n');
const url='https://kworb.net/spotify/artist/Example_songs.html';
const globalURL='https://kworb.net/spotify/songs.html';
const titles=[['Rock',30],['Rock - Live',5],['Fiesta',15],['Viento',73]];
const saved={'La banda':{date:'2026-11-11',topDate:'2026-11-12',id:'Example',top:titles}};
function setup({store=[],report=null,sources=saved,hostname='localhost'}={}){
 const calls=[],env={streamSources:sources,SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:false}),
  rememberSample(){},location:{hostname},jsonGet:async u=>{calls.push(u);return report},
  apple:async(path,query)=>{calls.push([path,query]);return store}};
 const api=spanishModule(...Object.keys(env),src+'\nreturn {artistHits,refreshArtistHits,addAlbum,item,albums,recordingKey}')(...Object.values(env));
 const known=api.addAlbum({artist:'La banda',id:'1',title:'Vuelta',tracks:['Rock'],tags:['pop','piano'],storeArtist:100,profileGenres:['rock']});
 const album=api.addAlbum({artist:'La banda',id:'2',title:'Ida',tracks:['No es un éxito'],tags:['pop','ritmo'],profileGenres:['rock','pop']});
 const local=api.item(known,'Rock');
 const node={name:known.artist,tracks:[api.item(album,'No es un éxito'),local]};
 return {...api,calls,node,local};
}

test('El top del artista elimina versiones, conserva el disco verificado y no inventa metadatos',()=>{
 const {artistHits,local,node,albums,calls}=setup();
 const count=albums.length,hits=artistHits(node);
 assert.deepEqual(hits.map(t=>t.streams),[73,30,15]);
 assert.equal(hits[1].v,local);
 assert(hits.every(t=>t.source===url&&t.date==='2026-11-12'));
 const unknown=hits[0].v;
 assert.equal(unknown.artist,node.name);
 assert.equal(unknown.title,'Viento');
 assert.equal(unknown.a.title,'');
 assert.equal(unknown.a.cover,undefined);
 assert.equal(unknown.a.year,undefined);
 assert.equal(unknown.a.origin,'kworb');
 assert.deepEqual(unknown.a.tags,['pop']);
 assert.deepEqual(unknown.a.profileGenres,['rock']);
 assert.equal(albums.length,count);assert.deepEqual(calls,[]);
 assert.deepEqual(artistHits({...node,name:'Sin datos'}),[]);
});

test('Actualiza solo con la fuente correcta y enriquece el top con una búsqueda por intérprete',async()=>{
 const storeSong={kind:'song',artistName:'La banda',artistId:100,trackName:'Viento',trackId:342,
  collectionId:34,collectionName:'Azul',artworkUrl100:'https://is1-ssl.mzstatic.com/art/100x100bb.png'};
 const store=[{...storeSong,artistName:'Otros'},{...storeSong,artistId:23,collectionName:'Homónimo'},
  {...storeSong,trackName:'Fiesta (Live)'},storeSong];
 const tracks=[['Nuevo',110],...titles].map(([title,streams])=>({artist:'La banda',title,streams}));
 tracks.push({artist:'Otra banda',title:'Copla',streams:9999});
 const {node,artistHits,refreshArtistHits,calls}=setup({report:{date:'2026-11-16',source:url,tracks},store,hostname:'sonexo.example.chatgpt.site'});
 const fresh=refreshArtistHits(node);
 assert.equal(artistHits(node)[0].v.title,'Viento');
 const hits=await fresh;
 assert.deepEqual(hits.map(row=>row.streams),[110,73,30,15]);
 assert.equal(hits[1].v.a.title,'Azul');
 assert.match(hits[1].v.a.cover,/400x400bb/);
 assert.equal(hits[3].v.a.title,'');
 assert.equal(hits[0].date,'2026-11-16');
 assert.equal(artistHits(node),hits);
 assert.equal(calls.length,2);
 assert.equal(calls[0],'https://sonexo-music.vercel.app/api/streams?artist=Example');
 assert.equal(calls[1][0],'search');assert.equal(calls[1][1].term,node.name);
});

test('Un intérprete sin informe solo recibe sus coincidencias reales en la lista mundial',async()=>{
 const report={source:globalURL,date:'2026-11-16',tracks:[
  {artist:'Otra banda',title:'Viento',streams:10},
  {artist:'La banda',title:'Fiesta',streams:4},
  {artist:'La banda',title:'Error',streams:0}]};
 const {node,artistHits,refreshArtistHits,calls}=setup({report,sources:{}});
 assert.deepEqual(artistHits(node),[]);
 const hits=await refreshArtistHits(node);
 assert.deepEqual(hits.map(row=>row.v.title),['Fiesta']);
 assert.equal(hits[0].source,globalURL);
 assert.equal(calls[0],'./api/streams');
 assert.deepEqual(await refreshArtistHits({...node,name:'Nadie'}),[]);
});

test('Un informe incorrecto, vencido o cancelado nunca sustituye la selección del artista',async()=>{
 const tracks=[...titles,['Extra',199]].map(([title,streams])=>({artist:'La banda',title,streams}));
 for(const report of [null,{date:'2026-11-11',source:url,tracks},{date:'2026-11-19',source:globalURL,tracks}]){
  const {node,refreshArtistHits}=setup({report});
  assert.deepEqual((await refreshArtistHits(node)).map(t=>t.streams),[73,30,15]);
 }
 const {node,refreshArtistHits,artistHits}=setup({report:{date:'2026-11-20',source:url,tracks}});
 let dead=false;
 const job=refreshArtistHits(node,()=>dead);
 dead=true;
 assert.deepEqual(await job,[]);
 assert.equal(artistHits(node)[0].streams,73);
});

test('Cada artista del archivo ofrece hasta diez canciones únicas en orden mundial descendente',()=>{
 const {artistHits,recordingKey}=setup({sources:archive});
 for(const [name,entry] of Object.entries(archive)){
  if(!entry.top?.length)continue;
  const hits=artistHits({name,tracks:[]});
  assert(hits.length>0&&hits.length<=10,name);
  assert.equal(new Set(hits.map(row=>recordingKey(row.v))).size,hits.length);
  assert(hits.every((row,i)=>!i||hits[i-1].streams>=row.streams));
 }
});
