import {strict as assert} from 'node:assert';
import test from 'node:test';
import {readdirSync} from 'node:fs';
import {compile} from '../build.mjs';

test('La página carga su CSS, JS y logo por separado', () => {
  const output = compile();
  const html = output['index.html'];
  assert.doesNotMatch(html, /<style\b|\sstyle=|<script>|__\w+__/i);
  const assets = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(new Set(assets), new Set(['assets/sonexo.css','assets/sonexo.js','assets/sonexo.svg','manifest.webmanifest','assets/apple-touch-icon.png']));
  for (const asset of assets) assert.ok(output[asset]?.length, asset);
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
  assert.match(files['index.html'], /rel="apple-touch-icon" sizes="180x180" href=".\/assets\/apple-touch-icon.png"/);
  for (const {src, sizes} of [...manifest.icons, {src:'./assets/apple-touch-icon.png', sizes:'180x180'}]) {
    const png = files[src.slice(2)];
    assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20), sizes);
    assert.equal(png[25], 2);
  }
});
