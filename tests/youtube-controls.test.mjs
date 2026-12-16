import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const code=readFileSync(new URL('../src/features/player/youtube-controls.js',import.meta.url),'utf8');
function page({service='',autoplay='on',restoring=false}={}){
 const saved={youtubeAutoplay:autoplay,playService:service},elements={},songs=[];
 const $=k=>elements[k]??={};
 const env={$,cur:{t:'Demo'},currentSample:null,renderId:0,sampleRequest:0,overlay:{hidden:true},results:{hidden:true},
  myOrbit:{active:false},navigator:{onLine:true},
  query:{value:''},document:{},tr:s=>s,ic:s=>s,syncServiceLabels(){},syncPlayer(){elements.selected=api.auto.enabled()},read:(k,d)=>saved[k]||d,save:(k,v)=>saved[k]=v,
  playbackChoice:()=>service,playSample:v=>songs.push(service+':'+v.t),followServiceSelection:v=>songs.push(v.t),setTimeout(){},pendingService:null};
 const api=Function(...Object.keys(env),code+';return {auto:automaticVideo,restore(){return pendingService=Promise.resolve().then(()=>{pendingService=null})},change(){renderId++}}')(...Object.values(env));
 if(restoring)api.restore();
 return {...api,$,saved,songs,env};
}
test('Activar los controles por sí solo no inicia audio en un enlace o una sesión restaurada',()=>{
 for(const [service,autoplay,expected] of [['','on',true],['','off',false],['apple','on',false],['spotify','on',false]]){
  const p=page({service,autoplay});
  p.auto.start();
  assert.equal(p.auto.enabled(),expected);
  assert.equal(p.$("selected"),expected);
  assert.deepEqual(p.songs,[]);
 }
});
test('La portada inicia la canción central sin pulsar Play, respetando preferencias y cuentas',async()=>{
 for(const [service,autoplay,expected] of [['','on',[':Demo']],['youtube','on',['youtube:Demo']],['','off',[]],['youtube','off',[]],['apple','on',[]],['spotify','on',[]]]){
  const p=page({service,autoplay,restoring:!!service});
  p.auto.start();
  const started=p.auto.playHome();
  if(service)assert.deepEqual(p.songs,[]);
  await started;
  assert.deepEqual(p.songs,expected);
 }
});
test('La portada oculta espera a ser visible y descarta un arranque si ya se cambió de mapa',async()=>{
 for(const change of [false,true]){
  const p=page();
  let show;
  p.env.document.hidden=true;
  p.env.document.addEventListener=(type,fn,options)=>{
   assert.equal(type,'visibilitychange');assert.equal(options.once,true);show=fn;
  };
  p.auto.start();await p.auto.playHome();
  assert.deepEqual(p.songs,[]);
  if(change)p.change();
  p.env.document.hidden=false;show();
  assert.deepEqual(p.songs,change?[]:[':Demo']);
 }
});
test('Recuperar una cuenta no sustituye una selección hecha durante la espera',async()=>{
 const p=page(),restoring=p.restore();
 p.auto.start();assert.equal(p.auto.enabled(),false);
 const started=p.auto.playHome();
 p.change();
 await restoring;await started;
 assert.equal(p.auto.enabled(),true);
 assert.deepEqual(p.songs,[]);
});
test('Solo la entrada normal reproduce la portada. Los enlaces y las recargas conservan su destino',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 for(const [url,restored,signIn,expected] of [
  ['/',false,null,[':Demo']],['/?utm_source=post',false,null,[':Demo']],
  ['/',true,null,['resume']],['/g123456789012',false,null,['short']],
  ['/#g=abc',false,null,['shared']],['/#ejemplo=obsesion',false,null,['Obsesión']],
  ['/#ejemplo=obsesion',true,null,['resume']],
  ['/?state=sx-play-123&code=abc',false,null,[]],['/',false,'ok',[]]
 ]){
  const p=page(),location=new URL(url,'https://example.org');
  const env={...p.env,location,profileSession:{signIn},indexRelatedReleases(){},help(){},settings(){},
   window:{addEventListener(){}},document:{addEventListener(){}},myOrbit:{ready(){},active:false},
   startChart:restore=>restore(),playbackReload:{restore:()=>restored,resume:()=>p.songs.push('resume')},
   galaxies:{fromUrl:()=>location.hash.startsWith('#g=')&&p.songs.push('shared'),fromShortLink:()=>p.songs.push('short')},
   byId:new Map([['211280098',{tracks:['Obsesión']}]]),item:(a,t)=>({a,t}),go:v=>p.songs.push(v.t),
   restoreService(){location.search=''},resumeTransfer(){}};
  Function(...Object.keys(env),code+'\n'+main)(...Object.values(env));
  assert.deepEqual(p.songs,expected,url);
 }
});
test('La barra del mismo video incluye arrastre, separar y acoplar',()=>{
 const html=readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
 const bar=html.match(/<aside hidden id="youtubeDock"[^]*?<\/aside>/)[0];
 assert.match(bar,/<button hidden [^>]*id="youtubeMaximize"[^>]*aria-label="Acoplar al reproductor"[^>]*aria-controls="youtubeDock"/);
 assert.match(bar,/id="youtubeDrag"[^]*id="youtubeSize"[^>]*aria-label="Separar video"[^]*id="youtubeFrame"/);
});

