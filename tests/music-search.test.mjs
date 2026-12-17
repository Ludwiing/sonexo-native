import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {spanishModule} from './localized-module.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const seed=read('data/catalog.json');
const source=['core/catalog.js','core/storage.js','shared/ui.js','shared/rows.js','services/itunes.js','services/catalog.js',
 'data/chart-global.js','features/charts/global.js',
 'core/versions.js','features/search/local.js','features/search/artist-hits.js','features/search/network-search.js','features/search/search.js'].map(read).join('\n');
const song=(trackName,artistName,trackId=1)=>({
 kind:'song',trackName,artistName,trackId,collectionId:42,collectionName:'Disco de prueba'
});

function setup(reply=()=>({results:[]}),device={userAgent:'iPhone'},store=new Map()){
 const elements={},selected=[],requests=[],scripts=[],timers=new Set();
 const likes=new Set(),searches=[];
 const noop=()=>{};
 const $=id=>elements[id]??={
  value:'',hidden:false,blur:noop,setAttribute:noop,removeAttribute:noop,scrollIntoView:noop,
  addEventListener(name,fn){this[name]=fn},
  insertAdjacentHTML(where,text){this.innerHTML+=text},
  replaceWith(text){this.textContent=text}
 };
 let time=0;
 const env={
  myOrbit:{
   liked:v=>likes.has(v.id),
   toggle(v){if(likes.has(v.id))likes.delete(v.id);else likes.add(v.id)},
   record:v=>searches.push(v)
  },
  streamSources:JSON.parse(read('data/stream-reports.json')),musicalGenres:()=>[],
  enterNetwork:(kind,key)=>selected.push([kind,key]),
  $,SEED:JSON.parse(seed),graph:{},rememberSample:noop,neighborsCache:new Map(),
  localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)},
  chooseRow:(ev,v,choose)=>choose(),
  loadArt:noop,picture:()=>'',ic:()=>'',cancelClick:noop,go:v=>selected.push(v),
  document:{addEventListener(name,fn){this[name]=fn},querySelector:()=>({classList:{remove:noop}}),createTextNode:s=>s,
   createElement(tag){scripts.push(tag);throw Error('No se esperaba JSONP')}},
  navigator:{...device,onLine:true},location:{hostname:'www.sonexo.app'},
  // El reloj avanza más que la separación entre las peticiones de MusicBrainz.
  Date:class extends Date{static now(){return time+=2000}},
  setTimeout(fn){timers.add(fn);return fn},clearTimeout:fn=>timers.delete(fn),
  async fetch(path){
   const url=new URL(path,'https://www.sonexo.app/');
   requests.push(url);
   return Response.json(await reply(url));
  }
 };
 const api=spanishModule(...Object.keys(env),source+
  '\nreturn {searchApple,apple,get options(){return options}}')(...Object.values(env));
 const find=term=>{$('query').value=term;$('query').input()};
 const enter=()=>$('query').onkeydown({key:'Enter',preventDefault:noop});
 function run(){
  // La búsqueda más reciente se programa después del plazo de la anterior.
  const fn=[...timers].at(-1);
  timers.delete(fn);
  return fn();
 }
 return {$,api,find,enter,run,requests,scripts,selected,document:env.document,likes,searches,store};
}

test('Las flechas solo actualizan las dos opciones afectadas y permiten volver al inicio',()=>{
 const {$,find}=setup();
 find('');
 const changes=[],marked=new Set();
 for(let i=0;i<20;i++){
  const el=$('opt'+i);
  el.classList={add:()=>marked.add(i),remove:()=>marked.delete(i)};
  el.setAttribute=(k,v)=>changes.push([i,k,v]);
 }
 const key=key=>$('query').onkeydown({key,preventDefault(){}});
 key('ArrowUp');
 assert.deepEqual([...marked],[19]);
 key('ArrowDown');
 assert.deepEqual([...marked],[0]);
 assert.deepEqual(changes,[[19,'aria-selected','true'],[19,'aria-selected','false'],[0,'aria-selected','true']]);
});

