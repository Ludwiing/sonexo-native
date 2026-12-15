import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {localizedModule} from './localized-module.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
const source=[...engineFiles,'shared/ui.js','services/itunes.js','services/catalog.js',
 'features/map/affinity-tabs.js','features/search/network-search.js'].map(read).join('\n');
const recording=(title,tag='post-rock')=>({title,tags:[{name:tag,count:2}],
 'artist-credit':[{name:'Las luces'}],releases:[{title:'Cielo',id:'12345678-1234-1234-1234-123456789abc'}]});

function setup(reply,language='es',directory=()=>[]){
 const elements={},queries=[],genres=[],graph={},panel={},noop=()=>{};
 const $=id=>elements[id]??={value:'',querySelectorAll:()=>[]};
 let time=0;
 const env={$,graph,panel,SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:false}),
  innerHeight:800,navigator:{onLine:true},location:{hostname:'localhost'},loadArt:noop,syncPlayer:noop,rememberSample:noop,
  ic:()=>'',picture:()=>'',sampleButton:()=>'',Date:class extends Date{static now(){return time+=2000}},
  async fetch(path){
   if(path==='./api/streams')return Response.json({});
   if(path.startsWith('./api/search?')){
    const tag=new URL(path,'https://sonexo.app/').searchParams.get('genre');
    genres.push(tag);
    return Response.json({tag,results:await directory(tag)});
   }
   const url=new URL(path);
   queries.push([url.hostname,url.pathname,url.searchParams.get('query')]);
   const data=await reply();
   return data instanceof Response?data:Response.json(data);
  }};
 panel.querySelector=selector=>$(selector);
 panel.querySelectorAll=()=>[];
 const api=localizedModule({language},...Object.keys(env),source+`
  let panelVersion=0;
  function showPanel(title,icon,body){panel.innerHTML=body;return ++panelVersion}
  function draw(step,width){
   Object.assign(graph,buildNetwork(step,width,760));
   graph.centerEl={querySelector:()=>({querySelector:()=>$('subtitle'),setAttribute:(k,v)=>$('center')[k]=v})};
   bindNetworkActions(graph.atlas);
  }
  return {select:key=>draw({kind:'genres',key},1280),resize:()=>draw(graph.atlas.step,390),
   option:term=>networkOption(networkChoices('genres',graph.atlas.net,term)[0],0),
   close(){panelVersion++;panel.innerHTML=''}};
 `)(...Object.values(env));
 return {...api,graph,panel,$,queries,genres,open:()=>$('openEntityTracks').onclick()};
}

test('El género vacío busca al seleccionarlo y comparte la consulta con el panel y el mapa móvil',async()=>{
 let send;
 const pending=new Promise(resolve=>{send=resolve});
 const {select,resize,open,graph,queries,$}=setup(()=>pending);
 select('post rock');
 assert.equal($('subtitle').textContent,'Buscando canciones…');
 await Promise.resolve();
 assert.deepEqual(queries,[['musicbrainz.org','/ws/2/recording','tag:"Post-rock"']]);
 const done=open();
 assert.match($('.networkNote').textContent,/Buscando canciones/);
 assert.equal($('genreLookup').hidden,true);
 assert.equal($('genreAlternatives').hidden,true);
 resize();
 send({recordings:[recording('Sol'),recording('Sol'),recording('Mar'),recording('Otra','rock')]});
 await done;
 assert.equal(queries.length,1);
 assert.equal(graph.root.artist,'2 canciones');
 assert.equal($('center')['aria-label'],'Post-rock · 2 canciones');
 assert.equal($('networkCount').textContent,'2 canciones');
 assert.match($('networkTracks').innerHTML,/Sol.*Mar/);
 assert.doesNotMatch($('networkTracks').innerHTML,/Otra/);
 select('post rock');
 assert.equal(graph.atlas.node.tracks.length,2);
 assert.equal(queries.length,1);
});

test('Jazz se recupera de un error temporal sin abrir el panel ni repetir solicitudes por límite de cuota',async()=>{
 for(const code of [503,429]){
  const replies=[new Response(null,{status:code}),{recordings:[recording('Luna','jazz')]}];
  const {select,graph,queries,panel,$}=setup(()=>replies.shift());
  select('jazz');
  await graph.atlas.step.genreLookup;
  assert.equal(panel.innerHTML,undefined);
  assert.equal(queries.length,code===503?2:1);
  assert.equal($('subtitle').textContent,code===503?'1 canción':'Consulta fallida');
 }
});

test('Una respuesta tardía actualiza el centro sin reabrir el panel cerrado ni cambiar otro género',async()=>{
 for(const switchGenre of [true,false]){
  let send;
  const {select,open,close,graph,panel,queries}=setup(()=>new Promise(resolve=>{send=resolve}),'en');
  select('');
  await Promise.resolve();
  assert.equal(queries.length,0);
  select('post rock');
  const done=open();
  await Promise.resolve();
  close();
  if(switchGenre)select('');
  const before=graph.root.artist;
  send({recordings:[recording('Sol')]});
  await done;
  assert.equal(panel.innerHTML,'');
  assert.equal(graph.root.artist,switchGenre?before:'1 song');
  assert.equal(queries.length,1);
 }
});

