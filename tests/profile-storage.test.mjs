import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BlobError,BlobStoreSuspendedError} from '@vercel/blob';
import {identityCallback,profileHandler} from '../server/profiles.js';

const host='www.sonexo.app',origin='https://'+host;
const identity={
  clear:()=>'__Host-sonexo-flow=; Max-Age=0',
  async finish(){return {provider:'google',action:'login',subject:'sample-subject'}}
};
async function invoke(handler,body){
  const req={method:body?'POST':'GET',url:'/api/auth',body,headers:{host,origin,'content-type':'application/json'}};
  const res={setHeader(k,v){this[k]=v},end(s){if(s)this.body=JSON.parse(s)}};
  await handler(req,res);
  assert.equal(res['Cache-Control'],'private, no-store');
  assert.ok(![res['Set-Cookie']].flat().some(v=>v?.startsWith('__Host-sonexo=')));
  return res;
}

test('Un fallo de lectura no se confunde con credenciales incorrectas ni se divulgan datos del perfil',async t=>{
  const log=t.mock.method(console,'error',()=>{});
  const store={async load(){throw new BlobError('Failed to fetch blob: 403 private details')}};
  const local=await invoke(profileHandler(store),{action:'login',name:'example',password:'example passphrase'});
  assert.equal(local.statusCode,503);
  assert.deepEqual(local.body,{});
  const callback=identityCallback(store,false,identity);
  const google=await invoke(callback,{credential:'sample-token'});
  assert.equal(google.statusCode,503);
  assert.deepEqual(google.body,{result:'unavailable'});
  const redirect=await invoke(callback);
  assert.equal(redirect.statusCode,303);
  assert.equal(redirect.Location,'/#signin=unavailable');
  assert.deepEqual(log.mock.calls.map(c=>c.arguments),Array(3).fill(['profile-store load http-403']));
});

test('No se entrega una sesión si falla la escritura. La identidad inválida sigue devolviendo 401',async t=>{
  const log=t.mock.method(console,'error',()=>{});
  const store={async load(){return null},async write(){throw new BlobStoreSuspendedError()}};
  const local=await invoke(profileHandler(store),{action:'register',name:'example2',password:'example passphrase'});
  assert.equal(local.statusCode,503);
  const google=await invoke(identityCallback(store,false,identity),{credential:'sample-token'});
  assert.equal(google.statusCode,503);
  const invalid={...identity,async finish(){throw Error('private credential')}};
  assert.equal((await invoke(identityCallback(store,false,invalid),{credential:'invalid'})).statusCode,401);
  assert.deepEqual(log.mock.calls.map(c=>c.arguments),Array(2).fill(['profile-store write suspended']));
});
