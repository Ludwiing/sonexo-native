import {spanishModule} from './localized-module.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
function openHome(history=[]) {
 const app=spanishModule('SEED','matchMedia','localStorage','go','fetch','location','renderId',
  [...engineFiles.map(read),read('shared/ui.js'),'const ic=()=>"";',read('data/seasonal.js'),read('features/charts/global.js'),
   'startChart();return {topSong,first:related(topSong)[0],chartBadge};'].join('\n'));
 return app(JSON.parse(read('data/catalog.json')),()=>({matches:false}),{
  getItem:key=>key.endsWith('.recent')?JSON.stringify(history):null
 },()=>{},()=>Promise.reject(Error('offline')),{hostname:'127.0.0.1'},1);
}
test('La portada global conserva fecha, etiquetas y afinidad al recuperar ediciones anteriores',()=>{
 const a=openHome();
 const older={...a.topSong.a, tags:['pop'],topics:[],complete:true,tracks:['Last Christmas','Otro título']};
 const b=openHome([{a:older.id,t:'Last Christmas',extra:older}]);
 assert.equal(b.topSong.title,'Last Christmas');
 assert.equal(b.first.v.title,a.first.v.title);
 assert.equal(b.first.score,a.first.score);
 assert.ok(b.first.reasons.includes('música navideña'));
 assert.ok(b.topSong.a.tracks.includes('Otro título'));
 assert.match(b.chartBadge(b.topSong),/Spotify.*Kworb.*2026/);
 assert.equal(b.chartBadge(b.first.v),'');
});

test('El contador solo registra la portada pública y excluye parámetros, callbacks y eventos de música',()=>{
 const source=read('main.js').split('function countVisit()')[1];
 const open=(hostname,search='',privacy=false)=>{
  const scripts=[],window={};
  Function('window','document','location','navigator','function countVisit()'+source+';countVisit();countVisit()')(
   window,{createElement:()=>({}),head:{append:s=>scripts.push(s)}},
   {hostname,origin:'https://'+hostname,search},{globalPrivacyControl:privacy});
  return {scripts,filter:window.vaq?.[0]?.[1]};
 };
 for(const args of [['localhost'],['www.sonexo.app','?code=abc'],['sonexo.app','',true],['preview.vercel.app']])
  assert.equal(open(...args).scripts.length,0);
 const {scripts,filter}=open('www.sonexo.app');
 assert.equal(scripts.length,1);
 assert.equal(scripts[0].src,'/_vercel/insights/script.js');
 assert.equal(filter({type:'pageview',url:'https://www.sonexo.app/?q=song'}).url,'https://www.sonexo.app/');
 assert.equal(filter({type:'event'}),null);
});
