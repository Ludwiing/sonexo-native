import {localizedModule} from './localized-module.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';

const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
const script=[...engineFiles,'features/map/render.js','features/settings/affinity.js'].map(read).join('\n');
function setup(){
 const view={},buttons={},visits=[],SEED=JSON.parse(read('data/catalog.json'));
 const env={SEED,matchMedia:()=>({matches:false}),$:id=>buttons[id]??={},
  ic:()=>'',sampleButton:()=>'',picture:()=>'',cap:s=>s,esc:s=>s,
  go:(...args)=>visits.push(args),
  panel:{querySelector:()=>({}),querySelectorAll:()=>view.options},
  showPanel(title,icon,body){
   view.title=title;view.body=body;
   view.options=Array.from(body.matchAll(/data-alternative="(\d+)"[^>]*>(.*?)<\/button>/g),
    ([,alternative,html])=>({dataset:{alternative},html,percent:+html.match(/(\d+)%/)[1]}));
  }};
 const locale={language:'es'};
 const api=localizedModule(locale,...Object.keys(env),script+`
 let graph,cur,active,mode,loopOn,at=0,trail=[],loopVisited=new Set(),loopUnavailable=new Set();
 function open(root,records,options={}){
  cur=root;graph={root,records,leader:0,...options.graph};active=options.active||records;
  mode=options.mode||'style';trail=[options.step||{}];loopOn=!!graph.guided;topMatch();
 }
 return {open,item,related,match,keyOf,qualifies,loopVisited,loopUnavailable,affinityGroups};
 `)(...Object.values(env));
 return {...api,locale,SEED,view,visits,buttons};
}
const direct=m=>({...m,parent:-1,depth:0});
const byScore=(a,b)=>b.score-a.score;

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
