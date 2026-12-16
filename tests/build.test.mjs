import {strict as assert} from 'node:assert';
import test from 'node:test';
import {readdirSync,readFileSync} from 'node:fs';
import {compile} from '../build.mjs';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';

function checkedPath(url, output) {
  const {pathname, search} = new URL(url, 'https://sonexo.app');
  const path = pathname.slice(1);
  assert.ok(output[path]?.length, path);
  const hash = createHash('sha256').update(output[path]).digest('hex').slice(0, 12);
  assert.equal(search, '?v=' + hash, path);
  return path;
}

test('La portada, los datos estructurados y el sitemap identifican el mismo dominio público', () => {
  const files = compile();
  const home = 'https://www.sonexo.app/';
  const html = files['index.html'];
  const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)];
  assert.deepEqual(canonical.map(m => m[1]), [home]);
  assert.doesNotMatch(html, /noindex/i);
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  assert.match(title, /^SONEXO.*canciones similares/);
  assert.equal(html.match(/<h1[^>]*>([^<]+)<\/h1>/)[1], title);
  const site = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  assert.equal(site['@type'], 'WebSite');
  assert.equal(site.name, 'Sonexo');
  assert.equal(site.url, home);
  assert.match(files['robots.txt'], /^User-agent: \*\s+Allow: \/$/m);
  assert.ok(files['robots.txt'].includes('Sitemap: ' + home + 'sitemap.xml'));
  assert.equal(site['@id'], home+'#website');
  assert.equal(site.about.name, site.name);
  assert.equal(site.about.url, site.url);
  assert.match(html, /name="google-site-verification" content="[^"]+"/);
  assert.ok(files['sitemap.xml'].includes('<loc>'+home+'</loc>'));
});

