import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import sharp from 'sharp';
import {compile} from '../build.mjs';
import {galaxyHandler} from '../server/galaxy-links.js';
import {galaxyImage} from '../server/galaxy-image.js';
import {galaxyLayout} from '../src/features/library/galaxy-layout.js';

const home=compile()['index.html'];
const root=['901','For Now','Thornhill','Album',2025,'is1-ssl.mzstatic.com/image/thumb/test/400x400bb.jpg',123,['metal']];
const related=['1499385848','Blinding Lights'];
const data=[root,[[related,14000,false,true,['style'],true]]];
const card={points:[[120,76],[190,45]],lead:1,color:'#fa2848'};
function setup(){
 const db=new Map();
 const run=galaxyHandler({load:id=>db.get(id),create:(id,raw)=>db.set(id,raw)},()=>home);
 return async (query={},body,method=body?'POST':'GET')=>{
  const res={setHeader(k,v){this[k]=v},end(v){this.body=v}};
  await run({method,headers:{'content-type':'application/json'},query,body},res);
  if(res['Content-Type'].startsWith('application/json'))res.json=JSON.parse(res.body);
  return res;
 };
}

test('A copied link carries the song, artist and public JPEG before JavaScript runs',async()=>{
 const call=setup();
 const {id}=(await call({},{data,card})).json;
 assert.equal((await call({},{data,card})).json.id,id);
 const page=await call({page:id});
 assert.equal(page.statusCode,200);
 assert.match(page['Content-Type'],/text\/html/);
 assert.equal((await call({page:id},null,'HEAD')).body,undefined);
 assert.match(page.body,/<title>For Now's Galaxy<\/title>/);
 assert.match(page.body,/property="og:title" content="For Now's Galaxy"/);
 assert.match(page.body,/property="og:description" content="Thornhill · /);
 assert.match(page.body,/name="twitter:card" content="summary_large_image"/);
 const url='https://www.sonexo.app/'+id;
 assert.ok(page.body.includes('rel="canonical" href="'+url+'"'));
 assert.ok(page.body.includes('property="og:url" content="'+url+'"'));
 assert.ok(page.body.includes('property="og:image" content="'+url+'/preview.jpg"'));
 assert.equal(page.body.match(/property="og:image"/g).length,1);
 assert.match(page.body,/sonexo\.js\?v=[a-f0-9]{12}/);
 assert.deepEqual(JSON.parse(page.body.match(/id="sharedGalaxy"[^>]*>(.*?)<\/script>/s)[1]),data);
 assert.deepEqual((await call({id})).json,{data});
 assert.notEqual((await call({},{data,card:{...card,lead:0}})).json.id,id);
});

test('Legacy maps get a default orbit and missing links keep the app retry screen',async()=>{
 const call=setup();
 const original=[related,[]];
 const {id}=(await call({},original)).json;
 const page=await call({page:id});
 assert.match(page.body,/Blinding Lights's Galaxy/);
 assert.match(page.body,/The Weeknd · /);
 assert.equal((await call({image:'g123456789012'})).statusCode,404);
 assert.equal((await call({page:'g123456789012'})).body,home);
 assert.equal((await call({page:'../../profiles'})).statusCode,400);
 const plain=(await call({},[['t','For Now','Thornhill','',0,'',0,[]],[]])).json.id;
 const image=await call({image:plain});
 assert.equal(image['Content-Type'],'image/jpeg');
 assert.equal(image['Content-Length'],image.body.length);
 assert.equal((await sharp(image.body).metadata()).format,'jpeg');
});

test('No private fields, arbitrary images or out-of-range geometry can enter a public link',async()=>{
 const call=setup();
 for(const extra of [{title:'Mine'},{color:'url(fake)'},{lead:2},{points:[[120,76]]},
   {points:[[120,76],[222,300]]},{points:[[121,76],[22,40]]},{image:'data:image/png'}]){
  assert.equal((await call({},{data,card:{...card,...extra}})).statusCode,400);
 }
 assert.equal((await call({},{data,card,profile:'account'})).statusCode,400);
 const strange=structuredClone(data);
 strange[0][1]='A $& "</script><b> & <x>';
 const {id}=(await call({},{data:strange,card})).json;
 const {body}=await call({page:id});
 assert.ok(body.includes('A $&amp; &quot;&lt;/script&gt;&lt;b&gt; &amp; &lt;x&gt;'));
 assert.ok(!body.includes('</script><b>'));
 assert.deepEqual(JSON.parse(body.match(/id="sharedGalaxy"[^>]*>(.*?)<\/script>/s)[1]),strange);
});

test('The panel and JPEG use the same centers and missing covers retain the orbit',async()=>{
 const art=await sharp({create:{width:32,height:32,channels:3,background:'#00e4ff'}}).png().toBuffer();
 assert.deepEqual(galaxyLayout(data,card),{points:card.points,lead:1});
 const calls=[];
 const {jpeg,complete}=await galaxyImage(data,card,async (url,options)=>{
  calls.push({url,options});
  return new Response(art);
 });
 assert.ok(complete);
 assert.equal(calls.length,2);
 assert.ok(calls.every(c=>c.options.redirect==='error'));
 assert.ok(calls[0].url.endsWith('/300x300bb.jpg'));
 const {data:pixels,info}=await sharp(jpeg).raw().toBuffer({resolveWithObject:true});
 assert.equal(info.width,1200);
 assert.equal(info.height,760);
 for(const [x,y] of card.points){
  const offset=(y*5*1200+x*5)*3;
  assert.ok(pixels[offset]<10&&pixels[offset+1]>210&&pixels[offset+2]>240);
 }
 const fallback=await galaxyImage(data,undefined,async()=>{throw Error('Offline')});
 assert.equal(fallback.complete,false);
 assert.equal((await sharp(fallback.jpeg).metadata()).width,1200);
 const routes=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url))).rewrites;
 assert.ok(routes.some(r=>r.destination==='/api/galaxy?page=:galaxy'));
 assert.ok(routes.some(r=>r.destination==='/api/galaxy?image=:galaxy'));
});
