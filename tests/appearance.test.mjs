import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localizedModule} from './localized-module.mjs';
const file=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
function settings(language='es',storage={}){
 const dataset={},buttons=[],panel={querySelectorAll:q=>q==='[data-look]'?buttons:[]};
 const factory=localizedModule({language},'document','panel','read','save',file('features/settings/appearance.js')+'\nreturn appearance');
 const look=factory({documentElement:{dataset}},panel,k=>storage[k],(k,v)=>storage[k]=v);
 const html=look.controls();
 for(const [,look,pick,value] of html.matchAll(/data-look="(\w+)" data-pick="(\w+)" aria-pressed="(\w+)"/g))
  buttons.push({dataset:{look,pick},pressed:value,setAttribute(name,x){assert.equal(name,'aria-pressed');this.pressed=x}});
 look.bind();
 return {dataset,storage,html,select:id=>buttons.find(el=>el.dataset.pick===id).onclick(),
  active:()=>buttons.filter(el=>el.pressed==='true').map(el=>el.dataset.pick)};
}
test('Tema y portadas se ajustan por separado, se recuerdan y se revierten sin cambiar la afinidad',()=>{
 const s=settings();
 assert.deepEqual(s.active(),['classic','original']);
 assert.match(s.html,/Circulares/);
 s.select('neon');assert.deepEqual(s.dataset,{theme:'neon',covers:'original'});
 s.select('round');assert.deepEqual(s.active(),['neon','round']);
 assert.deepEqual(s.storage,{theme:'neon',covers:'round'});
 const t=settings('en',s.storage);
 assert.match(t.html,/Round/);
 assert.deepEqual(t.active(),s.active());
 t.select('classic');assert.deepEqual(t.active(),['classic','round']);
 t.select('original');assert.deepEqual(t.active(),['classic','original']);
 assert.deepEqual(settings('es',{theme:'bad',covers:123}).active(),['classic','original']);
});
