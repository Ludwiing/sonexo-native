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

const frame={action:'frame',key,data:'a'.repeat(48000)},poll={action:'poll',key},clear={action:'clear',key};
test('La última vista de TV sustituye la anterior sin modificar señales y vence en 30 segundos',async()=>{
 const {call,tick}=setup();
 await call(put);
 assert.deepEqual((await call(poll)).json,{data:null});
 assert.equal((await call(frame)).statusCode,200);
 assert.deepEqual((await call(poll)).json,{data:frame.data});
 tick(25000);
 const next={...frame,data:'b'.repeat(40)};
 assert.equal((await call(next)).statusCode,200);
 assert.deepEqual((await call(read)).json,{data});
 tick(29999);
 const result=await call(poll);
 assert.equal(result['Cache-Control'],'private, no-store');
 assert.deepEqual(result.json,{data:next.data});
 tick(1);
 assert.deepEqual((await call(poll)).json,{data:null});
 assert.equal((await call(frame)).statusCode,200);
 assert.equal((await call(clear)).statusCode,200);
 assert.deepEqual((await call(poll)).json,{data:null});
 assert.deepEqual((await call(read)).json,{data});
 await call(next);
 await call(remove);
 assert.deepEqual((await call(poll)).json,{data:next.data});
});

test('Los estados cifrados rechazan mensajes malformados y solicitudes cruzadas',async()=>{
 const {call}=setup();
 for(const message of [frame,poll,clear]){
  assert.equal((await call(message,{origin:'https://example.org'})).statusCode,403);
  assert.equal((await call({...message,key:'frame:'+key})).statusCode,400);
 }
 for(const body of [{...frame,data:'x'.repeat(48001)},{...frame,data:'x'.repeat(39)},
    {...frame,data:'<img>'+data},{...frame,data:{}},{...frame,account:'a'},{...poll,data},{...clear,data},
    {...frame,action:'put'},JSON.stringify(frame)+' '.repeat(1024)]){
  assert.equal((await call(body)).statusCode,400);
 }
 assert.deepEqual((await call(poll)).json,{data:null});
});

test('Cada IP puede publicar 48 vistas por minuto sin usar la cuota de señalización',async()=>{
 const {call,tick}=setup();
 for(let i=0;i<48;i++)assert.equal((await call({...frame,data})).statusCode,200);
 assert.equal((await call(frame)).statusCode,429);
 assert.equal((await call(put)).statusCode,200);
 assert.equal((await call(frame,{'x-real-ip':'192.0.2.88'})).statusCode,200);
 tick(60000);
 assert.equal((await call(frame)).statusCode,200);
});
