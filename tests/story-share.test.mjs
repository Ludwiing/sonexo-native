import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spanishModule} from './localized-module.mjs';

const source=['shared/ui','features/share/story-share'].map(path=>
 readFileSync(new URL('../src/'+path+'.js',import.meta.url),'utf8')).join('\n');
const galaxy={kind:'galaxy',title:'Luz',subtitle:'Grupo',highlights:[],stats:[]};
const orbit={...galaxy,kind:'orbit',title:'Mi Órbita'};
const jpeg=new Blob([Uint8Array.of(255,216,255,217)],{type:'image/jpeg'});

function setup({canShare=()=>true,error,prepare=async()=>async()=>jpeg}={}){
 const calls=[],downloads=[],urls=new Map();
 let nodes={},created=0;
 const $=id=>nodes[id];
 const env={
  $,ic:()=>'',storyPoster:{prepare},
  navigator:{canShare,async share(payload){calls.push(payload);if(error)throw error}},
  URL:{
   createObjectURL(blob){const url='blob:story-'+ ++created;urls.set(url,blob);return url},
   revokeObjectURL(url){urls.delete(url)}
  },
  showPanel(){
   const styles=[0,1,2].map(index=>({dataset:{style:String(index)},setAttribute(k,v){this[k]=v}}));
   nodes={storyPreview:{},storyShare:{hidden:true,disabled:true},storyStatus:{},storyRetry:{},storyLink:{},storyBack:{},
    storyUrl:{focus(){this.focused=true},select(){this.selected=true}},
    storyStyles:{querySelectorAll:()=>styles},storyDownload:{hidden:true,click(){downloads.push(this.href)}}};
  }
 };
 const api=spanishModule(...Object.keys(env),'let panelCleanup;\n'+source+
  '\nreturn {open:storyShare.open,close:()=>panelCleanup?.()}')(...Object.values(env));
 function close(){api.close();nodes={}}
 return {open:api.open,close,$,calls,downloads,urls,get created(){return created}};
}

test('Compartir envía solo el JPEG previsualizado y conserva el gesto de usuario',async()=>{
 for(const model of [galaxy,orbit]){
  const {open,close,$,calls,urls}=setup();
  await open(model);
  const button=$('storyShare'),save=$('storyDownload');
  assert.equal(calls.length,0);
  assert(!button.hidden&&!button.disabled);
  assert(!save.hidden&&save.href);
  assert.equal(save.href,$('storyPreview').src);
  const shared=button.onclick();
  // La invocación nativa debe ocurrir antes de ceder el turno al navegador.
  assert.equal(calls.length,1);
  assert.deepEqual(Object.keys(calls[0]),['files']);
  const {files}=calls[0];
  assert.equal(files.length,1);
  assert(files[0] instanceof File);
  assert.equal(files[0].type,'image/jpeg');
  assert.equal(files[0].name,save.download);
  assert.equal(save.download,model===orbit?'sonexo-my-orbit.jpg':'sonexo-galaxy.jpg');
  assert.deepEqual(await files[0].arrayBuffer(),await jpeg.arrayBuffer());
  assert.deepEqual(await urls.get(save.href).arrayBuffer(),await jpeg.arrayBuffer());
  await shared;
  close();
  assert.equal(urls.size,0);
 }
});

test('Cambiar de color libera la imagen anterior y permite reintentar sin cargar de nuevo las portadas',async()=>{
 let prepared=0,fail=true;
 const {open,$,urls,calls}=setup({prepare:async()=>{
  prepared++;
  return async index=>{
   if(index===2&&fail){fail=false;throw Error('canvas')}
   return new Blob([String(index)],{type:'image/jpeg'});
  };
 }});
 await open(galaxy);
 const preview=$('storyPreview'),original=preview.src;
 const styles=$('storyStyles').querySelectorAll('button');
 await styles[2].onclick();
 assert($('storyShare').hidden&&$('storyDownload').hidden&&!$('storyRetry').hidden);
 await $('storyRetry').onclick();
 assert.equal(prepared,1);
 assert(!urls.has(original));
 assert.equal(await urls.get(preview.src).text(),'2');
 assert.equal($('storyDownload').href,preview.src);
 await $('storyShare').onclick();
 assert.equal(await calls[0].files[0].text(),'2');
});

test('Sin soporte para archivos la descarga sigue disponible, sin compartir automáticamente',async()=>{
 for(const canShare of [null,()=>false,()=>{throw new TypeError()}]){
  const {open,$,calls,downloads,urls}=setup({canShare});
  await open(orbit);
  assert($('storyShare').hidden);
  const save=$('storyDownload');
  assert(!save.hidden&&save.download);
  assert.equal(urls.get(save.href).type,'image/jpeg');
  assert.deepEqual(calls,[]);
  assert.deepEqual(downloads,[]);
 }
});

test('Cancelar no genera avisos y un rechazo conserva la descarga manual',async()=>{
 for(const name of ['AbortError','NotAllowedError']){
  const {open,$,downloads,urls,calls}=setup({error:new DOMException('Error',name)});
  await open(galaxy);
  const status=$('storyStatus'),before=status.textContent;
  await $('storyShare').onclick();
  assert.equal(calls.length,1);
  if(name==='AbortError')assert.equal(status.textContent,before);
  else assert(status.textContent&&status.textContent!==before);
  assert.deepEqual(downloads,[]);
  const save=$('storyDownload');
  assert(!save.hidden&&urls.has(save.href));
 }
});

test('Cerrar durante la preparación no sustituye la vista previa de otra historia',async()=>{
 let finish;
 const pending=new Promise(resolve=>{finish=resolve});
 const ui=setup({prepare:async model=>model===galaxy?pending:async()=>jpeg});
 const first=ui.open(galaxy);
 ui.close();
 await ui.open(orbit);
 const preview=ui.$('storyPreview').src;
 finish(async()=>jpeg);
 await first;
 assert.equal(ui.created,1);
 assert.equal(ui.$('storyPreview').src,preview);
 assert(ui.urls.has(preview));
 assert.deepEqual(ui.calls,[]);
});

test('El enlace del sticker solo se crea al pedirlo y se puede copiar manualmente',async()=>{
 const {open,$,calls}=setup();
 let copies=0,manual;
 await open(galaxy,()=>{},async()=>{copies++;return manual});
 await $('storyShare').onclick();
 assert.equal(copies,0);
 assert.deepEqual(Object.keys(calls[0]),['files']);
 await $('storyLink').onclick();
 assert.equal(copies,1);
 assert($('storyUrl').hidden);
 assert.match($('storyStatus').textContent,/Enlace copiado/);
 manual='https://sonexo.app/g000000000000';
 await $('storyLink').onclick();
 const field=$('storyUrl');
 assert(!field.hidden&&field.focused&&field.selected);
 assert.equal(field.value,manual);
});
