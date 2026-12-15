import assert from 'node:assert/strict';
import test from 'node:test';
import handler from '../api/search.js';

const song = {
  kind: 'song', trackId: 1761398489, trackName: 'Arkangel', artistName: 'Thornhill',
  collectionName: 'Heroine', collectionId: 1761398485, discNumber: 1, trackNumber: 4,
  trackTimeMillis: 250960, artworkUrl100: 'https://is1-ssl.mzstatic.com/image/100x100bb.jpg'
};
const album = {wrapperType: 'collection', collectionName: 'ICEMAN', artistName: 'Drake', collectionId: 6769649287};
const rows = (...results) => Response.json({results});
async function request(search, method = 'GET') {
  const res = {
    headers: {}, setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    end(body) { this.data = body && JSON.parse(body); }
  };
  await handler({url: '/api/search?' + search, method}, res);
  return res;
}

test('Busca canciones y álbumes una vez por consulta concurrente y reutiliza los resultados', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    new URL(url).searchParams.get('entity') === 'song' ? rows(song) : rows(album));
  const term = 'term=Arkangel+%26+Iceman';
  const [a, b] = await Promise.all([request(term), request(term)]);
  assert.deepEqual(a.data, {results: [song, album]});
  assert.deepEqual(a.data, b.data);
  assert.equal(a.headers['access-control-allow-origin'], '*');
  assert.match(a.headers['vercel-cdn-cache-control'], /s-maxage=300/);
  assert.equal((await request(term, 'HEAD')).data, undefined);
  assert.equal(fetch.mock.callCount(), 2);
  for (const {arguments: [url, options]} of fetch.mock.calls) {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin + endpoint.pathname, 'https://itunes.apple.com/search');
    assert.equal(endpoint.searchParams.get('term'), 'Arkangel & Iceman');
    assert.equal(endpoint.searchParams.get('country'), 'US');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
  }
});

test('Un fallo parcial conserva las canciones y solo reintenta el catálogo que falló', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    new URL(url).searchParams.get('entity') === 'song' ? rows(song) : new Response(null, {status: 429}));
  const a = await request('term=Thornhill');
  assert.equal(a.statusCode, 200);
  assert.deepEqual(a.data, {results: [song], partial: true});
  assert.equal(a.headers['cache-control'], 'no-store');
  fetch.mock.mockImplementation(() => rows({...album, collectionName: 'Heroine', artistName: 'Thornhill'}));
  const b = await request('term=Thornhill');
  assert.equal(b.data.partial, undefined);
  assert.equal(b.data.results.length, 2);
  assert.equal(fetch.mock.callCount(), 3);
});

test('El lookup solo devuelve canciones de la edición solicitada con su posición y enlaces válidos', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => rows(
    album, {...song, collectionId: 1}, {...song, kind: 'music-video'}, {...song, trackName: null},
    {...song, trackId: -1}, {...song, previewUrl: 'https://audio.mzstatic.com.example/file', trackViewUrl: 'javascript:alert()', extra: true}
  ));
  const res = await request('id=' + song.collectionId);
  assert.deepEqual(res.data, {results: [song]});
  assert.equal(fetch.mock.callCount(), 1);
  const endpoint = new URL(fetch.mock.calls[0].arguments[0]);
  assert.equal(endpoint.pathname, '/lookup');
  assert.equal(endpoint.searchParams.get('id'), String(song.collectionId));
  assert.equal(endpoint.searchParams.get('limit'), '200');
});

test('El lookup móvil conserva la fecha de la recopilación aparte de cada canción', async t => {
  const release = {wrapperType: 'collection', collectionName: 'The Platinum Collection',
    collectionId: 6781080933, artistName: 'Queen', releaseDate: '2000-01-01T00:00:00Z'};
  const track = {kind: 'song', trackName: 'Another One Bites The Dust', trackId: 6781080935,
    artistName: 'Queen', collectionName: release.collectionName, collectionId: release.collectionId,
    releaseDate: '1980-06-30T12:00:00Z'};
  t.mock.method(globalThis, 'fetch', async () => rows(
    {...release, collectionId: 100, releaseDate: '1977'}, track, release
  ));
  const res = await request('id=' + release.collectionId);
  assert.deepEqual(res.data.results, [{...track, collectionReleaseDate: release.releaseDate}]);
});

test('Descarta errores, resultados vacíos y respuestas excesivas sin guardarlos', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => rows());
  assert.deepEqual((await request('term=Drake')).data, {results: []});
  for (const failure of [
    () => new Response(null, {status: 503}), () => Response.json({results: null}),
    () => { throw Error('timeout'); }, () => Response.json({results: [], padding: 'x'.repeat(1024 * 1024)})
  ]) {
    fetch.mock.mockImplementation(failure);
    const res = await request('term=Drake');
    assert.equal(res.statusCode, 502);
    assert.equal(res.headers['cache-control'], 'no-store');
  }
  fetch.mock.mockImplementation(() => rows(album));
  assert.deepEqual((await request('term=Drake')).data, {results: [album]});
});

test('Valida término, edición, método y parámetros antes de consultar el catálogo', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error(); });
  for (const search of ['', 'id=0', 'id=-12', 'id=12.5', 'id=1,2', 'id=123&term=abc', 'term=a',
    'term=%20%20', 'term=ab%00', 'term=ab&term=cd', 'term=ab&callback=name', 'term=' + 'x'.repeat(141)])
    assert.equal((await request(search)).statusCode, 400);
  assert.equal((await request('', 'OPTIONS')).statusCode, 204);
  assert.equal((await request('', 'POST')).statusCode, 405);
  assert.equal(fetch.mock.callCount(), 0);
});

test('Las búsquedas por artista piden solo las pistas o los álbumes correspondientes', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    new URL(url).pathname === '/search' ? rows(song) : rows({wrapperType: 'artist'}, album));
  assert.deepEqual((await request('artist=Thornhill')).data.results, [song]);
  assert.deepEqual((await request('artistId=271256')).data.results, [album]);
  const [tracks, albums] = fetch.mock.calls.map(c => new URL(c.arguments[0]).searchParams);
  assert.equal(tracks.get('attribute'), 'artistTerm');
  assert.equal(tracks.get('term'), 'Thornhill');
  assert.equal(albums.get('entity'), 'album');
  assert.equal(albums.get('id'), '271256');
  assert.equal((await request('artistId=1,2')).statusCode, 400);
  assert.equal(fetch.mock.callCount(), 2);
});