test('La lista muestra títulos, canales y versiones distintas y elige la opción solicitada',async()=>{
 const v={id:'snow',title:'Snowman',t:'Snowman'},p=page();
 const calls=[];
 const youtubePlayback={
  candidates:async()=>[
   {id:'A',title:'Snowman',channel:'',url:'a'},
   {id:'B',title:'Snowman',channel:'',url:'b'},
   {id:'C',title:'Snowman (Official Video)',channel:'Sia',url:'c'}
  ],
  url:'a',failedIds:()=>['A'],choose:(song,id)=>{calls.push([song.id,id]);return true}
 };
 const vars={...p.env,youtubePlayback,streaming:youtubePlayback,panelVersion:4,esc:x=>x,
  dismiss:()=>{},playOnYouTube:song=>calls.push(['play',song.id])};
 const render=Function(...Object.keys(vars),code+';return showVideoOptions')(...Object.values(vars));
 await render(v,4);
 const box=p.$('videoChoices');
 assert.match(box.innerHTML,/<a class="videoOption" href="a" target="_blank" rel="noopener noreferrer"[^]*Snowman · Opción 1[^]*Abrir en YouTube ↗/);
 assert.doesNotMatch(box.innerHTML,/data-index="2"/);
 assert.match(box.innerHTML,/Snowman · Opción 2/);
 assert.match(box.innerHTML,/Snowman \(Official Video\)<\/b><small>Sia/);
 box.onclick({target:{closest:()=>({dataset:{index:'0'}})}});
 assert.deepEqual(calls,[['snow','B'],['play','snow']]);
 box.innerHTML='nuevo';await render(v,3);assert.equal(box.innerHTML,'nuevo');
});

function chooser(candidates){
 const p=page(),v={id:'song',t:'Nom',title:'Nom'},calls=[];
 const youtubePlayback={
  candidates,failedIds:()=>[],search:()=>'/search',retry:()=>true,
  choose:(song,id)=>{calls.push([song.id,id]);return true},
  cancelCandidates:()=>calls.push('cancel')
 };
 const box=p.$('youtubeFrame');
 Object.assign(box,{classList:{add(){},remove(){}},setAttribute(){},removeAttribute(){},replaceChildren(){box.innerHTML=''}});
 p.$('youtubeOpen').setAttribute=()=>{};
 const vars={...p.env,youtubePlayback,streaming:null,currentSample:v,esc:x=>x,
  videoFailureText:()=> 'Sin coincidencias',queue:[v],position:0,
  dismiss:()=>calls.push('close'),playAt:(...args)=>calls.push(args)};
 const list=Function(...Object.keys(vars),code+';return videoList')(...Object.values(vars));
 return {list,v,box,calls,$:p.$};
}

test('El visor deja elegir una sugerencia sin cerrar la letra ni sustituir la cola',async()=>{
 const {list,v,box,calls,$}=chooser(async()=>[{id:'A',title:'Nom (en vivo)',channel:'Grupo'}]);
 await list.offer(v,{reason:'noMatch'});
 assert.equal($('youtubeDock').hidden,false);
 assert.equal($('youtubeSize').hidden,true);
 assert.match(box.innerHTML,/Elige un video/);
 assert.doesNotMatch(box.innerHTML,/Sin coincidencias/);
 assert.match(box.innerHTML,/Nom \(en vivo\)/);
 assert.deepEqual(calls,[]);
 box.onclick({target:{closest:selector=>selector==='button[data-index]'?{dataset:{index:'0'}}:null}});
 assert.deepEqual(calls,[['song','A'],[0,1,false,true]]);
 list.closeOffer();
 assert.equal($('youtubeSize').hidden,false);
 assert.equal($('youtubeDock').hidden,true);
});

