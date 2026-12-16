import assert from 'node:assert/strict';
import {test} from 'node:test';
import handler, {parseStreams} from '../api/streams.js';

const source = 'https://kworb.net/spotify/songs.html';
const title = '<title>Spotify Most Streamed Songs of All Time</title>';
const row = (name,streams,daily) =>
  '<tr><td class="text"><div>' + name + '</div></td><td>' + streams + '</td><td>' + daily + '</td></tr>';
const html = title + '<table><tr><td>Otra tabla</td></tr></table>' +
 '<table id="tracks"><thead><tr><th>Artist and Title</th><th>Streams</th><th>Daily</th></tr></thead><tbody>' +
 row('A &amp; B - Forever - Live', '1,111,222,333', '9,887,443') +
 row('<a>One-Two</a> - <a>Don&#39;t</a>', '5,567,456,321', '43,452') +
 row('No total - Unknown', '', '123,000') + row('Missing artist','1000','0') +
 row('Track - Error', '2,8,9', '70') + '</tbody></table>';
const tracks = [
  {artist:'One-Two', title:"Don't", streams:5567456321},
  {artist:'A & B', title:'Forever - Live', streams:1111222333},
];

test('Streams globales usa el acumulado histórico, conserva títulos y no inventa ceros', () => {
  const chart = parseStreams(html);
  assert.equal(chart.date,new Date().toISOString().slice(0,10));
  assert.equal(chart.source, source);
  assert.deepEqual(chart.tracks,tracks);
  assert.deepEqual(parseStreams(html.replace('<th>Streams</th>', '<th>Oculta</th>')
    .replace('<th>Daily</th>', '<th>Streams</th>')).tracks.map(t=>t.streams),[9887443,123000,43452,70]);
});

test('Los informes diarios, datos truncados o sin total no se presentan como históricos', () => {
  for (const invalid of [html.replace(title,'Spotify Daily Chart - Global'),html.replace('>Streams<','>Daily<'),html.split('</tbody>')[0]])
    assert.throws(()=>parseStreams(invalid));
});

async function request(method='GET', url='/api/streams') {
  const res = {
    headers:{},
    setHeader(name,value){ this.headers[name.toLowerCase()]=value; },
    end(body){ this.body=body && JSON.parse(body); },
  };
  await handler({method,url}, res);
  return res;
}

test('GET y HEAD comparten una sola descarga de la lista mundial con caché pública', async t => {
  const upstream = t.mock.method(globalThis,'fetch',()=>new Response(html));
  const [get,head] = await Promise.all([request(),request('HEAD')]);
  assert.equal(upstream.mock.callCount(),1);
  assert.equal(upstream.mock.calls[0].arguments[0],source);
  assert.ok(upstream.mock.calls[0].arguments[1].signal instanceof AbortSignal);
  assert.equal(get.statusCode,200);
  assert.deepEqual(get.body.tracks,tracks);
  assert.equal(get.headers['access-control-allow-origin'],'*');
  assert.match(get.headers['vercel-cdn-cache-control'],/s-maxage=21600/);
  assert.equal(head.body,undefined);
});

test('Un fallo deja al cliente distinguir la ausencia de datos y permite reintentar la consulta', async t => {
  const upstream=t.mock.method(globalThis,'fetch',()=>{throw Error('timeout')});
  for (const make of [()=>{throw Error('timeout')},()=>new Response(html,{status:429}),()=>new Response('No disponible')]){
    upstream.mock.mockImplementation(make);
    const res = await request();
    assert.equal(res.statusCode,503);
    assert.equal(res.headers['cache-control'],'no-store');
    assert.ok(res.body.error && !res.body.tracks);
  }
  assert.equal((await request('HEAD')).body,undefined);
  upstream.mock.mockImplementation(()=>new Response(html));
  assert.equal((await request()).statusCode,200);
});

test('No consulta la lista histórica para otros métodos', async t => {
  const upstream=t.mock.method(globalThis,'fetch',()=>{throw Error()});
  assert.equal((await request('POST')).statusCode,405);
  assert.equal((await request('OPTIONS')).statusCode,204);
  assert.equal(upstream.mock.callCount(),0);
});