test('Las guías enlazan las dos versiones, sus ejemplos y las páginas canónicas del sitemap', () => {
  const files=compile(), origin='https://www.sonexo.app';
  const paths=[
    ['/apps-para-descubrir-musica','/en/music-discovery-apps'],
    ['/canciones-similares','/en/find-similar-songs'],
    ['/artistas-similares','/en/similar-artists']
  ];
  const urls=[...files['sitemap.xml'].matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  assert.deepEqual(urls.sort(),['/',...paths.flat()].map(path=>origin+path).sort());
  const titles=new Set(), descriptions=new Set();
  for (const [es,en] of paths) {
    assert.ok(files['index.html'].includes('href="'+es+'" data-href-en="'+en+'"'));
    for (const [lang,path] of Object.entries({es,en})) {
      const html=files[path.slice(1)+'.html'];
      assert.ok(html.includes('<html lang="'+lang+'">'));
      assert.doesNotMatch(html,/noindex|undefined/);
      assert.deepEqual([...html.matchAll(/rel="canonical" href="([^"]+)"/g)].map(m=>m[1]), [origin+path]);
      for(const [code, route] of Object.entries({es,en,'x-default':es})) {
        assert.ok(html.includes('rel="alternate" hreflang="'+code+'" href="'+origin+route+'"'));
      }
      const page=JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
      assert.equal(page.url, origin+path);
      assert.equal(page.isPartOf['@id'], origin+'/#website');
      assert.ok(html.includes('<h1>'+page.name+'</h1>'));
      assert.ok(html.includes('<title>'+page.name+' | sonexo</title>'));
      assert.ok(html.includes('name="description" content="'+page.description+'"'));
      titles.add(page.name);
      descriptions.add(page.description);
      checkedPath(html.match(/rel="stylesheet" href="([^"]+)"/)[1], files);
      const examples=[...html.matchAll(/href="\/(#ejemplo=[a-z-]+)"/g)];
      assert.equal(examples.length,3);
      for(const [,hash] of examples)assert.ok(files['assets/sonexo.js'].includes("'"+hash+"'"));
      for(const [,href] of html.matchAll(/href="(\/[^"#]*)"/g)){
        assert.ok(urls.includes(origin+href)||files[new URL(href,origin).pathname.slice(1)],href);
      }
    }
  }
  assert.equal(titles.size,6);
  assert.equal(descriptions.size,6);
});

test('La página carga su CSS, JS y logo por separado', () => {
  const output = compile();
  const html = output['index.html'];
  assert.doesNotMatch(html, /<style\b|\sstyle=|<script>|__\w+__/i);
  const assets = [...html.matchAll(/(?:src|href|data-spotify|data-neon)="(\.\/[^"]+)"/g)]
    .map(m => checkedPath(m[1], output));
  assert.deepEqual(new Set(assets), new Set([
    'assets/sonexo.css', 'assets/sonexo.js', 'favicon.ico',
    'assets/sonexo-header.svg', 'assets/sonexo-header-green.svg', 'assets/sonexo-header-neon.svg',
    'manifest.webmanifest', 'assets/apple-touch-icon.png',
  ]));
  const dir = new URL('../src/', import.meta.url);
  for (const path of readdirSync(dir, {recursive:true})) {
    if (!/\.(css|js)$/.test(path)) continue;
    const file = output['assets/sonexo.' + path.split('.').pop()];
    assert.equal(file.split('/* ' + path.replaceAll('\\','/') + ' */').length, 2, path);
  }
});

test('El módulo de exportación de video se carga a demanda con su propia versión', () => {
  const files = compile();
  const url = files['assets/sonexo.js'].match(/import\("(\/assets\/mediabunny\.js\?v=[a-f0-9]+)"\)/)?.[1];
  assert.ok(url);
  assert.equal(checkedPath(url, files), 'assets/mediabunny.js');
  assert.doesNotMatch(files['index.html'], /mediabunny/);
  assert.match(files['assets/mediabunny.js'].toString('utf8', 0, 500), /mozilla\.org\/MPL/);
});

test('Los iconos de inicio tienen la resolución anunciada, fondo opaco y onda blanca', () => {
  const files = compile();
  const manifest = JSON.parse(files['manifest.webmanifest']);
  assert.equal(manifest.short_name, 'Sonexo');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable'));
  const apple = files['index.html'].match(/rel="apple-touch-icon" sizes="180x180" href="([^"]+)"/);
  assert.ok(apple);
  assert.deepEqual(files['apple-touch-icon.png'], files[checkedPath(apple[1], files)]);
  for (const {src, sizes} of [...manifest.icons, {src:apple[1], sizes:'180x180'}]) {
    const png = files[checkedPath(src, files)];
    assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20), sizes);
    assert.equal(png[25], 2);
    // Los PNG de inicio se exportan en RGB de 8 bits sin filtros de fila.
    const chunks = [];
    for (let i = 8; i < png.length; i += 12 + png.readUInt32BE(i)) {
      if (png.toString('ascii', i+4, i+8) === 'IDAT')
        chunks.push(png.subarray(i+8, i+8+png.readUInt32BE(i)));
    }
    const pixels = inflateSync(Buffer.concat(chunks)), width = png.readUInt32BE(16);
    const pixel = y => {
      const row = Math.round(width*y) * (1 + 3*width);
      assert.equal(pixels[row], 0, src);
      return pixels.readUIntBE(row + 1 + 3*width/2, 3);
    };
    assert.equal(pixel(.4), 0xffffff, src);
    assert.notEqual(pixel(.5), 0xffffff, src);
    assert.equal(pixel(.6), 0xffffff, src);
  }
});

