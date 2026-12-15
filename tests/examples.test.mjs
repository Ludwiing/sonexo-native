import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const {searchLocal,networkChoices,musicNetwork}=spanishModule('SEED','matchMedia',[
 ...engineFiles.map(read),read('features/search/local.js'),read('features/search/network-search.js'),
 'return {searchLocal,networkChoices,musicNetwork}'
].join('\n'))(JSON.parse(read('data/catalog.json')),()=>({matches:false}));

function start(path){
 const location=new URL(path,'https://localhost/'),query={value:''},events=[];
 const env={
  indexRelatedReleases(){},galaxies:{fromUrl:()=>false},window:{addEventListener(){}},location,query,$:()=>({}),document:{addEventListener(){}},help(){},settings(){},
  startChart:()=>events.push('chart'),
  enterNetwork:(kind,key)=>events.push([kind,key]),
  openMusicSearch:()=>events.push(['search',query.value]),
  restoreService:()=>{events.push('account');location.search=''},
  resumeTransfer:()=>events.push('transfer'),
  profileSession:{},
  automaticVideo:{start:()=>events.push('ready'),playHome:()=>events.push('autoplay')}
 };
 Function(...Object.keys(env),read('main.js'))(...Object.values(env));
 return events;
}
const after=['account','transfer','ready'];

test('Los ejemplos de canciones y álbumes abren una búsqueda con coincidencias locales sin elegirlas',()=>{
 for(const [slug,term,title] of [
  ['obsesion','Obsesión Aventura','Obsesión'],
  ['blinding-lights','Blinding Lights The Weeknd','Blinding Lights'],
  ['bachata-rosa','Bachata Rosa Juan Luis Guerra','Bachata Rosa'],
  ['ojitos-lindos','Ojitos Lindos Bad Bunny','Ojitos Lindos']
 ]){
  assert.deepEqual(start('/#ejemplo='+slug),['chart',['search',term],...after]);
  const matches=searchLocal(term);
  assert.ok(matches.some(v=>v.t&&v.title===title));
  if(slug==='bachata-rosa')assert.ok(matches.some(v=>!v.t&&v.title===title));
 }
});

test('Cada artista y género aparece en el buscador de su mapa',()=>{
 for(const [slug,term,kind] of [
  ['aventura','Aventura','artists'],['the-weeknd','The Weeknd','artists'],['bachata','Bachata','genres']
 ]){
  assert.deepEqual(start('/#ejemplo='+slug),['chart',[kind,''],['search',term],...after]);
  assert.equal(networkChoices(kind,musicNetwork(kind),term)[0].node.name,term);
 }
});

test('La portada, los retornos OAuth y los fragmentos ajenos a las guías no inician búsquedas',()=>{
 for(const path of ['/','/?code=abc&state=sx-play-123#ejemplo=aventura',
  '/?error=access_denied&state=sonexo_123#ejemplo=bachata','/#access_token=abc',
  '/#ejemplo=desconocido','/#ejemplo=obsesion&otro=valor','/#ejemplo=constructor']){
  assert.deepEqual(start(path),path==='/'?['chart',...after,'autoplay']:['chart',...after],path);
 }
});
