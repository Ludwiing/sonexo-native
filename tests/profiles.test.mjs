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

test('Mi Órbita se sincroniza entre sesiones sin reemplazar preferencias ni mezclar cuentas',async()=>{
 const {post}=setup();
 const args={name:'orbituser',password:'example passphrase'};
 const one=await post({action:'register',...args});
 const two=await post({action:'login',...args});
 const event={id:crypto.randomUUID(),kind:'play',key:'artista|tema',track:['1','Tema']};
 const write={action:'orbit',name:args.name,event};
 assert.equal((await post(write)).status,401);
 assert.equal((await post({...write,name:'someone'},one.cookie)).status,409);
 assert.equal((await post({...write,event:{...event,kind:'fake'}},one.cookie)).status,400);
 assert.equal((await post(write,one.cookie)).status,200);
 assert.equal((await post(write,two.cookie)).body.orbit[0].plays,1);
 assert.equal((await post({...write,event:{...event,id:crypto.randomUUID(),kind:'like',liked:true}},two.cookie)).status,200);
 const update={action:'update',name:args.name,revision:0,changes:{language:'es'}};
 assert.equal((await post(update,one.cookie)).status,200);
 const {body}=await post({action:'read'},two.cookie);
 assert.equal(body.preferences.language,'es');
 assert.deepEqual(body.orbit,[{track:event.track,key:event.key,plays:1,searches:0,liked:true}]);
});

test('Un lote de corazones se confirma completo, solo una vez y en la sesión que lo creó',async()=>{
 const {post,users}=setup();
 const auth={name:'lote',password:'example passphrase'};
 const {cookie}=await post({action:'register',...auth});
 const {body:{batchKey}}=await post({action:'read'},cookie);
 assert.ok(batchKey);
 const events=Array.from({length:6},(_,i)=>({
  kind:'like',liked:true,id:crypto.randomUUID(),track:['1','Tema '+i],key:'key'+i
 }));
 events.push({...events[0],kind:'play',id:crypto.randomUUID()});
 const batch={action:'orbit',name:auth.name,batchKey,events};
 assert.equal((await post({...batch,events:[...events,{}]},cookie)).status,400);
 assert.equal((await post({action:'read'},cookie)).body.orbit,undefined);
 const {body}=await post(batch,cookie);
 assert.equal(body.orbit.length,6);
 assert.ok(body.orbit.every(r=>r.liked));
 assert.equal(body.orbit[0].plays,1);
 assert.deepEqual((await post(batch,cookie)).body,body);
 assert.equal([...users.values()][0].etag,2);
 const next=await post({action:'login',...auth});
 assert.equal((await post(batch,next.cookie)).status,409);
 assert.deepEqual((await post({action:'read'},next.cookie)).body.orbit,body.orbit);
});
