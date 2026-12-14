import assert from 'node:assert/strict';
import {test} from 'node:test';
import handler, {parseChart} from '../api/chart.js';

const source = 'https://kworb.net/spotify/country/global_daily.html';
const song = {title:'Last Christmas', artist:'Wham!', date:'2026-12-11', source};
const extraTracks=Array.from({length:19},(_,i)=>({rank:i+2,artist:'Artist '+i,title:'Song '+i}));
const expected=({title,artist,...rest})=>({title,artist,...rest,tracks:[{rank:1,title,artist,...(artist===song.artist&&title===song.title?{spotifyTrack:'2FRnf9qhLbvw8fu4IBXx78'}:{})},...extraTracks]});
const otherRows=[...extraTracks,{rank:21,title:'Not in chart',artist:'Other'}].reverse().map(({rank,title,artist})=>
  '<tr><td>'+rank+'</td><td><a href="../artist/artist.html">'+artist+'</a> - <a href="../track/id.html">'+title+'</a></td></tr>').join('');
const daily = (links, position = 1) => '<span class="pagetitle">Spotify Daily Chart - Global - 2026/12/11 | <a href="global_daily_totals.html">Totals</a></span>' +
  '<table class="sortable" id="spotifydaily"><thead><tr><th>Pos</th><th>P+</th><th>Artist and Title</th></tr></thead><tbody>' +
  '<tr><td class="np">' + position + '</td>\n<td class="np">=</td>\n<td class="text mp"><div>' + links + '</div></td><td>604</td></tr>' +
  otherRows+'</tbody></table>';
const links = '<a href="../artist/5lpH0xAS4fVfLkACg9DAuM.html">Wham!</a> - <a href="../track/2FRnf9qhLbvw8fu4IBXx78.html">Last Christmas</a>';

test('devuelve exactamente los puestos 1 a 20 en orden con fecha, fuente y el número uno para clientes anteriores', () => {
  assert.deepEqual(parseChart(daily(links)),expected(song));
});

test('ubica los enlaces por tipo, conserva los guiones y excluye los invitados', () => {
  const html = daily(
    "<a href='/spotify/track/xyz.html'><b>Rock &amp; Roll</b> - Live &#x1F3B6;</a> - " +
    "<a href='../artist/abc.html'>A-B&#39;s</a> (w/ <a href='../artist/def.html'>C</a>)"
  );
  assert.deepEqual(parseChart(html), expected({...song, artist:"A-B's", title:'Rock & Roll - Live 🎶'}));
});

test('rechaza otros países, fechas imposibles, posiciones incorrectas y datos incompletos', () => {
  for (const html of [
    daily(links).replace('Global', 'Spain'),
    daily(links).replace('2026/12/11', '2026/02/30'),
    daily(links).replace(otherRows,''),daily(links).replace('<td>20</td>','<td>21</td>'),
    daily(links).replace('<td>10</td>','<td>9</td>'),daily(links).replace('Song 8',''),
    daily(links, 11), daily(links.replace('/track/', '/artist/')), '<html></html>',
  ]) assert.throws(() => parseChart(html));
});

async function request(method = 'GET') {
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    end(body) { this.body = body; },
  };
  await handler({method}, res);
  return res;
}

test('GET y HEAD permiten lecturas públicas y cachean solo el resultado válido', async t => {
  let options;
  const upstream = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    options = opts;
    return new Response(daily(links));
  });
  const res = await request();
  assert.equal(upstream.mock.calls[0].arguments[0], source);
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), expected(song));
  assert.equal(res.headers['access-control-allow-origin'], '*');
  assert.match(res.headers['vercel-cdn-cache-control'], /s-maxage=\d+/);
  const head = await request('HEAD');
  assert.equal(head.statusCode, 200);
  assert.equal(head.body, undefined);
});

test('los errores de red, HTTP o formato devuelven 503 sin caché', async t => {
  const upstream = t.mock.method(globalThis, 'fetch');
  for (const response of [
    () => { throw new DOMException('Timeout', 'TimeoutError'); },
    () => new Response(daily(links), {status: 429}),
    () => new Response('Sin lista'),
    () => new Response(daily(links).replace(otherRows,'')),
  ]) {
    upstream.mock.mockImplementation(response);
    const res = await request();
    assert.equal(res.statusCode, 503);
    assert.equal(res.headers['access-control-allow-origin'], '*');
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.ok(JSON.parse(res.body).error);
  }
});

test('OPTIONS y los métodos rechazados no consultan a Kworb', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', () => { throw Error(); });
  assert.equal((await request('OPTIONS')).statusCode, 204);
  assert.equal((await request('POST')).statusCode, 405);
  assert.equal(upstream.mock.callCount(), 0);
});
