import {strict as assert} from 'node:assert';
import test from 'node:test';
import {readdirSync} from 'node:fs';
import {compile} from '../build.mjs';

test('La página carga su CSS, JS y logo por separado', () => {
  const output = compile();
  const html = output['index.html'];
  assert.doesNotMatch(html, /<style\b|\sstyle=|<script>|__\w+__/i);
  const assets = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(new Set(assets), new Set(['assets/sonexo.css','assets/sonexo.js','assets/sonexo.svg']));
  for (const asset of assets) assert.ok(output[asset]?.length, asset);
  const dir = new URL('../src/', import.meta.url);
  for (const path of readdirSync(dir, {recursive:true})) {
    if (!/\.(css|js)$/.test(path)) continue;
    const file = output['assets/sonexo.' + path.split('.').pop()];
    assert.equal(file.split('/* ' + path.replaceAll('\\','/') + ' */').length, 2, path);
  }
});
