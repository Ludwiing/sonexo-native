import assert from 'node:assert/strict';
import {test} from 'node:test';
import handler, {selectLyrics} from '../api/lyrics.js';

const song = {artist:'Grupo de prueba', title:'Pista única', album:'Álbum de prueba - Single'};
const match = {id:57, artistName:song.artist.toUpperCase(), trackName:'Pista unica',
  albumName:'Álbum de prueba', instrumental:false, plainLyrics:'Texto sintético 1'};
async function request(params, method='GET') {
  const res = {
    headers:{},
    setHeader(name,value) { this.headers[name.toLowerCase()] = value },
    end(body) { this.data = body && JSON.parse(body) }
  };
  const search = typeof params === 'string' ? params : new URLSearchParams(params);
  await handler({method,url:'/api/lyrics?'+search},res);
  return res;
}

test('El resultado conserva intérprete, título y edición y prefiere el disco correcto',async t=>{
  const fetch = t.mock.method(globalThis,'fetch',async ()=>Response.json([
    {...match,id:1,artistName:'Otro grupo'}, {...match,id:2,trackName:'Pista única (live)'},
    {...match,id:3,albumName:'Recopilación'}, match
  ]));
  const [response,head] = await Promise.all([request(song),request(song,'HEAD')]);
  assert.equal(response.statusCode,200);
  assert.deepEqual(response.data,{lyrics:match.plainLyrics,instrumental:false,source:'https://lrclib.net/api/get/57'});
  assert.equal(response.headers['cache-control'],'no-store');
  assert.equal(response.headers['access-control-allow-origin'],'*');
  assert.equal(head.statusCode,200);
  assert.equal(head.data,undefined);
  assert.equal(fetch.mock.callCount(),1);
  const [url,options] = fetch.mock.calls[0].arguments;
  const href = new URL(url);
  assert.equal(href.origin+href.pathname,'https://lrclib.net/api/search');
  assert.equal(href.searchParams.get('artist_name'),song.artist);
  assert.equal(href.searchParams.get('track_name'),song.title);
  assert.match(options.headers['User-Agent'],/Sonexo.*https:\/\/www\.sonexo\.app/);
  assert.equal(options.redirect,'error');
  assert(options.signal instanceof AbortSignal);
});

test('LRC sin letra plana devuelve texto sin metadatos ni marcas de tiempo',()=>{
  const syncedLyrics = '[ar:Prueba]\r\n[00:01.234][00:03.45] Texto A\r\n[01:10] <01:10.34>Texto B\n[01:12.01]';
  const row = {...match,plainLyrics:null,syncedLyrics};
  const result = selectLyrics([row],{artist:song.artist,title:song.title});
  assert.equal(result.lyrics,'Texto A\nTexto B');
  assert.equal(selectLyrics([{...row,syncedLyrics:'[00:01.12]'}],song),undefined);
  assert.deepEqual(selectLyrics([{...match,instrumental:true,plainLyrics:null}],song),
    {lyrics:'',instrumental:true,source:'https://lrclib.net/api/get/57'});
});

test('Conserva al invitado cuando el servicio lo incluye en el crédito de artista',()=>{
  const requested = {...song,title:song.title+' (feat. Solista)'};
  assert.equal(selectLyrics([match],requested),undefined);
  assert.equal(selectLyrics([{...match,artistName:song.artist+' & Solista'}],requested).lyrics,match.plainLyrics);
});

test('Un homónimo, un directo, un remix y un identificador no válido quedan fuera',async t=>{
  t.mock.method(globalThis,'fetch',async ()=>Response.json([
    {...match,artistName:'Otro intérprete'},{...match,trackName:'Pista única remix'},
    {...match,albumName:'Directo en vivo'}, {...match,id:'https://example.com'},
    {...match,plainLyrics:'x'.repeat(64001)}
  ]));
  assert.equal((await request(song)).statusCode,404);
});

test('Los datos de consulta no válidos y el preflight nunca se envían al proveedor',async t=>{
  const fetch = t.mock.method(globalThis,'fetch',async ()=>{throw Error()});
  for (const params of ['artist=a','title=t','artist=a&title=t&title=t','artist=a&title=t&url=invalid',
    {...song,title:'  '},{...song,album:'a'.repeat(257)},{...song,artist:'A\nB'}]) {
    assert.equal((await request(params)).statusCode,400);
  }
  assert.equal((await request(song,'POST')).statusCode,405);
  assert.equal((await request(song,'OPTIONS')).statusCode,204);
  assert.equal(fetch.mock.callCount(),0);
});

test('Un error de transporte no se interpreta como letra inexistente',async t=>{
  t.mock.method(globalThis,'fetch',async ()=>new Response('Error de red',{status:502}));
  assert.equal((await request(song)).statusCode,502);
});

test('Se respeta Retry-After para otras búsquedas de la misma instancia',async t=>{
  const fetch = t.mock.method(globalThis,'fetch',async ()=>new Response('',{status:429,headers:{'Retry-After':'12'}}));
  const first = await request(song), next = await request({...song,title:'Otra pista'});
  assert.equal(first.statusCode,429);
  assert(+first.headers['retry-after']>=12);
  assert.equal(next.statusCode,429);
  assert(+next.headers['retry-after']>=11);
  assert.equal(fetch.mock.callCount(),1);
});