test('La canción central comparte la luz del planeta activo sin textura solar ni animaciones extra',()=>{
 const files=compile(),css=files['assets/sonexo.css'];
 assert.equal(files['assets/song-corona.webp'],undefined);
 assert.doesNotMatch(css,/song-corona|songFlare|songCorona/);
 assert.match(css,/#orbitPlanets button\[aria-current\]::before,\s*\.songLight::before\s*\{[^}]*radial-gradient/);
 assert.match(css,/main\.songPulse \.songLight::before\s*\{\s*animation: orbitShine /);
 assert.match(css,/@keyframes orbitShine\s*\{\s*from \{ opacity: [\d.]+ \} to \{ opacity: 1 \} \}/);
 assert.match(css,/\.songLight\s*\{[^}]*pointer-events: none;[^}]*opacity: var\(--loop-rim, 1\)/);
});

test('La cámara de fondo acompaña el giro, se reinicia en 2D y respeta reducir movimiento',()=>{
 const output=compile();
 for(const file of ['nebula-soft.webp','nebula-mist.webp'])assert.equal(output['assets/'+file].toString('ascii',8,12),'WEBP');
 assert.equal(output['assets/nebula.webp'],undefined);
 assert.doesNotMatch(output['assets/sonexo.css'],/nebula\.webp/);
 const motion=readFileSync(new URL('../src/features/motion/motion.js',import.meta.url),'utf8');
 const stars={style:{}},sky={style:{}},background={classList:{toggle:(_,value)=>background.deep=value}};
 const plane={classList:{contains:()=>true}};
 let active=true,lite=false;
 const app={classList:{contains:key=>key==='orbitLite'&&lite}};
 const orient=Function('app','plane','sky','stars','background','active','limit',
  motion.slice(motion.indexOf('function orient('),motion.indexOf('let allowed='))+';return orient')(
  app,plane,sky,stars,background,()=>active,(n,a,b)=>Math.max(a,Math.min(n,b)));
 orient(0,0,1);const initial=sky.style.transform;
 lite=true;orient(Math.PI/3,.6,.7);
 assert.equal(initial,sky.style.transform);
 lite=false;
 orient(Math.PI/3,.6,.7);
 assert.notEqual(initial,sky.style.transform);assert.notEqual(stars.style.transform,sky.style.transform);
 orient(2*Math.PI,0,1);
 assert.equal(initial,sky.style.transform.replaceAll('-0.00','0.00'));
 active=false;orient(1,1,1);assert.equal(stars.style.transform,'');assert.equal(sky.style.transform,'');
 plane.classList.contains=()=>false;orient(0,0,1);assert.equal(background.deep,false);
});

test('La portada y las guías ofrecen el mismo favicon PNG con una URL estable', () => {
  const files = compile();
  const path = '/assets/sonexo-192.png';
  const png = files[path.slice(1)];
  assert.equal(png.readUInt32BE(16), 192);
  assert.equal(png.readUInt32BE(20), 192);
  for (const [name, html] of Object.entries(files)) {
    if (!name.endsWith('.html')) continue;
    const head = html.split('</head>')[0];
    assert.ok(head.includes(`<link rel="icon" type="image/png" sizes="192x192" href="${path}">`), name);
  }
});

test('La pestaña usa la onda blanca de la cabecera y conserva un ICO versionado de respaldo', () => {
  const files = compile();
  const html = files['index.html'];
  const icon = html.match(/<link rel="icon" type="image\/svg\+xml"[^>]*href="([^"]+)"/)[1];
  const fallback = html.match(/<link rel="icon" type="image\/x-icon"[^>]*href="([^"]+)"/)[1];
  assert.ok(html.indexOf(fallback) < html.indexOf(icon));
  const [,logo,spotify] = html.match(/id="home"[^>]*>\s*<img src="([^"]+)" data-spotify="([^"]+)"/);
  assert.equal(logo,icon);
  const original = files['assets/sonexo-squircle.svg'];
  const header = files[checkedPath(logo,files)];
  assert.match(header,/xlink:href="#wave" color="#ffffff"/);
  assert.match(header,/viewBox="-14 -14 358 358"/);
  assert.doesNotMatch(header,/<mask/);
  assert.match(original,/<mask[^>]*id="network"/);
  assert.doesNotMatch(original, /fill="#ffffff"/);
  const wave = svg => svg.match(/<g id="wave">[\s\S]*?<\/g>/)[0];
  assert.equal(wave(header),wave(original));
  assert.match(original,/<use xlink:href="#wave" color="black"\/>/);
  assert.equal(files['assets/sonexo.svg'],original);
  const green = files[checkedPath(spotify, files)];
  const geometry = svg => svg.replace(/#[0-9a-f]{6}/gi, '');
  assert.equal(geometry(green),geometry(header));
  assert.equal(geometry(files['assets/sonexo-green.svg']),geometry(original));
  assert.match(green,/#1ed760/);
  const neon=files[checkedPath(html.match(/data-neon="([^"]+)"/)[1],files)];
  assert.equal(geometry(neon),geometry(header));
  assert.match(neon,/xlink:href="#wave" color="#ffffff"/);
  assert.match(neon,/#29e5de[\s\S]+#4787fb[\s\S]+#aa79ff/);
  assert.doesNotMatch(files['assets/sonexo.css'], /content:\s*url\([^)]*sonexo/);
  const ico = files[checkedPath(fallback, files)];
  assert.equal(ico.readUInt16LE(2),1);
  assert.equal(ico.readUInt16LE(4),4);
  assert.deepEqual([0,1,2,3].map(i=>ico[6+16*i]),[16,32,48,64]);
});

test('GitHub muestra el squircle blanco en negativo y el nombre en ambos temas',()=>{
 const source=file=>readFileSync(new URL('../src/assets/'+file,import.meta.url),'utf8');
 const icon=source('sonexo-squircle.svg');
 const word=compile()['assets/sonexo-wordmark.svg'];
 assert.match(word,/viewBox="0 0 240 40"/);
 assert.match(word,/<title>sonexo<\/title>/);
 const letters=word.match(/<path [^>]+\/>/g);
 assert.equal(letters.length,6);
 const network=icon.match(/<(?:path|circle) [^>]+="currentColor"[^>]*\/>/g);
 assert.equal(network.filter(part=>part.startsWith('<path ')).length,4);
 const ends=network.filter(part=>part.startsWith('<circle ')&&part.includes('fill="currentColor"'));
 assert.deepEqual(ends.map(part=>part.match(/cx="(\d+)" cy="(\d+)"/).slice(1).map(Number)),
  [[28,113],[200,26],[304,127],[100,301]]);
 assert.match(icon,/<circle cx="165" cy="165" [^>]*stroke="currentColor"/);
 const white=source('sonexo-squircle-white.svg');
 const emblem=white.slice(white.indexOf('<defs>'),white.indexOf('</svg>')).replace(/\s+/g,' ').trim();
 for(const part of network)assert.ok(white.includes(part));
 assert.ok(white.includes(icon.match(/<path id="plate" [^>]+\/>/)[0]));
 assert.ok(white.includes('<use xlink:href="#wave" color="black"/>'));
 assert.ok(white.includes('<use xlink:href="#plate" fill="#ffffff" mask="url(#network)"/>'));
 for(const theme of ['light','dark']){
  const logo=source('sonexo-readme-'+theme+'.svg');
  assert.ok(logo.replace(/\s+/g,' ').includes(emblem));
  const lettering=logo.match(/<g [^>]+fill="#ffffff">([\s\S]+?)<\/g>/)[1];
  assert.deepEqual(lettering.match(/<path [^>]+\/>/g),letters);
  assert.doesNotMatch(logo,/gradient/i);
 }
});

test('El build compacto versiona los archivos finales y solicita el worker solar solo desde la app',()=>{
 const original=compile(),production=compile({minify:true});
 for(const path of ['assets/sonexo.js','assets/sonexo.css','assets/solar-worker.js']){
  assert.ok(Buffer.byteLength(production[path])<Buffer.byteLength(original[path]),path);
 }
 for(const name of ['index.html','tv.html']){
  const html=production[name];
  assert.match(html,/<script defer src="\.\/assets\/sonexo\.js\?v=/);
  assert.doesNotMatch(html,/solar-worker/);
  for(const [,url] of html.matchAll(/(?:src|href)="(\.\/assets\/sonexo\.(?:css|js)\?v=[a-f0-9]+)"/g))
   checkedPath(url,production);
 }
 const url=production['assets/sonexo.js'].match(/\/assets\/solar-worker\.js\?v=[a-f0-9]{12}/)[0];
 assert.equal(checkedPath(url,production),'assets/solar-worker.js');
 assert.equal(production['assets/mediabunny.js'].compare(original['assets/mediabunny.js']),0);
});

test('La versión publicada coincide con npm, el archivo de bloqueo y la entrada más reciente del historial', () => {
  const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const {version} = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  const releases = [...read('CHANGELOG.md').matchAll(/^## (\d+\.\d+\.\d+) · (\d{4}-\d{2}-\d{2})$/gm)];
  assert.equal(releases[0]?.[1], version);
  assert.equal(new Set(releases.map(row => row[1])).size, releases.length);
  for (const [, , date] of releases) assert.equal(new Date(date).toISOString().slice(0,10), date);
});

test('La web y la TV identifican la compilación sin descargar el diagnóstico al iniciar', () => {
  const commit = '0123456789abcdef'.repeat(2) + '01234567';
  const {version} = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const files = compile({minify:true, commit});
  const info = JSON.parse(files['version.json']);
  const history = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  const queue = history.split('## Pendientes de numerar')[1].split('\n## ')[0];
  const pending = {minor:queue.split('- **Menor** ').length-1, important:queue.split('- **Importante** ').length-1};
  assert.deepEqual(info, {version, commit, pending, assets:{
    js:createHash('sha256').update(files['assets/sonexo.js']).digest('hex').slice(0,12),
    css:createHash('sha256').update(files['assets/sonexo.css']).digest('hex').slice(0,12)
  }});
  for (const path of ['index.html','tv.html']) {
    const html = files[path];
    assert.ok(html.includes('<meta name="application-version" content="' + version + '">'));
    for (const [ext, hash] of Object.entries(info.assets)) assert.ok(html.includes('sonexo.' + ext + '?v=' + hash));
    assert.doesNotMatch(html, /version\.json/);
  }
  const local = compile({commit:'sin revisión'});
  assert.equal(JSON.parse(local['version.json']).commit, null);
});
