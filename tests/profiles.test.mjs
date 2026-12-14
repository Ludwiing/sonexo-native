import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profileHandler} from '../server/profiles.js';

function setup(){
 const users=new Map();
 const handle=profileHandler({
  async load(id){return structuredClone(users.get(id))},
  async write(id,data,etag){
   if(users.get(id)?.etag!==etag)throw Error('already exists');
   users.set(id,{data,etag:(etag||0)+1});
  },
  async remove(id,etag){
   assert.equal(users.get(id).etag,etag);
   users.delete(id);
  }
 });
 async function post(body,cookie='',headers={}){
  const req={method:'POST',body,headers:{host:'www.sonexo.app',origin:'https://www.sonexo.app',
   'content-type':'application/json',cookie,...headers}};
  const res={setHeader(k,v){this[k]=v},end(data){this.body=JSON.parse(data)}};
  await handle(req,res);
  assert.equal(res['Cache-Control'],'private, no-store');
  return {status:res.statusCode,body:res.body,cookie:res['Set-Cookie']?.split(';')[0],attributes:res['Set-Cookie']};
 }
 return {post,users};
}

test('La sesión es privada. Cambiar de cuenta no mezcla mapas, ajustes ni playlists',async()=>{
 const {post,users}=setup();
 const password='example passphrase',name='persona1';
 const register={action:'register',name,password};
 const first=await post(register);
 assert.equal(first.status,200);
 assert.match(first.attributes,/^__Host-sonexo=.*; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
 assert.deepEqual(first.body,{name,preferences:{},revision:0});
 const raw=JSON.stringify([...users.values()]);
 assert(!raw.includes(password)&&!raw.includes(first.cookie.split('.').at(-1)));
 const changes={theme:'neon',galaxies:[{title:'A',data:[]}],playlists:[{title:'B',tracks:[]}]};
 const update={action:'update',revision:0,name,changes};
 assert.equal((await post(update,first.cookie)).status,200);
 assert.equal((await post(update,first.cookie)).status,409);
 const other=await post({...register,name:'persona2'});
 assert.notEqual(other.cookie,first.cookie);
 assert.equal((await post(update,other.cookie)).status,409);
 assert.deepEqual((await post({action:'read'},other.cookie)).body.preferences,{});
 assert.equal((await post({action:'logout'},first.cookie)).status,200);
 assert.equal((await post({action:'read'},first.cookie)).status,401);
 assert.equal((await post({action:'login',name,password:'incorrect phrase'})).status,401);
 const login=await post({action:'login',name:name.toUpperCase(),password});
 assert.deepEqual(login.body,{name,preferences:changes,revision:1});
 assert.equal((await post({action:'delete',password},login.cookie)).status,200);
 assert.equal((await post({action:'read'},login.cookie)).status,401);
 assert.equal(users.size,1);
});
test('El perfil rechaza peticiones externas, cambios de credenciales y cargas excesivas',async()=>{
 const {post}=setup();
 const auth={action:'register',name:'example',password:'example passphrase'};
 assert.equal((await post(auth,'',{origin:'https://otra.app'})).status,403);
 assert.equal((await post({...auth,password:'short'})).status,400);
 assert.equal((await post({...auth,name:'/' })).status,400);
 assert.equal((await post({action:'read'})).status,401);
 const {cookie}=await post(auth);
 const update={action:'update',name:auth.name,revision:0};
 for(const key of ['sessions','verifier','spotify','heard','lastVideo'])
  assert.equal((await post({...update,changes:{[key]:true}},cookie)).status,400);
 assert.equal((await post({...update,changes:{saved:'x'.repeat(524288)}},cookie)).status,400);
 assert.deepEqual((await post({action:'read'},cookie)).body.preferences,{});
});