test('Se distinguen las etiquetas vacías de un fallo y el reintento renueva la consulta',async()=>{
 const replies=[{recordings:[]},null,{recordings:[recording('Noche','latin jazz')]}];
 const {select,open,queries,$,graph}=setup(()=>{
  const data=replies.shift();
  if(!data)throw Error('offline');
  return data;
 });
 select('jazz latino');
 await open();
 assert.match($('.networkNote').textContent,/No encontramos/);
 assert.equal($('genreLookup').hidden,false);
 assert.equal($('genreAlternatives').hidden,false);
 await $('genreLookup').onclick();
 assert.match($('.networkNote').textContent,/consultar todos/);
 assert.equal($('genreLookup').hidden,false);
 await $('genreLookup').onclick();
 assert.equal(queries.length,3);
 assert(queries.every(q=>q[2]==='tag:"Latin jazz"'));
 assert.equal(graph.root.artist,'1 canción');
 assert.match($('networkTracks').innerHTML,/Noche/);
});

const remote=[
 {source:'apple',kind:'song',artistName:'Las luces',collectionName:'Día',collectionId:42,
  trackId:53,trackName:'Sol (Live)',primaryGenreName:'Rock'},
 {source:'lb',id:'45b67b38-b89d-476d-a89c-d4191bc6e500',title:'Norte',artist:'Trío Celeste',
  album:'Mar azul',release:'cbe81753-511b-4436-b9f0-b72c040e5eea'}
];
test('Amplía un género con catálogo local, conserva el filtro y elimina ediciones entre fuentes',async()=>{
 let send;
 const pending=new Promise(resolve=>{send=resolve});
 const {select,open,graph,queries,genres,$,resize}=setup(()=>({recordings:[recording('Sol','rock')]}),'es',()=>pending);
 select('rock');
 const local=graph.atlas.node.tracks.length;
 assert(local>0);
 const done=open();
 const field=$('.networkFilter input');
 field.value='trío';field.oninput();
 await graph.atlas.step.genre.first;
 resize();
 send(remote);
 await done;
 assert.deepEqual(genres,['rock']);
 assert.equal(queries.length,1);
 assert.equal(graph.root.artist,(local+2)+' canciones');
 assert.equal($('networkCount').textContent,'1 de '+graph.root.artist);
 assert.match($('networkTracks').innerHTML,/Norte/);
 assert.doesNotMatch($('networkTracks').innerHTML,/Las luces/);
 assert.match($('genreSources').textContent,/ListenBrainz/);
 field.value='';field.oninput();
 assert.equal($('networkCount').textContent,graph.root.artist);
});

test('Bachata mantiene un único recuento en mapa, búsqueda abierta y panel al llegar cada catálogo',async()=>{
 let send;
 const wait=new Promise(resolve=>{send=resolve});
 const wrong={...recording('SAOKO','bachata'),'artist-credit':[{name:'ROSALÍA'}],
  releases:[{title:'MOTOMAMI',id:'12345678-1234-1234-1234-123456789abe'}]};
 const {select,option,open,graph,resize,$}=setup(()=>({recordings:[wrong,recording('Nueva','bachata')]}),'es',()=>wait);
 select('');
 assert.match(option('bachata'),/canciones en la sesión/);
 select('bachata');
 const local=graph.atlas.node.tracks.length,done=open();
 const check=n=>{
  const label=n+' canciones';
  assert.equal(graph.root.artist,label);
  assert.equal($('networkCount').textContent,label);
  assert.equal($('genreCount-bachata').textContent,label);
  assert(option('bachata').includes('<small id="genreCount-bachata">'+label+'</small>'));
 };
 check(local);
 await graph.atlas.step.genre.first;
 check(local+1);
 resize();
 send([{...remote[0],artistName:'Rosalía',trackName:'BIZCOCHITO',primaryGenreName:'Bachata'},
  {...remote[1],artist:'Juan Luis Guerra',title:'La Bilirrubina'},
  {...remote[0],collectionId:151,artistName:'Otra voz',trackName:'BIZCOCHITO',primaryGenreName:'Bachata'}]);
 await done;
 check(local+2);
 const tracks=graph.atlas.node.tracks;
 assert.deepEqual(tracks.filter(v=>v.t==='BIZCOCHITO').map(v=>v.artist),['Otra voz']);
 assert(!tracks.some(v=>v.t==='SAOKO'||v.t==='La Bilirrubina'));
 select('');
 assert(option('bachata').includes((local+2)+' canciones en la sesión'));
 select('bachata');
 await graph.atlas.step.genreLookup;
 check(local+2);
});

test('Las listas externas se pueden abrir aunque MusicBrainz siga pendiente y después falle',async()=>{
 let send;
 const pending=new Promise(resolve=>{send=resolve});
 const {select,open,graph,$}=setup(()=>pending,'es',()=>remote);
 select('jazz');
 const done=open();
 await graph.atlas.step.genre.first;
 assert.equal(graph.root.artist,'2 canciones');
 assert.match($('networkTracks').innerHTML,/Norte/);
 send(new Response(null,{status:429}));
 await done;
 assert.equal($('networkCount').textContent,'2 canciones');
 assert.match($('genreSources').textContent,/iTunes · ListenBrainz/);
});
