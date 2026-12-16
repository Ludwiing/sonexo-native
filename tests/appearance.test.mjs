import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localizedModule} from './localized-module.mjs';
const file=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
function settings(language='es',storage={}){
 const dataset={},buttons=[],panel={querySelectorAll:q=>q==='[data-look]'?buttons:[]};
 const factory=localizedModule({language},'document','panel','read','save',file('features/settings/appearance.js')+'\nreturn appearance');
 const brand={src:'red',dataset:{spotify:'green'}},icon={href:brand.src,dataset:{neon:'cyan'}};
 const look=factory({documentElement:{dataset},querySelector:q=>q==='.logo img'?brand:icon},panel,(k,def)=>storage[k]||def,(k,v)=>storage[k]=v);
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
 assert.deepEqual(s.active(),['classic','round']);
 assert.deepEqual(s.dataset,{theme:'classic',covers:'round'});
 assert.deepEqual(s.storage,{});
 assert.match(s.html,/data-pick="round"[^<]*<i[^>]*><\/i>Circulares/);
 assert.match(s.html,/data-pick="original"[^<]*<i[^>]*><\/i>Cuadradas/);
 s.select('neon');assert.deepEqual(s.dataset,{theme:'neon',covers:'round'});
 s.select('original');assert.deepEqual(s.active(),['neon','original']);
 assert.deepEqual(s.storage,{theme:'neon',covers:'original'});
 const t=settings('en',s.storage);
 assert.match(t.html,/Square/);
 assert.match(t.html,/Round/);
 assert.deepEqual(t.active(),s.active());
 assert.equal(t.dataset.covers,'original');
 t.select('classic');assert.deepEqual(t.active(),['classic','original']);
 t.select('round');assert.deepEqual(t.active(),['classic','round']);
 assert.equal(settings('es',s.storage).dataset.covers,'round');
 assert.deepEqual(settings('es',{theme:'bad',covers:123}).active(),['classic','round']);
});

test('El isotipo y la pestaña respetan el tema guardado antes y después de conectar Spotify',()=>{
 const s=settings('es',{theme:'neon'});
 const check=color=>assert.deepEqual([s.brand.src,s.icon.href],[color,color]);
 check('cyan');
 s.service('spotify');check('cyan');
 s.select('classic');check('green');
 s.select('neon');check('cyan');
 s.select('original');check('cyan');
 s.service('apple');check('cyan');
 s.select('classic');check('red');
 s.service('youtube');check('red');
});

test('El halo de la canción y del planeta activo hereda la paleta de las conexiones',()=>{
 const styles=file('features/account/orbit.css');
 const rim=styles.match(/#orbitPlanets button\[aria-current\],\s*#plane[^{]*\.songLight[^{]*\{([^}]+)\}/)?.[1];
 const glow=styles.match(/#orbitPlanets button\[aria-current\]::before,\s*\.songLight::before\s*\{([^}]+)\}/)?.[1];
 for(const rule of [rim,glow]){
  assert.ok(rule);
  assert.match(rule,/var\(--red\)/);
  assert.match(rule,/var\(--accent\)/);
  assert.doesNotMatch(rule,/#[\da-f]{3,8}\b|rgba?\(/i);
 }
});
