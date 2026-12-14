import test from 'node:test';
import assert from 'node:assert/strict';
import {galaxyHandler} from '../server/galaxy-links.js';

const sample=[['901','Arkangel','Thornhill','Heroine',2022,'',0,['metalcore']],
 [[['341','B'],900,false,true,['style','genre'],true]]];
function server(){
 const records=new Map();
 let writes=0;
 const run=galaxyHandler({load:id=>records.get(id),create:(id,json)=>{writes++;records.set(id,json)}});
 async function call(method,body,id,headers={}){
  const res={setHeader(k,v){this[k]=v},end(json){this.json=JSON.parse(json)}};
  await run({method,body,query:{id},headers:{'content-type':'application/json',...headers}},res);
  return res;
 }
 return {call,writes:()=>writes,records};
}
test('Un mismo mapa genera un enlace corto estable y recuperable sin perfil',async()=>{
 const {call,writes,records}=server();
 const post=await call('POST',sample);
 assert.equal(post.statusCode,200);
 const {id}=post.json;
 assert.match(id,/^g[A-Za-z0-9_-]{12}$/);
 assert.equal((await call('POST',sample)).json.id,id);
 assert.equal(writes(),1);
 const response=await call('GET',null,id);
 assert.deepEqual(response.json.data,sample);
 assert.match(response['Cache-Control'],/immutable/);
 records.set(id,JSON.stringify([sample[0],[]]));
 assert.equal((await call('GET',null,id)).statusCode,404);
});
test('Los enlaces rechazan campos privados, esquemas ajenos y escrituras cruzadas',async()=>{
 const {call,writes}=server();
 for(const data of [{title:'Personal',data:sample},[...sample,'private'],[sample[0],Array(10).fill(sample[1][0])],[[...sample[0].slice(0,5),'bad.example/path',0,[]],[]]]){
  assert.equal((await call('POST',data)).statusCode,400);
 }
 assert.equal((await call('POST',sample,null,{'sec-fetch-site':'cross-site'})).statusCode,403);
 assert.equal((await call('GET',null,'../../accounts')).statusCode,400);
 assert.equal((await call('GET',null,'g123456789012')).statusCode,404);
 assert.equal(writes(),0);
});
