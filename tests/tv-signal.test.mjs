import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withTvSignal,localSignals} from '../server/tv-signal.js';

const key='0fa7'.repeat(16),data='Jd-aQ0_A'.repeat(12);
const put={action:'put',key,data},read={action:'read',key},remove={action:'remove',key};
function setup(cache=localSignals()){
 let time=0;
 const api=withTvSignal((req,res)=>res.end('{"galaxy":true}'),cache,{now:()=>time});
 async function call(body,headers={},config={}){
  const res={setHeader(k,v){this[k]=v},end(json){this.json=JSON.parse(json)}};
  await api({method:'POST',url:'/api/galaxy?tv=1',body,
   headers:{'content-type':'application/json',host:'sonexo.app',origin:'https://sonexo.app',...headers},...config},res);
  return res;
 }
 return {call,tick:ms=>time+=ms};
}

test('La señal de TV es independiente de los mapas y expira a los tres minutos',async()=>{
 const {call,tick}=setup();
 assert.deepEqual((await call(null,{},{url:'/api/galaxy'})).json,{galaxy:true});
 assert.deepEqual((await call(read)).json,{data:null});
 assert.equal((await call(put)).statusCode,200);
 assert.equal((await call({...put,data:data+'v'})).statusCode,409);
 tick(179999);
 const reply=await call(JSON.stringify(read));
 assert.deepEqual(reply.json,{data});
 assert.equal(reply['Cache-Control'],'private, no-store');
 tick(1);
 assert.deepEqual((await call(read)).json,{data:null});
 assert.equal((await call(put)).statusCode,200);
 assert.equal((await call(remove)).statusCode,200);
 assert.deepEqual((await call(read)).json,{data:null});
});

test('El buzón de TV admite únicamente mensajes acotados del propio origen',async()=>{
 const {call}=setup();
 assert.equal((await call(read,{},{method:'GET'})).statusCode,405);
 for(const headers of [{'content-type':'text/plain'},{origin:'https://otro.sonexo.app'},
   {origin:'null'},{'sec-fetch-site':'cross-site'}]){
  assert.equal((await call(put,headers)).statusCode,403);
 }
 for(const body of ['{',{},null,{...put,action:'patch'},{...put,data:'x'.repeat(20001)},
   {...put,data:'x'.repeat(39)},{...put,data:'https://example.org/'+data},{...put,key:key.toUpperCase()},
   {...put,cookie:'private'},{...read,data},{...put,key:key.slice(1)}]){
  assert.equal((await call(body)).statusCode,400);
 }
 assert.equal((await call(put,{'content-length':'20481'})).statusCode,400);
 assert.deepEqual((await call(read)).json,{data:null});
});

test('El límite de escritura de señales permite leer y se renueva por IP',async()=>{
 const {call,tick}=setup();
 for(let i=0;i<24;i++)await call(put);
 assert.equal((await call(put)).statusCode,429);
 assert.equal((await call(read)).statusCode,200);
 assert.equal((await call(put,{'x-real-ip':'192.0.2.88'})).statusCode,409);
 tick(60000);
 assert.equal((await call(put)).statusCode,409);
});

test('Los fallos del proveedor no filtran mensajes ni claves',async()=>{
 const {call}=setup({get(){throw Error(key)}});
 const result=await call(read);
 assert.equal(result.statusCode,503);
 assert.deepEqual(result.json,{});
});
