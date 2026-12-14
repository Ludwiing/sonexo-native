import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const html=read('index.html'),header=html.match(/<header>([\s\S]*?)<\/header>/)[1];
test('El mapa queda libre de la segunda barra y conserva un solo control por acción',()=>{
 for(const id of ['home','albums','songs','genres','artists','pager','query','mobileSearch','mobileMap',
  'explore3d','shuffleAffinity','restoreAffinity','mix','lucky','tune','compare','saved','history',
  'help','language','musicAccount','mobileMore']){
  const tag='id="'+id+'"';
  assert.ok(header.includes(tag),id);
  assert.equal(html.split(tag).length,2,id);
 }
 assert.match(header,/id="lucky"[^]*?<\/button>\s*<button\s+class="round"\s+id="tune"/);
 assert.doesNotMatch(html,/class="map-bar"/);
 assert.match(header,/class="wordmark">sonexo</);
 assert.match(read('main.js'),/ev\.key==='\/'[^\n]*openMusicSearch\(\)/);
});

function menu(){
 const calls=[],elements={},view={};
 const $=id=>elements[id]??={
  id,attrs:{},textContent:id,visible:false,click:()=>calls.push(id),
  getAttribute(name){return this.attrs[name]},
  getClientRects(){return this.visible?[{}]:[]}
 };
 const env={
  $,view,ic:id=>'['+id+']',esc:s=>s.replaceAll('<','&lt;'),tr:(es,en)=>en,
  showPanel(title,icon,content){
   Object.assign(view,{title,icon,content,buttons:[...content.matchAll(/data-action="(\w+)"/g)].map(m=>({dataset:{action:m[1]}}))});
  },
  panel:{querySelectorAll:()=>view.buttons},dismiss:()=>calls.push('close'),
  query:{addEventListener(){},focus:()=>calls.push('focus'),blur:()=>calls.push('blur')},
  document:{querySelector:()=>({classList:{add:c=>calls.push(c)}})},
  results:{hidden:true},search:()=>calls.push('search'),closeSearch:()=>calls.push('clear')
 };
 Function(...Object.keys(env),read('features/mobile/menu.js'))(...Object.values(env));
 return {$,calls,view,actions:()=>view.buttons.map(b=>b.dataset.action)};
}

test('El selector móvil muestra las cuatro vistas y respeta el idioma y la pestaña activa',()=>{
 const {$,view,actions,calls}=menu();
 $('mobileMap').attrs['aria-label']='Map type';
 $('artists').attrs={'aria-label':'Artists · <Trío>','aria-pressed':'true'};
 $('mobileMap').onclick();
 assert.equal(view.title,'Map type');
 assert.deepEqual(actions(),['albums','songs','genres','artists']);
 assert.match(view.content,/Artists · &lt;Trío><\/span>\[ok\]/);
 view.buttons[3].onclick();
 assert.deepEqual(calls,['close','artists']);
});

test('Más opciones recupera la navegación y la cuenta sin ofrecer controles deshabilitados',()=>{
 const {$,actions,view,calls}=menu();
 $('next').disabled=true;
 $('shuffleAffinity').hidden=$('mix').hidden=true;
 $('mobileMore').onclick();
 assert.deepEqual(actions(),['prev','musicAccount','compare','restoreAffinity','lucky','tune','saved','history','help']);
 view.buttons[0].onclick();
 assert.deepEqual(calls,['close','prev']);
 $('musicAccount').visible=$('pager').visible=true;
 $('shuffleAffinity').hidden=$('mix').hidden=false;
 $('restoreAffinity').hidden=true;
 $('mobileMore').onclick();
 assert.deepEqual(actions(),['compare','mix','shuffleAffinity','lucky','tune','saved','history','help']);
});

test('En pantallas estrechas, abrir la búsqueda habilita el campo antes de darle el foco',()=>{
 const {$,calls}=menu();
 $('mobileSearch').focus=()=>calls.push('return');
 $('mobileSearch').onclick();
 $('cancelFind').onclick();
 assert.deepEqual(calls,['finding','focus','search','clear','blur','return']);
});