const id='4q3ewBCX7sLwd24euuV69X';
const artistChart = '<title>Bad Bunny - Spotify Top Songs</title><p>Last updated: <b>2026/12/13</b></p>'+
 '<table><tr><th></th><th>Total</th><th>As lead</th></tr>'+row('Streams','134,031,229,335','87,332,676,632')+'</table>'+
 '<table><tr><th>Song Title</th><th>Streams</th><th>Daily</th></tr>'+
 row('<a href="https://open.spotify.com/track/one">DÁKITI</a>','2,617,078,564','624,175')+
 row('* <a href="https://open.spotify.com/track/two">LA CANCI&#211;N</a>','2,808,772,516','1,162,394')+
 row('*','44','8')+'</table>';
const report={
  source:'https://kworb.net/spotify/artist/'+id+'_songs.html',
  date:'2026-12-13',
  tracks:[
    {artist:'Bad Bunny',title:'LA CANCIÓN',streams:2808772516},
    {artist:'Bad Bunny',title:'DÁKITI',streams:2617078564},
  ]
};
test('El informe por artista conserva fecha publicada y títulos de colaboraciones',()=>{
  assert.deepEqual(parseStreams(artistChart,id),report);
  for (const invalid of [html,artistChart.replace('Bad Bunny','Aventura'),artistChart.replace('Song Title','Album Title'),artistChart.replace('Last updated',''),
    artistChart.replace('2026/12/13','2026/02/30'),artistChart.replace('Spotify Top Songs','Spotify Top Albums')])
    assert.throws(()=>parseStreams(invalid,id));
  assert.throws(()=>parseStreams(artistChart));
});
test('Solo los identificadores de artista verificados pueden originar una consulta',async t=>{
  const upstream=t.mock.method(globalThis,'fetch',()=>{throw Error()});
  for(const value of ['',id+'&artist='+id,'../../etc','https%3A%2F%2Fexample.org', 'X'.repeat(22)]){
    const res=await request('GET','/api/streams?artist='+value);
    assert.equal(res.statusCode,400);
    assert.equal(res.headers['cache-control'],'no-store');
  }
  assert.equal(upstream.mock.callCount(),0);
});
test('Las peticiones simultáneas se agrupan por artista sin mezclar la tabla mundial',async t=>{
  const upstream=t.mock.method(globalThis,'fetch',url=>new Response(url===source?html:artistChart));
  const url='/api/streams?artist='+id;
  const [a,head,global]=await Promise.all([request('GET',url),request('HEAD',url),request()]);
  assert.equal(upstream.mock.callCount(),2);
  assert.equal(upstream.mock.calls[0].arguments[0],report.source);
  assert.deepEqual(a.body,report);
  assert.equal(head.statusCode,200);
  assert.equal(head.body,undefined);
  assert.deepEqual(global.body.tracks,tracks);
  assert.match(a.headers['vercel-cdn-cache-control'],/s-maxage=21600/);
  upstream.mock.mockImplementation(()=>new Response(html));
  const missing=await request('GET',url);
  assert.equal(missing.statusCode,503);
  assert.equal(missing.headers['cache-control'],'no-store');
});

test('Extract only public Spotify IDs from lead tracks in stream reports',()=>{
 const track='05KOgYg8PGeJyyWBPi5ja8';
 const links=artistChart.replace('/track/one','/track/'+track).replace('/track/two','/track/'+track);
 const parsed=parseStreams(links,id);
 assert.equal(parsed.tracks[1].spotifyTrack,track);
 assert.equal(parsed.tracks[0].spotifyTrack,undefined);
 assert.equal(parseStreams(links.replace('open.spotify.com','another.example'),id).tracks[1].spotifyTrack,undefined);
 const global=html.replace('<a>One-Two</a> - <a>', '<a>One-Two</a> - <a href="track/'+track+'.html">');
 assert.equal(parseStreams(global).tracks[0].spotifyTrack,track);
});
