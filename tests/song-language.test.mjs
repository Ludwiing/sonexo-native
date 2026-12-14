import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const source=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const albums=JSON.parse(source('data/catalog.json'));
const {songLanguage,item}=spanishModule('SEED','matchMedia',
 engineFiles.map(source).join('\n')+'\nreturn {songLanguage,item}')(albums,()=>({matches:true}));
const song=(artist,t)=>({a:{artist},artist,t});

test('Las pistas conocidas conservan su idioma sin depender del título o de la edición',()=>{
 for(const [artist,t,expected] of [
  ['Arctic Monkeys','Do I Wanna Know? (Live at the Royal Albert Hall)','en'],
  ['Bad Bunny','Party','es'],['Bad Bunny','Moscow Mule','es'],
  ['M83','Raconte-moi une histoire','en'],['M83','Echoes of Mine','fr'],
  ['Grimes','Scream (feat. Aristophanes)','zh'],['Daft Punk','Voyager','zxx'],
  ['Shubh','Moves','pa'],['Drake','Make Them Cry','en'],['Wham!','Last Christmas','en'],
  ['Prince Royce','Stand by Me',''],['Prince Royce','Crazy','en'],
  ['Aventura','Obsesión','es'],['Aventura','Obsesión (English Remix)','en'],
  ['Aventura','Obsesión (Instrumental)','zxx']
 ])assert.equal(songLanguage(song(artist,t)),expected,t);
 assert.equal(songLanguage(item(albums[12])), '');
 const all=albums.flatMap(a=>a.tracks.map(t=>item(a,t)));
 assert.ok(all.filter(v=>songLanguage(v)).length>all.length*.94);
});

test('Una anotación de pista prevalece sobre la estimación y se puede corregir sin recargar',()=>{
 const v=song('Test','You and I');
 assert.equal(songLanguage(v),'en');
 v.a.trackLanguages={'you and i':'es-DO'};
 assert.equal(songLanguage(v),'es');
 v.lyricsLanguage='fra';
 assert.equal(songLanguage(v),'fr');
 v.lyricsLanguage='en_US';
 assert.equal(songLanguage(v),'en');
 v.lyricsLanguage='mul';
 assert.equal(songLanguage(v),'');
 v.lyricsLanguage='zxx';
 assert.equal(songLanguage(v),'zxx');
 v.lyricsLanguage='spa';
 assert.equal(songLanguage(v),'es');
});

test('Las pistas externas pueden carecer de idioma aunque se conozca el artista, el género o el país',()=>{
 const v=song('Bad Bunny','XYZ 412');
 Object.assign(v.a,{country:'DO',language:'es',tags:['pop latino']});
 assert.equal(songLanguage(v),'');
 v.t='XYZ 412 (feat. All I Want)';
 assert.equal(songLanguage(v),'');
 v.t='What I Want';
 assert.equal(songLanguage(v),'en');
 v.t='Todo lo que quiero';
 assert.equal(songLanguage(v),'es');
 v.t='Contigo (English Version)';
 assert.equal(songLanguage(v),'en');
 v.t='What I Want - Versión en Español';
 assert.equal(songLanguage(v),'es');
 v.t='The Night y la luna';
 assert.equal(songLanguage(v),'');
 v.t='사랑해';
 assert.equal(songLanguage(v),'ko');
});

test('Filtrar idioma conserva la puntuación y se respeta al ampliar, mezclar, seguir el loop y crear una playlist',()=>{
 const files=[...engineFiles,'features/map/origin.js','features/player/next-in-loop.js','features/playlist/mix.js'];
 const env=spanishModule('SEED','matchMedia','limit','innerHeight',files.map(source).join('\n')+
  '\nreturn {select:k=>affinityLanguage=k,related,allowsSong,match,item,songLanguage,chartRoot,geometry,initLayers,extendChart,shuffleAffinity,nextInLoop,makeMix,keepOrigin}')(albums,()=>({matches:true}),(n,a,b)=>Math.max(a,Math.min(b,n)),820);
 const get=(i,j)=>env.item(albums[i],albums[i].tracks[j]);
 const seed=get(0,0),es=get(12,0),score=env.match(seed,es,true).percent;
 const before=env.related(seed,50);
 assert.equal(env.songLanguage(seed),'en');assert.equal(env.songLanguage(es),'es');
 for(const [filter,allowed] of [['same',['en']],['en',['en']],['es',['es']],['es-en',['en','es']]]){
  env.select(filter);
  assert.equal(env.match(seed,es,true).percent,score);
  const direct=env.keepOrigin(seed,env.related(seed),es);
  const check=rows=>rows.forEach(v=>assert(allowed.includes(env.songLanguage(v)),filter+' '+v.title));
  check(direct.map(row=>row.v));
  const net=env.chartRoot(env.geometry(1210,740,direct.length),seed,direct,1210,740);
  env.initLayers(net);
  if(net.records.length)env.extendChart(net);
  check(net.records.map(p=>p.v));
  check(env.shuffleAffinity(seed,[],new Set(),10,()=>.4,before).map(row=>row.v));
  check(env.makeMix(seed,before).tracks);
  const next=env.nextInLoop(seed,new Set(),new Set(),before);
  if(next)check([next]);
  assert.equal(env.allowsSong(seed,es),allowed.includes('es'));
  assert(!env.allowsSong(seed,song('Unknown','X32')));
 }
 env.select('same');assert.equal(env.allowsSong(es,seed),false);
 assert.equal(env.allowsSong(es,es),true);
 env.select('any');assert.deepEqual(env.related(seed,50),before);
});
