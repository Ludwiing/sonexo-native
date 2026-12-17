import {localizedModule} from './localized-module.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {catalogVideos,videoIdentity} from '../src/data/youtube.js';
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const snapshot=Function(read('data/chart-global.js')+'\nreturn chartSnapshot')();
const script=[...engineFiles.map(read),read('shared/ui.js'),read('services/itunes.js'),read('data/seasonal.js'),
  read('features/library/galaxies.js'),read('core/orbit.js').replace('export function','function'),
  read('data/chart-global.js'),read('features/charts/global.js'),
  `const explorer3d={enabled:true,revision:0},visits=[],plays=[];
   const go=song=>{visits.push(song.title);cur=song;trail[++at]={v:song};renderId++};
   const followServiceSelection=song=>plays.push(song.title);
   const ic=()=>'',rememberSample=()=>{},badge={},document={querySelector:()=>badge},overlay={hidden:true},results=overlay,query={value:''};
   const level=0,tx=0,ty=0,views=[],savedGraphs=new Set();
   let currentSample=null,cur,trail=[],at=-1,renderId=0,sampleRequest=0;
   const ready=startChart(restoreHome);
   return {related,get cur(){return cur},get topSong(){return topSong},get topChart(){return topChart},
    get first(){return related(topSong)[0]},chartBadge,chartSearchSongs,ready,explorer3d,visits,plays,openChartHome,
    query,overlay,badge,play(){currentSample=cur},stop(){sampleRequest++},move(){renderId++}};`].join('\n');

function openHome({profile,restore,history=[],entry,store=new Map(),random=()=>0,language='es',apple=async()=>[]}={}) {
 const app=localizedModule({language},'SEED','matchMedia','localStorage','fetch','location','Math','apple','profileSession','restoreHome',script);
 const storage={
  getItem:key=>key.endsWith('.recent')?JSON.stringify(history):store.get(key)??null,
  setItem:(key,value)=>store.set(key,value)
 };
 const fetch=async()=>entry?{ok:true,json:()=>structuredClone(entry)}:{ok:false};
 return app(JSON.parse(read('data/catalog.json')),()=>({matches:false}),storage,fetch,
    {hostname:'127.0.0.1'},Object.assign(Object.create(Math),{random}),apple,profile,restore);
}

function updated(){
 const tracks=snapshot.tracks.map(({title,artist,rank})=>({title,artist,rank}));
 return {source:snapshot.source,date:'2026-12-16',tracks};
}
const save=(store,key,value)=>store.set('sonexo.v1.'+key,JSON.stringify(value));

test('El buscador usa el orden nuevo incluso sin portada y no altera la rotación ni pide fichas',async()=>{
 const entry=updated(),store=new Map(),lookups=[];
 entry.tracks.reverse().forEach((row,i)=>{row.rank=i+1});
 entry.tracks[1]={rank:2,title:'Novedad',artist:'Grupo nuevo'};
 const app=openHome({entry,store,apple:async(...args)=>{lookups.push(args);return []}});
 await app.ready;
 const before=store.get('sonexo.v1.chartRotation'),count=lookups.length;
 const rows=app.chartSearchSongs();
 assert.equal(rows.length,50);
 const titles=new Map(snapshot.tracks.map(row=>[row.title,row.song?.trackName||row.title]));
 assert.deepEqual(rows.map(v=>v.t.toLowerCase()),entry.tracks.map(row=>(titles.get(row.title)||row.title).toLowerCase()));
 assert.equal(rows[1].artist,'Grupo nuevo');
 assert.equal(rows[1].a.origin,'kworb');
 assert.equal(lookups.length,count);
 assert.equal(store.get('sonexo.v1.chartRotation'),before);
 assert.equal(app.visits.length,1);
});

