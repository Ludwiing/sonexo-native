import {localizedModule} from './localized-module.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {catalogVideos,videoIdentity} from '../src/data/youtube.js';
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const snapshot=Function(read('data/chart-global.js')+'\nreturn chartSnapshot')();
const script=[...engineFiles.map(read),read('shared/ui.js'),read('services/itunes.js'),read('data/seasonal.js'),
  read('data/chart-global.js'),read('features/charts/global.js'),
  `const explorer3d={enabled:true,revision:0},visits=[],plays=[];
   const go=song=>{visits.push(song.title);cur=song;trail[++at]={v:song};renderId++};
   const followServiceSelection=song=>plays.push(song.title);
   const ic=()=>'',rememberSample=()=>{},badge={},document={querySelector:()=>badge},overlay={hidden:true},results=overlay,query={value:''};
   const level=0,tx=0,ty=0,views=[],savedGraphs=new Set();
   let currentSample=null,cur,trail=[],at=-1,renderId=0,sampleRequest=0;
   const ready=startChart();
   return {get topSong(){return topSong},get topChart(){return topChart},
    get first(){return related(topSong)[0]},chartBadge,ready,explorer3d,visits,plays,openChartHome,
    query,overlay,badge,play(){currentSample=cur},stop(){sampleRequest++},move(){renderId++}};`].join('\n');

function openHome({history=[],entry,store=new Map(),random=()=>0,language='es',apple=async()=>[]}={}) {
 const app=localizedModule({language},'SEED','matchMedia','localStorage','fetch','location','Math','apple',script);
 const storage={
  getItem:key=>key.endsWith('.recent')?JSON.stringify(history):store.get(key)??null,
  setItem:(key,value)=>store.set(key,value)
 };
 const fetch=async()=>entry?{ok:true,json:()=>structuredClone(entry)}:{ok:false};
 return app(JSON.parse(read('data/catalog.json')),()=>({matches:false}),storage,fetch,
    {hostname:'127.0.0.1'},Object.assign(Object.create(Math),{random}),apple);
}

function updated(){
 const tracks=snapshot.tracks.map(({title,artist,rank})=>({title,artist,rank}));
 return {source:snapshot.source,date:'2026-12-13',tracks};
}
const save=(store,key,value)=>store.set('sonexo.v1.'+key,JSON.stringify(value));

