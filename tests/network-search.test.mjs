import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localizedModule} from './localized-module.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
const scripts=[read('core/catalog.js').split('const profiles=')[0],read('shared/ui.js'),
 read('features/search/network-search.js'),read('features/search/search.js')].join('\n');
function setup(kind='genres'){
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
 const env={graph,$,document:{addEventListener:noop,querySelector:()=>({classList:{remove:noop}})},
  panel:{querySelector:()=>input,querySelectorAll:()=>[]},loadArt:noop,syncPlayer:noop,
  showPanel(title,icon,body){$('panel').innerHTML=body},sampleButton:()=>'<button data-sample></button>',
  setTimeout:cb=>frames.push(cb),clearTimeout:noop,ic:()=>'',picture:()=>'',cancelClick:noop,
  go:v=>selected.push(v),enterNetwork:(...args)=>selected.push(args),searchApple:t=>calls.push(t),
  mb:(ep,{query})=>({recordings:data}),trackFromMB:r=>{calls.push(r.title);return song},
  musicNetwork:()=>online};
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
