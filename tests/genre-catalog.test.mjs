import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/search.js';

async function request(query){
 const res={headers:{},setHeader(k,v){this.headers[k]=v},end(body){this.data=JSON.parse(body)}};
 await handler({method:'GET',url:'/api/search?'+query},res);
 return res;
}
const id='59a50951-505a-476e-9c98-257c8eeff1ba',release='4d327f92-e310-4b97-9a30-c06583b30a2e';
const song={recording:{name:'Arena'},artist:{name:'Luna'},release:{name:'Mar',mbid:release,year:2025}};
const chart={'im:name':{label:'Sur'},'im:artist':{label:'Caribe'},id:{attributes:{'im:id':'2211'}},
 'im:collection':{'im:name':{label:'En vivo'},link:{attributes:{href:'https://music.apple.com/us/album/en-vivo/98999?uo=2'}}},
 'im:image':[{label:'https://example.com/cover.jpg'}]};

test('Jazz combina la lista de iTunes y la selección de ListenBrainz en un solo lote compartido',async t=>{
 const urls=[];
 t.mock.method(globalThis,'fetch',async(path,options)=>{
  const url=new URL(path);
  urls.push(url);
  assert(options.signal instanceof AbortSignal);
  assert.equal(options.redirect,'error');
  if(url.hostname==='itunes.apple.com'){
   assert.match(url.pathname,/topsongs\/limit=100\/genre=11\/json/);
   return Response.json({feed:{id:{label:path},entry:[chart,{}]}});
  }
  assert.equal(url.hostname,'api.listenbrainz.org');
  if(url.pathname==='/1/lb-radio/tags'){
   assert.deepEqual(url.searchParams.getAll('tag'),['jazz']);
   return Response.json([id,id,'unrelated'].map(recording_mbid=>({recording_mbid})));
  }
  assert.equal(url.pathname,'/1/metadata/recording/');
  assert.equal(url.searchParams.get('recording_mbids'),id);
  assert.equal(url.searchParams.get('inc'),'artist release');
  return Response.json({[id]:song,[release]:song});
 });
 const [a,b]=await Promise.all([request('genre=Jazz'),request('genre=jazz')]);
 assert.equal(a.statusCode,200);
 assert.deepEqual(a.data,b.data);
 assert.deepEqual(a.data.results.map(t=>t.source),['apple','lb']);
 assert.equal(a.data.results[0].collectionId,98999);
 assert.equal(a.data.results[0].artworkUrl100,'');
 assert.equal(a.data.results[1].title,'Arena');
 assert.equal(a.data.results[1].release,release);
 assert.equal(urls.length,3);
 assert.match(a.headers['Vercel-CDN-Cache-Control'],/s-maxage=900/);
});

test('Post-rock no hereda la lista de Rock ni canciones que solo coinciden por título',async t=>{
 const base={kind:'song',artistName:'Brisa',trackName:'Post-rock',collectionName:'Este',trackId:123,collectionId:345};
 t.mock.method(globalThis,'fetch',async path=>{
  const u=new URL(path);
  if(u.hostname==='api.listenbrainz.org')return new Response(null,{status:503});
  assert.equal(u.pathname,'/search');
  assert.equal(u.searchParams.get('attribute'),'genreIndex');
  assert.equal(u.searchParams.get('term'),'post-rock');
  return Response.json({results:['Rock','Post-Rock','Metal'].map(primaryGenreName=>({...base,primaryGenreName}))});
 });
 const res=await request('genre=post-rock');
 assert.equal(res.data.partial,true);
 assert.equal(res.headers['Cache-Control'],'no-store');
 assert.deepEqual(res.data.results.map(r=>r.primaryGenreName),['Post-Rock']);
});

test('Los alias de Dembow dominicano no incluyen toda la familia urbana y se limita la petición',async t=>{
 const urls=[];
 t.mock.method(globalThis,'fetch',async path=>{
  urls.push(new URL(path));
  return new Response(null,{status:429});
 });
 for(const query of ['genre=', 'genre=a&genre=b','genre=rock&term=a','genre=%0A','genre='+'a'.repeat(65)])
  assert.equal((await request(query)).statusCode,400);
 assert.equal(urls.length,0);
 assert.equal((await request('genre=Dominican+dembow')).statusCode,502);
 assert.equal(urls.length,2);
 assert.deepEqual(urls.find(u=>u.hostname==='api.listenbrainz.org').searchParams.getAll('tag'),['dominican dembow','dembow']);
});