test('La búsqueda reutiliza los puestos hasta recibir otra edición del Top global',()=>{
 let reads=0;
 const homeChart={tracks:[{get artist(){reads++;return 'Sol'},title:'Luna',rank:1}]};
 const score=Function('homeChart','clean',read('features/search/local.js')+
  ';return ()=>searchScore({t:"Luna",title:"Luna",artist:"Sol",a:{artist:"Sol"}},musicQuery("Luna"))')(homeChart,s=>s.toLowerCase());
 const first=score();
 for(let i=0;i<40;i++)assert.equal(score(),first);
 assert.equal(reads,1);
 homeChart.tracks=[{artist:'Sol',title:'Luna',rank:2}];
 assert.equal(score(),first-6);
});

test('El buscador vacío ofrece el Top global en orden aunque se hayan abierto varios mapas',()=>{
 const a=JSON.parse(seed)[0];
 const store=new Map([['sonexo.v1.recent',JSON.stringify(a.tracks.slice(0,3).map(t=>({a:a.url.split('/').pop(),t})))]]);
 const {$,find,enter,api,searches,requests}=setup(undefined,undefined,store);
 $('results').hidden=true;
 $('query').onclick();
 assert.match($('matches').innerHTML,/Top 50 global de Spotify · .*20\d\d/);
 assert.deepEqual([...$('matches').innerHTML.matchAll(/class="searchRank">(\d+)/g)].map(m=>+m[1]),
  Array.from({length:20},(_,i)=>i+1));
 assert.equal(api.options.length,20);
 assert.ok(api.options.every(v=>v.t));
 assert.equal(($('matches').innerHTML.match(/data-search-like=/g)||[]).length,20);
 enter();
 find('Arkangel');
 find('   ');
 assert.equal(api.options.length,20);
 assert.deepEqual(requests,[]);
 assert.deepEqual(searches,[]);
 assert.equal(store.has('sonexo.v1.recentSearches'),false);
});

test('Una sola canción elegida ya reemplaza el Top, se ordena al repetir y puede borrarse',()=>{
 const {$,find,enter,api,store,searches}=setup();
 find('Arkangel');
 $('matches').click({target:{closest:()=>({dataset:{num:'0'}})}});
 find('');
 assert.match($('matches').innerHTML,/Búsquedas recientes/);
 assert.deepEqual(api.options.map(v=>v.t),['Arkangel']);
 enter();
 assert.equal(searches.length,1);
 find('One Dance Drake');enter();
 find('');
 assert.deepEqual(api.options.map(v=>v.t),['One Dance','Arkangel']);
 find('arkangel thornhill');enter();
 const other=setup(undefined,undefined,store);
 other.find('');
 assert.deepEqual(other.api.options.map(v=>v.t),['Arkangel','One Dance']);
 assert.doesNotMatch(other.$('matches').innerHTML,/searchRank/);
 other.$('otherSource').onclick();
 assert.equal(other.api.options.length,20);
 assert.deepEqual(JSON.parse(store.get('sonexo.v1.recentSearches')),[]);
});

test('Recientes conserva las diez últimas canciones, sin incluir álbumes o consultas sin seleccionar',()=>{
 const {find,api,$,store,enter}=setup();
 const album=JSON.parse(seed)[0];
 for(const t of album.tracks){
  find(t+' '+album.artist);
  const num=api.options.findIndex(v=>v.t===t&&v.artist===album.artist);
  assert.ok(num>=0,t);
  $('matches').click({target:{closest:()=>({dataset:{num:String(num)}})}});
 }
 find('ICEMAN Drake');enter();
 find('Arkangel');find('');
 assert.deepEqual(api.options.map(v=>v.t),album.tracks.slice(-10).reverse());
 assert.equal(JSON.parse(store.get('sonexo.v1.recentSearches')).length,10);
});

