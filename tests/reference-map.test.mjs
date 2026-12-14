import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
function session(){
 const env={SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:false}),innerHeight:960,
  limit:(x,a,b)=>Math.max(a,Math.min(b,x)),$:()=>({}),cap:s=>s};
 const src=[...engineFiles,'data/seasonal.js','data/chart-artists.js','features/map/affinity-tabs.js','features/map/render.js','features/search/network-search.js'].map(read);
 src.push(read('features/explore3d/explore3d.js').split('const explorer3d=')[0]);
 return spanishModule(...Object.keys(env),src.join('\n')+`
  for(const a of seasonalTracks){a.topicTrack=a.tracks[0];addAlbum(a)}
  const all=albums.flatMap(a=>a.tracks.map(t=>item(a,t)));
  const get=title=>all.find(v=>clean(v.title)===clean(title));
  return {chartRoot,geometry,initLayers,branchDetails,extendChart,match,get,mapCamera,related,layerScale,projectPoint,buildNetwork,extendNetwork,initialWeek,validWeek,
   addArtists:()=>chartArtists.forEach(addAlbum)};
 `)(...Object.values(env));
}
test('La distancia de las relaciones directas sigue el porcentaje en 2D y al abrir 3D',()=>{
 const {chartRoot,geometry,initLayers,get,mapCamera,related,layerScale,projectPoint}=session();
 for(const [w,h] of [[320,512],[375,555],[393,739],[768,940],[820,340],[1024,715],[1366,805],[2048,931]]){
  for(const root of [get('Last Christmas'),get('The Scientist'),get('Do I Wanna Know?')]){
   const rows=related(root).slice().reverse(),net=chartRoot(geometry(w,h,rows.length),root,rows,w,h);
   initLayers(net);
   for(const level of [0,1.1,3.2,6]){
    const zoom=layerScale(0,level),camera=mapCamera(net,zoom,level,0,0);
    const dist=p=>Math.hypot(p.x-camera.center.x,p.y-camera.center.y);
    const ranked=net.records.map((p,i)=>({score:p.score,flat:dist(projectPoint(net,p,level)),space:dist(camera.point(p,i))})).sort((a,b)=>b.score-a.score);
    for(let i=1;i<ranked.length;i++){
     const a=ranked[i-1],b=ranked[i];
     if(a.score>b.score)assert(a.flat<=b.flat+.001&&a.space<=b.space+.001,JSON.stringify({a,b,w,h,level}));
    }
   }
  }
 }
});
test('Las relaciones indirectas separan el porcentaje de la rama del porcentaje con la referencia',()=>{
 const {get,match,branchDetails}=session(),root=get('Last Christmas'),a=get('X SI VOLVEMOS'),b=get('Dos Mil 16');
 const tip=branchDetails({root,records:[{v:a},{...match(a,b),parent:0}]},1);
 assert.match(tip.context,/X SI VOLVEMOS/);
 assert.equal(tip.affinity,'81% de afinidad');
 assert.equal(tip.reference,'10% con «Last Christmas»');
});
test('Una estrella del catálogo requiere dos señales musicales fuertes incluso sin ficha de pista',()=>{
 const {match,get}=session(),base=get('Dos Mil 16');
 const build=id=>({...base,id,t:id,key:id,profile:[],bpm:0,a:{id,title:id,artist:id,tags:['trap','ritmo urbano'],profileGenres:['hip hop'],year:2025,tracks:[id]}});
 const a=build('uno'),b=build('dos');
 const m=match(a,b,true);
 assert(m.starEligible&&m.catalogOnly);
 b.features.tags=['acústica'];
 assert(!match(a,b).starEligible);
});
test('Los mapas de familias y del top tres conservan sus entidades al ampliar',()=>{
 const {addArtists,initialWeek,validWeek,buildNetwork,initLayers,extendNetwork}=session();
 addArtists();
 const week=initialWeek();assert(validWeek(week));assert(!validWeek({...week,artists:['A','A','A']}));
 for(const kind of ['genres','artists']){
  for(const width of [360,1280]){
   const net=buildNetwork({kind,key:kind==='genres'?'':'olivia rodrigo'},width,742);
   initLayers(net);
   assert.equal(net.root.title,kind==='genres'?'Géneros':week.artists[0]);
   assert(net.root.node.tracks.length);
   while(extendNetwork(net).length)assert(net.depth<40);
   const keys=net.records.map(p=>p.v.key);
   assert.equal(keys.length,new Set(keys).size);
   assert(keys.every(k=>k.startsWith(kind+'|')));
   assert(net.records.every((p,i)=>p.parent<i));
   if(kind==='genres')assert.equal(net.leaders[0],-1);
   else assert(net.leaders[0]>=0);
  }
 }
});
test('La luz disminuye en las órbitas densas y se atenúa con la profundidad',()=>{
 const css=read('features/motion/motion.css');
 assert.match(css,/#plane\.deep \{ --halo: \.14/);
 assert.match(css,/opacity: calc\(var\(--halo\) \* var\(--air, 1\)\)/);
 assert(!css.includes('248%'));
});
