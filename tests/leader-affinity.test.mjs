import {localizedModule} from './localized-module.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
const script=[...engineFiles,'features/map/render.js','features/settings/affinity.js'].map(read).join('\n');
function setup(mobile=false){
 const view={},buttons={affinityDetail:{querySelector:()=>({focus(){}})}},visits=[],SEED=JSON.parse(read('data/catalog.json'));
 const env={SEED,matchMedia:()=>({matches:false}),phoneTabs:{matches:mobile},$:id=>buttons[id]??={},
  ic:()=>'',sampleButton:()=>'',picture:()=>'',cap:s=>s,esc:s=>s,
  go:(...args)=>visits.push(args),loadArt(){},syncPlayer(){},canQueueNext:()=>false,
  panel:{querySelector:s=>s==='.sample'?(buttons.sample??={}):null,querySelectorAll:()=>view.options},
  showPanel(title,icon,body){
   view.title=title;view.body=body;
   view.options=Array.from(body.matchAll(/data-alternative="(\d+)"[^>]*>(.*?)<\/button>/g),
    ([,alternative,html])=>({dataset:{alternative},html,percent:+html.match(/(\d+)%/)[1],setAttribute(k,v){this[k]=v}}));
  }};
 const locale={language:'es'};
 const api=localizedModule(locale,...Object.keys(env),script+`
 let graph,cur,active,mode,loopOn,at=0,trail=[],loopVisited=new Set(),loopUnavailable=new Set();
 function open(root,records,options={}){
  cur=root;graph={root,records,leader:0,...options.graph};active=options.active||records;
  mode=options.mode||'style';trail=[options.step||{}];loopOn=!!graph.guided;topMatch();
 }
 function phone(root,rows,h,queuedId){
  const net=chartRoot(phoneGeometry(390,h,rows.length),root,rows,390,h,queuedId);
  initLayers(net);
  return net;
 }
 const song=title=>item(SEED.find(a=>a.tracks.includes(title)),title);
 return {open,item,related,match,keyOf,qualifies,loopVisited,loopUnavailable,affinityGroups,phone,song,weightBand};
 `)(...Object.values(env));
 return {...api,locale,SEED,view,visits,buttons};
}
const direct=m=>({...m,parent:-1,depth:0});
const byScore=(a,b)=>b.score-a.score;

test('La ficha distingue el destino elegido de la mayor afinidad',()=>{
 const {song,related,open,view}=setup();
 const root=song('MERCURIO'),rows=related(root).map(direct).sort(byScore);
 open(root,rows,{graph:{guided:true,manualNext:true,leader:rows.length-1}});
 assert.equal(view.title,'Siguiente en cola');
 assert.match(view.body,/Affinity Loop seguirá desde ella/);
 assert.doesNotMatch(view.body,/mejor conexión disponible|estrella indica la mayor afinidad/);
 assert(view.options.some(row=>row.html.includes(rows[0].v.title)));
});

test('MERCURIO muestra Moscow Mule al 75 % y explica la estrella de contorno',()=>{
 const {song,related,phone,open,view,buttons,visits,locale,qualifies}=setup();
 const root=song('MERCURIO'),rows=related(root);
 assert(!rows.some(qualifies));
 const {records,leaders}=phone(root,rows,339);
 const p=records[leaders[0]];
 assert.equal(p.v.title,'Moscow Mule');
 // El merengue de Después de la Playa no es un rasgo de Moscow Mule.
 assert(!p.v.features.tags.includes('merengue'));
 assert(!p.v.features.genre.includes('merengue'));
 assert.equal(qualifies(p),false);
 const show=()=>open(root,records,{graph:{leader:leaders[0]},active:rows});
 show();
 assert.match(view.body,/Moscow Mule/);
 assert.match(view.body,/75% de afinidad/);
 assert.match(view.body,/estrella de contorno/);
 assert(view.options.every(row=>row.percent<=75));
 buttons.followBest.onclick();
 assert.equal(visits[0][0],p.v);
 assert.equal(visits[0][4],root);
 locale.language='en';show();
 assert.match(view.body,/75% affinity/);
 assert.match(view.body,/outlined star/);
});

test('La afinidad relativa solo se ofrece para una canción directa con vínculo y puntuación positiva',()=>{
 const {song,related,open,view,weightBand}=setup();
 const root=song('MERCURIO'),row={...direct(related(root)[0]),s:42};
 const winner=(records,options={})=>weightBand({root,records,...options},records.map((_,i)=>i));
 for(const change of [{score:0},{score:-1},{score:NaN},{score:Infinity},{linked:false},{number:1},
  {parent:0,depth:1},{v:{...row.v,t:''}}]){
  const invalid={...row,...change};
  assert.equal(winner([invalid]),-1);
  open(root,[invalid]);
  assert.equal(view.body,undefined);
 }
 assert.equal(winner([{...row}],{atlas:{kind:'genres'}}),-1);
 assert.equal(winner([{...row}],{root:{...root,t:''}}),-1);
 assert.equal(winner([{...row,score:5},{...row,score:8}]),1);
 assert.equal(winner([{...row,score:21},{...row,score:14,starEligible:true}]),1);
});