test('Los 50 puestos se pueden elegir desde la primera visita sin red, con carátula, video, afinidad y posición real',async()=>{
 const titles=new Set(),lookups=[];
 for(let i=0;i<50;i++){
  const app=openHome({random:()=>(i+.5)/50,apple:async(...args)=>lookups.push(args),language:i%2?'es':'en'});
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
 assert.equal(titles.size,50);
 assert.equal(lookups.length,0);
});

test('50 aperturas y el logo agotan la rotación antes de repetir, también al cambiar los puestos',async()=>{
 const store=new Map(),songs=[];
 const entry=updated();
 entry.tracks.reverse().forEach((row,i)=>{row.rank=i+1});
 for(let i=0;i<25;i++){
  const app=openHome({store,entry,random:()=>.99});
  await app.ready;
  songs.push(app.topSong.title);
  await app.openChartHome();
  songs.push(app.topSong.title);
  assert.equal(app.visits.length,2);
  assert.deepEqual(app.plays,[app.topSong.title]);
 }
 assert.equal(new Set(songs).size,50);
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
 assert.equal(app.topChart.rank,50);
 assert.match(app.badge.outerHTML,/#50 Global/);
 assert.deepEqual(app.plays,[]);
});

test('Una nueva entrada tiene la misma oportunidad en la siguiente visita sin bloquear el audio al preparar su ficha',async()=>{
 const store=new Map(),entry=updated(),requests=[];
 entry.tracks[49]={rank:50,artist:'New Artist',title:'Song'};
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
 assert.equal(second.topChart.rank,50);
 assert.deepEqual(requests,['Song New Artist']);
});

test('Una canción que salió del Top 50 se sustituye al inicio solo si el oyente aún no ha interactuado',async()=>{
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
 for(const data of [{...entry,tracks:entry.tracks.slice(0,49)}, {...entry,tracks:entry.tracks.reverse()},
     {...snapshot,date:'2026-12-10'},{...snapshot,date:'2026-13-40'},{...snapshot,source:'other'}]){
  const store=new Map();
  save(store,'chart',{date:'2026-12-16',source:snapshot.source,title:'Old',artist:'API'});
  const app=openHome({entry:data,store,random:()=>.999});
  await app.ready;
  assert.equal(app.topChart.date,snapshot.date);
  assert.equal(app.topChart.rank,50);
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

function openMetrics(url='https://www.sonexo.app/',navigator={},window={},profileSession={}){
 const source=read('main.js').split('function countVisit()')[1].split('\n}')[0]+'\n}';
 const scripts=[],location=new URL(url);
 const document={createElement:()=>({dataset:{}}),head:{append:s=>scripts.push(s)}};
 Function('window','document','location','navigator','profileSession','function countVisit()'+source+';countVisit();countVisit()')(
  window,document,location,navigator,profileSession);
 return {scripts,location,window,analytics:window.vaq?.[0]?.[1],speed:window.siq?.[0]?.[1]};
}

test('La limpieza de #signin al iniciar la sesión no convierte el retorno en una visita',async()=>{
 const init=Function('location','history','window','document','localStorage','sessionStorage','fetch',
  'return (async()=>{'+read('features/account/session.js')+';return profileSession})()');
 const events={addEventListener(){}},storage={getItem(){},setItem(){},removeItem(){}};
 for(const outcome of ['ok','deleted','error','linked','conflict','unavailable']){
  const location=new URL('https://www.sonexo.app/#signin='+outcome);
  const history={replaceState(state,title,path){location.href=new URL(path,location).href}};
  const session=await init(location,history,events,events,storage,storage,async()=>Response.json({}));
  assert.equal(location.href,'https://www.sonexo.app/');
  assert.equal(session.signIn,outcome);
  assert.equal(openMetrics(location.href,{},{},session).scripts.length,0);
 }
});

test('Las métricas excluyen OAuth, galaxias, guías, desarrollo, vistas previas y navegadores que piden privacidad',()=>{
 for(const url of ['http://localhost:3000/','https://sonexo.vercel.app/','https://sonexo.app.ejemplo.org/',
  'http://sonexo.app/','https://www.sonexo.app/?code=abc','https://sonexo.app/#ejemplo=aventura',
  'https://sonexo.app/g123456789abc','https://www.sonexo.app/privacidad','https://sonexo.app/guia']){
  const {scripts,window}=openMetrics(url);
  assert.equal(scripts.length,0,url);
  assert.deepEqual(window,{});
 }
 for(const privacy of [{globalPrivacyControl:true},{doNotTrack:'1'}])
  assert.equal(openMetrics(undefined,privacy).scripts.length,0);
 assert.equal(openMetrics(undefined,{},{doNotTrack:'1'}).scripts.length,0);
});

test('Web Analytics y Speed Insights se cargan una vez y solo informan de la portada',()=>{
 for(const home of ['https://www.sonexo.app/','https://sonexo.app/']){
  const {scripts,window,analytics,speed}=openMetrics(home);
  assert.deepEqual(scripts.map(s=>s.src),['/_vercel/insights/script.js','/_vercel/speed-insights/script.js']);
  assert.ok(scripts.every(s=>s.defer && s.referrerPolicy==='no-referrer'));
  assert.deepEqual(scripts[1].dataset,{route:'/',softNavs:'false'});
  for(const queue of [window.vaq,window.siq]){
   assert.equal(queue.length,1);
   assert.equal(queue[0][0],'beforeSend');
  }
  const input={url:home+'?q=song',route:'/g123456789abc',song:'title'};
  assert.deepEqual(analytics({...input,type:'pageview'}),{type:'pageview',url:home});
  assert.deepEqual(speed({...input,type:'vital'}),{type:'vital',url:home,route:'/'});
  assert.equal(analytics({type:'event'}),null);
  assert.equal(speed({type:'pageview'}),null);
 }
});

test('Los filtros vuelven a comprobar la privacidad y la ruta antes del envío diferido',()=>{
 const privacy={};
 const {analytics,speed,location}=openMetrics(undefined,privacy);
 const blocked=()=>{
  assert.equal(analytics({type:'pageview'}),null);
  assert.equal(speed({type:'vital'}),null);
 };
 for(const path of ['/#ejemplo=bachata','/?code=abc','/g123456789abc']){
  location.href='https://www.sonexo.app'+path;
  blocked();
 }
 location.href='https://www.sonexo.app/';
 privacy.globalPrivacyControl=true;
 blocked();
});

test('Una integración de métricas ya cargada no impide activar la otra',()=>{
 for(const name of ['va','si']){
  const existing=()=>{};
  const {scripts,window}=openMetrics(undefined,{},{[name]:existing});
  assert.equal(window[name],existing);
  assert.equal(scripts.length,1);
  assert.equal(scripts[0].src,name==='va'?'/_vercel/speed-insights/script.js':'/_vercel/insights/script.js');
 }
});

test('A signed-in home draws from likes and bookmarks, ignoring albums and frequent plays',async()=>{
 const [a,b]=JSON.parse(read('data/catalog.json'));
 const id=a.url.split('/').pop(),other=b.url.split('/').pop();
 const profile={name:'listener',orbit:[
  {key:'like',liked:true,track:[id,a.tracks[1]]},
  {key:'heard',plays:50,track:[other,b.tracks[2]]}
 ],sync:()=>true,value:key=>key==='saved'?[{a:other,t:b.tracks[1]},{a:id,t:''}]:undefined,set(){}};
 const app=openHome({profile,entry:updated()});
 await app.ready;
 assert.deepEqual(app.visits,[a.tracks[1]]);
 assert.equal(app.topSong,undefined);
 const draws=[.99,.1];
 const next=openHome({profile,random:()=>draws.shift()??0});
 await next.ready;
 assert.equal(next.cur.t,b.tracks[1]);
 app.openChartHome();
 assert.deepEqual(app.plays,[a.tracks[1]]);
 const restored=openHome({profile,restore:()=>true});
 await restored.ready;
 assert.deepEqual(restored.visits,[]);
});

test('Discovery chooses a linked neighbor and falls back to the seed when filters rule out every match',async()=>{
 const a=JSON.parse(read('data/catalog.json'))[0],id=a.url.split('/').pop();
 const profile={name:'listener',orbit:[{key:'seed',liked:true,track:[id,a.tracks[1]]}],
  sync:()=>true,value:()=>undefined,set(){}};
 const app=openHome({profile,random:()=>.8,entry:updated()});
 await app.ready;
 assert.ok(app.cur.t);
 assert.notEqual(app.cur.t,a.tracks[1]);
 assert.equal(app.topChart,undefined);
 profile.value=k=>k==='weights'?{style:0,genre:0,tempo:0,lyrics:0,era:0,chords:0,progression:0,structure:0}:undefined;
 const fallback=openHome({profile,random:()=>.8});
 await fallback.ready;
 assert.equal(fallback.cur.t,a.tracks[1]);
 profile.orbit[0].liked=false;
 const empty=openHome({profile});
 await empty.ready;
 assert.equal(empty.topChart.rank,1);
});

test('Home finds an unsaved match even when all eight direct neighbors are saved',async()=>{
 const a=JSON.parse(read('data/catalog.json'))[0],id=a.url.split('/').pop();
 let saved=[{a:id,t:a.tracks[1]}];
 const state=new Map();
 const profile={name:'listener',orbit:[],sync:()=>true,value:k=>k==='saved'?saved:state.get(k),set:(k,v)=>state.set(k,v)};
 const first=openHome({profile,random:()=>0});
 await first.ready;
 const neighbors=first.related(first.cur,8);
 assert.equal(neighbors.length,8);
 saved.push(...neighbors.map(({v})=>({a:v.a.id,t:v.t,extra:v.a})));
 const second=openHome({profile,random:()=>0});
 await second.ready;
 assert.ok(second.cur.t);
 assert.ok(!saved.some(v=>v.t===second.cur.t));
 assert.equal(second.topChart,undefined);
});
