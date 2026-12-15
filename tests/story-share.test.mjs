import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localizedModule} from './localized-module.mjs';

const source=['shared/ui','features/share/story-share'].map(path=>
 readFileSync(new URL('../src/'+path+'.js',import.meta.url),'utf8')).join('\n');
const galaxy={kind:'galaxy',title:'Luz',subtitle:'Grupo',highlights:[],stats:[]};
const orbit={...galaxy,kind:'orbit',title:'Mi Órbita'};
const jpeg=new Blob([Uint8Array.of(255,216,255,217)],{type:'image/jpeg'});

function setup({storyAudio={key:()=>''},device={},language='es',canShare=()=>true,error,supported=true,record,
 prepare=async()=>Object.assign(async()=>jpeg,{scene:()=>({draw(){},dispose(){}})})}={}){
 const calls=[],downloads=[],urls=new Map();
 let nodes={},created=0;
 const $=id=>nodes[id];
 const env={
  $,ic:()=>'',storyAudio,storyPoster:{prepare},storyVideo:{supported:()=>supported,record},
  navigator:{...device,canShare,async share(payload){calls.push(payload);if(error)throw error}},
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
    'storyTrim','storyRemember','storyRememberRow','storyFileName','storyTime','storySong','storySilent','storySilentRow'])nodes[id]=node();
   const choices=Array.from({length:5},node);
   nodes.storyDestinations={querySelectorAll:()=>choices};
  }
 };
 const api=localizedModule({language},...Object.keys(env),'let panelCleanup;\n'+source+
  '\nreturn {open:storyShare.open,close:()=>panelCleanup?.()}')(...Object.values(env));
 function close(){api.close();nodes={}}
 return {open:api.open,close,$,calls,downloads,urls,get created(){return created}};
}
function setSilent($,checked){
 assert(!$('storySilentRow').hidden);
 $('storySilent').checked=checked;
 return $('storySilent').onchange();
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

test('La galaxia empieza en Solar y Mi Órbita en Aurora, también al crear el video',async()=>{
 for(const [model,initial] of [[galaxy,2],[orbit,1]]){
  const stills=[],movies=[];
  const {open,$}=setup({prepare:async()=>Object.assign(async index=>{stills.push(index);return jpeg},{
   scene(index){movies.push(index);return {draw(){},dispose(){}}}
  }),record:async()=>new Blob(['demo'],{type:'video/mp4'})});
  await open(model);
  const styles=$('storyStyles').querySelectorAll('button');
  assert.equal(styles[initial]['aria-pressed'],'true');
  $('storyVideoMode').onclick();
  await $('storyCreate').onclick();
  await styles[0].onclick();
  await $('storyCreate').onclick();
  assert.deepEqual(stills,[initial,0]);
  assert.deepEqual(movies,stills);
 }
});

test('Cambiar de color libera la imagen anterior y permite reintentar sin cargar de nuevo las portadas',async()=>{
 let prepared=0,fail=true;
 const {open,$,urls,calls}=setup({prepare:async()=>{
  prepared++;
  return async index=>{
   if(index===0&&fail){fail=false;throw Error('canvas')}
   return new Blob([String(index)],{type:'image/jpeg'});
  };
 }});
 await open(galaxy);
 const preview=$('storyPreview'),original=preview.src;
 const styles=$('storyStyles').querySelectorAll('button');
 await styles[0].onclick();
 assert($('storyShare').hidden&&$('storyDownload').hidden&&!$('storyRetry').hidden);
 await $('storyRetry').onclick();
 assert.equal(prepared,1);
 assert(!urls.has(original));
 assert.equal(await urls.get(preview.src).text(),'0');
 assert.equal($('storyDownload').href,preview.src);
 await $('storyShare').onclick();
 assert.equal(await calls[0].files[0].text(),'0');
});

test('Guardar en Fotos entrega el JPEG o MP4 exacto y pide confirmar la acción del sistema',async()=>{
 for(const [device,language,label,photo,video] of [
  [{userAgent:'iPhone'},'es','Guardar en Fotos','Guardar imagen','Guardar video'],
  [{platform:'MacIntel',maxTouchPoints:5},'en','Save to Photos','Save Image','Save Video'],
  [{userAgent:'Android'},'es','Guardar','Galería o Fotos','Galería o Fotos']
 ]){
  const mp4=new Blob(['prueba'],{type:'video/mp4'});
  const {open,$,calls,downloads}=setup({device,language,record:async()=>mp4});
  await open(galaxy);
  const send=$('storyShare'),status=$('storyStatus');
  for(const [i,hint,blob] of [[0,photo,jpeg],[1,video,mp4]]){
   if(i){$('storyVideoMode').onclick();await $('storyCreate').onclick()}
   assert.equal(send.innerHTML,label);
   assert(status.textContent.includes(hint));
   assert.equal(calls.length,i);
   const saving=send.onclick();
   assert.equal(calls.length,i+1);
   assert.deepEqual(Object.keys(calls[i]),['files']);
   const [file]=calls[i].files;
   assert.equal(file.name,$('storyDownload').download);
   assert.equal(file.type,blob.type);
   assert.deepEqual(await file.arrayBuffer(),await blob.arrayBuffer());
   await saving;
   assert(!send.disabled&&!$('storyDownload').hidden);
   assert.deepEqual(downloads,[]);
  }
 }
});

test('En iPhone siguen disponibles las descargas si se cancela Fotos, se deniega o falta el selector',async()=>{
 const device={userAgent:'iPhone'};
 for(const name of ['AbortError','NotAllowedError',null]){
  const {open,$,downloads}=setup({device,error:name&&new DOMException('Error',name),canShare:()=>!!name});
  await open(orbit);
  if(name){
   const before=$('storyStatus').textContent;
   await $('storyShare').onclick();
   if(name==='AbortError')assert.equal($('storyStatus').textContent,before);
   else assert.match($('storyStatus').textContent,/Descargar/);
  }else assert($('storyShare').hidden);
  assert(!$('storyDownload').hidden);
  assert.deepEqual(downloads,[]);
 }
});

test('WebM en iOS se puede compartir sin prometer importarlo a Fotos',async()=>{
 const {open,$}=setup({device:{userAgent:'iPhone'},record:async()=>new Blob(['demo'],{type:'video/webm'})});
 await open(galaxy);
 $('storyVideoMode').onclick();
 await $('storyCreate').onclick();
 assert.equal($('storyShare').innerHTML,'Compartir');
 assert.doesNotMatch($('storyStatus').textContent,/Fotos/);
 assert(!$('storyDownload').hidden);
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

test('El recorte autorizado se asigna a la misma canción, se recupera al editar otra historia y se puede olvidar',async()=>{
 const stored=new Map(),tracks=[];
 const song={title:'Helios',artist:'Sonexo',album:'Helios'};
 const fragment=new Blob(['audio'],{type:'audio/wav'});
 const storyAudio={
  key:song=>song?.title,
  get:async id=>stored.get(id),
  preview:async()=>null,
  cut(buffer,start){assert.equal(buffer,'PCM');assert.equal(start,4);return fragment},
  async set(id,value){stored.set(id,value);return true},
  async remove(id){return stored.delete(id)}
 };
 const {open,close,$}=setup({storyAudio,record:async opts=>{
  tracks.push([opts.audioFile,opts.startSeconds]);
  opts.onDecoded?.('PCM',opts.startSeconds);
  return new Blob(['vídeo'],{type:'video/mp4'});
 }});
 await open({...galaxy,center:song});
 await $('storyVideoMode').onclick();
 const audio=new File(['original'],'song.wav');
 $('storyAudioFile').files=[audio];
 $('storyAudioFile').onchange();
 $('storyStart').value='4';
 $('storyRemember').checked=true;
 await $('storyCreate').onclick();
 assert.equal(stored.get('Helios'),fragment);
 close();
 await open({...orbit,soundtrack:song});
 await $('storyVideoMode').onclick();
 assert($('storySilent').checked&&!$('storyCreate').disabled);
 await setSilent($,false);
 assert.match($('storyStatus').textContent,/automáticamente/);
 assert.equal($('storyFileName').textContent,'Helios · Sonexo');
 $('storyListen').duration=14.99999;
 $('storyListen').onloadedmetadata();
 assert.equal($('storyTime').textContent,'0:00 – 0:15');
 await $('storyCreate').onclick();
 assert.deepEqual(tracks,[[audio,4],[fragment,0]]);
 $('storyEdit').onclick();
 await $('storyRemove').onclick();
 assert(!stored.size);
 assert($('storySilent').checked&&!$('storyCreate').disabled);
 assert.match($('storyCreate').innerHTML,/sin audio/);
 close();
});

test('La búsqueda local no sustituye un archivo recién elegido ni almacena audio al desactivar Recordar',async()=>{
 let finish,used;
 const storyAudio={key:()=>1,get:()=>new Promise(resolve=>{finish=resolve}),set:()=>assert.fail()};
 const {open,$}=setup({storyAudio,record:async opts=>{
  used=opts.audioFile;
  assert.equal(opts.onDecoded,undefined);
  return new Blob(['prueba'],{type:'video/mp4'});
 }});
 await open({...galaxy,center:{title:'Luz',artist:'Grupo'}});
 $('storyVideoMode').onclick();
 const checking=setSilent($,false);
 assert($('storyCreate').disabled);
 const chosen=new File(['nuevo'],'nuevo.wav');
 $('storyAudioFile').files=[chosen];
 $('storyAudioFile').onchange();
 $('storyRemember').checked=false;
 finish(new Blob(['anterior']));
 await checking;
 assert(!$('storyCreate').disabled);
 await $('storyCreate').onclick();
 assert.equal(used,chosen);
});

test('Galaxia y Mi Órbita crean videos sin sonido por defecto sin consultar el dispositivo ni el catálogo',async()=>{
 const song={title:'Helios',artist:'Sonexo'};
 for(const model of [{...galaxy,center:song},{...orbit,soundtrack:song}]){
  const requests=[],exports=[],copies=[];
  const {open,$}=setup({
   language:model.kind==='orbit'?'en':'es',
   device:{clipboard:{writeText:text=>copies.push(text)}},
   storyAudio:{key:t=>t.title,get:async()=>{requests.push('local');return new Blob(['saved'])},
    preview:async()=>requests.push('catalog')},
   record:async opts=>{exports.push(opts);return new Blob(['movie'],{type:'video/mp4'})}
  });
  await open(model);
  $('storyVideoMode').onclick();
  assert($('storySilent').checked&&!$('storySilentRow').hidden);
  assert(!$('storyCreate').disabled&&!$('storyCreate').hidden&&$('storyRetry').hidden);
  assert.equal($('storyCreate').innerHTML,model.kind==='orbit'?'Create silent video':'Crear video sin audio');
  assert.match($('storyStatus').textContent,/red social|social app/);
  await $('storySong').onclick();
  assert.deepEqual(copies,['Helios · Sonexo']);
  await $('storyCreate').onclick();
  assert.deepEqual(requests,[]);
  assert.equal(exports.length,1);
  assert.equal(exports[0].audioFile,undefined);
  assert.equal(exports[0].onDecoded,undefined);
  assert(!$('storyDownload').hidden);
 }
});

test('Al pedir sonido se carga la canción central y sus créditos solo aparecen en el video con audio',async()=>{
 const song={title:'Carefree',artist:'Kevin MacLeod',album:'Music'};
 for(const model of [{...galaxy,center:song},{...orbit,soundtrack:song}]){
  const audio=new Blob(['preview'],{type:'audio/mpeg'});
  const requests=[],exports=[],credits=[];
  const storyAudio={key:t=>t.title,get:async()=>null,
   preview:async t=>{requests.push(t);return {blob:audio,credit:'incompetech'}}};
  const {open,$}=setup({storyAudio,prepare:async()=>Object.assign(async()=>jpeg,{
   scene(index,credit){credits.push(credit);return {draw(){},dispose(){}}}
  }),record:async opts=>{exports.push(opts);return new Blob(['movie'],{type:'video/mp4'})}});
  await open(model);
  assert.equal(requests.length,0);
  await $('storyVideoMode').onclick();
  assert.equal(requests.length,0);
  await setSilent($,false);
  assert.deepEqual(requests,[song]);
  assert.equal($('storyFileName').textContent,'Carefree · Kevin MacLeod');
  assert(!$('storySilentRow').hidden&&$('storyRememberRow').hidden&&!$('storyCreate').disabled);
  await $('storyCreate').onclick();
  assert.deepEqual(credits,['incompetech']);
  assert.equal(exports[0].audioFile,audio);
  assert.equal(exports[0].onDecoded,undefined);
  assert.equal(exports[0].startSeconds,0);
  $('storyEdit').onclick();
  setSilent($,true);
  await $('storyCreate').onclick();
  assert.deepEqual(credits,['incompetech',null]);
  assert.equal(exports[1].audioFile,undefined);
  assert.deepEqual(requests,[song]);
 }
});

test('Al silenciar el archivo elegido se conserva el recorte para editar sin grabarlo ni guardarlo',async()=>{
 const exports=[];
 const {open,$}=setup({storyAudio:{key:()=>1},record:async opts=>{
  exports.push(opts);return new Blob(['movie'],{type:'video/mp4'});
 }});
 await open({...galaxy,center:{title:'Luz',artist:'Grupo'}});
 $('storyVideoMode').onclick();
 const file=new File(['music'],'track.wav');
 $('storyAudioFile').files=[file];
 $('storyAudioFile').onchange();
 assert(!$('storySilent').checked);
 $('storyRemember').checked=true;
 $('storyListen').duration=25;
 $('storyListen').onloadedmetadata();
 $('storyStart').value='4';
 setSilent($,true);
 assert($('storyTrim').hidden&&$('storyRememberRow').hidden&&$('storyRemove').hidden);
 await $('storyCreate').onclick();
 assert.equal(exports[0].audioFile,undefined);
 assert.equal(exports[0].onDecoded,undefined);
 assert.equal(exports[0].startSeconds,0);
 $('storyEdit').onclick();
 setSilent($,false);
 assert(!$('storyTrim').hidden&&!$('storyRememberRow').hidden&&!$('storyRemove').hidden);
 $('storyRemember').checked=false;
 await $('storyCreate').onclick();
 assert.equal(exports[1].audioFile,file);
 assert.equal(exports[1].startSeconds,4);
});

test('Volver al silencio cancela la búsqueda y una respuesta tardía no reactiva el sonido',async()=>{
 let finish,signal,options;
 const storyAudio={key:()=>1,get:async()=>null,preview:async(song,ctrl)=>{
  signal=ctrl;
  return new Promise(resolve=>{finish=resolve});
 }};
 const {open,$}=setup({storyAudio,record:async opts=>{
  options=opts;return new Blob(['movie'],{type:'video/mp4'});
 }});
 await open({...galaxy,center:{title:'Luz',artist:'Grupo'}});
 $('storyVideoMode').onclick();
 const checking=setSilent($,false);
 await Promise.resolve();
 assert($('storyCreate').disabled);
 setSilent($,true);
 assert(signal.aborted);
 assert(!$('storyCreate').disabled&&!$('storyCreate').hidden);
 finish({blob:new Blob(['stale']),credit:'incompetech'});
 await checking;
 assert($('storySilent').checked&&$('storyRemove').hidden);
 await $('storyCreate').onclick();
 assert.equal(options.audioFile,undefined);
});

test('Si se pide sonido y no está disponible, se puede volver al silencio sin descargar un video inesperado',async()=>{
 const storyAudio={key:()=>1,get:async()=>null,preview:async()=>null};
 let count=0;
 const {open,$}=setup({storyAudio,record:async()=>{count++;return new Blob(['movie'],{type:'video/mp4'})}});
 await open({...galaxy,center:{title:'Luz',artist:'Grupo'}});
 await $('storyVideoMode').onclick();
 await setSilent($,false);
 assert($('storyCreate').disabled);
 assert.match($('storyStatus').textContent,/Luz · Grupo/);
 await $('storyCreate').onclick();
 assert.equal(count,0);
 setSilent($,true);
 assert.match($('storyCreate').innerHTML,/sin audio/);
 await $('storyCreate').onclick();
 assert.equal(count,1);
});

test('Un fallo del catálogo permite reintentar y la selección manual cancela la consulta en curso',async()=>{
 let queries=0,finish,signal;
 const storyAudio={key:()=>1,get:async()=>null,preview:async(song,ctrl)=>{
  if(!queries++)throw Error('Timeout');
  signal=ctrl;
  return new Promise(resolve=>{finish=resolve});
 }};
 const {open,$}=setup({storyAudio});
 await open({...galaxy,center:{title:'Luz',artist:'Grupo'}});
 await $('storyVideoMode').onclick();
 await setSilent($,false);
 assert($('storyCreate').disabled&&!$('storyRetry').hidden);
 const checking=$('storyRetry').onclick();
 await Promise.resolve();
 assert($('storyCreate').disabled);
 $('storyAudioFile').files=[new File(['local'],'local.wav')];
 $('storyAudioFile').onchange();
 assert(signal.aborted);
 finish({blob:new Blob(['stale'])});
 await checking;
 assert.equal($('storyFileName').textContent,'local.wav');
 assert(!$('storyCreate').disabled&&$('storyRetry').hidden);
});
