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

test('Spotify is private to the configured Google-linked profile and its current session',async t=>{
 const {createHash,randomBytes}=await import('node:crypto');
 const hash=value=>createHash('sha256').update(value);
 const {post,users}=setup(),name='listener',password='a test password',client='a'.repeat(32);
 const env={SONEXO_SPOTIFY_CLIENT_ID:client,SONEXO_SPOTIFY_PROFILE_SHA256:hash(name).digest('hex'),
  SONEXO_SPOTIFY_LINK_KEY:randomBytes(32).toString('hex'),SONEXO_SPOTIFY_PAUSED:'1'};
 for(const [key,value] of Object.entries(env)){
  const previous=process.env[key];
  t.after(()=>{if(previous==null)delete process.env[key];else process.env[key]=previous});
  process.env[key]=value;
 }
 const {cookie}=await post({action:'register',name,password});
 const read=async cookie=>(await post({action:'read'},cookie)).body;
 const row=()=>users.get(hash(name).digest('hex')).data;
 assert.equal((await read(cookie)).spotifyPlayback,undefined);
 row().googleLink={id:'google'};
 const {batchKey,spotifyPlayback}=await read(cookie);
 assert.deepEqual(spotifyPlayback,{linked:false});
 const run=(action,extra={},session=cookie)=>post({action,name,batchKey,...extra},session);
 const other=await post({action:'register',name:'other-person',password});
 users.get(hash('other-person').digest('hex')).data.googleLink={id:'separate'};
 assert.equal((await read(other.cookie)).spotifyPlayback,undefined);
 assert.equal((await run('spotifyBegin',{name:'other-person',batchKey:(await read(other.cookie)).batchKey},other.cookie)).status,403);
 assert.equal((await run('spotifyBegin',{batchKey:'fake'})).status,403);
 const alt={'host':'alias.example','origin':'https://alias.example'};
 assert.equal((await post({action:'spotifyBegin',name,batchKey},cookie,alt)).status,403);
 assert.equal((await run('spotifyToken')).status,422);
 const {body:begin}=await run('spotifyBegin'),state=begin.state,code='one-use';
 const q=new URL(begin.url).searchParams;
 assert.equal(q.get('redirect_uri'),'https://www.sonexo.app/');
 assert.equal(q.get('client_id'),client);
 assert.equal(q.get('scope'),'streaming user-modify-playback-state');
 assert.equal(q.get('state'),state);
 assert.equal((await run('spotifyLink',{state:'wrong',code})).status,422);
 const second=(await post({action:'login',name,password})).cookie;
 const otherBatch=(await read(second)).batchKey;
 assert.equal((await run('spotifyLink',{state,code,batchKey:otherBatch},second)).status,422);
 let calls=0;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  calls++;
  assert.equal(opts.redirect,'error');
  if(url==='https://api.spotify.com/v1/me'){
   assert.equal(opts.headers.Authorization,'Bearer access-example');
   // Preference progress during the exchange must survive an ETag conflict.
   await run('update',{revision:0,changes:{theme:'neon'}});
   return Response.json({account_id:'opaque-account',display_name:'Artist & Listener'});
  }
  assert.equal(url,'https://accounts.spotify.com/api/token');
  const params=opts.body;
  if(params.get('grant_type')==='authorization_code'){
   assert.equal(hash(params.get('code_verifier')).digest('base64url'),q.get('code_challenge'));
   return Response.json({scope:q.get('scope'),access_token:'access-example',refresh_token:'secret-example',expires_in:3600});
  }
  if(params.get('refresh_token')==='rotated-example')return Response.json({error:'invalid_grant'},{status:400});
  assert.equal(params.get('refresh_token'),'secret-example');
  return Response.json({access_token:'new-example',refresh_token:'rotated-example',expires_in:7200});
 });
 const linked=await run('spotifyLink',{state,code});
 assert.equal(linked.status,200);
 assert.equal(linked.body.access,'access-example');
 assert.equal((await run('spotifyLink',{state,code})).status,422);
 const view=await read(second);
 assert.deepEqual(view.spotifyPlayback,{linked:true,label:'Artist & Listener'});
 assert.equal(view.preferences.theme,'neon');
 assert.doesNotMatch(JSON.stringify(view),/secret|access-example|spotifyFlow/);
 assert.doesNotMatch(JSON.stringify(row()),/access-example|secret-example|opaque-account/);
 assert.doesNotMatch(JSON.stringify(linked.body),/secret-example/);
 assert.equal((await run('spotifyToken',{batchKey:otherBatch},second)).body.access,'access-example');
 assert.equal(calls,2);
 const next=await run('spotifyToken',{rejectedUntil:linked.body.until});
 assert.equal(next.body.access,'new-example');
 assert.equal((await run('spotifyToken',{rejectedUntil:linked.body.until})).body.access,'new-example');
 assert.equal(calls,3);
 const original=row().spotify;
 assert.equal((await run('spotifyToken',{rejectedUntil:next.body.until})).body.error,'expired');
 assert.equal(row().spotify,undefined);
 row().spotify=original;
 await run('spotifyBegin');
 assert.equal((await run('spotifyUnlink',{batchKey:otherBatch},second)).status,200);
 assert.equal(row().spotify,undefined);
 assert.ok(row().sessions.every(s=>!s.spotifyFlow));
 assert.equal((await run('spotifyToken')).status,422);
 assert.equal((await read(cookie)).spotifyPlayback.linked,false);
});
