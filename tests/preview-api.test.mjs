import assert from 'node:assert/strict';
import {test} from 'node:test';
import handler from '../api/preview.js';

const url = 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview/sample.aac.p.m4a';
const song = {
  kind: 'song', artistName: 'Coldplay', trackName: 'Parachutes', collectionName: 'Parachutes',
  trackId: 1122782286, collectionId: 1122782080, previewUrl: url, artworkUrl100: 'irrelevant'
};
const results = (...rows) => Response.json({results: rows});

async function request(params, method = 'GET') {
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    end(body) { this.data = body && JSON.parse(body); }
  };
  const search = typeof params === 'string' ? params : new URLSearchParams(params);
  await handler({url: '/api/preview?' + search, method}, res);
  return res;
}

test('Parachutes en el álbum homónimo se resuelve una vez para toda la cola', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', async () =>
    results({wrapperType: 'collection'}, {...song, trackId: 1122782283, trackName: 'Yellow'}, song));
  const album = {artist: 'Coldplay', album: 'Parachutes', appleId: '1122782080'};
  const [first, second] = await Promise.all([
    request({...album, title: 'Parachutes'}), request({...album, title: 'Yellow'})
  ]);
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.data, {
    url, appleId: '1122782286', title: 'Parachutes', album: 'Parachutes', artist: 'Coldplay'
  });
  assert.equal(second.data.appleId, '1122782283');
  assert.equal(first.headers['access-control-allow-origin'], '*');
  assert.match(first.headers['vercel-cdn-cache-control'], /s-maxage=\d+/);
  const head = await request({...album, title: 'Yellow'}, 'HEAD');
  assert.equal(head.statusCode, 200);
  assert.equal(head.data, undefined);
  assert.equal(upstream.mock.callCount(), 1);
  const [endpoint, options] = upstream.mock.calls[0].arguments;
  assert.equal(endpoint, 'https://itunes.apple.com/lookup?id=1122782080&entity=song&country=US');
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
});

test('si el ID apunta a otra canción, busca por título y artista y prioriza el álbum correcto', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', async endpoint => {
    if (new URL(endpoint).pathname === '/lookup') return results({...song, trackName: 'Sparks'});
    return results(
      {...song, trackId: 1, artistName: 'Tribute to Coldplay'},
      {...song, trackId: 2, trackName: 'Parachutes (Live)'},
      {...song, trackId: 3, collectionName: 'Compilation'},
      song
    );
  });
  const res = await request({artist: 'COLDPLAY', title: 'Parachutes', album: 'Parachutes', appleId: 1234});
  assert.equal(res.data.appleId, '1122782286');
  assert.equal(upstream.mock.callCount(), 2);
  const endpoint = new URL(upstream.mock.calls[1].arguments[0]);
  assert.equal(endpoint.origin + endpoint.pathname, 'https://itunes.apple.com/search');
  assert.equal(endpoint.searchParams.get('term'), 'Parachutes COLDPLAY');
  assert.equal(endpoint.searchParams.get('entity'), 'song');
});

test('prueba la tienda indicada si falta la muestra de EE. UU. y normaliza apóstrofos', async t => {
  const stores = [];
  t.mock.method(globalThis, 'fetch', async endpoint => {
    const store = new URL(endpoint).searchParams.get('country');
    stores.push(store);
    return results({...song, trackName: "Don't Panic", trackId: 1122782218,
      previewUrl: store === 'DO' ? 'https://audio.mzstatic.com/preview.m4a' : undefined});
  });
  const res = await request({artist: 'Coldplay', title: 'Don’t Panic', country: 'do'});
  assert.deepEqual(stores, ['US', 'DO']);
  assert.equal(res.statusCode, 200);
  assert.equal(res.data.appleId, '1122782218');
});

test('no expone enlaces de terceros, vídeo ni una versión distinta', async t => {
  const invalid = [
    'https://audio-ssl.itunes.apple.com.attacker.example/song.m4a',
    'https://audio-ssl.itunes.apple.com@attacker.example/song.m4a',
    'https://someone@audio-ssl.itunes.apple.com/song.m4a',
    'https://audio-ssl.itunes.apple.com:8443/song.m4a',
    'https://audio-ssl.itunes.apple.com/page.html',
    'http://audio-ssl.itunes.apple.com/song.m4a',
    'data:audio/mp4;base64,AA', '', null
  ];
  t.mock.method(globalThis, 'fetch', async () => results(
    ...invalid.map(previewUrl => ({...song, previewUrl})),
    {...song, kind: 'music-video'}, {...song, trackName: 'Parachutes (Remix)'},
    {...song, artistName: 'Coldplay cover band'}, {...song, trackId: 'no-id'}
  ));
  const res = await request({artist: 'Coldplay', title: 'Parachutes'});
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.data, {error: 'not_found'});
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('valida la entrada, limita los métodos y permite OPTIONS sin consultar Apple', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', () => { throw Error(); });
  for (const params of [
    'title=Parachutes', 'artist=Coldplay&title=%20', 'artist=A&title=B&title=C',
    'artist=A&title=B&country=USA', 'artist=A&title=B&appleId=5%26id%3D2',
    'artist=A&title=B&url=https://example.com/', 'artist=A&title=B&album=%00',
    {artist: 'a'.repeat(257), title: 'B'}
  ]) {
    const res = await request(params);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.data, {error: 'invalid_request'});
  }
  const options = await request({}, 'OPTIONS');
  assert.equal(options.statusCode, 204);
  assert.equal(options.headers['access-control-allow-origin'], '*');
  assert.equal((await request({}, 'POST')).statusCode, 405);
  assert.equal(upstream.mock.callCount(), 0);
});

test('los errores transitorios no se almacenan ni se presentan como canciones ausentes', async t => {
  const upstream = t.mock.method(globalThis, 'fetch');
  const params = {artist: 'Coldplay', title: 'Trouble'};
  for (const failure of [
    () => { throw new DOMException('Timeout', 'TimeoutError'); },
    () => new Response('rate limit', {status: 429}),
    () => new Response('<html>'),
    () => Response.json({results: null}),
    () => Response.json({results: [], padding: 'x'.repeat(1024 * 1024)})
  ]) {
    upstream.mock.mockImplementation(failure);
    const res = await request(params);
    assert.equal(res.statusCode, 502);
    assert.deepEqual(res.data, {error: 'upstream_error'});
    assert.equal(res.headers['cache-control'], 'no-store');
  }
  upstream.mock.mockImplementation(() => results({...song, trackName: 'Trouble', trackId: 1122782284}));
  assert.equal((await request(params)).statusCode, 200);
});

test('Safari obtiene una redirección de audio a la URL verificada, nunca a una URL arbitraria',async t=>{
 t.mock.method(globalThis,'fetch',async()=>results(song));
 const lookup={artist:'Coldplay',title:'Parachutes',appleId:'1122782286',play:'1'};
 const res=await request(lookup);
 assert.equal(res.statusCode,307);
 assert.equal(res.headers.location,url);
 assert.equal(res.data,undefined);
 assert.equal((await request({...lookup,play:'https://any.example/'})).statusCode,400);
});
