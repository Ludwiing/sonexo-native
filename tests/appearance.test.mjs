import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localizedModule} from './localized-module.mjs';
const file=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
function settings(language='es',storage={}){
 const dataset={},buttons=[],panel={querySelectorAll:q=>q==='[data-look]'?buttons:[]};
 const factory=localizedModule({language},'document','panel','read','save',file('features/settings/appearance.js')+'\nreturn appearance');
 const brand={src:'red',dataset:{spotify:'green'}},icon={href:brand.src,dataset:{neon:'cyan'}};
 const look=factory({documentElement:{dataset},querySelector:q=>q==='.logo img'?brand:icon},panel,k=>storage[k],(k,v)=>storage[k]=v);
 const html=look.controls();
 for(const [,look,pick,value] of html.matchAll(/data-look="(\w+)" data-pick="(\w+)" aria-pressed="(\w+)"/g))
  buttons.push({dataset:{look,pick},pressed:value,setAttribute(name,x){assert.equal(name,'aria-pressed');this.pressed=x}});
 look.bind();
 return {dataset,storage,html,brand,icon,select:id=>buttons.find(el=>el.dataset.pick===id).onclick(),
  service:name=>{dataset.music=name;look.syncBrand()},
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

test('El isotipo y la pestaña respetan el tema guardado antes y después de conectar Spotify',()=>{
 const s=settings('es',{theme:'neon'});
 const check=color=>assert.deepEqual([s.brand.src,s.icon.href],[color,color]);
 check('cyan');
 s.service('spotify');check('cyan');
 s.select('classic');check('green');
 s.select('neon');check('cyan');
 s.select('round');check('cyan');
 s.service('apple');check('cyan');
 s.select('classic');check('red');
 s.service('youtube');check('red');
});
