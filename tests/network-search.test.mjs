import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localizedModule} from './localized-module.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
const scripts=[read('core/catalog.js').split('const profiles=')[0],read('core/versions.js'),read('shared/ui.js'),
 read('features/search/network-search.js'),read('features/search/artist-hits.js'),read('features/search/search.js')].join('\n');
function setup(kind='genres',jsonGet=()=>null,hostname='localhost',snapshot=null){
 const locale={language:'es'},elements={},selected=[],calls=[],frames=[];
 const noop=()=>{},input={value:''};
 const $=id=>elements[id]??={value:'',blur:noop,setAttribute:noop,removeAttribute:noop,
   addEventListener(k,cb){this[k]=cb},querySelectorAll(){return []}};
 const song={title:'Árbol',t:'Árbol',artist:'Las flores',a:{title:'Azul'}};
 const other={...song,t:'Mar',title:'Mar',a:{title:'Playa'}};
 const rock={key:'rock',name:'Rock',search:'rock',tracks:[song,other]};
 const derivative={key:'post rock',name:'Post-rock',tag:'Post-rock',search:'post rock',tracks:[]};
 const latin={key:'musica latina',name:'Música latina',search:'musica latina latin music',tracks:[other]};
 const band={key:'las flores',name:'Las flores',search:'las flores',tracks:[song,other]};
 const net={list:kind==='genres'?[rock,derivative,latin]:[band],roots:[rock],neighbors:()=>[]};
 const graph={atlas:{kind,node:net.list[0],net}};
 let online=net,data=[];
 const env={graph,$,jsonGet,location:{hostname},streamSources:snapshot,document:{addEventListener:noop,querySelector:()=>({classList:{remove:noop}})},
  panel:{querySelector:()=>input,querySelectorAll:()=>[]},loadArt:noop,syncPlayer:noop,
  showPanel(title,icon,body){$('panel').innerHTML=body},sampleButton:()=>'<button data-sample></button>',
  setTimeout:cb=>frames.push(cb),clearTimeout:noop,ic:()=>'',picture:()=>'',cancelClick:noop,
  go:v=>selected.push(v),enterNetwork:(...args)=>selected.push(args),searchApple:t=>calls.push(t),
  mb:(ep,{query})=>({recordings:data}),trackFromMB:r=>{calls.push(r.title);return song},
  musicNetwork:()=>online,musicalGenres:()=>[],item:(a,t)=>({a,t,title:t,artist:a.artist})};
 const api=localizedModule(locale,...Object.keys(env),scripts+'\nreturn {search,loadGenreTracks,openNetworkTracks}')(...Object.values(env));
 const find=q=>{$('query').value=q;api.search()};
 const enter=()=>$('query').onkeydown({key:'Enter',preventDefault:noop});
 return {find,enter,graph,derivative,api,song,other,net,selected,frames,calls,locale,input,$,
  online:n=>online=n,data:rows=>data=rows};
}

test('Buscar géneros reconoce alias y acentos. Enter selecciona el nodo sin abrir un álbum',()=>{
 const {find,enter,selected,$,frames,locale}=setup();
 find('rock');assert.match($('matches').innerHTML,/Rock.*Post-rock/);enter();
 find('latin music');enter();
 locale.language='en';find('musica latina');assert.match($('matches').innerHTML,/1 song/);enter();
 assert.deepEqual(selected,[['genres','rock'],['genres','musica latina'],['genres','musica latina']]);
 assert.equal(frames.length,0);
});

test('Artistas ignora consultas obsoletas y admite Enter mientras llega iTunes',async()=>{
 const {find,enter,online,selected,frames,calls,net,graph}=setup('artists');
 find('Las Flores');enter();assert.equal(frames.length,0);
 find('otro');find('azul');enter();
 graph.atlas={...graph.atlas}; // El teclado virtual reduce el área del mapa.
 online({list:[...net.list,{key:'azul',name:'Azul',search:'azul',tracks:[]}]});
 for(const cb of frames)await cb();
 assert.deepEqual(calls,['azul']);
 assert.deepEqual(selected,[['artists','las flores'],['artists','azul']]);
});

test('El filtro del nodo combina artista y álbum, enlaza el botón de escucha y abre la canción filtrada',()=>{
 const {api,$,input,other,selected}=setup();
 const sample={};
 const list=$('networkTracks');
 list.querySelectorAll=()=>[sample];
 api.openNetworkTracks();
 assert.match(list.innerHTML,/Árbol/);
 input.value='playa flores';input.oninput();
 assert.doesNotMatch(list.innerHTML,/Árbol/);
 assert.equal($('networkCount').textContent,'1 canción');
 assert.equal(sample.sampleItem,other);
 list.onclick({target:{closest:()=>({dataset:{networkTrack:'0'}})}});
 assert.equal(selected[0],other);
});

