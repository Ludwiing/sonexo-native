import {test} from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/story-audio.js';

const song={artist:'Sonexo',title:'Helios',album:'Helios'};
const byKevin={artist:'Kevin MacLeod',title:'Monkeys Spinning Monkeys'};
const url='https://sounds.public.blob.vercel-storage.com/helios.m4a';
const mp3=Buffer.from('ID3 encoded fixture');
async function request(params,method='GET'){
 const res={headers:{},setHeader(k,v){this.headers[k]=v},end(data){this.body=data}};
 const query=typeof params==='string'?params:new URLSearchParams(params);
 await handler({url:'/api/story-audio?'+query,method},res);
 return res;
}
function catalog(t,rows){
 const previous=process.env.SONEXO_STORY_CLIPS;
 process.env.SONEXO_STORY_CLIPS=JSON.stringify(rows);
 t.after(()=>{
  if(previous===undefined)delete process.env.SONEXO_STORY_CLIPS;
  else process.env.SONEXO_STORY_CLIPS=previous;
 });
}

test('La canción y la versión deben coincidir exactamente. La URL queda en el servidor',async t=>{
 catalog(t,[{...song,url}]);
 const upstream=t.mock.method(globalThis,'fetch',async()=>new Response('clip'));
 for(const change of [{artist:'Otro'},{title:'Helios (Live)'},{album:'Remix'},{album:''},{title:'Hélios'}]){
  const res=await request({...song,...change});
  assert.equal(res.statusCode,204);
  assert.equal(res.body,undefined);
 }
 assert.equal(upstream.mock.callCount(),0);
 const response=await request({...song,title:'  HELIOS  '});
 assert.equal(response.statusCode,200);
 assert.equal(response.body.toString(),'clip');
 assert.equal(response.headers['Content-Type'],'audio/mp4');
 assert.equal(response.headers['X-Sonexo-Credit'],undefined);
 assert.equal(response.headers['Cache-Control'],'no-store');
 const [endpoint,options]=upstream.mock.calls[0].arguments;
 assert.equal(endpoint,url);
 assert.equal(options.redirect,'error');
 assert(options.signal instanceof AbortSignal);
 assert.equal((await request(song,'HEAD')).body,undefined);
});

test('No se admiten URL de peticiones ni de servicios de preescucha',async t=>{
 const upstream=t.mock.method(globalThis,'fetch',()=>{throw Error()});
 const unsafe=['http://sonexo.app/x.mp3','https://localhost/a.mp3','https://sonexo.app:8443/a.mp3',
  'https://u@sonexo.app/a.mp3','https://sonexo.app.attacker.example/a.mp3','https://itunes.apple.com/x.m4a',
  'https://audio.mzstatic.com/x.m4a','https://youtube.com/x.mp3','https://p.scdn.co/a.mp3'];
 catalog(t,unsafe.map((url,i)=>({...song,title:'song'+i,url})));
 for(const [i] of unsafe.entries())assert.equal((await request({...song,title:'song'+i})).statusCode,502);
 for(const q of ['artist=a&title=b&title=c','artist=a&title=%00','artist=a&title=x&url='+url,'artist=','title=x']){
  assert.equal((await request(q)).statusCode,400);
 }
 assert.equal((await request(song,'POST')).statusCode,405);
 assert.equal(upstream.mock.callCount(),0);
});

test('Incompetech entrega una muestra acotada, con crédito que se conserva ante el fallo del origen',async t=>{
 const upstream=t.mock.method(globalThis,'fetch',async (endpoint,opts)=>{
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.Range,'bytes=0-1048575');
  if(endpoint.startsWith('https://incompetech.com/'))return new Response('blocked',{status:503});
  return new Response(Buffer.concat([mp3,Buffer.alloc(2*1024*1024)]));
 });
 const res=await request(byKevin);
 assert.equal(res.statusCode,200);
 assert.equal(res.headers['Content-Type'],'audio/mpeg');
 assert.equal(res.headers['X-Sonexo-Credit'],'incompetech');
 assert.equal(res.body.length,1024*1024);
 assert.match(upstream.mock.calls[0].arguments[0],/Monkeys%20Spinning%20Monkeys\.mp3$/);
 assert.match(upstream.mock.calls[1].arguments[0],/^https:\/\/upload\.wikimedia\.org\/.*USUAN1400011/);
});

test('El catálogo original se consulta una sola vez y no acepta otros intérpretes, duplicados ni rutas externas',async t=>{
 catalog(t,[]);
 const upstream=t.mock.method(globalThis,'fetch',async endpoint=>{
  if(endpoint.endsWith('pieces.json'))return Response.json([
   {title:'Porcentaje',filename:'100% original.mp3'},
   {title:'Luna',filename:'Luna%201.mp3'},{title:'Ambigua',filename:'A.mp3'},{title:'Ambigua',filename:'B.mp3'},
   {title:'Exterior',filename:'https://example.com/song.mp3'}
  ]);
  return new Response(mp3,{status:206});
 });
 assert.equal((await request({...byKevin,artist:'Kevin MacLeod Cover'})).statusCode,204);
 assert.equal(upstream.mock.callCount(),0);
 for(const title of ['Luna (Live)','Ambigua','Exterior'])assert.equal((await request({...byKevin,title})).statusCode,204);
 const res=await request({...byKevin,title:'Luna'});
 assert.deepEqual(res.body,mp3);
 assert.equal(upstream.mock.callCount(),2);
 assert.equal(upstream.mock.calls[1].arguments[0],'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Luna%201.mp3');
});

test('El proveedor no filtra URL, archivos vacíos ni respuestas demasiado grandes al cliente',async t=>{
 catalog(t,[{...song,url}]);
 for(const response of [new Response(''),new Response(Buffer.alloc(4194305)),new Response(url,{status:403})]){
  const mock=t.mock.method(globalThis,'fetch',async()=>response);
  const res=await request(song);
  assert.equal(res.statusCode,502);
  assert.deepEqual(JSON.parse(res.body),{error:'audio_unavailable'});
  mock.mock.restore();
 }
});
