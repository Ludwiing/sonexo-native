import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {compile} from '../build.mjs';

test('La caché inmutable de Vercel se limita a los recursos versionados de la app y sus guías', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rules = config.headers.filter(rule => rule.headers.some(header =>
    header.key.toLowerCase() === 'cache-control' && header.value.includes('immutable')));
  assert.deepEqual(rules.map(rule => rule.source), ['/assets/:path*']);
  const [rule] = rules;
  assert.equal(rule.has.length, 1);
  const [{type, key, value}] = rule.has;
  assert.equal(type, 'query');
  assert.equal(key, 'v');
  const version = new RegExp(value);
  for (const invalid of ['', '1', 'sin-version', 'ab0123456789f']) assert.doesNotMatch(invalid, version);

  const assets = new Set();
  for (const [file, html] of Object.entries(compile())) {
    if (!file.endsWith('.html')) continue;
    for (const [, url] of html.matchAll(/(?:src|href)="(\.?\/assets\/[^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)) {
      const {pathname, searchParams} = new URL(url, 'https://www.sonexo.app/');
      assert.match(searchParams.get(key) ?? '', version, file);
      assets.add(pathname);
    }
  }
  for (const name of ['sonexo.js', 'sonexo.css', 'guide.css']) assert.ok(assets.has('/assets/' + name));
});
