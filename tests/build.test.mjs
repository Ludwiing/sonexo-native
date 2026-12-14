import {strict as assert} from 'node:assert';
import test from 'node:test';
import {readdirSync,readFileSync} from 'node:fs';
import {compile} from '../build.mjs';
import {createHash} from 'node:crypto';

function checkedPath(url, output) {
  const {pathname, search} = new URL(url, 'https://sonexo.app');
  const path = pathname.slice(1);
  assert.ok(output[path]?.length, path);
  const hash = createHash('sha256').update(output[path]).digest('hex').slice(0, 12);
  assert.equal(search, '?v=' + hash, path);
  return path;
}

test('La página carga su CSS, JS y logo por separado', () => {
  const output = compile();
  const html = output['index.html'];
  assert.doesNotMatch(html, /<style\b|\sstyle=|<script>|__\w+__/i);
  const assets = [...html.matchAll(/(?:src|href|data-spotify)="(\.\/[^"]+)"/g)]
    .map(m => checkedPath(m[1], output));
  assert.deepEqual(new Set(assets), new Set([
    'assets/sonexo.css', 'assets/sonexo.js', 'assets/sonexo-squircle.svg',
    'assets/sonexo-header.svg', 'assets/sonexo-header-green.svg',
    'assets/sonexo-green.svg', 'manifest.webmanifest', 'assets/apple-touch-icon.png',
  ]));
  const dir = new URL('../src/', import.meta.url);
  for (const path of readdirSync(dir, {recursive:true})) {
    if (!/\.(css|js)$/.test(path)) continue;
    const file = output['assets/sonexo.' + path.split('.').pop()];
    assert.equal(file.split('/* ' + path.replaceAll('\\','/') + ' */').length, 2, path);
  }
});

test('Los iconos de inicio tienen la resolución anunciada y fondo opaco', () => {
  const files = compile();
  const manifest = JSON.parse(files['manifest.webmanifest']);
  assert.equal(manifest.short_name, 'Sonexo');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable'));
  const apple = files['index.html'].match(/rel="apple-touch-icon" sizes="180x180" href="([^"]+)"/);
  assert.ok(apple);
  for (const {src, sizes} of [...manifest.icons, {src:apple[1], sizes:'180x180'}]) {
    const png = files[checkedPath(src, files)];
    assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20), sizes);
    assert.equal(png[25], 2);
  }
});

test('La cámara de fondo acompaña el giro, se reinicia en 2D y respeta reducir movimiento',()=>{
 const output=compile();
 for(const file of ['nebula-soft.webp','nebula-mist.webp'])assert.equal(output['assets/'+file].toString('ascii',8,12),'WEBP');
 assert.equal(output['assets/nebula.webp'],undefined);
 assert.doesNotMatch(output['assets/sonexo.css'],/nebula\.webp/);
 const motion=readFileSync(new URL('../src/features/motion/motion.js',import.meta.url),'utf8');
 const stars={style:{}},sky={style:{}},background={classList:{toggle:(_,value)=>background.deep=value}};
 const plane={classList:{contains:()=>true}};
 let active=true;
 const orient=Function('plane','sky','stars','background','active','limit',
  motion.slice(motion.indexOf('function orient('),motion.indexOf('let allowed='))+';return orient')(
  plane,sky,stars,background,()=>active,(n,a,b)=>Math.max(a,Math.min(n,b)));
 orient(0,0,1);const initial=sky.style.transform;
 orient(Math.PI/3,.6,.7);
 assert.notEqual(initial,sky.style.transform);assert.notEqual(stars.style.transform,sky.style.transform);
 orient(2*Math.PI,0,1);
 assert.equal(initial,sky.style.transform.replaceAll('-0.00','0.00'));
 active=false;orient(1,1,1);assert.equal(stars.style.transform,'');assert.equal(sky.style.transform,'');
 plane.classList.contains=()=>false;orient(0,0,1);assert.equal(background.deep,false);
});

test('La onda es blanca en la cabecera y transparente en la pestaña, también con Spotify', () => {
  const files = compile();
  const html = files['index.html'];
  const icon = html.match(/<link rel="icon"[^>]*href="([^"]+)"/)[1];
  const [,logo,spotify] = html.match(/id="home"[^>]*>\s*<img src="([^"]+)" data-spotify="([^"]+)"/);
  assert.notEqual(logo,icon);
  const original = files['assets/sonexo-squircle.svg'];
  assert.equal(files[checkedPath(icon, files)],original);
  const header = files[checkedPath(logo,files)];
  assert.match(header,/xlink:href="#plate" fill="#ffffff"/);
  assert.doesNotMatch(original, /fill="#ffffff"/);
  assert.equal(header.replace('\n  <use xlink:href="#plate" fill="#ffffff"/>',''),original);
  assert.equal(files['assets/sonexo.svg'],original);
  const green = files[checkedPath(spotify, files)];
  const geometry = svg => svg.replace(/#[0-9a-f]{6}/gi, '');
  assert.equal(geometry(green),geometry(header));
  assert.equal(geometry(files['assets/sonexo-green.svg']),geometry(original));
  assert.match(green,/#1ed760/);
  assert.doesNotMatch(files['assets/sonexo.css'], /content:\s*url\([^)]*sonexo/);
  const ico = files['favicon.ico'];
  assert.equal(ico.readUInt16LE(2),1);
  assert.equal(ico.readUInt16LE(4),4);
  assert.deepEqual([0,1,2,3].map(i=>ico[6+16*i]),[16,32,48,64]);
});

test('El símbolo de GitHub conserva la red simétrica y el nombre en blanco en ambos temas',()=>{
 const source=file=>readFileSync(new URL('../src/assets/'+file,import.meta.url),'utf8');
 const icon=source('sonexo-squircle.svg');
 const word=compile()['assets/sonexo-wordmark.svg'];
 assert.match(word,/viewBox="0 0 240 40"/);
 assert.match(word,/<title>sonexo<\/title>/);
 const letters=word.match(/<path [^>]+\/>/g);
 assert.equal(letters.length,6);
 const network=icon.match(/<(?:path|circle) [^>]+="black"[^>]*\/>/g);
 assert.equal(network.length,7);
 for(const theme of ['light','dark']){
  const logo=source('sonexo-readme-'+theme+'.svg');
  assert.match(logo,/rotate\(180 165 165\)/);
  for(const part of network)assert.ok(logo.includes(part.replace('"black"','"#ffffff"')));
  const lettering=logo.match(/<g [^>]+fill="#ffffff">([\s\S]+?)<\/g>/)[1];
  assert.deepEqual(lettering.match(/<path [^>]+\/>/g),letters);
  assert.doesNotMatch(logo,/gradient/i);
 }
});