test('Cerrar la lista impide que una búsqueda anterior vuelva a mostrarla',async()=>{
 let resolve;
 const {list,v,box,calls,$}=chooser(()=>new Promise(done=>resolve=done));
 const pending=list.offer(v,{reason:'noMatch'});
 list.closeOffer();resolve([{id:'A',title:'Antigua'}]);await pending;
 assert.deepEqual(calls,['cancel']);
 assert.equal($('youtubeDock').hidden,true);
 assert.equal(box.innerHTML,'');
});

test('Volver a buscar inicia el primer resultado si la consulta anterior estaba vacía',async()=>{
 const {list,v,box,calls}=chooser(async(song,owner,refresh)=>refresh?[{id:'A',title:'Nueva edición'}]:[]);
 await list.offer(v,{reason:'noMatch'});
 assert.match(box.innerHTML,/Busca en YouTube/);
 box.onclick({target:{closest:selector=>selector==='[data-video-retry]'}});
 await Promise.resolve();
 assert.deepEqual(calls,[['song','A'],[0,1,false,true]]);
});

test('Videos mantiene un motivo legible y el reintento manual respeta la canción y la cola',async()=>{
 const p=page(),v={id:'song',t:'Nom',title:'Nom'},calls=[];
 const youtubePlayback={
  issue:()=>({id:'abcde_fg123',code:153,reason:'identity'}),
  retry:track=>{calls.push(track.id);return true},
  candidates:async()=>[],failedIds:()=>[]
 };
 const vars={...p.env,youtubePlayback,streaming:null,currentSample:v,panelVersion:4,esc:x=>x,
  videoFailureText:({code})=>'YouTube '+code,queue:[v],position:0,
  dismiss:()=>calls.push('close'),playAt:(...args)=>calls.push(args)};
 const render=Function(...Object.keys(vars),code+';return showVideoOptions')(...Object.values(vars));
 await render(v,4);
 const box=p.$('videoChoices');
 assert.match(box.innerHTML,/YouTube 153/);assert.match(box.innerHTML,/Reintentar con YouTube estándar/);
 box.onclick({target:{closest:query=>query==='[data-video-retry]'}});
 assert.deepEqual(calls,['song','close',[0,1,false,true]]);
});

test('Segundo plano abre el video activo sin mostrar Buscar',()=>{
 const p=page(),v={t:'Yellow'},box=p.$('youtubeOptions'),calls=[];
 const youtubePlayback={url:'https://www.youtube.com/watch?v=yKNxeF4KMsY',search:()=>'/search',
  openExternal:link=>calls.push(link),pause:()=>calls.push('pause')};
 const env={...p.env,currentSample:v,streaming:youtubePlayback,youtubePlayback,esc:x=>x,queue:[v],position:0};
 box.querySelectorAll=()=>[];
 const list=Function(...Object.keys(env),code+';return videoList')(...Object.values(env));
 list.show(v,[], 'yKNxeF4KMsY');
 assert.match(box.innerHTML,/youtubeBackground.*youtube.com\/watch.*Premium.*Segundo plano ↗/);
 assert.doesNotMatch(box.innerHTML,/Buscar|Search|\/search/);
 const open={};
 box.onclick({target:{closest:selector=>selector==='a.youtubeBackground'?open:null}});
 assert.deepEqual(calls,[open]);
});

test('Seguir al minimizar activa la ventana flotante sin enviar la cola a YouTube',()=>{
 const p=page(),v={t:'Yellow'},box=p.$('youtubeOptions'),calls=[];
 const youtubePlayback={supportsPipWindow:true,openExternal:()=>assert.fail('Debe permanecer en Sonexo')};
 p.$('youtubePip').click=()=>calls.push('pip');
 const env={...p.env,currentSample:v,streaming:youtubePlayback,youtubePlayback,esc:x=>x,queue:[v],position:0};
 const list=Function(...Object.keys(env),code+';return videoList')(...Object.values(env));
 list.show(v,[], 'yKNxeF4KMsY');
 assert.match(box.innerHTML,/youtubeMinimize.*Seguir al minimizar.*Volver al reproductor/);
 assert.doesNotMatch(box.innerHTML,/target="_blank"/);
 box.onclick({target:{closest:selector=>selector==='#youtubeMinimize'}});
 assert.deepEqual(calls,['pip']);
});

