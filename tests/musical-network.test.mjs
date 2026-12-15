import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {localizedModule} from './localized-module.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
const source=engineFiles.map(read).join('\n');
function setup(language='es'){
 const locale={language};
 const api=localizedModule(locale,'SEED','matchMedia',source+
  '\nreturn {musicNetwork,weights,addAlbum,clean,keyOf,linkedScore,match,item,musicalGenres,SEED};')(
   JSON.parse(read('data/catalog.json')),()=>({matches:false}));
 return {...api,locale};
}
const lookup=(net,key)=>net.list.find(n=>n.key===key);
const link=(net,from,to)=>net.neighbors(from).find(r=>r.node.key===to);

test('Los géneros se recorren desde sus familias, en ambos sentidos, sin repetir canciones',()=>{
 const {musicNetwork,keyOf}=setup(),net=musicNetwork('genres');
 assert(net.roots.length>=6);
 assert(net.list.length>=60);
 const visited=new Set(net.roots);
 for(const origin of visited){
  const rows=net.neighbors(origin);
  assert(rows.length>0);
  assert.equal(new Set(rows.map(r=>r.node)).size,rows.length);
  for(const {node,score,label} of rows){
   assert(node!==origin&&label&&score>0&&score<=24);
   assert(link(net,node,origin.key),origin.name+' ↔ '+node.name);
   visited.add(node);
  }
  assert.equal(new Set(origin.tracks.map(keyOf)).size,origin.tracks.length);
 }
 assert.equal(visited.size,net.list.length);
 assert.equal(link(net,'rock','post rock').label,'Derivado');
 assert.equal(link(net,'post punk','punk').label,'Origen');
 assert.equal(link(net,'synth pop','electropop').label,'Género afín');
 assert.equal(link(net,'musica tropical','bachata').label,'Subgénero');
 assert.equal(link(net,'bachata','musica tropical').label,'Familia');
 const tracks=lookup(net,'bachata urbana').tracks;
 assert(tracks.length);
 for(const t of tracks){
  assert(lookup(net,'bachata').tracks.includes(t));
  assert(lookup(net,'musica latina').tracks.includes(t));
 }
 assert(!lookup(net,'post rock').tracks.length);
});

test('Los nombres y los vínculos cambian de idioma con búsquedas bilingües y claves estables',()=>{
 const {musicNetwork,locale}=setup();
 const es=musicNetwork('genres');
 locale.language='en';
 const en=musicNetwork('genres');
 assert.deepEqual(es.list.map(n=>n.key),en.list.map(n=>n.key));
 assert.equal(lookup(es,'rock alternativo').name,'Rock alternativo');
 assert.equal(lookup(en,'rock alternativo').name,'Alternative rock');
 assert.equal(link(en,'rock','post rock').label,'Derivative');
 for(const net of [es,en]){
  const search=lookup(net,'musica latina').search;
  assert(search.includes('musica latina')&&search.includes('latin music'));
  assert(lookup(net,'regueton').search.includes('reggaeton'));
  assert.deepEqual(net.neighbors('missing'),[]);
 }
});

test('Un género de tienda no inventa sus subgéneros ni asigna canciones a ramas laterales',()=>{
 const {musicNetwork,addAlbum}=setup('en');
 addAlbum({id:'pop-test',title:'Mi colección',artist:'Prueba',tracks:['Canción de prueba'],
  origin:'apple',storeGenre:'Pop',tags:['pop','synth pop','dance pop']});
 const net=musicNetwork('genres');
 const nodes=net.list.filter(n=>n.tracks.some(t=>t.a.id==='pop-test'));
 assert.deepEqual(nodes.map(n=>n.key),['pop']);
});