test('La consulta de un género solo importa grabaciones con su etiqueta exacta',async()=>{
 const {api,derivative,song,calls,data}=setup();
 data([{title:'Sin etiqueta',tags:[]},{title:'Otro estilo',tags:[{name:'rock',count:4}]},
  {title:'Sin votos',tags:[{name:'post-rock',count:0}]},{title:'Válida',tags:[{name:'post-rock',count:2}]}]);
 await api.loadGenreTracks(derivative,()=>true);assert.deepEqual(calls,[]);
 await api.loadGenreTracks(derivative,()=>false);assert.deepEqual(calls,['Válida']);
 assert.deepEqual(song.a.trackGenres.arbol,['Post-rock']);
 assert.equal(song.a.tags,undefined);
});

const report={source:'https://kworb.net/spotify/songs.html',date:'2026-11-16',tracks:[
 {artist:'Las Flores',title:'Mar (feat. Nubes)',streams:3210012},
 {artist:'Otros',title:'Árbol',streams:7000000000},
 {artist:'Las flores',title:'Arbol',streams:123456},
 {artist:'Las flores',title:'Mar',streams:210012}
]};

test('Géneros ordena por reproducciones acumuladas sin sumar duplicados ni contar otra edición',async()=>{
 const urls=[];
 const {api,graph,$,song,other,selected}=setup('genres',url=>{urls.push(url);return report});
 const extra={...song,t:'Mar (Live)',title:'Mar (Live)'};
 graph.atlas.node.tracks.unshift(extra);
 const buttons=[{},{},{}],list=$('networkTracks');
 list.querySelectorAll=()=>buttons;
 await api.openNetworkTracks();
 assert.match(list.innerHTML,/3,210,012 reproducciones.*123,456 reproducciones.*Sin recuento disponible.*Mar \(Live\)/);
 assert.doesNotMatch(list.innerHTML,/7,000,000,000/);
 assert.match($('networkStreams').innerHTML,/Spotify global.*kworb.net\/spotify\/songs.html.*16.*2026/);
 assert.deepEqual(buttons.map(b=>b.sampleItem),[other,song,extra]);
 assert.deepEqual(graph.atlas.node.tracks,[extra,song,other]);
 list.onclick({target:{closest:()=>({dataset:{networkTrack:'0'}})}});
 assert.equal(selected[0],other);
 await api.openNetworkTracks();
 assert.deepEqual(urls,['./api/streams']);
});

test('Un informe tardío conserva la búsqueda, comparte la petición y descarta un panel cerrado',async()=>{
 let resolve;
 const pending=new Promise(r=>resolve=r),urls=[];
 const {api,$,input,locale}=setup('genres',url=>{urls.push(url);return pending},'sonexo.example.chatgpt.site');
 locale.language='en';
 const first=api.openNetworkTracks(),second=api.openNetworkTracks();
 input.value='azul';input.oninput();resolve(report);
 await Promise.all([first,second]);
 assert.deepEqual(urls,['https://sonexo-music.vercel.app/api/streams']);
 assert.match($('networkTracks').innerHTML,/123,456 streams/);
 assert.doesNotMatch($('networkTracks').innerHTML,/Mar/);
 assert.match($('networkStreams').innerHTML,/Checked Nov 16, 2026/);
 input.value='';input.oninput();
 assert.match($('networkTracks').innerHTML,/Mar.*Árbol/);
 const old=setup('genres',()=>report);
 const job=old.api.openNetworkTracks();
 old.graph.atlas=null;
 await job;
 assert.doesNotMatch(old.$('networkTracks').innerHTML,/reproducciones/);
});

test('Los informes inválidos y las caídas no inventan reproducciones',async()=>{
 for(const get of [()=>{throw Error('offline')},()=>({...report,date:'2026-02-30'}),()=>({...report,source:'otra'})]){
  const {api,$}=setup('genres',get);
  await api.openNetworkTracks();
  assert.match($('networkStreams').textContent,/no disponibles/);
  assert.match($('networkTracks').innerHTML,/Árbol.*Mar/);
  assert.doesNotMatch($('networkTracks').innerHTML,/streamCount/);
 }
});

