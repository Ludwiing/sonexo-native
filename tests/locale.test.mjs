import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');

function setup(preference,device){
 const state={draws:[],player:0,account:0,storage:[],events:{}};
 const select={},code={},query={placeholder:'Buscar canción, artista o álbum'},song={nodeType:3,nodeValue:'Canciones'};
 const elements={language:select,languageCode:code,toast:{}};
 const markup=[{getAttribute:key=>query[key],setAttribute:(key,value)=>query[key]=value,childNodes:[song]}];
 const env={
  read:()=>preference,save:(key,value)=>state.storage.push([key,value]),navigator:device,
  window:{addEventListener:(key,fn)=>state.events[key]=fn},
  document:{documentElement:{},body:{querySelectorAll:()=>markup}},
  $:id=>elements[id],graph:{song:'Canciones'},visibleDepth:3,results:{hidden:true},overlay:{hidden:true},
  draw:(...args)=>state.draws.push(args),syncServiceLabels:()=>state.account++,refreshPlayerLanguage:()=>state.player++
 };
 const api=Function(...Object.keys(env),read('shared/language.js')+
 '\nreturn {resolveLanguage,resumeLanguage,tr,interfaceText};')(...Object.values(env));
 return {...api,...env,state,select,code,query,song,markup,set:value=>select.onchange({target:{value}})};
}
test('Detecta español e inglés regionales en orden de preferencia y permite fijarlos',()=>{
 const {resolveLanguage}=setup(null,{});
 for(const [languages,expected] of [[['en-GB','es-DO'],'en'],[['es-MX','en-US'],'es'],[['fr','EN_ca'],'en'],[['pt','de'],'es']]){
  assert.equal(resolveLanguage('auto',{languages}),expected);
  assert.equal(resolveLanguage('en',{languages}),'en');
  assert.equal(resolveLanguage('es',{languages}),'es');
 }
 assert.equal(resolveLanguage('xx',{language:'en'}),'en');
});
test('El selector actualiza la interfaz y vuelve a modo automático conservando red, títulos y reproducción',()=>{
 const device={languages:['en-US']};
 const {select,code,state,document,song,query,set,graph,overlay,resumeLanguage,markup}=setup('auto',device);
 assert.equal(select.value,'auto');assert.equal(code.textContent,'EN');
 assert.equal(document.documentElement.lang,'en');assert.equal(song.nodeValue,'Songs');
 assert.equal(query.placeholder,'Search for a song, artist or album');
 const item={nodeType:3,nodeValue:'Canciones'};
 markup.push({childNodes:[item]});
 set('es');assert.equal(song.nodeValue,'Canciones');assert.equal(query.placeholder,'Buscar canción, artista o álbum');
 assert.equal(state.player,1);assert.equal(state.account,1);
 assert.equal(code.textContent,'ES');assert.deepEqual(state.draws[0],[false,3,graph]);
 state.events.languagechange();assert.equal(state.draws.length,1);
 set('auto');assert.equal(code.textContent,'EN');
 assert.deepEqual(state.storage,[['language','es'],['language','auto']]);
 overlay.hidden=false;device.languages=['es-DO'];state.events.languagechange();assert.equal(code.textContent,'EN');
 overlay.hidden=true;resumeLanguage();assert.equal(code.textContent,'ES');
 assert.equal(item.nodeValue,'Canciones');assert.equal(graph.song,'Canciones');
 assert.equal(setup('en',device).select.value,'en');
});
test('Todos los textos y etiquetas del HTML inicial tienen traducción o son nombres propios',()=>{
 const {interfaceText}=setup('es',{});
 const html=read('index.html').split('<body>')[1];
 assert.match(html,/id="shuffleAffinity"\s+aria-label="Mezclar afinidades"/);
 assert.equal(interfaceText['Mezclar afinidades'],'Shuffle Affinity');
 const texts=[...html.matchAll(/>([^<>]+)</g)].map(x=>x[1].trim());
 const labels=[...html.matchAll(/(?:aria-label|title|placeholder)="([^"]+)"/g)].map(x=>x[1]);
 const brands=['sonexo','Everything sounds connected.','Español','English','ES','3D','YouTube ↗','Apple Music','Spotify','YouTube','SoundCloud'];
 for(const label of [...texts,...labels])if(/[A-Za-z]/.test(label)&&!brands.includes(label))assert.ok(interfaceText[label],label);
});