test('Si falla también el visor estándar se ofrecen alternativas sin repetir el mismo reintento',async()=>{
 const {list,v,box,calls}=chooser(async()=>[{id:'B',title:'Alternativa'}]);
 await list.offer(v,{reason:'identity',code:153,id:'A',standard:true});
 assert.doesNotMatch(box.innerHTML,/Reintentar con YouTube estándar/);
 assert.match(box.innerHTML,/Volver a buscar/);
 assert.match(box.innerHTML,/Alternativa/);
 box.onclick({target:{closest:selector=>selector==='[data-video-retry]'}});
 await Promise.resolve();
 assert.deepEqual(calls,[]);
});

test('El selector del visor permite cambiar a la décima opción y muestra el video actual',()=>{
 const p=page(),v={t:'Yellow'},box=p.$('youtubeOptions'),calls=[];
 const youtubePlayback={url:'/video',search:()=>'/search',choose:(song,id)=>{calls.push([song,id]);return true}};
 const env={...p.env,currentSample:v,streaming:youtubePlayback,youtubePlayback,esc:x=>x,
  queue:[v],position:0,playAt:(...args)=>calls.push(args)};
 const list=Function(...Object.keys(env),code+';return videoList')(...Object.values(env));
 const rows=Array.from({length:10},(_,i)=>({title:'Version '+i,id:'ID'+i,channel:'Channel'}));
 list.show(v,rows,'ID2');
 assert.doesNotMatch(box.innerHTML,/Buscar|Search|\/search/);
 assert.match(box.innerHTML,/<\/select><\/label>$/);
 assert.match(box.innerHTML,/Video 3 \/ 10/);
 assert.match(box.innerHTML,/<option value="2" selected>3 · Version 2 · Channel/);
 assert.equal(box.innerHTML.match(/<option /g).length,10);
 for(const value of ['2','9'])box.onchange({target:{value}});
 assert.deepEqual(calls,[[v,'ID9'],[0,1,false,true]]);
});

test('El botón de Firefox abre la miniventana dentro de la cola de Sonexo',()=>{
 const p=page(),v={t:'Yellow'},box=p.$('youtubeOptions'),button=p.$('youtubePip'),label={};
 let clicks=0;
 const youtubePlayback={supportsPopup:true};
 Object.assign(button,{click(){clicks++},querySelector:()=>label,setAttribute(k,value){this[k]=value}});
 const env={...p.env,currentSample:v,streaming:youtubePlayback,youtubePlayback,esc:x=>x,queue:[v],position:0};
 const list=Function(...Object.keys(env),code+';return videoList')(...Object.values(env));
 list.show(v,[],'yKNxeF4KMsY');
 assert.match(box.innerHTML,/youtubeMinimize.*Abrir miniventana.*Volver al reproductor/);
 assert.equal(button['aria-label'],'Abrir miniventana');
 assert.equal(label.textContent,button['aria-label']);
 box.onclick({target:{closest:selector=>selector==='#youtubeMinimize'}});
 assert.equal(clicks,1);
});

test('La miniventana de escritorio se activa por separado de YouTube automático',()=>{
 const {env,$,saved}=page();
 const api=Function(...Object.keys(env),'youtubePlayback',code+';return automaticVideo')(...Object.values(env),{supportsAutoMini:true});
 assert.match(api.markup(),/id="youtubeAutoMini">/);
 api.bind();
 const toggle=$('youtubeAutoMini');
 toggle.checked=true;toggle.onchange();
 assert.equal(saved.youtubeAutoMini,'on');
 assert.match(api.markup(),/id="youtubeAutoMini" checked/);
 toggle.checked=false;toggle.onchange();
 assert.equal(saved.youtubeAutoMini,'off');assert.equal(saved.youtubeAutoplay,'on');
 assert.doesNotMatch(page().auto.markup(),/youtubeAutoMini/);
});

test('Solo un navegador compatible ofrece Reproducción continua y el cambio se aplica en el clic',()=>{
 const {env,$,saved}=page();
 const calls=[];
 const service={supportsContinuous:true,setContinuous:on=>{calls.push(on);saved.youtubeContinuous=on?'on':'off'}};
 const auto=Function(...Object.keys(env),'youtubePlayback',code+';return automaticVideo')(...Object.values(env),service);
 assert.match(auto.markup(),/id="youtubeContinuous">/);
 auto.bind();
 const toggle=$('youtubeContinuous');toggle.checked=true;toggle.onchange();
 assert.deepEqual(calls,[true]);assert.match(auto.markup(),/id="youtubeContinuous" checked/);
 toggle.checked=false;toggle.onchange();assert.deepEqual(calls,[true,false]);
 service.supportsContinuous=false;assert.doesNotMatch(auto.markup(),/youtubeContinuous/);
});
