import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const {byId,item,musicNetwork}=spanishModule('SEED','matchMedia',[
 ...engineFiles.map(read),'return {byId,item,musicNetwork}'
].join('\n'))(JSON.parse(read('data/catalog.json')),()=>({matches:false}));

function start(path,nextHash){
 const location=new URL(path,'https://localhost/'),events=[],listeners={};
 const env={
  indexRelatedReleases(){},galaxies:{fromUrl:()=>false},window:{addEventListener:(k,fn)=>listeners[k]=fn},location,$:()=>({}),document:{addEventListener(){}},help(){},settings(){},
  byId,item,playbackReload:{restore:()=>null},
  startChart:restore=>{if(!restore())events.push('chart')},
  go:(v,push,start,disc,via,reset)=>events.push([v.t,v.a.title,v.a.artist,reset]),
  enterNetwork:(kind,key)=>events.push([kind,key]),
  restoreService:()=>{events.push('account');location.search=''},
  resumeTransfer:()=>events.push('transfer'),
  profileSession:{},
  automaticVideo:{start:()=>events.push('ready'),playHome:()=>events.push('autoplay')}
 };
 Function(...Object.keys(env),read('main.js'))(...Object.values(env));
 if(nextHash){location.hash=nextHash;listeners.hashchange()}
 return events;
}
const after=['account','transfer','ready'];

test('Cada guía abre la canción y edición local exacta, sin teclado, sorteo ni reproducción',()=>{
 for(const [slug,title,album,artist] of [
  ['obsesion','Obsesión','We Broke the Rules','Aventura'],
  ['blinding-lights','Blinding Lights','After Hours','The Weeknd'],
  ['bachata-rosa','Bachata Rosa','Bachata Rosa','Juan Luis Guerra 4.40'],
  ['ojitos-lindos','Ojitos Lindos','Un Verano Sin Ti','Bad Bunny']
 ]){
  assert.deepEqual(start('/#ejemplo='+slug),[[title,album,artist,true],...after]);
 }
});

test('Cada ejemplo de artista o género abre su nodo directamente',()=>{
 for(const [slug,key,kind] of [
  ['aventura','aventura','artists'],['the-weeknd','the weeknd','artists'],['bachata','bachata','genres']
 ]){
  assert.deepEqual(start('/#ejemplo='+slug),[[kind,key],...after]);
  assert.ok(musicNetwork(kind).list.some(node=>node.key===key));
 }
});

test('Cambiar el ejemplo sin recargar navega al nuevo destino',()=>{
 assert.deepEqual(start('/#ejemplo=bachata','#ejemplo=obsesion'),[
  ['genres','bachata'],...after,['Obsesión','We Broke the Rules','Aventura',true]
 ]);
});

test('La portada, los retornos OAuth y los fragmentos ajenos a las guías no inician búsquedas',()=>{
 for(const path of ['/','/?code=abc&state=sx-play-123#ejemplo=aventura',
  '/?error=access_denied&state=sonexo_123#ejemplo=bachata','/#access_token=abc',
  '/#ejemplo=desconocido','/#ejemplo=obsesion&otro=valor','/#ejemplo=constructor']){
  assert.deepEqual(start(path),path==='/'?['chart',...after,'autoplay']:['chart',...after],path);
 }
});