test('Los ritmos de un álbum mixto pertenecen a grabaciones concretas, incluso en otra edición',()=>{
 const {musicNetwork,addAlbum,musicalGenres,item,SEED}=setup();
 const net=musicNetwork('genres');
 const songs=(key,index)=>lookup(net,key).tracks.filter(v=>v.a===SEED[index]).map(v=>v.t);
 assert.deepEqual(songs('bachata',14),['LA FAMA']);
 assert.deepEqual(songs('bachata',9),['Como Abeja al Panal','Estrellitas y Duendes','Burbujas de Amor','Bachata Rosa']);
 assert.deepEqual(songs('merengue',12),['Después de la Playa']);
 assert.deepEqual(songs('salsa',13),['NUEVAYoL','BAILE INoLVIDABLE','LA MuDANZA']);
 for(const [i,t,key] of [[14,'BIZCOCHITO','dembow dominicano'],[14,'SAOKO','regueton'],[9,'La Bilirrubina','merengue']]){
  const song=item(SEED[i],t);
  assert(!musicalGenres(song.a,t).includes('bachata'));
  assert(lookup(net,key).tracks.includes(song));
  assert.equal(musicNetwork('genres',song).focus.key,key);
 }
 assert(musicalGenres(SEED[9]).includes('bachata'));
 const disc=addAlbum({id:'remaster',artist:'Juan Luis Guerra y 4.40',title:'Éxitos',tracks:['La Bilirrubina (Remastered)'],
  origin:'apple',tags:['bachata'],storeGenre:'Bachata',trackGenres:{'la bilirrubina remastered':['Bachata']}});
 const selected=item(disc,disc.tracks[0]),other=musicNetwork('genres',selected);
 assert.equal(other.focus.key,'merengue');
 assert(!lookup(other,'bachata').tracks.includes(selected));
 assert(lookup(other,'musica tropical').tracks.includes(selected));
});

test('Las etiquetas por grabación de MusicBrainz no se aplican a todas las pistas del disco',()=>{
 const {musicNetwork,addAlbum}=setup('es');
 addAlbum({id:'mb-test',title:'Nuevas grabaciones',artist:'Prueba',tracks:['Noche','Día'],
  origin:'mb',tags:['rock alternativo','indie pop'],trackGenres:{noche:['Post-rock']}});
 addAlbum({id:'apple-test',title:'Otra edición',artist:'Prueba',tracks:['Noche'],
  origin:'apple',storeGenre:'Alternative',tags:[]});
 const net=musicNetwork('genres'),post=lookup(net,'post rock');
 assert.equal(post.tag,'Post-rock');
 assert.deepEqual(post.tracks.map(t=>t.t),['Noche']);
 assert.equal(post.tracks[0].a.id,'apple-test');
 assert(!lookup(net,'indie pop').tracks.some(t=>t.a.id==='mb-test'));
});

test('Las afinidades de intérpretes son simétricas y usan varias pistas, créditos y pesos vigentes',()=>{
 const {musicNetwork,addAlbum,weights,keyOf,linkedScore,match}=setup();
 addAlbum({id:'a',artist:'Sonoridad',title:'Tres',tags:['bachata'],profileGenres:['bachata'],
  tracks:['Uno','Uno (Live)','Dos','Intro','Tres'],artists:{tres:'Ángel'},tempos:[90,90,130,90,110]});
 addAlbum({id:'b',artist:'Voz',title:'Dos',tracks:['Norte','Sur'],tags:['bachata'],profileGenres:['bachata'],tempos:[90,95]});
 const net=musicNetwork('artists'),a=lookup(net,'sonoridad'),b=lookup(net,'voz');
 assert.equal(lookup(net,'angel').name,'Ángel');
 assert.deepEqual(a.tracks.map(v=>v.t),['Uno','Dos']);
 assert.equal(new Set(a.tracks.map(keyOf)).size,2);
 const meanBest=(from,to)=>from.tracks.reduce((s,t)=>s+Math.max(...to.tracks.map(v=>linkedScore(t,v))),0)/from.tracks.length;
 const expected=(meanBest(a,b)+meanBest(b,a))/2;
 const row=link(net,a,'voz');
 assert.equal(row.score,expected);
 assert(row.score<Math.max(...a.tracks.flatMap(t=>b.tracks.map(v=>linkedScore(t,v)))));
 assert.equal(link(net,b,'sonoridad').score,expected);
 assert.deepEqual(row.criteria,match(a.tracks[0],b.tracks[0]).criteria);
 assert(row.starEligible&&row.label.includes('Bachata'));
 for(const key in weights)weights[key]=key==='genre'?100:0;
 const one=link(net,a,'voz');
 assert.equal(one.score,24);
 assert.deepEqual(one.criteria,['genre']);assert.equal(one.starEligible,false);
 weights.genre=0;
 assert.deepEqual(net.neighbors(a),[]);
});

test('Las redes de artistas se ordenan por similitud y no por popularidad',()=>{
 const {musicNetwork}=setup(),net=musicNetwork('artists');
 const rows=net.neighbors('bad bunny');
 assert(rows.length>=4);assert.equal(rows[0].node.key,'karol g');
 assert(!rows.some(r=>r.node.key==='bad bunny'));
 rows.forEach((r,i)=>{
  assert(r.score>0&&r.score<=24);
  if(i)assert(rows[i-1].score>=r.score);
  if(r.starEligible)assert(r.score>=12&&r.criteria.filter(k=>k!=='era').length>=2);
 });
 assert.deepEqual(net.neighbors('missing'),[]);
});

