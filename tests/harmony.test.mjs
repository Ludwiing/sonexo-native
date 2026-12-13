import {spanishModule} from './localized-module.mjs';
import {engineFiles} from '../build.mjs';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const source=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
const open=spanishModule('SEED','localStorage','matchMedia',[
 ...engineFiles.map(source),source('data/seasonal.js'),
 'for(const a of seasonalTracks)addAlbum(a);',
 'return {harmony,item,match,albums,related,get weights(){return weights}}'
].join('\n'));
function setup(){
 const store=new Map();
 const load=()=>open(JSON.parse(source('data/catalog.json')),
  {getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},()=>({matches:false}));
 const api=load();
 return {api,load,song:title=>api.item(api.albums.find(a=>a.tracks.includes(title)),title)};
}

test('Las fichas tienen canción, acordes válidos y fuentes',()=>{
 const {api:{harmony,item,albums}}=setup();
 const rows=albums.flatMap(a=>a.tracks.map(t=>harmony.get(item(a,t)))).filter(Boolean);
 assert.equal(rows.length,harmony.count);
 assert(rows.length>=30);
 for(const p of rows){
  assert(p.sequence.length>=2);
  assert(p.sources.length&&p.sources.every(s=>s.startsWith('https://')));
 }
});

test('Una transposición conserva la progresión, pero cambia los acordes. El orden importa',()=>{
 const {api:{harmony,match},song}=setup();
 const a=song('Last Christmas'),b=song('All I Want for Christmas Is You');
 const m=match(a,b,true);
 assert.equal(m.values.chords,0);
 assert.equal(m.values.progression,1);
 assert(m.values.structure>0&&m.values.structure<1);
 assert(m.reasons.includes('misma progresión'));
 assert.deepEqual(m.values,match(b,a,true).values);
 harmony.update([{v:b,chords:'D Em Bm A',form:'I C S V V C S V V C V O'}]);
 const n=match(a,b,true);
 assert.equal(n.values.structure,1);
 assert(n.values.chords<1&&n.values.progression<1);
 assert.deepEqual(harmony.parse('C# Abm Emaj7').sequence,harmony.parse('Db G#m E').sequence);
});

test('Datos parciales, perfiles de álbum y correcciones locales',()=>{
 const {api,load,song}=setup();
 const a=song('Bachata Rosa'),b=song('Estrellitas y Duendes'),c=song('La Diabla');
 assert.equal(api.match(a,b,true).values.structure,null);
 assert.equal(api.match(api.item(a.a),api.item(c.a),true).percent,api.match(api.item(c.a),api.item(a.a),true).percent);
 const old=api.harmony.get(a);
 assert.throws(()=>api.harmony.update([{v:a,chords:'C G'},{v:b,form:'I Q C'}]));
 assert.equal(api.harmony.get(a),old);
 assert.throws(()=>api.harmony.parse('C G9 H'));
 api.harmony.update([{v:b,form:old.form}]);
 assert.equal(api.match(a,b,true).values.structure,1);
 assert.equal(api.match(a,b,true).values.progression,null);
 assert.equal(load().harmony.get(b).form,old.form);
 api.harmony.update([{v:b,chords:'',form:''}]);
 assert.equal(api.harmony.get(b).form,'');
});

test('Aislar un peso musical modifica la red y una corrección invalida resultados guardados',()=>{
 const {api,song}=setup();
 const a=song('Last Christmas'),b=song('All I Want for Christmas Is You');
 const by=field=>{
  for(const k in api.weights)api.weights[k]=k===field?100:0;
  return api.related(a,50);
 };
 const matches=by('progression');
 assert(matches.some(m=>m.v.title===b.title&&m.score===24));
 assert(!by('chords').some(m=>m.v.title===b.title));
 assert(by('structure').length>0);
 by('progression');
 api.harmony.update([{v:b,chords:'C D E F'}]);
 assert(!api.related(a,50).some(m=>m.v.title===b.title));
 const missing=api.item({id:'other',artist:'Artist',tracks:['Title'],tags:[]},'Title');
 assert.equal(api.match(a,missing,true).percent,null);
 assert.equal(api.related(missing).length,0);
});