test('El mapa móvil puntúa todas las sugerencias antes de elegir dos o cuatro portadas',()=>{
 const {song,related,phone,qualifies}=setup();
 for(const title of ['Yellow','MERCURIO']){
  const root=song(title),ranked=related(root);
  assert.equal(qualifies(ranked[0]),title==='Yellow');
  for(const [height,count] of [[230,2],[339,4]]){
   // El proveedor devuelve primero las mayores escuchas y al final el
   // mejor vínculo musical. Conservar los puestos de origen y del bucle.
   const rows=Object.freeze(ranked.slice().reverse().map(({v},i)=>Object.freeze({
    v,score:9000-i,reasons:['ListenBrainz'],origin:i===count-1,planned:count===4&&i===2
   })));
   const {records,leaders}=phone(root,rows,height);
   assert.equal(records.length,count);
   const winner=records[leaders[0]];
   assert.equal(winner.v,ranked[0].v);
   assert.equal(winner.score,ranked[0].score);
   assert.equal(qualifies(winner),title==='Yellow');
   for(const [i,row] of rows.entries())if(row.origin||row.planned)assert.equal(records[i].v,row.v);
  }
 }
});

test('Cuando el reproductor reduce el mapa se conservan el origen y la canción en cola',()=>{
 const {song,related,phone}=setup();
 const root=song('Yellow'),rows=related(root).map(direct),chosen=rows.at(-1).v;
 rows[0].origin=true;
 const {records}=phone(root,rows,230,chosen.id);
 assert.deepEqual(records.map(row=>row.v),[rows[0].v,chosen]);
 assert.equal(rows.at(-1).v,chosen);
});

test('El detalle mantiene los motivos, muestra el porcentaje real y ordena las cinco siguientes opciones',()=>{
 const {open,item,SEED,related,view,match,visits,buttons,qualifies}=setup();
 for(const root of [item(SEED[0]),item(SEED[0],SEED[0].tracks[1])]){
  const [best,...others]=related(root,20);
  assert(qualifies(best));
  const choices=others.filter(m=>m.score<=best.score).sort(byScore).slice(0,7);
  open(root,[best,...choices.slice().reverse()].map(direct));
  assert(view.body.includes(match(root,best.v,true).percent+'% de afinidad'));
  assert(view.body.includes('criterios en común'));assert(view.body.includes('Siguientes afinidades'));
  assert.equal(view.options.length,5);
  view.options.forEach((row,i)=>{
   const v=choices[i].v;
   assert(row.html.includes(v.title)&&row.html.includes(v.artist));
   assert.equal(row.percent,match(root,v,true).percent);
   row.onclick();assert.equal(visits.at(-1)[0],v);assert.equal(visits.at(-1)[4],root);
  });
  buttons.followBest.onclick();assert.equal(visits.at(-1)[0],best.v);
 }
});

test('En móvil se comparan varias canciones con el mismo origen sin navegar hasta pedir el mapa',()=>{
 const {open,song,related,match,buttons,view,visits}=setup(true);
 const root=song('MERCURIO'),[best,...choices]=related(root,20);
 open(root,[best,...choices].map(direct));
 const options=view.options;
 assert.equal(options.length,5);
 assert.match(view.body,/Ver en el mapa/);
 for(const i of [4,1,3]){
  buttons.details={scrollTop:280};
  options[i].onclick();
  const {v,percent,criteria}=match(root,choices[i].v,true);
  assert.equal(view.options,options);
  assert.equal(buttons.details.scrollTop,0);
  assert.equal(buttons.panelTitle.innerHTML,'Afinidad');
  assert.equal(buttons.sample.sampleItem,v);
  assert.deepEqual(options.filter(o=>o['aria-pressed']==='true'),[options[i]]);
  const html=buttons.affinityDetail.innerHTML;
  assert(html.includes(v.title)&&html.includes(v.artist)&&html.includes(percent+'% de afinidad'));
  if(criteria.length)assert(html.includes(criteria.length+' criterio'));
  assert.doesNotMatch(html,/estrella de contorno/);
 }
 buttons.returnBest.onclick();
 assert.equal(buttons.panelTitle.innerHTML,'Mayor afinidad');
 assert.equal(buttons.sample.sampleItem,best.v);
 assert.match(buttons.affinityDetail.innerHTML,/estrella de contorno/);
 assert(options.every(o=>o['aria-pressed']==='false'));
 options[1].onclick();
 assert.equal(visits.length,0);
 buttons.followBest.onclick();
 assert.equal(visits.length,1);
 assert.equal(visits[0][0],choices[1].v);
 assert.equal(visits[0][4],root);
});