test('Las colaboraciones conservan los créditos y no crean un duplicado del intérprete principal',()=>{
 const {musicNetwork,addAlbum,item}=setup();
 const album=addAlbum({id:'colab',artist:'Ana',title:'Dos voces',tracks:['Juntas','Sola'],artists:{juntas:'Ana & Sara'},
  profileGenres:['rock alternativo'],tags:['guitarras']});
 addAlbum({id:'colab2',artist:'Sara',title:'Despedida',tracks:['Verano','Invierno'],
  profileGenres:['rock alternativo'],tags:['guitarras']});
 const net=musicNetwork('artists');
 assert.equal(lookup(net,'ana').tracks[0].artist,'Ana & Sara');
 assert(!lookup(net,'ana sara'));
 assert(link(net,'ana','sara').starEligible);
 assert.equal(musicNetwork('artists',item(album,'Juntas')).focus.key,'ana');
});

test('La canción elegida mantiene su edición, intérprete y género fuera de la ventana de importaciones',()=>{
 const {musicNetwork,item,addAlbum}=setup('en');
 const old=addAlbum({id:'old',artist:'Various Artists',title:'Collection',tags:[],tracks:['A Song','Another'],
  artists:{'a song':'Nina',another:'Jo'},storeGenre:'Pop',trackGenres:{'a song':['Post-rock']}});
 const song=item(old,'A Song');
 addAlbum({id:'huge',artist:'Other',title:'Imports',tags:[],tracks:Array(1601).fill('Demo')});
 assert(!lookup(musicNetwork('artists'),'nina'));
 assert.deepEqual(musicNetwork('artists',song).focus.tracks,[song]);
 const genre=musicNetwork('genres',song).focus;
 assert.equal(genre.name,'Post-rock');
 assert.deepEqual(genre.tracks,[song]);
 assert.equal(musicNetwork('genres',item(old,'Another')).focus.key,'pop');
});

test('Las pestañas parten del tema, conservan la selección y permiten volver al árbol y a Billboard',()=>{
 const actions={};
 const env={artistTreeSongs:()=>[],SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:false}),innerHeight:830,
  $:k=>actions[k]??={},limit:(x,a,b)=>Math.max(a,Math.min(b,x)),duringMix:()=>false,query:{blur(){}},
  cancelClick(){},dismiss(){},closeSearch(){},loopMotion:{release(){}},networkTrackCount:String,
  location:{hostname:'localhost'},fetch:async()=>({ok:false})};
 const api=localizedModule({language:'es'},...Object.keys(env),source+'\n'+read('data/chart-artists.js')+'\n'+
  read('features/map/affinity-tabs.js')+`
   const trail=[],currentSample=null;
   let at=-1,graph,renderId=0,opening,mode,level,tx,ty;
   let cur=item(SEED[5],'Do I Wanna Know?');
   function pushMapStep(v){trail[++at]={v}}
   function draw(){graph=buildNetwork(trail[at].atlas,1400,820)}
   return {cur,trail,view:()=>graph,enterNetwork,initialWeek,album(){cur=item(SEED[5])}};
  `)(...Object.values(env));
 const {view,cur,trail}=api;
 actions.artists.onclick();
 assert.equal(view().root.title,'Arctic Monkeys');
 assert(view().records.length>0&&!view().atlas.step.week);
 actions.genres.onclick();
 assert.equal(view().root.title,'Indie rock');
 assert(view().root.node.tracks.includes(cur)&&view().records.length>0);
 actions.genres.onclick();
 assert.equal(view().root.title,'Géneros');
 api.enterNetwork('genres','bachata');
 assert.equal(view().root.title,'Bachata');
 actions.artists.onclick();
 assert.equal(view().root.title,'Arctic Monkeys');
 actions.artists.onclick();
 assert.equal(view().root.title,api.initialWeek().artists[0]);
 api.enterNetwork('artists','',1);
 assert.equal(view().root.title,api.initialWeek().artists[1]);
 api.enterNetwork('artists','bad bunny');
 assert.equal(view().root.title,'Bad Bunny');
 assert(trail.every(step=>step.v===cur));
 api.album();
 actions.genres.onclick();
 assert.equal(view().root.title,'Géneros');
 actions.artists.onclick();
 assert.equal(view().root.title,api.initialWeek().artists[0]);
});
