import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import test from 'node:test';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const rule = config.headers.find(rule => rule.source === '/(.*)' && !rule.has && !rule.missing);

test('Vercel impide enmarcar Sonexo sin restringir sus reproductores externos', () => {
  const headers = new Headers(rule.headers.map(({key, value}) => [key, value]));
  assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(headers.get('X-Frame-Options'), 'DENY');
  assert.equal(headers.get('Referrer-Policy'), 'strict-origin');
  assert.equal(headers.get('Permissions-Policy'), 'camera=(), microphone=(), geolocation=()');
  assert.equal(headers.get('Content-Security-Policy'), "frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
});

test('El servidor local comparte las cabeceras y conserva la privacidad del retorno OAuth', async t => {
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('../', import.meta.url), env: {...process.env, PORT: '0'},
    stdio: ['ignore', 'pipe', 'inherit'], timeout: 15000,
  });
  t.after(() => server.kill());
  let origin;
  for await (const line of createInterface({input: server.stdout})) {
    origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (origin) break;
  }
  assert.ok(origin, 'El servidor local debe anunciar su puerto');

  for (const [path, status] of [['/', 200], ['/tv', 200], ['/g123456789012', 200], ['/assets/sonexo.js', 200],
    ['/api/profile', 405], ['/api/auth', 303], ['/inexistente', 404]]) {
    const response = await fetch(origin + path, {redirect: 'manual'});
    await response.body?.cancel();
    assert.equal(response.status, status, path);
    for (const {key, value} of rule.headers) {
      const callback = path === '/api/auth' && key === 'Referrer-Policy';
      assert.equal(response.headers.get(key), callback ? 'no-referrer' : value, path + ' ' + key);
    }
    if (path.startsWith('/api/')) assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    if (path === '/assets/sonexo.js') assert.match(response.headers.get('Content-Type'), /^text\/javascript/);
  }
});
