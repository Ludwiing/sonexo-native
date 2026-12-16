import {localizedModule} from './localized-module.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const src=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const script=src('core/affinity.js')+'\n'+src('features/settings/affinity.js').split('function topMatch(')[0];

function setup(language='es',mode='style',store={}){
 const atlas=['genres','artists'].includes(mode)?{kind:mode,key:'rock'}:null;
 const state={draws:[],errors:[],store,trail:[{atlas}],options:[],inputs:[]};
 const els={};
 const env={mode,refreshLoopAffinity:()=>state.refreshed=true,appearance:{controls:()=>'',bind:()=>{}},graph:{atlas},trail:state.trail,at:0,renderId:1,suggestionCache:null,
  cur:atlas?null:{t:mode==='tracks'?'':'Song',a:{tracks:['Song']}},active:atlas?null:[],
  read:(k,def)=>store[k]??def,save:(k,val)=>store[k]=val,
  $:k=>els[k],panel:{querySelectorAll:q=>q==='input[data-w]'?state.inputs:q==='[data-preset]'?state.options:[]},
  reduced:{matches:false},motion:{enabled:true},harmony:{profiles:()=>[]},ic:()=>'',dismiss:()=>{},fit:()=>{state.fit=true},
  albumTracks:()=>[{v:{title:'Song'},reasons:[]}],keepOrigin:()=>state.empty?[]:[{v:{title:'B'},reasons:[]}],
  notify:message=>state.errors.push(message),draw:(...args)=>state.draws.push(args),
  showPanel(title,icon,html){
   state.html=html;
   for(const [,id] of html.matchAll(/ id="([^"]+)"/g))els[id]={};
   state.inputs=Array.from(html.matchAll(/data-w="(\w+)" value="(\d+)"/g),
    ([,w,value])=>({dataset:{w},value}));
   state.options=Array.from(html.matchAll(/data-preset="(\w+)".*?>([^<>]+)<\/button>/g),
    ([,preset,name])=>({dataset:{preset},name,setAttribute(k,v){this[k]=v}}));
  }};
 const api=localizedModule({language},...Object.keys(env),script+
  '\nrelated=()=>[]; settings(); return {defaultWeights,weights:()=>weights,mode:()=>mode};')(...Object.values(env));
 return {...api,state,els,
  select:key=>state.options.find(o=>o.dataset.preset===key).onclick(),
  selected:()=>state.options.filter(o=>o['aria-pressed']==='true').map(o=>o.dataset.preset),
  vals:()=>Object.fromEntries(state.inputs.map(i=>[i.dataset.w,+i.value])),
  adjust:(k,n)=>{const el=state.inputs.find(i=>i.dataset.w===k);el.value=n;el.oninput()}};
}

test('Los cinco perfiles ajustan los ocho controles sin guardar hasta confirmar, en ambos idiomas',()=>{
 for(const lang of ['en','es']){
  const {state,defaultWeights,selected,select,vals,weights,els}=setup(lang);
  assert.deepEqual(selected(),['original']);assert.deepEqual(vals(),defaultWeights);
  assert.deepEqual(state.options.map(o=>o.name),lang==='es'?['Original','Ritmo','Armonía','Letra','Estilo','Manual']:
   ['Original','Rhythm','Harmony','Lyrics','Style','Manual']);
  for(const [key,strong] of Object.entries({rhythm:'tempo',harmony:'progression',style:'style',lyrics:'lyrics'})){
   select(key);
   assert.deepEqual(selected(),[key]);assert.equal(vals()[strong],100);
   assert.equal(Object.keys(vals()).length,8);
   for(const [k,v] of Object.entries(vals())){
    assert(v>=0&&v<=100);assert.equal(+els['n'+k].textContent,v);
   }
   assert.deepEqual(weights(),defaultWeights);
   assert.deepEqual(state.store,{});
  }
  els.defaults.onclick();assert.deepEqual(vals(),defaultWeights);assert.deepEqual(selected(),['original']);
  select('rhythm');els.apply.onclick();assert.deepEqual(state.store.weights,vals());
  assert.deepEqual(setup(lang,'style',state.store).selected(),['rhythm']);
  assert.equal(state.draws.length,1);assert(state.html.includes('ListenBrainz'));
 }
});

test('Manual conserva los valores visibles, también tras aplicar, y se activa al mover un control',()=>{
 const {els,select,selected,state,vals,adjust}=setup();
 select('harmony');const harmony=vals();
 select('manual');assert.deepEqual(vals(),harmony);
 els.apply.onclick();assert.deepEqual(setup('en','style',state.store).selected(),['manual']);
 select('harmony');adjust('tempo',73);
 assert.deepEqual(vals(),{...harmony,tempo:73});assert.deepEqual(selected(),['manual']);
 assert.equal(+els.ntempo.textContent,73);
 els.apply.onclick();assert.equal(state.store.weights.tempo,73);
 assert.deepEqual(setup('es','style',state.store).vals(),vals());
});

test('No se guardan criterios vacíos ni combinaciones sin coincidencias',()=>{
 const {state,vals,els,adjust,weights,defaultWeights}=setup();
 for(const k in vals())adjust(k,0);
 els.apply.onclick();assert.equal(state.errors.length,1);
 state.empty=true;adjust('lyrics',100);els.apply.onclick();assert.equal(state.errors.length,2);
 assert.deepEqual(state.store,{});assert.deepEqual(weights(),defaultWeights);assert(!state.draws.length);
});

test('Aplicar conserva la vista de álbum, artista o género y omite contenido ajeno a cada red',()=>{
 for(const kind of ['artists','genres','tracks']){
  const {mode,state,select,els}=setup('es',kind);
  const original=state.trail[0].atlas;
  select('style');els.apply.onclick();
  assert.equal(mode(),kind);assert.equal(state.store.affinityPreset,'style');
  if(kind==='tracks'){assert(state.fit);assert(state.html.includes('pistas con ficha'));continue}
  assert.equal(state.trail[0].atlas,original);assert.deepEqual(state.draws,[[false]]);assert(!state.fit);
  assert.doesNotMatch(state.html,/ListenBrainz|AcousticBrainz|data-num|compositionNote|conexiones directas/);
  assert.match(state.html,kind==='genres'?/clasificación editorial/:/canciones de cada artista/);
 }
});

test('El idioma de canciones es independiente de los pesos y de la interfaz y se restablece al aplicar',()=>{
 const {state,els,select}=setup('en');
 assert.match(state.html,/Same language as the song/);
 assert.equal(els.songFilter.value,'any');
 els.songFilter.value='es';els.songFilter.onchange();
 assert.match(els.songFilterHint.textContent,/Titles alone do not determine the language/);
 select('style');assert.deepEqual(state.store,{});
 els.apply.onclick();assert.equal(state.store.affinityLanguage,'es');
 const spanish=setup('es','style',state.store);
 assert.equal(spanish.els.songFilter.value,'es');
 spanish.els.defaults.onclick();assert.equal(spanish.els.songFilter.value,'any');
 assert.equal(state.store.affinityLanguage,'es');
 spanish.els.apply.onclick();assert.equal(state.store.affinityLanguage,'any');
 assert.equal(setup('en','style',{affinityLanguage:'??'}).els.songFilter.value,'any');
});

test('Otro artista se guarda al aplicar y se desactiva al restablecer en ambos idiomas',()=>{
 const {state,els}=setup('es');
 assert.match(state.html,/Otro artista/);
 assert.equal(els.otherArtist.checked,false);
 els.otherArtist.checked=true;
 assert.deepEqual(state.store,{});
 els.apply.onclick();
 assert.equal(state.store.affinityOtherArtist,true);
 assert.equal(state.refreshed,true);
 assert.equal(state.draws.length,0);
 const next=setup('en','style',state.store);
 assert.match(next.state.html,/Different artist/);
 assert.equal(next.els.otherArtist.checked,true);
 next.els.defaults.onclick();
 assert.equal(next.els.otherArtist.checked,false);
 next.els.apply.onclick();
 assert.equal(state.store.affinityOtherArtist,false);
});
