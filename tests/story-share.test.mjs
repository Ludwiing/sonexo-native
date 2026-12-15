import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spanishModule} from './localized-module.mjs';

const source=['shared/ui','features/share/story-share'].map(path=>
 readFileSync(new URL('../src/'+path+'.js',import.meta.url),'utf8')).join('\n');
const galaxy={kind:'galaxy',title:'Luz',subtitle:'Grupo',highlights:[],stats:[]};
const orbit={...galaxy,kind:'orbit',title:'Mi Órbita'};
const jpeg=new Blob([Uint8Array.of(255,216,255,217)],{type:'image/jpeg'});

function setup({canShare=()=>true,error,supported=true,record,prepare=async()=>Object.assign(async()=>jpeg,{scene:()=>({draw(){},dispose(){}})})}={}){
 const calls=[],downloads=[],urls=new Map();
 let nodes={},created=0;
 const $=id=>nodes[id];
 const env={
  $,ic:()=>'',storyPoster:{prepare},storyVideo:{supported:()=>supported,record},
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
   const node=()=>({setAttribute(k,v){this[k]=String(v)},pause(){},load(){},removeAttribute(k){delete this[k]},
    append(){},replaceChildren(){},files:[],value:0});
   for(const id of ['storyPhotoMode','storyVideoMode','storyMovie','storyStage','storyCreate','storyEdit','storyCancel',
    'storyProgress','storySound','storyAudioFile','storyListen','storyStart','storyAudition','storyChoose','storyRemove',
    'storyTrim','storyFileName','storyTime','storySong'])nodes[id]=node();
   const choices=Array.from({length:5},node);
   nodes.storyDestinations={querySelectorAll:()=>choices};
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

test('El video usa el fragmento local elegido y los cinco destinos reciben solo el archivo final',async()=>{
 for(const ext of ['mp4','webm']){
  const blob=new Blob(['video de prueba'],{type:'video/'+ext});
  const audio=new File(['prueba'],'clip.wav',{type:'audio/wav'});
  let options;
  const {open,close,$,calls,urls}=setup({record:async opts=>{options=opts;return blob}});
  await open({...galaxy,center:{title:'Helios',artist:'Sonexo'}});
  $('storyVideoMode').onclick();
  assert($('storyDownload').hidden&&$('storyShare').hidden&&!$('storyCreate').hidden);
  $('storyAudioFile').files=[audio];
  $('storyAudioFile').onchange();
  $('storyListen').duration=27;
  $('storyListen').onloadedmetadata();
  assert.equal($('storyStart').max,'12');
  $('storyStart').value='4';
  $('storyStart').oninput();
  assert.equal($('storyTime').textContent,'0:04 – 0:19');
  await $('storyCreate').onclick();
  assert.equal(options.audioFile,audio);
  assert.equal(options.startSeconds,4);
  assert.equal(calls.length,0);
  const movie=$('storyMovie').src;
  assert.equal(urls.get(movie),blob);
  assert.equal($('storyDownload').href,movie);
  assert.equal($('storyDownload').download,'sonexo-galaxy.'+ext);
  const targets=$('storyDestinations').querySelectorAll('button');
  assert.equal(targets.length,5);
  for(const button of targets)await button.onclick();
  assert.equal(calls.length,5);
  for(const entry of calls){
   assert.deepEqual(Object.keys(entry),['files']);
   assert.equal(entry.files.length,1);
   assert.equal(entry.files[0].type,blob.type);
   assert.equal(await entry.files[0].text(),await blob.text());
  }
  $('storyPhotoMode').onclick();
  assert.equal($('storyDownload').href,$('storyPreview').src);
  $('storyVideoMode').onclick();
  $('storyEdit').onclick();
  assert(!urls.has(movie)&&!$('storyCreate').hidden);
  close();
  assert.equal(urls.size,0);
 }
});

test('Cancelar y cerrar interrumpen la grabación sin publicar un video incompleto',async()=>{
 for(const cancel of [true,false]){
  let signal;
  const {open,close,$,calls,urls}=setup({record:opts=>new Promise((resolve,reject)=>{
   signal=opts.signal;
   signal.addEventListener('abort',()=>reject(new DOMException('','AbortError')));
  })});
  await open(orbit);
  $('storyVideoMode').onclick();
  const pending=$('storyCreate').onclick();
  assert(!$('storyCancel').hidden&&$('storyPhotoMode').disabled);
  if(cancel)$('storyCancel').onclick();else close();
  await pending;
  assert(signal.aborted);
  if(cancel){
   assert(!$('storyCreate').hidden&&$('storyDownload').hidden&&$('storyCancel').hidden);
   close();
  }
  assert.equal(urls.size,0);
  assert.deepEqual(calls,[]);
 }
});

test('Un navegador sin grabación mantiene la imagen y explica cómo crear video',async()=>{
 const {open,$}=setup({supported:false});
 await open(galaxy);
 $('storyVideoMode').onclick();
 assert.match($('storyStatus').textContent,/navegador/);
 assert(!$('storyDownload').hidden&&$('storyCreate').hidden);
 assert.equal($('storyDownload').download,'sonexo-galaxy.jpg');
});
