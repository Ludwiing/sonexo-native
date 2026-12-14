import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import handler, {parseArtists} from '../api/artists.js';

const source = 'https://www.billboard.com/charts/artist-100/';
const heading = '<title>Billboard Artist 100 | Top Music Artists</title>';
const row = (rank, name) =>
  '<ul class="o-chart-results-list-row more"><li><span class="c-label"> ' + rank + ' </span></li>' +
  '<li><ul><li><h3 class="c-title" id="title-of-a-story">' + name + '</h3></li></ul></li></ul>';
const rows = row(1,'A &amp; B') + row(2,"<b>O&#39;Connor</b>") + row(3,'C') + row(4,'D');
const date = '2026-12-19';
const chart = {source, date, artists:['A & B', "O'Connor", 'C']};
const picker = '<div data-date="' + date + '" id="chart-date-picker"></div>';
const html = heading + picker + rows;

test('Artist 100 usa los tres primeros puestos y la semana de la edición', () => {
  assert.deepEqual(parseArtists(html), chart);
  assert.deepEqual(parseArtists(heading + '<h2>Week of December 19, 2026</h2>' + rows), chart);
});

test('rechaza listas distintas, fichas incompletas, puestos incorrectos y fechas imposibles', () => {
  for (const invalid of [
    html.replace('Artist 100','Hot 100'), html.replace(picker,''),
    html.replace(date,'2026-02-30'), html.replace(' 2 ',' 4 '),
    html.replace(row(2,"<b>O&#39;Connor</b>"),row(2,'')),
    html.replace(row(3,'C'),row(3,'A &amp; B')),
    html.replace(row(3,'C') + row(4,'D'), ''),
  ]) assert.throws(() => parseArtists(invalid));
});

async function request(method = 'GET') {
  const response = {
    headers:{},
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(body) { this.body = body && JSON.parse(body); },
  };
  await handler({method}, response);
  return response;
}

test('los tres artistas de respaldo tienen catálogo, portada e identificadores de Apple Music', async t => {
  t.mock.method(globalThis, 'fetch', () => new Response('Sin conexión', {status:503}));
  const {body} = await request();
  assert.equal(body.snapshot,true);
  assert.equal(body.date,'2026-12-12');
  assert.equal(body.source,source);
  const read = name => readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
  const {clean,chartArtists} = Function('SEED', read('core/catalog.js') + '\n' +
    read('data/chart-artists.js') + '\nreturn {clean,chartArtists}')(JSON.parse(read('data/catalog.json')));
  assert.deepEqual(chartArtists.map(a=>a.artist), body.artists);
  for (const a of chartArtists) {
    assert.match(a.cover,/^https:\/\/is\d+-ssl\.mzstatic\.com\//);
    assert.equal(a.url.split('/').at(-1),a.id);
    assert(a.tracks.includes(a.topicTrack));
    assert(a.tracks.length >= 3);
    for (const name of a.tracks) assert(Number.isSafeInteger(a.storeIds[clean(name)]));
  }
});

test('la edición más reciente permanece disponible y fechada ante errores', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', () => new Response(html));
  const result = await request();
  assert.equal(upstream.mock.calls[0].arguments[0],source);
  assert(upstream.mock.calls[0].arguments[1].signal instanceof AbortSignal);
  assert.equal(result.statusCode,200);
  assert.deepEqual(result.body,chart);
  assert.match(result.headers['vercel-cdn-cache-control'],/s-maxage=21600/);
  assert.equal(result.headers['access-control-allow-origin'],'*');
  assert.equal((await request('HEAD')).body,undefined);
  for (const fetch of [
    () => { throw Error('timeout'); },
    () => new Response(html,{status:429}),
    () => new Response('Lista incompleta'),
    () => new Response(html.replace(date,'2026-12-12')),
  ]) {
    upstream.mock.mockImplementation(fetch);
    const saved = await request();
    assert.deepEqual(saved.body,{...chart,snapshot:true});
    assert.match(saved.headers['vercel-cdn-cache-control'],/s-maxage=300$/);
    assert.equal((await request('HEAD')).body,undefined);
  }
});

test('OPTIONS y métodos no permitidos no consultan la fuente', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', () => { throw Error(); });
  assert.equal((await request('OPTIONS')).statusCode,204);
  assert.equal((await request('POST')).statusCode,405);
  assert.equal(upstream.mock.callCount(),0);
});