test('Artistas y Géneros combinan la lista vigente y el respaldo fechado sin duplicar una canción',async()=>{
 const source='https://kworb.net/spotify/artist/4gzpq5DPGxSnKTe4SA8HAU_songs.html';
 const snapshot={'Las flores':{id:'4gzpq5DPGxSnKTe4SA8HAU',date:'2026-10-28',totals:{'Árbol':456789,Mar:365496}}};
 for(const kind of ['artists','genres']){
  const {api,$}=setup(kind,()=>({...report,tracks:[report.tracks[0]]}),'localhost',snapshot);
  const done=api.openNetworkTracks();
  assert.match($('networkTracks').innerHTML,/456,789.*365,496/);
  assert.match($('networkStreams').innerHTML,/Datos guardados/);
  await done;
  assert.match($('networkTracks').innerHTML,/3,210,012.*456,789.*<\/button><a class="streamDate".*28.*2026/);
  assert.ok($('networkTracks').innerHTML.includes(source));
  assert.doesNotMatch($('networkTracks').innerHTML,/365,496/);
  assert.match($('networkStreams').innerHTML,/Consulta del 16.*2026.*guardados/);
 }
});

test('Un informe por artista actualiza títulos fuera del top global y respeta la fecha del respaldo',async()=>{
 const id='4gzpq5DPGxSnKTe4SA8HAU',source='https://kworb.net/spotify/artist/'+id+'_songs.html';
 const archive={'Las flores':{id,date:'2026-11-01',totals:{'Árbol':1000,Mar:2222}}};
 for(const [date,expected] of [['2026-11-03',/9,999.*2,222/],['2026-10-31',/2,222.*1,000/]]){
  const calls=[];
  const {api,$}=setup('artists',url=>{
   calls.push(url);
   return url.includes('artist=')?{source,date,tracks:[{artist:'Las flores',title:'Árbol',streams:9999}]}:null;
  },'localhost',archive);
  await api.openNetworkTracks();
  assert.match($('networkTracks').innerHTML,expected);
  assert.deepEqual(calls,['./api/streams','./api/streams?artist='+id]);
 }
});

test('La lista del artista incluye su top, usa las actualizaciones del árbol y mantiene la versión reproducible',async()=>{
 const id='4gzpq5DPGxSnKTe4SA8HAU',source='https://kworb.net/spotify/artist/'+id+'_songs.html';
 const archive={'Las flores':{id,date:'2026-11-01',topDate:'2026-11-05',totals:{Mar:80,'Árbol':100},
  top:[['Faro',12200],['Mar',2050]]}};
 const {api,graph,$,other,input,selected}=setup('artists',()=>null,'localhost',archive);
 const buttons=[{},{},{}],list=$('networkTracks');
 list.querySelectorAll=()=>buttons;
 await api.openNetworkTracks();
 assert.equal($('networkCount').textContent,'3 canciones');
 assert.match(list.innerHTML,/Faro.*12,200.*5.*2026.*Mar.*2,050.*Árbol/);
 assert.doesNotMatch(list.innerHTML,/Las flores · <\/small>/);
 assert.equal(buttons[1].sampleItem,other);
 assert.deepEqual(graph.atlas.node.tracks.map(v=>v.title),['Árbol','Mar']);
 const fresh={artist:'Las flores & Sol',title:'Luna',t:'Luna',a:{title:'Verano'}};
 graph.atlas.step={hits:[{v:fresh,streams:55000,date:'2026-11-09',source},
  {v:other,streams:3200,date:'2026-11-09',source}]};
 await api.openNetworkTracks();
 assert.doesNotMatch(list.innerHTML,/Faro/);
 assert.match(list.innerHTML,/Luna.*55,000.*9.*2026.*Mar.*3,200/);
 assert.equal(buttons[0].sampleItem,fresh);
 list.querySelectorAll=()=>[buttons[0]];
 input.value='verano';input.oninput();
 assert.equal($('networkCount').textContent,'1 canción');
 list.onclick({target:{closest:()=>({dataset:{networkTrack:'0'}})}});
 assert.equal(selected[0],fresh);
});

test('El panel reproduce los lanzamientos del árbol sin inventar recuentos ni enlaces de Spotify',async()=>{
 const {api,graph,$,song,other}=setup('artists');
 graph.atlas.step={hits:[{v:other,released:'2025-05-02'},{v:song,released:'2025-01-02'}]};
 await api.openNetworkTracks();
 const list=$('networkTracks').innerHTML;
 assert.match(list,/Mar.*Árbol/);
 assert.doesNotMatch(list,/streamCount|streamDate|NaN|undefined|Invalid Date/);
 assert.equal($('networkCount').textContent,'2 canciones');
});
