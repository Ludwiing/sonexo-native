import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {engineFiles} from '../build.mjs';
import {localizedModule} from './localized-module.mjs';

const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const scripts=[...engineFiles,'shared/ui.js','features/compare/vocabulary.js','features/compare/composition.js','features/compare/compare.js'].map(source).join('\n');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const first='diamante ventana pelota biblioteca sombrero seta';
const second='palmera pared paquete roble mesa rueda';

function setup(language='es'){
 const nodes={},jobs=[],noop=()=>{},blank=()=>'';
 const $=id=>nodes[id]??={setAttribute:noop,scrollIntoView:noop,value:''};
 const choices={querySelectorAll:()=>[]};
 const input={dataset:{side:'1'},value:'',closest:()=>({querySelector:()=>choices})};
 const panel={
  querySelector:()=>input,
  querySelectorAll:s=>s==='textarea'?[$('lyricA'),$('lyricB')]:s==='.findPair'?[input]:[]
 };
 let renders=0;
 Object.defineProperty($('pairBody'),'innerHTML',{set(){renders++}});
 function getLyrics(v,stale){
  return new Promise((resolve,reject)=>jobs.push({stale,reject,finish(text){
   if(text&&!stale())api.registerLyrics(v,text);
   resolve();
  }}));
 }
 const env={SEED:JSON.parse(source('data/catalog.json')),samples:new Map(),matchMedia:()=>({matches:true}),
  $,panel,getLyrics,showPanel:()=>1,sampleButton:blank,picture:blank,ic:blank,row:blank,
  chart:rows=>rows,anchor:blank,syncPlayer:noop,loadArt:noop};
 const api=localizedModule({language},...Object.keys(env),scripts+
  '\nlet panelVersion=1,cur=item(SEED[5],SEED[5].tracks[0]);return {registerLyrics,weights,dismiss:()=>panelVersion++}')(...Object.values(env));
 $('compare').onclick();
 return {...api,$,jobs,pick:()=>input.onkeydown({key:'Enter'}),report:()=>$('pairReport').innerHTML,renders:()=>renders};
}

test('Consulta las dos letras en orden y muestra la medición de LRCLIB aunque sea cero',async()=>{
 const {jobs,pick,report,renders,$}=setup();
 assert.equal(jobs.length,0);
 pick();
 assert.equal(jobs.length,1);
 assert.match(report(),/Buscando letras en LRCLIB/);
 $('lyricA').value='borrador';
 $('chords0').value='C D';
 jobs[0].finish(first);
 await tick();
 assert.equal(jobs.length,2);
 jobs[1].finish(second);
 await tick();
 assert.match(report(),/Letra · LRCLIB<\/strong><b>0%/);
 assert.match(report(),/Palabras, temas, fraseo y repetición/);
 assert.doesNotMatch(report(),/etiquetas editoriales/);
 assert.equal(renders(),2);
 assert.equal($('lyricA').value,'borrador');
 assert.equal($('chords0').value,'C D');
});

test('Mantiene el cálculo manual mientras se resuelven las letras de las canciones',async()=>{
 const {jobs,pick,report,$}=setup('en');
 pick();
 $('lyricA').value='teclado';
 $('lyricB').value='flauta';
 $('compareWords').onclick();
 const manual=report();
 assert.match(manual,/Lyric vocabulary<\/strong><b>0%/);
 jobs[0].finish(first);
 await tick();
 jobs[1].finish(first);
 await tick();
 assert.equal(report(),manual);
 $('lyricA').value='';
 $('lyricA').oninput();
 assert.match(report(),/Lyrics · LRCLIB<\/strong><b>100%/);
 assert.match(report(),/Words, themes, phrasing and repeated lines/);
});

test('Conserva etiquetas editoriales si faltan letras o falla el servicio',async()=>{
 const {jobs,pick,report}=setup();
 pick();
 jobs[0].finish();
 await tick();
 jobs[1].reject(new Error('provider unavailable'));
 await tick();
 assert.match(report(),/etiquetas editoriales/);
 assert.doesNotMatch(report(),/LRCLIB/);
});

test('Descarta consultas pendientes al cambiar de modo o cerrar el panel',async()=>{
 const changed=setup();
 changed.pick();
 changed.$('pairAlbums').onclick();
 changed.pick();
 const album=changed.report();
 assert.match(album,/etiquetas editoriales/);
 assert.equal(changed.jobs[0].stale(),true);
 changed.jobs[0].finish(first);
 await tick();
 assert.equal(changed.jobs.length,1);
 assert.equal(changed.report(),album);
 const closed=setup();
 closed.pick();
 closed.jobs[0].finish(first);
 await tick();
 closed.dismiss();
 closed.$('pairReport').innerHTML='panel nuevo';
 closed.jobs[1].finish(second);
 await tick();
 assert.equal(closed.report(),'panel nuevo');
});

test('No solicita letras si se desactiva su peso',()=>{
 const {weights,jobs,pick,report}=setup();
 weights.lyrics=0;
 pick();
 assert.equal(jobs.length,0);
 assert.doesNotMatch(report(),/LRCLIB/);
});