test('Las fichas externas elegidas se recuperan tras recargar aunque haya un registro dañado',async()=>{
 const {find,run,enter,store}=setup(()=>({results:[song('Nebulario','Siroco')]}));
 find('Nebulario');await run();enter();
 const key='sonexo.v1.recentSearches';
 store.set(key,JSON.stringify([null,{a:'rota',t:'Rota',extra:{}},...JSON.parse(store.get(key))]));
 const next=setup(undefined,undefined,store);
 next.find('');
 assert.deepEqual(next.api.options.map(v=>[v.t,v.artist]),[['Nebulario','Siroco']]);
 assert.deepEqual(next.requests,[]);
});

test('El corazón guarda y quita una canción sin elegirla, borrar la consulta ni cerrar el teclado',()=>{
 const {$,api,find,document,likes,searches,selected}=setup();
 find('ICEMAN Drake');
 assert.equal(api.options[0].t,'');
 assert.doesNotMatch($('matches').innerHTML,/data-search-like="0"/);
 find('Drake');
 const list=$('matches'),options=api.options;
 assert.ok(options[0].networkKind);
 assert.deepEqual([...list.innerHTML.matchAll(/data-search-like="(\d+)"/g)].map(m=>+m[1]),
  options.flatMap((v,i)=>v.t?[i]:[]));
 assert.match(list.innerHTML,/aria-label="Me gusta · One Dance · Drake"/);
 const button={dataset:{searchLike:'1'},setAttribute(k,v){this[k]=v}};
 list.querySelectorAll=()=>[button];
 list.scrollTop=95;
 document.activeElement=$('query');
 let prevented=false;
 const ev={target:{closest:()=>button},preventDefault(){prevented=true}};
 list.pointerdown(ev);
 assert.ok(prevented);
 list.click(ev);
 assert.equal(button['aria-pressed'],'true');
 assert.ok(likes.has(options[1].id));
 assert.equal(list.scrollTop,95);
 assert.equal($('query').value,'Drake');
 assert.equal($('results').hidden,false);
 find('Drake');
 assert.match(list.innerHTML,/data-search-like="1"[^>]*aria-pressed="true"/);
 list.click(ev);
 assert.equal(button['aria-pressed'],'false');
 assert.equal(likes.size,0);
 assert.deepEqual(searches,[]);
 assert.deepEqual(selected,[]);
});

test('Marcar Me gusta cancela un Enter pendiente al llegar el catálogo',async()=>{
 const {$,find,enter,run,selected}=setup(()=>({results:[song('Arkan','Siroco')]}));
 find('Arkan');enter();
 const heart={dataset:{searchLike:'0'},setAttribute(){}};
 $('matches').querySelectorAll=()=>[heart];
 $('matches').click({target:{closest:()=>heart}});
 await run();
 assert.deepEqual(selected,[]);
 assert.equal($('results').hidden,false);
});

test('El teclado no desplaza Mi Órbita durante el toque y el buscador se cierra al pulsarla',()=>{
 const {$,document,find}=setup();
 const icon={};
 $('searchZone').contains=()=>false;
 $('saved').contains=el=>el===icon;
 find('Adele');
 document.pointerdown({target:icon});
 document.focusin({target:icon});
 assert.equal($('results').hidden,false);
 $('saved').click();
 assert.equal($('results').hidden,true);
 assert.equal($('query').value,'');
 find('Adele');
 document.pointerdown({target:{}});
 assert.equal($('results').hidden,true);
});

