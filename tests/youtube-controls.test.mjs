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
