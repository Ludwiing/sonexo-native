import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import artists from '../api/artists.js';

async function get(query,method='GET'){
 const res={headers:{},setHeader(k,v){this.headers[k]=v},end(body){this.data=body&&JSON.parse(body)}};
 await artists({url:'/api/artists?'+query,method},res);
 return res;
}
const spotify='https://i.scdn.co/image/'+ 'a'.repeat(40);
const apple='https://is1-ssl.mzstatic.com/image/thumb/AMCArtistImages123/v4/aa/bb/img.jpg/';
const deezer='https://cdn-images.dzcdn.net/images/artist/'+'b'.repeat(32)+'/250x250-000000-80-0-0.jpg';

test('Separa consultas de fotos de Billboard y rechaza parámetros inesperados',async t=>{
 const calls=t.mock.method(globalThis,'fetch',async()=>new Response(''));
 for(const query of ['portrait=','portrait=A&portrait=B','portrait=A&appleId=0','portrait=A&url=x','portrait=Bad%00Name'])
  assert.equal((await get(query)).statusCode,400);
 assert.equal(calls.mock.callCount(),0);
});
test('Consulta solo el perfil de Spotify conocido y comparte consultas simultáneas',async t=>{
 const calls=t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(new URL(url).searchParams.get('url'),'https://open.spotify.com/artist/5INjqkS1o8h1imAzPqGZBb');
  return Response.json({title:'Tame Impala',thumbnail_url:spotify});
 });
 const [a,b]=await Promise.all([get('portrait=Tame+Impala'),get('portrait=tame+impala')]);
 assert.equal(a.data.image,spotify);
 assert.equal(b.data.source,'Spotify');
 assert.equal((await get('portrait=Tame+Impala','HEAD')).data,undefined);
 assert.equal(calls.mock.callCount(),1);
 assert.match(a.headers['Vercel-CDN-Cache-Control'],/43200/);
});
test('Usa Apple Music con nombre confirmado y recorte cuadrado',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url,'https://music.apple.com/us/artist/123');
  return new Response('<head><meta property="og:title" content="A &amp; B - Apple Music">'+
   '<meta content="'+apple+'1200x630cw.png" property="og:image"></head>');
 });
 const result=await get('portrait=A+%26+B&appleId=123');
 assert.equal(result.data.image,apple+'400x400bb.jpg');
 assert.equal(result.data.source,'Apple Music');
});
test('Descarta otro artista, portadas de discos y servidores de imágenes desconocidos',async t=>{
 const fake={name:'Grupo Uno',id:42,picture_medium:deezer};
 t.mock.method(globalThis,'fetch',async url=>url.includes('music.apple.com')?
  new Response('<meta property="og:title" content="Grupo Dos"><meta property="og:image" content="'+apple+'large.jpg">'):
  Response.json({data:[{...fake,name:'Grupo Uno Jr.'},fake]}));
 assert.equal((await get('portrait=Grupo+Uno&appleId=456')).data.image,deezer);
});
test('No asigna una foto al azar a homónimos y conserva una caché negativa corta',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.includes('itunes.apple.com'))return Response.json({results:[]});
  const name=new URL(url).searchParams.get('q');
  const row={id:2,name,picture_medium:deezer};
  return Response.json({data:name==='Doble'?[row,{...row,id:3}]:
   [{...row,picture_medium:name==='Disco'?deezer.replace('/artist/','/cover/'):deezer.replace('dzcdn.net','dzcdn.net.invalid')}]});
 });
 for(const name of ['Doble','Disco','Sitio']){
  const result=await get('portrait='+name);
  assert.equal(result.data.image,null);
  assert.match(result.headers['Vercel-CDN-Cache-Control'],/900/);
 }
});
test('La carga diferida reutiliza retratos sin modificar imágenes de pistas o álbumes',async()=>{
 const read=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
 const waiting=[],calls=[],images=[],tasks=[];
 const {picture,loadArt,artistPortraits}=runInNewContext([read('shared/ui.js'),read('shared/artwork.js'),
  '({picture,loadArt,artistPortraits})'].join('\n'),{
   albums:[],navigator:{onLine:true},URLSearchParams,document:{createElement:()=>({})},
   IntersectionObserver:class{constructor(cb){waiting.push(cb)}observe(){}unobserve(){}},
   jsonGet:url=>{calls.push(url);return new Promise(resolve=>tasks.push(resolve))}
  });
 const album={title:'Sencillo',id:'42',artist:'Artista',storeArtist:9};
 assert.match(picture(album),/data-art="42"/);
 assert.doesNotMatch(picture(album,'Invitado'),/data-apple-artist/);
 assert.match(picture(album,'Artista'),/data-apple-artist="9"/);
 assert.doesNotMatch(picture(album,'<img>'),/<img>/);
 const nodes=['Uno','Uno','Dos','Tres','Cuatro'].map(portrait=>({
  dataset:{portrait},isConnected:true,closest:()=>null,querySelector:()=>null,append:img=>images.push(img)
 }));
 loadArt({querySelectorAll:()=>nodes});
 assert.equal(calls.length,0);
 assert.equal(waiting.length,1);
 waiting[0](nodes.map(target=>({target,isIntersecting:true})));
 assert.equal(calls.length,3);
 nodes[1].isConnected=false;
 tasks[0]({image:spotify,source:'Spotify'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(images.length,1);
 assert.equal(calls.length,4);
 assert.equal(artistPortraits.source('Uno'),spotify);
 assert.equal(album.cover,undefined);
 images[0].onload();
 assert.equal(nodes[0].dataset.provider,'Spotify');
 for(const finish of tasks)finish({image:null});
});

test('Artist tiles try the latest album and then earlier covers without changing the portrait source',async()=>{
 const read=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
 const albums=JSON.parse(read('data/catalog.json'));
 const covers=albums.filter(a=>a.artist==='Bad Bunny').sort((a,b)=>b.year-a.year);
 for(const mode of ['missing','broken','offline']){
  let img;
  const node={dataset:{portrait:'BAD BUNNY'},isConnected:true,closest:()=>null,
   querySelector:()=>img,append:image=>{img=image}};
  const {loadArt,artistPortraits}=runInNewContext([read('shared/ui.js'),read('shared/artwork.js'),
   '({loadArt,artistPortraits})'].join('\n'),{
   albums,unique:arr=>[...new Set(arr)],navigator:{onLine:mode!=='offline'},URLSearchParams,queueMicrotask,
   document:{createElement:()=>({remove(){img=null}})},
   jsonGet:async()=>({image:mode==='broken'?spotify:null})
  });
  loadArt({querySelectorAll:()=>[node]});
  await new Promise(resolve=>setImmediate(resolve));
  if(mode==='broken'){assert.equal(img.src,spotify);img.onerror()}
  assert.equal(img.src,covers[0].cover);
  img.onerror();
  assert.equal(img.src,covers[1].cover);
  img.onload();
  assert.equal(img.className,'ready');
  assert.equal(node.dataset.provider,undefined);
  assert.ok(!artistPortraits.source('Bad Bunny'));
 }
});
