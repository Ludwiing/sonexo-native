import {test} from 'node:test';
import assert from 'node:assert/strict';

const mbid='d8814d65-e53a-4f81-9bcf-cbb2bb134214',video='abcdefgh_12';
const title='Do I Wanna Know?',artist='Arctic Monkeys';
const query='?'+new URLSearchParams({title,artist}),direct=query+'&mbid='+mbid;
const row={id:mbid,title,'artist-credit':[{name:artist}],video:true};
const rel=(resource,props={})=>({type:'free streaming',url:{resource},...props});
const item=(name,channel='ArcticMonkeysVEVO',id=video)=>({
  id:{videoId:id},snippet:{title:name,channelTitle:channel,liveBroadcastContent:'none'}
});
let version=0;
async function mock(t,replies=[],key='') {
  const before=process.env.SONEXO_YOUTUBE_API_KEY;
  process.env.SONEXO_YOUTUBE_API_KEY=key;
  t.after(()=>{
    if (before===undefined) delete process.env.SONEXO_YOUTUBE_API_KEY;
    else process.env.SONEXO_YOUTUBE_API_KEY=before;
  });
  const {default:handler}=await import('../api/youtube.js?case='+ ++version);
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push({url:new URL(url),options,time:Date.now()});
    const data=replies.shift();
    if (data instanceof Error) throw data;
    return Response.json(data || {});
  });
  async function get(params=query,method='GET',headers={}) {
    const output={headers:{},setHeader(k,v){this.headers[k]=v},end(body){this.data=JSON.parse(body)}};
    await handler({method,url:'/api/youtube'+params,headers},output);
    return output;
  }
  return {calls,get};
}

test('YouTube rechaza entradas no válidas y no hace consultas externas',async t=>{
  const {calls,get}=await mock(t);
  for (const suffix of ['?artist=ACDC','?artist=&title=Song',query+'&artist=x',query+'&mbid=x',
    query+'&key=xx','?artist=x&title=%00',query+'&other=1','?artist=a&title='+'z'.repeat(201)]) {
    assert.equal((await get(suffix)).statusCode,400);
  }
  assert.equal((await get(query,'POST')).statusCode,405);
  assert.equal((await get(query,'GET',{'sec-fetch-site':'cross-site'})).statusCode,403);
  assert.equal(calls.length,0);
});
test('Un MBID permite un vínculo exacto, comparte solicitudes y nunca devuelve la URL',async t=>{
  const links=[rel('https://youtube.com.evil.test/watch?v='+video),
    rel('https://youtu.be/abcdefgh_13',{ended:true}),rel('https://www.youtube.com/watch?v=abcdefgh_14',{type:'other'}),
    rel('https://music.youtube.com/watch?v='+video+'&list=123')];
  const {calls,get}=await mock(t,[{...row,relations:links}]);
  const results=await Promise.all([get(direct),get(direct)]);
  for (const response of [...results,await get(direct)]) assert.deepEqual(response.data,{id:video});
  assert.equal(calls.length,1);
  const {url,options}=calls[0];
  assert.equal(url.pathname,'/ws/2/recording/'+mbid);
  assert.equal(url.searchParams.get('inc'),'artist-credits url-rels');
  assert.match(options.headers['User-Agent'],/sonexo.app/);
});
test('Sin clave busca el videoclip en MusicBrainz y valida el crédito al consultar sus vínculos',async t=>{
  const {get,calls}=await mock(t,[{recordings:[row]},{
    ...row,'artist-credit':[{name:'Otra banda'}],relations:[rel('https://youtu.be/'+video)]}]);
  assert.deepEqual((await get()).data,{id:null});
  assert.equal(calls.length,2);
  assert.match(calls[0].url.searchParams.get('query'),/video:true/);
  assert.ok(calls[1].time-calls[0].time>=1000);
});
test('La búsqueda oficial exige la canción, el canal del artista y un video insertable',async t=>{
  const {get,calls}=await mock(t,[{recordings:[]},{items:[
    item(title,'Otra banda','abcdefg-123'),item(title+' (Live at Glastonbury)',artist,'abcdefg-124'),
    item(title+' (Remix)',artist,'abcdefg-125'),item(title+' (Cover)',artist,'abcdefg-126'),
    item(title,artist,'not-an-id'),item(artist+' – '+title+' (Official Video)')]}],'dummy-key');
  const out=await get();
  assert.deepEqual(out.data,{id:video});
  assert.ok(!JSON.stringify(out).includes('dummy-key'));
  const {url,options}=calls[1];
  assert.equal(url.hostname,'www.googleapis.com');
  assert.ok(!url.href.includes('dummy-key'));
  assert.equal(url.searchParams.get('videoEmbeddable'),'true');
  assert.equal(url.searchParams.get('videoSyndicated'),'true');
  assert.equal(url.searchParams.get('videoCategoryId'),'10');
  assert.equal(options.headers['X-Goog-Api-Key'],'dummy-key');
  assert.equal(options.redirect,'error');
});
test('No filtra errores de los proveedores ni agota la cuota durante una ráfaga',async t=>{
  const {get,calls}=await mock(t,[new Error('dummy-key'),new Error('dummy-key')],'dummy-key');
  const out=await get();
  assert.deepEqual(out.data,{id:null});
  assert.ok(!JSON.stringify(out).includes('dummy-key'));
  await get();
  assert.equal(calls.length,2);
});
test('Las peticiones concurrentes tienen presupuesto por fuente y por instancia',async t=>{
  const {get,calls}=await mock(t,[],'dummy-key');
  const results=await Promise.all(Array.from({length:15},(_,i)=>get(query+i)));
  assert.ok(results.every(r=>r.data.id===null));
  assert.equal(calls.filter(c=>c.url.hostname==='www.googleapis.com').length,8);
  assert.equal(calls.filter(c=>c.url.hostname==='musicbrainz.org').length,2);
});