test('La ficha móvil respeta el porcentaje acústico y los motivos propios de cada sugerencia',()=>{
 const {open,song,related,buttons,locale,view,visits}=setup(true);
 const root=song('Yellow'),[a,b]=related(root);
 locale.language='en';
 open(root,[{...a,seedBpm:120,score:.872,reasons:['135 BPM']},
  {...b,seedBpm:120,score:.756,reasons:['116 BPM'],criteria:[]}].map(direct),{mode:'sound'});
 view.options[0].onclick();
 assert.match(buttons.affinityDetail.innerHTML,/76% acoustic affinity/);
 assert.match(buttons.affinityDetail.innerHTML,/116 BPM/);
 assert.doesNotMatch(buttons.affinityDetail.innerHTML,/135 BPM|shared criteri/);
 assert.equal(buttons.sample.sampleItem,b.v);
 assert.equal(visits.length,0);
});

test('Affinity Loop completa desde el catálogo sin origen, escuchadas, fallidas ni versiones repetidas',()=>{
 const {open,item,SEED,related,loopVisited,loopUnavailable,keyOf,visits,view}=setup();
 const root=item(SEED[0],SEED[0].tracks[1]);
 const [best,origin,heard,failed,next]=related(root,24);
 const live=item(next.v.a,next.v.title+' (Live)');
 assert.equal(keyOf(live),keyOf(next.v));
 loopVisited.add(keyOf(heard.v));loopUnavailable.add(keyOf(failed.v));
 open(root,[best,{...origin,origin:true},heard,failed,next,{...next,v:live}].map(direct),{graph:{guided:true}});
 assert.equal(view.title,'Siguiente más afín');assert.equal(view.options.length,5);
 for(const row of view.options)row.onclick();
 const ids=new Set(visits.map(args=>keyOf(args[0])));
 assert.equal(ids.size,5);
 for(const excluded of [root,best.v,origin.v,heard.v,failed.v])assert(!ids.has(keyOf(excluded)));
 assert(ids.has(keyOf(next.v)));
});

test('Al explorar una rama exterior se usa su propia pista de origen',()=>{
 const {open,item,SEED,related,view,visits,match}=setup();
 const root=item(SEED[3]),from=item(SEED[0],SEED[0].tracks[1]);
 const [best]=related(from);
 open(root,[{v:from,number:1,parent:-1},{...best,parent:0,depth:1}],{graph:{disc:true,leader:1},mode:'tracks'});
 assert(view.body.includes(match(from,best.v,true).percent+'% de afinidad'));
 assert.equal(view.options.length,5);
 for(const row of view.options){
  row.onclick();const args=visits.at(-1);
  assert.equal(args[4],from);assert.equal(row.percent,match(from,args[0],true).percent);
 }
});

test('La lista respeta el género o el artista seleccionado y no comparte la escala acústica',()=>{
 const {open,item,SEED,related,view,visits,affinityGroups,qualifies}=setup();
 const root=item(SEED[0],SEED[0].tracks[1]);
 for(const mode of ['artists','genres']){
  const group=affinityGroups(root,mode).find(g=>g.matches.length>=7&&qualifies(g.matches[0]));
  open(root,[direct(group.matches[0])],{mode,step:{selection:{group}}});
  assert.equal(view.options.length,5);
  for(const row of view.options){
   row.onclick();assert(group.matches.some(m=>m.v===visits.at(-1)[0]));
  }
 }
 const [a,b,c]=related(root);
 open(root,[{...a,seedBpm:120,score:.872},{...b,seedBpm:120,score:.756},c].map(direct),{mode:'sound'});
 assert(view.body.includes('87% de afinidad acústica'));
 assert.deepEqual(view.options.map(r=>r.percent),[76]);
 open(root,[direct({...a,seedBpm:120,score:.872})],{mode:'sound'});
 assert.equal(view.options.length,0);assert(!view.body.includes('Siguientes afinidades'));
});

test('Cambiar de idioma mantiene la estrella, los cinco resultados y sus porcentajes',()=>{
 const {open,item,SEED,related,view,match,locale}=setup();
 const root=item(SEED[0],SEED[0].tracks[1]);
 const records=related(root,20).map(direct);
 const leader=records[0];
 const percent=match(root,leader.v,true).percent;
 for(const guided of [false,true]){
  const show=()=>open(root,records,{graph:{guided}});
  locale.language='es';show();
  const initial=view.body;
  const scores=view.options.map(r=>r.percent);
  assert.equal(scores.length,5);
  locale.language='en';show();
  assert.equal(view.title,guided?'Next best match':'Best match');
  assert(view.body.includes('More matches'));
  assert(view.body.includes('shared criteria'));
  assert(view.body.includes(percent+'% affinity'));
  assert(view.body.includes(root.title)&&view.body.includes(leader.v.title));
  assert.deepEqual(view.options.map(r=>r.percent),scores);
  for(const row of view.options)assert.match(row.html,/<small>affinity<\/small>/);
  assert.doesNotMatch(view.body,/de afinidad|en común|Siguientes afinidades/);
  locale.language='es';show();
  assert.equal(view.body,initial);
 }
});
