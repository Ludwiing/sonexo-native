import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportPKCS8,SignJWT,jwtVerify} from 'jose';
import {identityService} from '../server/identity.js';
import {identityCallback,profileHandler} from '../server/profiles.js';

const origin='https://www.sonexo.app';
const signing=await generateKeyPair('RS256');
// Solo la clave simulada de Apple se exporta para probar la carga en formato PKCS#8.
const appleKey=await generateKeyPair('ES256',{extractable:true});
const env={SONEXO_GOOGLE_CLIENT_ID:'google-client',SONEXO_GOOGLE_CLIENT_SECRET:'test-secret',
 SONEXO_APPLE_SERVICE_ID:'apple-client',SONEXO_APPLE_TEAM_ID:'team',
 SONEXO_APPLE_KEY_ID:'test',SONEXO_APPLE_PRIVATE_KEY:await exportPKCS8(appleKey.privateKey)};
const publicKeys={google:signing.publicKey,apple:signing.publicKey};
function setup(){
 const state={};
 const service=identityService({env,publicKeys,async fetchToken(url,opts){
  const body=opts.body,apple=url.includes('appleid');
  assert.equal(body.get('redirect_uri'),origin+'/api/auth');
  assert.equal(body.get('code'),'sample');
  if(apple){
   const {payload}=await jwtVerify(body.get('client_secret'),appleKey.publicKey,{audience:'https://appleid.apple.com'});
   assert.equal(payload.sub,'apple-client');
  }else{
   assert.equal(body.get('client_secret'),env.SONEXO_GOOGLE_CLIENT_SECRET);
   assert.equal(body.get('code_verifier').length,43);
  }
  const claims={iss:apple?'https://appleid.apple.com':'https://accounts.google.com',aud:body.get('client_id'),
   sub:'opaque-subject',nonce:state.nonce,exp:Math.floor(Date.now()/1000)+300,...state.overrides};
  const token=await new SignJWT(claims).setProtectedHeader({alg:'RS256'})
   .setIssuedAt(state.issuedAt).sign(state.signingKey??signing.privateKey);
  return Response.json({id_token:token,access_token:'not stored'});
 }});
 function start(provider,remove=false){
  const {url,cookie}=service.begin(provider,origin,false,remove);
  const params=new URL(url).searchParams;
  assert.equal(params.get('redirect_uri'),origin+'/api/auth');
  assert.ok(!url.includes('secret'));
  assert.match(cookie,/HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
  state.nonce=params.get('nonce');
  return {method:'GET',url:'/api/auth?code=sample&state='+params.get('state'),
   headers:{cookie:cookie.split(';')[0],host:'www.sonexo.app'}};
 }
 return {start,service,state};
}
test('Sin configuración el perfil local funciona sin ofrecer accesos externos',()=>{
 const service=identityService({env:{}});
 assert.deepEqual(service.providers(),[]);
 assert.equal(service.begin('google',origin,false),null);
});
test('Google y Apple validan estado, cookie, nonce, emisor, destino, caducidad y firma',async()=>{
 for(const provider of ['google','apple']){
  const {service,start,state}=setup();
  const req=start(provider);
  assert.equal((await service.finish(req,origin,false)).subject,'opaque-subject');
  await assert.rejects(service.finish({...req,url:req.url+'x'},origin,false));
  await assert.rejects(service.finish({...req,headers:{}},origin,false));
  const invalid=identityService({env,publicKeys:{[provider]:appleKey.publicKey},fetchToken:async()=>Response.json({id_token:'bad'})});
  await assert.rejects(invalid.finish(req,origin,false));
  for(const overrides of [{nonce:'other'},{iss:'other'},{aud:'other'},{azp:'other'},{exp:1},{sub:''}]){
   state.overrides=overrides;
   await assert.rejects(service.finish(req,origin,false));
  }
 }
});
test('Google y Apple solo admiten la audiencia de Sonexo, una firma de confianza y una emisión reciente',async()=>{
 const other=await generateKeyPair('RS256');
 for(const provider of ['google','apple']){
  const {service,start,state}=setup();
  const req=start(provider);
  const client=provider==='google'?env.SONEXO_GOOGLE_CLIENT_ID:env.SONEXO_APPLE_SERVICE_ID;
  state.overrides={aud:[client],azp:client};
  assert.equal((await service.finish(req,origin,false)).subject,'opaque-subject');
  state.overrides={aud:[client,'other-client'],azp:client};
  await assert.rejects(service.finish(req,origin,false));
  state.overrides={};
  state.signingKey=other.privateKey;
  await assert.rejects(service.finish(req,origin,false),{code:'ERR_JWS_SIGNATURE_VERIFICATION_FAILED'});
  state.signingKey=signing.privateKey;
  state.issuedAt=Math.floor(Date.now()/1000)-660;
  await assert.rejects(service.finish(req,origin,false),{code:'ERR_JWT_EXPIRED'});
 }
});
test('Google y Apple con el mismo sub conservan cuentas distintas y requieren el mismo proveedor para borrar',async()=>{
 const {start,service}=setup();
 const users=new Map(),store={
  async load(id){return users.get(id)},async write(id,data){users.set(id,{data,etag:1})},async remove(id){users.delete(id)}
 };
 const callback=identityCallback(store,false,service);
 const result=async(req)=>{
  const res={setHeader(k,v){this[k]=v},end(){}};
  await callback(req,res);
  assert.equal(res.statusCode,303);
  return {location:res.Location,cookie:res['Set-Cookie'][1]?.split(';')[0]};
 };
 const google=await result(start('google'));
 const apple=await result(start('apple'));
 assert.equal(google.location,'/#signin=ok');
 assert.equal(apple.location,'/#signin=ok');
 assert.equal(users.size,2);
 assert.ok(!JSON.stringify([...users]).includes('opaque-subject'));
 const req=start('apple',true);
 req.headers.cookie+='; '+google.cookie;
 assert.equal((await result(req)).location,'/#signin=error');
 assert.equal(users.size,2);
 const remove=start('google',true);
 remove.headers.cookie+='; '+google.cookie;
 assert.equal((await result(remove)).location,'/#signin=deleted');
 assert.equal(users.size,1);
 const res={setHeader(){},end(value){this.data=JSON.parse(value)}};
 await profileHandler(store)({method:'POST',headers:{host:'www.sonexo.app',origin,cookie:apple.cookie,
  'content-type':'application/json'},body:{action:'read'}},res);
 assert.equal(res.data.provider,'apple');
});

test('El botón de Google usa solo el ID público y exige la cookie, el origen y el nonce de la misma sesión',async()=>{
 const id='google-popup';
 const identity=identityService({env:{SONEXO_GOOGLE_CLIENT_ID:id},publicKeys});
 const store={async load(){},async write(_,row){assert.equal(row.provider,'google')}};
 const callback=identityCallback(store,false,identity);
 const {clientId,nonce,cookie}=identity.begin('google',origin,false);
 assert.equal(clientId,id);
 const token=await new SignJWT({nonce}).setProtectedHeader({alg:'RS256'}).setSubject('subject')
  .setAudience(id).setIssuer('https://accounts.google.com').setIssuedAt().setExpirationTime('1m').sign(signing.privateKey);
 async function send(headers){
  const req={method:'POST',url:'/api/auth',body:{credential:token},
   headers:{origin,host:'www.sonexo.app','content-type':'application/json',cookie:cookie.split(';')[0],...headers}};
  const res={setHeader(k,v){this[k]=v},end(data){this.body=data}};
  await callback(req,res);
  return res;
 }
 assert.equal((await send({origin:'https://other.app'})).statusCode,403);
 assert.equal((await send({cookie:identity.begin('google',origin,false).cookie})).statusCode,401);
 const reply=await send({});
 assert.equal(reply.statusCode,200);
 assert.equal(JSON.parse(reply.body).result,'ok');
 assert.match(reply['Set-Cookie'][1],/^__Host-sonexo=.*HttpOnly/);
});