test('ICEMAN de Drake y Arkangel de Thornhill se pueden abrir sin esperar a la red',()=>{
 const {find,enter,api,selected,requests}=setup();
 for(const [title,artist,album] of [['ICEMAN','Drake','ICEMAN'],['Arkangel','Thornhill','Heroine']]){
  for(const term of [title,title+' '+artist,title+' de '+artist,title+' by '+artist,artist+' '+title]){
   find(term.toLowerCase());
   const first=api.options[0];
   assert.equal(first.title,title,term);
   assert.equal(first.artist,artist,term);
   assert.equal(first.a.title,album,term);
   assert.equal(first.t,title===album?'':title,term);
   enter();
   assert.equal(selected.at(-1),first);
  }
 }
 assert.deepEqual(requests,[]);
});

test('iPhone y iPad con agente de escritorio consultan canciones y álbumes en una sola petición sin JSONP',async()=>{
 for(const device of [{userAgent:'iPhone'},{userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:5}]){
  const track=song('Aire','Brisa');
  const album={collectionId:42,collectionName:track.collectionName,artistName:track.artistName};
  const {api,requests,scripts}=setup(()=>({results:[track,album]}),device);
  const rows=await api.searchApple('Aire & Brisa',()=>false);
  assert.deepEqual(rows.map(v=>v.title),['Aire',album.collectionName]);
  assert.deepEqual(await api.apple('lookup',{entity:'song',id:'42',limit:200}),[track]);
  assert.deepEqual(requests.map(u=>u.href),[
   'https://www.sonexo.app/api/search?term=Aire+%26+Brisa','https://www.sonexo.app/api/search?id=42'
  ]);
  assert.deepEqual(scripts,[]);
 }
});

test('Un resultado ajeno al artista no bloquea MusicBrainz y se conserva detrás de la coincidencia',async()=>{
 const recording={title:'Cobalto','artist-credit':[{name:'Siroco'}],
  releases:[{id:'30000000-0000-0000-0000-000000000001',title:'Bruma'}]};
 const {find,run,api,requests}=setup(url=>{
  if(url.pathname==='/api/search')return {results:[song('Cobalto','Otra banda')],partial:true};
  return url.pathname.endsWith('/recording')?{recordings:[recording]}:{releases:[]};
 });
 find('Cobalto de Siroco');
 await run();
 const lookup=requests.find(u=>u.hostname==='musicbrainz.org'&&u.pathname.endsWith('/recording'));
 assert.doesNotMatch(lookup.searchParams.get('query'),/"de"/);
 assert.deepEqual(api.options.map(v=>[v.title,v.artist]).slice(0,2),[['Cobalto','Siroco'],['Cobalto','Otra banda']]);
});

test('Buscar con una coincidencia local incompleta espera la coincidencia exacta en línea',async()=>{
 const {find,enter,run,api,selected}=setup(()=>({results:[song('Arkan','Siroco')]}));
 find('Arkan');
 assert.equal(api.options[0].title,'Arkangel');
 enter();
 assert.equal(selected.length,0);
 await run();
 assert.deepEqual(selected.map(v=>v.title),['Arkan']);
});

test('Una respuesta tardía no reemplaza la consulta vigente ni conserva el Enter anterior',async()=>{
 let release;
 const pending=new Promise(resolve=>{release=resolve});
 const {find,enter,run,api,selected,requests}=setup(url=>url.searchParams.get('term')==='Auralis'?
  pending:{results:[song('Borealis','Siroco')]});
 find('Auralis');
 enter();
 const old=run();
 await Promise.resolve();
 assert.equal(requests[0].searchParams.get('term'),'Auralis');
 find('Borealis');
 await run();
 release({results:[song('Auralis','Siroco')]});
 await old;
 assert.deepEqual(api.options.map(v=>v.title),['Borealis']);
 assert.deepEqual(selected,[]);
});

