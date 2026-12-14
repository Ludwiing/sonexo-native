import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const code=readFileSync(new URL('../src/features/player/youtube-controls.js',import.meta.url),'utf8');
function page({service='',autoplay='on',restoring=false}={}){
 const saved={youtubeAutoplay:autoplay,playService:service},elements={},songs=[];
 const $=k=>elements[k]??={classList:{
  toggle(k,v){return this[k]=v??!this[k]},contains(k){return !!this[k]}
 },setAttribute(k,v){this[k]=v}};
 const env={$,cur:{t:'Demo'},currentSample:null,renderId:0,sampleRequest:0,overlay:{hidden:true},results:{hidden:true},
  query:{value:''},document:{},tr:s=>s,ic:s=>s,syncServiceLabels(){},read:(k,d)=>saved[k]||d,save:(k,v)=>saved[k]=v,
  playbackChoice:()=>service,followServiceSelection:v=>songs.push(v.t),setTimeout(){},pendingService:null};
 const api=Function(...Object.keys(env),code+';return {auto:automaticVideo,restore(){pendingService=Promise.resolve().then(()=>{pendingService=null})},change(){renderId++}}')(...Object.values(env));
 if(restoring)api.restore();
 return {...api,$,saved,songs,env};
}
test('Al abrir el mapa, YouTube automático respeta la cuenta restaurada y la preferencia local',async()=>{
 for(const [service,autoplay,expected] of [['','on',1],['','off',0],['youtube','on',1],['apple','on',0],['spotify','on',0]]){
  const p=page({service,autoplay,restoring:!!service});
  await p.auto.start(Promise.resolve());
  assert.equal(p.songs.length,expected);
 }
});
test('El ranking no puede iniciar audio después de cambiar de selección o abrir la búsqueda',async()=>{
 for(const interrupt of [p=>p.change(),p=>p.env.query.value='Drake',p=>p.env.overlay.hidden=false,p=>p.auto.set(false)]){
  const p=page(),start=p.auto.start(Promise.resolve());interrupt(p);await start;
  assert.deepEqual(p.songs,[]);
 }
});
test('Reducir y restaurar el visor solo cambia el tamaño y su botón',()=>{
 const {$,saved}=page(),button=$('youtubeSize');
 button.onclick();assert.equal(saved.youtubeSize,'small');assert.equal(button['aria-label'],'Maximizar video');
 button.onclick();assert.equal(saved.youtubeSize,'full');assert.equal(button['aria-label'],'Minimizar video');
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
 assert.doesNotMatch(box.innerHTML,/data-index="0"/);
 assert.match(box.innerHTML,/Snowman · Opción 2/);
 assert.match(box.innerHTML,/Snowman \(Official Video\)<\/b><small>Sia/);
 box.onclick({target:{closest:()=>({dataset:{index:'1'}})}});
 assert.deepEqual(calls,[['snow','B'],['play','snow']]);
 box.innerHTML='nuevo';await render(v,3);assert.equal(box.innerHTML,'nuevo');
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
