import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const source=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const code=source('features/motion/motion.js');
const css=source('features/motion/motion.css');
const palettes=Function(source('shared/artwork.js')+';return palettes')();

function setup(){
 const tiles=[],draws=[];
 const element=()=>{
  const flags=new Set();
  return {
   isConnected:true,classList:{add:k=>flags.add(k),remove:k=>flags.delete(k),contains:k=>flags.has(k),
    toggle(k,on){if(on)flags.add(k);else flags.delete(k)}},
   style:{setProperty(k,v){this[k]=v},getPropertyValue(k){return this[k]}},
   firstElementChild:{style:{}},addEventListener(){},setAttribute(){},prepend(){},append(child){this.child=child},
   querySelector(){return null}
  };
 };
 const stage=element(),plane=element(),app=element();
 const document={addEventListener(){},createElement(tag){
  const el=element();
  if(tag==='canvas'){
   el.getContext=()=>({drawImage(...args){draws.push(args)}});
   tiles.push(el);
  }
  return el;
 }};
 const local=element(),external=element(),art=element(),img={naturalWidth:160,complete:true};
 external.querySelector=()=>art;
 art.style['--c1']='#ff00ff';art.querySelector=()=>img;
 const graph={centerEl:element(),root:{a:{i:1}},bands:[[0,1]],mounted:new Map([[0,{group:element()}]]),
  records:[{el:local,v:{a:{i:0}}},{el:external,v:{a:{}}}]};
 const env={document,stage,plane,app,graph,palettes,read:()=>false,window:{addEventListener(){},CSS:{supports:()=>true}},
  reduced:{matches:true},audio:element()};
 const {motion,haloTint}=Function(...Object.keys(env),code+';return {motion,haloTint}')(...Object.values(env));
 return {motion,haloTint,local,external,graph,stage,plane,tiles,draws,img,app,art};
}

test('El halo de cada álbum conserva el matiz de su paleta aun en portadas oscuras',()=>{
 const {haloTint}=setup();
 assert.equal(palettes.length,JSON.parse(source('data/catalog.json')).length);
 const red=haloTint('300010 220004'),blue=haloTint('000230 00000f');
 assert.match(red,/^rgb\(229,/);
 assert.match(blue,/,229\)$/);
 assert(new Set(palettes.map(haloTint)).size>20);
});

test('Una sola muestra de la imagen externa al alejarse y ninguna descarga ni lectura de píxeles',()=>{
 const {motion,local,external,plane,tiles,draws,img,graph}=setup();
 motion.refresh();
 assert.equal(tiles.length,0);
 assert(!local.classList.contains('coverGlow'));
 plane.classList.add('wide');
 motion.refresh();motion.refresh();
 assert.equal(tiles.length,1);
 assert.deepEqual(draws,[[img,0,0,2,2]]);
 assert.equal(tiles[0],external.child);
 assert.equal(local.classList.contains('coverGlow'),true);
 assert.notEqual(graph.centerEl.style['--coverTint'],local.style['--coverTint']);
 assert.equal(external.child.className,'coverLight');
 plane.classList.add('spaceView');motion.refresh();
 assert.equal(draws.length,1);
 assert.doesNotMatch(code,/getImageData|toDataURL|\bfetch\(/);
});

test('Al alejarse la luz del planeta sustituye al halo central sin volver a muestrear la canción',()=>{
 const {motion,plane,graph,art,tiles,local}=setup();
 graph.centerEl.querySelector=()=>art;
 graph.root={a:{},t:'Obsesión'};
 graph.records[1].v.a.i=1;
 plane.classList.add('wide');
 motion.refresh();
 assert(!graph.centerEl.classList.contains('coverGlow'));
 assert.equal(tiles.length,0);
 assert(local.classList.contains('coverGlow'));
});

test('El género aporta su matiz, el artista conserva su portada y las pistas numeradas quedan libres',()=>{
 const {motion,art,external,local,graph,plane,tiles}=setup();
 plane.classList.add('wide');
 local.classList.add('entity');
 local.querySelector=()=>art;
 art.style['--tone']='0';
 external.classList.add('trackPoint');
 motion.refresh();
 assert.equal(local.style['--coverTint'],'hsl(0 80% 65%)');
 assert.equal(external.style['--coverTint'],undefined);
 assert.equal(tiles.length,0);
 const artist=setup();
 artist.external.classList.add('entity');
 artist.graph.records[1].v.a=graph.records[0].v.a;
 artist.plane.classList.add('wide');
 artist.motion.refresh();
 assert.equal(artist.local.style['--coverTint'],artist.external.style['--coverTint']);
 assert.equal(artist.tiles.length,0);
});

test('Solo la profundidad controla el desenfoque de la foto, sin afectar la selección, la estrella ni los gestos',()=>{
 const [scope,body]=css.match(/[^{}]+\{[^{}]*filter:\s*blur\([^{}]+\}/)[0].split('{');
 assert.match(scope,/#stage:not\(\.quickMap\)/);
 assert.match(scope,/\.spaceView .band .node\.outOfFocus/);
 assert.match(scope,/\.wide:not\(\.spaceView\) .band\.tiny/);
 assert.doesNotMatch(scope,/tagged|obscured3d/);
 for(const state of ['.center','.best','.on','.loopIncoming',':focus-within'])assert.ok(scope.includes(state));
 assert.match(scope,/\.art\s*$/);
 assert.match(body,/3\.25px.*--bandInverse.*--inverse/);
 assert.match(body,/var\(--defocus/);
});

test('Una sola lámina de humo sobre el mapa, fondos comunes y reposo con movimiento reducido',()=>{
 const {motion,img,external,stage,plane,tiles,app}=setup();
 img.naturalWidth=0;
 plane.classList.add('wide');motion.refresh();
 assert.equal(tiles.length,0);
 assert.equal(external.style['--coverTint'],'#ff00ff');
 assert.equal(external.classList.contains('coverGlow'),true);
 assert.equal(app.classList.contains('flowing'),false);
 assert.equal(stage.child.className,'galacticMist');
 assert.match(css,/\.galacticMist\s*\{[^}]*pointer-events:\s*none/);
 assert.match(css,/#plane\.wide ~ \.galacticMist/);
 assert.match(css,/\.sky::before\s*\{[^}]*nebula-soft\.webp/);
 assert.match(css,/\.galacticMist\s*\{[^}]*nebula-mist\.webp/);
 assert.doesNotMatch(css,/\.deep \.sky|\.cosmicDust\s*\{\s*display:\s*none/);
 const mist=readFileSync(new URL('../src/assets/nebula-mist.webp',import.meta.url));
 assert.equal(mist.toString('ascii',8,12),'WEBP');
 assert(mist.length<4096);
});