test('Ver más añade páginas sin duplicar filas ni volver a pedir el catálogo',async()=>{
 const rows=Array.from({length:45},(_,i)=>song('Nebulario '+i,'Siroco',i+1));
 const {$,find,run,api,requests}=setup(()=>({results:[...rows,rows[0]]}));
 find('Nebulario');
 await run();
 assert.equal(api.options.length,20);
 assert.match($('searchMsg').innerHTML,/Ver más \(25\)/);
 $('moreResults').onclick();
 assert.equal(api.options.length,40);
 assert.match($('moreResults').textContent,/Ver más \(5\)/);
 $('moreResults').onclick();
 assert.deepEqual(api.options.map(v=>v.title),rows.map(r=>r.trackName));
 assert.equal(($('matches').innerHTML.match(/role="option"/g)||[]).length,45);
 assert.match($('matches').innerHTML,/data-search-like="44"[^>]*Nebulario 44 · Siroco/);
 assert.equal(requests.length,1);
});

test('Enter nunca abre una pista ajena si los dos catálogos devuelven coincidencias parciales',async()=>{
 const {find,enter,run,selected}=setup(url=>url.pathname==='/api/search'?{results:[song('Eco','Otra banda')]}:{});
 find('Eco de Borealis');
 await run();
 enter();
 assert.deepEqual(selected,[]);
});

test('Ver más conserva la página y el desplazamiento al recibir datos del catálogo',async()=>{
 const {$,find,run,api}=setup();
 find('lo');
 assert.equal(api.options.length,20);
 $('moreResults').onclick();
 const total=api.options.length;
 assert.ok(total>20);
 $('matches').scrollTop=550;
 await run();
 assert.equal(api.options.length,total);
 assert.equal($('matches').scrollTop,550);
 find('Arkangel');
 assert.equal($('matches').scrollTop,0);
});

test('Android usa el catálogo móvil para ampliar las canciones y discos de un artista',async()=>{
 const track=song('Cobalto','Siroco'),album={wrapperType:'collection',artistName:'Siroco',collectionName:'Cobalto'};
 const {api,requests,scripts}=setup(()=>({results:[track,album]}),{userAgent:'Android'});
 assert.deepEqual(await api.apple('search',{entity:'song',term:'Siroco',attribute:'artistTerm',limit:100}),[track]);
 assert.deepEqual(await api.apple('lookup',{entity:'album',id:'42',limit:15}),[album]);
 assert.deepEqual(requests.map(u=>u.search),['?artist=Siroco','?artistId=42']);
 assert.deepEqual(scripts,[]);
});

test('Drake encabeza la búsqueda general antes y después de recibir una canción llamada Drake',async()=>{
 const {find,run,api,enter,$,selected}=setup(()=>({results:[song('Drake','Otro artista')]}));
 find('Drake');
 assert.equal(api.options[0].id,'artists|drake');
 assert.match($('matches').innerHTML,/<b>Drake<\/b><small>Artista · Ver canciones/);
 assert.equal(api.options[1].title,'One Dance');
 await run();
 assert.equal(api.options[0].id,'artists|drake');
 assert.equal(api.options.filter(v=>v.networkKind).length,1);
 assert.equal(api.options[1].title,'One Dance');
 enter();
 assert.deepEqual(selected,[['artists','drake']]);
 find('radiohead');enter();
 assert.deepEqual(selected.at(-1),['artists','radiohead']);
 find('One Dance Drake');
 assert.equal(api.options[0].title,'One Dance');
 assert(!api.options.some(v=>v.networkKind));
});

test('Un artista hallado en línea abre su mapa al hacer clic y una canción más popular conserva su lugar',async()=>{
 const {find,run,api,$,selected}=setup(()=>({results:[song('Rain','Borealis')]}));
 find('Borealis');await run();
 assert.equal(api.options[0].id,'artists|borealis');
 $('matches').click({target:{closest:()=>({dataset:{num:'0'}})}});
 assert.deepEqual(selected,[['artists','borealis']]);
 const other=setup(()=>({results:[song('Hello','Adele'),{...song('Otra','Hello'),collectionId:88}]}));
 other.find('Hello');await other.run();
 assert.equal(other.api.options[0].title,'Hello');
 assert.equal(other.api.options[0].artist,'Adele');
});