test('Los 20 puestos se pueden elegir desde la primera visita sin red, con carátula, video, afinidad y posición real',async()=>{
 const titles=new Set(),lookups=[];
 for(let i=0;i<20;i++){
  const app=openHome({random:()=>(i+.5)/20,apple:async(...args)=>lookups.push(args),language:i%2?'es':'en'});
  await app.ready;
  const v=app.topSong,entry=snapshot.tracks[i];
  assert.equal(app.topChart.rank,i+1);
  assert.equal(app.topChart.title,entry.title);
  assert.equal(v.title.toLowerCase(),(entry.song?.trackName||entry.title).toLowerCase());
  assert.match(app.chartBadge(v),new RegExp('>#'+(i+1)+' Global<'));
  assert.match(app.chartBadge(v),i%2?/global en Spotify/:/globally on Spotify/);
  assert.match(v.a.cover,/^https:\/\/.*mzstatic.com\//);
  assert.ok(app.first?.v?.t,'Faltan conexiones para '+v.title);
  assert.ok(catalogVideos(videoIdentity(v.artist,v.title)).length,'Falta video para '+v.title);
  assert.equal(app.visits.length,1);
  titles.add(v.title);
 }
 assert.equal(titles.size,20);
 assert.equal(lookups.length,0);
});

test('20 aperturas y el logo agotan la rotación antes de repetir, también al cambiar los puestos',async()=>{
 const store=new Map(),songs=[];
 const entry=updated();
 entry.tracks.reverse().forEach((row,i)=>{row.rank=i+1});
 for(let i=0;i<10;i++){
  const app=openHome({store,entry,random:()=>.99});
  await app.ready;
  songs.push(app.topSong.title);
  await app.openChartHome();
  songs.push(app.topSong.title);
  assert.equal(app.visits.length,2);
  assert.deepEqual(app.plays,[app.topSong.title]);
 }
 assert.equal(new Set(songs).size,20);
 const next=openHome({store,random:()=>0});
 await next.ready;
 assert.notEqual(next.topSong.title,songs.at(-1));
 assert.equal(next.topChart.date,entry.date);
});

test('Si cambia la posición, solo se actualiza la insignia. La canción y el audio no se reinician',async()=>{
 const entry=updated();
 entry.tracks.reverse().forEach((row,i)=>{row.rank=i+1});
 const app=openHome({entry});
 app.play();
 await app.ready;
 assert.deepEqual(app.visits,['Last Christmas']);
 assert.equal(app.topChart.rank,20);
 assert.match(app.badge.outerHTML,/#20 Global/);
 assert.deepEqual(app.plays,[]);
});

test('Una nueva entrada tiene la misma oportunidad en la siguiente visita sin bloquear el audio al preparar su ficha',async()=>{
 const store=new Map(),entry=updated(),requests=[];
 entry.tracks[19]={rank:20,artist:'New Artist',title:'Song'};
 let finish;
 const apple=(type,params)=>new Promise(resolve=>{requests.push(params.term);finish=resolve});
 const first=openHome({store,entry,apple});
 await first.ready;
 assert.equal(first.topChart.rank,1);
 assert.deepEqual(requests,['Song New Artist']);
 finish([{artistName:'New Artist',trackName:'Song',kind:'song',trackId:12,collectionId:16,collectionName:'Album'}]);
 await Promise.resolve();
 const second=openHome({store,entry,apple,random:()=>.9999});
 await second.ready;
 assert.equal(second.topSong.title,'Song');
 assert.equal(second.topChart.rank,20);
 assert.deepEqual(requests,['Song New Artist']);
});

test('Una canción que salió del Top 20 se sustituye al inicio solo si el oyente aún no ha interactuado',async()=>{
 const entry=updated();
 entry.tracks[0]={artist:'Example',title:'New',rank:1};
 const apple=async()=>[{artistName:'Example',trackName:'New',kind:'song',artistId:310,trackId:225,collectionId:301,
    collectionName:'New Edition',primaryGenreName:'Pop',previewUrl:'https://itunes.apple.com/preview'}];
 const store=new Map();
 const idle=openHome({entry,apple,store});
 await idle.ready;
 assert.deepEqual(idle.visits,['Last Christmas','New']);
 assert.deepEqual(idle.plays,['New']);
 assert.equal(idle.topSong.a.storeArtist,310);
 assert.doesNotMatch(store.get('sonexo.v1.chart'),/previewUrl/);
 for(const change of [app=>app.explorer3d.revision++,app=>app.play(),app=>app.stop(),app=>app.move(),app=>app.query.value='Drake',app=>app.overlay.hidden=false]){
  const app=openHome({entry,apple});change(app);
  await app.ready;
  assert.deepEqual(app.visits,['Last Christmas']);
  assert.deepEqual(app.plays,[]);
 }
});

test('Una respuesta incompleta, antigua o inválida no sustituye la rotación ni falsea la fecha',async()=>{
 const entry=updated();
 for(const data of [{...entry,tracks:entry.tracks.slice(0,19)}, {...entry,tracks:entry.tracks.reverse()},
     {...snapshot,date:'2026-12-10'},{...snapshot,date:'2026-13-40'},{...snapshot,source:'other'}]){
  const store=new Map();
  save(store,'chart',{date:'2026-12-13',source:snapshot.source,title:'Old',artist:'API'});
  const app=openHome({entry:data,store,random:()=>.999});
  await app.ready;
  assert.equal(app.topChart.date,snapshot.date);
  assert.equal(app.topChart.rank,20);
  assert.equal(app.visits.length,1);
 }
});

test('La portada global conserva fecha, etiquetas y afinidad al recuperar ediciones anteriores',()=>{
 const a=openHome();
 const older={...a.topSong.a, tags:['pop'],topics:[],complete:true,tracks:['Last Christmas','Otro título']};
 const b=openHome({history:[{a:older.id,t:'Last Christmas',extra:older}]});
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
