import {spanishModule} from './localized-module.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../src/services/apple-export.js',import.meta.url),'utf8');
const track={title:'Canción',artist:'José',album:'Disco'};
const playlist={title:'Sonexo',tracks:[track]};
const song=(id,albumName='Disco',artistName='José',name='Canción')=>({id,type:'songs',attributes:{name,artistName,albumName}});
function setup({catalog=[],search=()=>[],deny=false,postStatus=201,postURL}={}){
 const calls=[],events=[],config=[];
 let auth=0;
 const window={MusicKit:{
  configure:async options=>{config.push(options)},
  getInstance:()=>({authorize:async()=>{auth++;if(deny)throw Error('cancel');return 'listener'}})
 }};
 const fetch=async (url,options)=>{
  const {pathname,searchParams}=new URL(url);
  calls.push({url,pathname,searchParams,...options});
  let result,status=200;
  if(pathname==='/v1/me/storefront')result={data:[{id:'do'}]};
  else if(pathname==='/v1/catalog/do/songs')result={data:catalog};
  else if(pathname==='/v1/catalog/do/search')result={results:{songs:{data:search(searchParams.get('term'))}}};
  else if(pathname==='/v1/me/library/playlists'){
   status=postStatus;
   result={data:[{id:'p.stub',attributes:{url:postURL}}]};
  }else throw Error('Ruta inesperada');
  return {status,ok:status<300,json:async()=>result};
 };
 const api=spanishModule('window','fetch',source+'\nreturn appleExport')(window,fetch);
 const run=(list=playlist,token='developer')=>api.start(list,token,e=>events.push(e));
 return {api,run,calls,events,config,auth:()=>auth};
}
{
 const {run,api,config,calls,events,auth}=setup({
  catalog:[song('11','Otro','Otra voz'),song('12','Segundo','Artist','Second')],
  search:query=>query.startsWith('Canción')?[song('21','Otra edición'),song('22','Disco','Jose','Cancion')]:[song('99')],
  postURL:'https://untrusted.invalid/'
 });
 assert.equal(await api.prepare('developer'),true);
 assert.equal(auth(),0);
 const list={title:'  Lista similar  ',tracks:[
  {...track,appleId:'11'}, {...track,title:'Cancion'},
  {title:'Second',artist:'Artist',appleId:'12'},
  {title:'Sin resultado',artist:'Otro'}
 ]};
 await Promise.all([run(list),run(list)]);
 assert.equal(config.length,1);
 assert.equal(auth(),1);
 assert.equal(events.at(-1).status,'success');
 assert.match(events.at(-1).message,/2 canciones/);
 assert.match(events.at(-1).message,/2 de 4/);
 assert.equal(events.at(-1).url,undefined);
 for(const call of calls){
  assert.equal(new URL(call.url).origin,'https://api.music.apple.com');
  assert.equal(call.headers.Authorization,'Bearer developer');
  assert.equal(call.headers['Music-User-Token'],call.pathname.startsWith('/v1/me/')?'listener':undefined);
  assert.equal(call.redirect,'error');
  assert.equal(call.credentials,'omit');
 }
 assert.equal(calls.filter(c=>c.method==='POST').length,1);
 assert.equal(calls.filter(c=>c.pathname.endsWith('/search')).length,2);
 assert.equal(calls.at(-1).headers['Content-Type'],'application/json');
 assert.deepEqual(JSON.parse(calls.at(-1).body),{
  attributes:{name:'Lista similar',isPublic:false},
  relationships:{tracks:{data:[{type:'songs',id:'22'},{type:'songs',id:'12'}]}}
 });
}
for(const mode of ['cancel','empty','unconfigured','no-match']){
 const {run,calls,events}=setup({deny:mode==='cancel',search:()=>[song('33','Disco','Otro cantante')]});
 await run(mode==='empty'?{title:'Sin pistas',tracks:[]}:playlist,mode==='unconfigured'?'':'developer');
 assert.equal(events.at(-1).status,'error');
 assert(!calls.some(c=>c.method==='POST'));
}
for(const status of [401,403,429,500]){
 const {run,calls,events}=setup({search:()=>[song('4')],postStatus:status});
 await run();
 assert.equal(events.at(-1).status,'error');
 assert.equal(calls.filter(c=>c.method==='POST').length,1);
 if(status===500)assert.match(events.at(-1).message,/antes de repetir/);
}
console.log('Apple Music con respuestas simuladas. Autorización, catálogo regional, filtros, orden, privacidad y errores correctos.');
