import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spanishModule} from './localized-module.mjs';
import {generateKeyPair,SignJWT} from 'jose';
import {identityService} from '../server/identity.js';
import {identityCallback,profileHandler} from '../server/profiles.js';

const signing=await generateKeyPair('RS256');
const host='www.sonexo.app',origin='https://'+host,client='test-client';
const password='example passphrase',google={action:'authorize',provider:'google'};
const link=name=>({...google,link:true,name,password});
let sequence=0;

function setup(redirect=false){
 const ip='192.0.2.'+(++sequence),users=new Map(),codes=new Map();
 let revision=0;
 const store={
  async load(id){return structuredClone(users.get(id))},
  async write(id,data,etag){
   if(users.get(id)?.etag!==etag)throw Error('already exists');
   users.set(id,{data:structuredClone(data),etag:String(++revision)});
  },
  async remove(id,etag){
   if(users.get(id)?.etag!==etag)throw Error('precondition failed');
   users.delete(id);
  }
 };
 const env={SONEXO_GOOGLE_CLIENT_ID:client};
 if(redirect)env.SONEXO_GOOGLE_CLIENT_SECRET='test-secret';
 const service=identityService({env,publicKeys:{google:signing.publicKey},async fetchToken(url,{body}){
  const code=body.get('code'),id_token=codes.get(code);
  codes.delete(code);
  return Response.json({id_token});
 }});
 const profile=profileHandler(store,false,service),callback=identityCallback(store,false,service);
 async function invoke(handler,url,body,cookie=''){
  const headers={host,cookie,'x-vercel-forwarded-for':ip};
  if(body)Object.assign(headers,{origin,'content-type':'application/json'});
  const res={setHeader(k,v){this[k]=v},end(data){if(data)this.body=JSON.parse(data)}};
  await handler({method:body?'POST':'GET',url,headers,body},res);
  const cookies=[res['Set-Cookie']].flat().filter(Boolean).map(c=>c.split(';')[0]);
  return {status:res.statusCode,body:res.body,location:res.Location,
   session:cookies.find(c=>c.startsWith('__Host-sonexo=')),flow:cookies.find(c=>c.startsWith('__Host-sonexo-flow='))};
 }
 const post=(body,session)=>invoke(profile,'/api/profile',body,session);
 async function account(name,action='register'){
  const res=await post({action,name,password});
  assert.equal(res.status,200);
  assert.ok(res.session);
  return res.session;
 }
 async function read(session){
  const res=await post({action:'read'},session);
  assert.equal(res.status,200);
  return res.body;
 }
 async function finish(start,subject,session){
  assert.equal(start.status,200);
  assert.ok(start.flow);
  const cookie=[start.flow,session].filter(Boolean).join('; ');
  const params=redirect?new URL(start.body.url).searchParams:null;
  const nonce=params?params.get('nonce'):start.body.nonce;
  assert.ok(nonce);
  assert.equal(params?params.get('client_id'):start.body.clientId,client);
  const credential=await new SignJWT({nonce}).setProtectedHeader({alg:'RS256'}).setSubject(subject)
   .setIssuer('https://accounts.google.com').setAudience(client).setIssuedAt().setExpirationTime('1m').sign(signing.privateKey);
  if(!params)return invoke(callback,'/api/auth',{credential},cookie);
  const code=crypto.randomUUID();
  codes.set(code,credential);
  return invoke(callback,'/api/auth?code='+code+'&state='+params.get('state'),null,cookie);
 }
 const login=async subject=>finish(await post(google),subject);
 return {account,post,read,finish,login,users,store,service};
}

test('Vincular Google conserva la biblioteca, Mi Órbita, las sesiones y el acceso con contraseña',async()=>{
 const {account,post,read,finish,login,users}=setup();
 const name='perfil_local',subject='google-original',session=await account(name);
 const other=await account(name,'login');
 const changes={saved:['tema'],playlists:[{title:'Mis canciones',tracks:[]}],galaxies:[{title:'Viaje'}],language:'es'};
 assert.equal((await post({action:'update',name,revision:0,changes},session)).status,200);
 const event={kind:'like',liked:true,id:crypto.randomUUID(),track:['1','Tema'],key:'ejemplo|tema'};
 assert.equal((await post({action:'orbit',name,event},other)).status,200);
 const before=await read(session);
 const result=await finish(await post(link(name),session),subject,session);
 assert.equal(result.status,200);
 assert.equal(result.body.result,'linked');
 assert.equal((await read(session)).batchKey,before.batchKey);
 const viaGoogle=await login(subject);
 assert.equal(viaGoogle.body.result,'ok');
 assert.ok(viaGoogle.session);
 for(const cookie of [session,other,viaGoogle.session,await account(name,'login')]){
  const row=await read(cookie);
  assert.equal(row.name,name);
  assert.equal(row.googleLinked,true);
  assert.equal(row.revision,before.revision);
  assert.deepEqual(row.preferences,changes);
  assert.deepEqual(row.orbit,before.orbit);
 }
 const raw=JSON.stringify([...users]);
 assert(!raw.includes(subject)&&!raw.includes(password));
});

test('La vinculación requiere la contraseña y la sesión que inició el proceso, incluso al volver de Google',async()=>{
 const {account,post,read,finish}=setup();
 const name='sesion_original',session=await account(name),sameUser=await account(name,'login');
 const other=await account('otra_sesion');
 assert.equal((await post(link(name))).status,401);
 assert.equal((await post({...link(name),password:'incorrect passphrase'},session)).status,401);
 for(const cookie of [undefined,sameUser,other]){
  const res=await finish(await post(link(name),session),'google-pendiente',cookie);
  assert.equal(res.body.result,'error');
  assert.equal(res.session,undefined);
 }
 const flow=await post(link(name),session);
 assert.equal((await post({action:'logout'},session)).status,200);
 assert.equal((await finish(flow,'google-pendiente',session)).body.result,'error');
 assert(!(await read(sameUser)).googleLinked);
 assert(!(await read(other)).googleLinked);
});

test('Confirmar la contraseña solo autoriza el flujo concreto de esa sesión',async()=>{
 const {account,post,read,finish,service}=setup();
 const name='flujo_confirmado',session=await account(name);
 // El proveedor puede validar la identidad sin que el perfil haya autorizado el vínculo.
 const {cookie,clientId,nonce}=service.begin('google',origin,false,false,true);
 const unconfirmed={status:200,flow:cookie.split(';')[0],body:{clientId,nonce}};
 assert.equal((await finish(unconfirmed,'sin-confirmar',session)).body.result,'error');
 const approved=await post(link(name),session);
 assert.equal((await finish(unconfirmed,'sin-confirmar',session)).body.result,'error');
 assert(!(await read(session)).googleLinked);
 assert.equal((await finish(approved,'confirmada',session)).body.result,'linked');
});

test('Un cambio de ETag tras reservar Google libera la reserva y conserva el cambio concurrente',async()=>{
 const {account,post,read,finish,login,users,store}=setup();
 const name='perfil_concurrente',session=await account(name),subject='google-reintento';
 const flow=await post(link(name),session);
 const write=store.write;
 store.write=async(id,data,etag)=>{
  await write(id,data,etag);
  if(data.linkedTo){
   store.write=write;
   await post({action:'update',name,revision:0,changes:{language:'en'}},session);
  }
 };
 assert.equal((await finish(flow,subject,session)).body.result,'error');
 assert.equal(users.size,1);
 const row=await read(session);
 assert(!row.googleLinked);
 assert.equal(row.preferences.language,'en');
 assert.equal((await finish(await post(link(name),session),subject,session)).body.result,'linked');
 const linked=await read((await login(subject)).session);
 assert.equal(linked.name,name);
 assert.equal(linked.preferences.language,'en');
});

test('Una identidad de Google no reemplaza una cuenta ni se reasigna a otra',async()=>{
 const {account,post,read,finish,login}=setup();
 const name='primera',first=await account(name),second=await account('segunda');
 const standalone=await read((await login('independiente')).session);
 const attempt=async(user,session,subject)=>{
  const start=await post(link(user),session);
  if(start.status===409)return start;
  return finish(start,subject,session);
 };
 const conflict=await attempt(name,first,'independiente');
 assert.equal(conflict.status,409);
 assert.equal(conflict.body.result,'conflict');
 assert.equal((await read((await login('independiente')).session)).name,standalone.name);
 assert.equal((await attempt(name,first,'elegida')).body.result,'linked');
 assert.equal((await attempt('segunda',second,'elegida')).status,409);
 assert.equal((await attempt(name,first,'distinta')).status,409);
 assert.equal((await read((await login('elegida')).session)).name,name);
 assert(!(await read(second)).googleLinked);
});

test('La redirección también vincula Google y borrar la cuenta impide que el vínculo pase al mismo nombre',async()=>{
 const {account,post,read,finish,login,users}=setup(true);
 const name='reutilizable',session=await account(name),subject='google-redirect';
 const res=await finish(await post(link(name),session),subject,session);
 assert.equal(res.status,303);
 assert.equal(res.location,'/#signin=linked');
 const signed=await login(subject);
 assert.equal(signed.location,'/#signin=ok');
 assert.equal((await read(signed.session)).name,name);
 assert.equal((await post({action:'delete',password},session)).status,200);
 assert.equal(users.size,0);
 const fresh=await account(name);
 assert(!(await read(fresh)).googleLinked);
 assert.equal((await post({action:'read'},signed.session)).status,401);
 const next=await login(subject);
 assert.equal(next.location,'/#signin=ok');
 assert.notEqual((await read(next.session)).name,name);
});

test('Si se pierde la respuesta de una escritura o falla la limpieza, la referencia se recupera sin cruzar cuentas',async()=>{
 const {account,post,read,finish,login,users,store}=setup();
 const name='recuperada',session=await account(name),subject='google-recuperada';
 const start=await post(link(name),session);
 const {write,remove}=store;
 store.write=async(...args)=>{await write(...args);throw Error('respuesta perdida')};
 assert.equal((await finish(start,subject,session)).body.result,'linked');
 store.write=write;
 const viaGoogle=await login(subject);
 assert.equal((await read(viaGoogle.session)).name,name);
 const invalid=await finish(await post({...google,remove:true},viaGoogle.session),subject,viaGoogle.session);
 assert.equal(invalid.body.result,'error');
 assert.equal((await read(session)).googleLinked,true);
 store.remove=async(id,etag)=>{
  if(users.get(id).data.linkedTo)throw Error('limpieza interrumpida');
  await remove(id,etag);
 };
 assert.equal((await post({action:'delete',password},session)).status,200);
 store.remove=remove;
 const fresh=await account(name);
 assert.notEqual((await read((await login(subject)).session)).name,name);
 assert(!(await read(fresh)).googleLinked);
});

test('Una cuenta de Apple necesita un acceso reciente y conserva su proveedor al vincular Google',async()=>{
 const {post,read,finish,login,users,service}=setup();
 const verify=service.finish;
 service.finish=async()=>({provider:'apple',subject:'apple-user',action:'login'});
 const {session}=await login('apple-user');
 service.finish=verify;
 const original=await read(session);
 const action={...google,link:true,name:original.name};
 const row=users.values().next().value.data;
 row.sessions[0].expires-=700000;
 assert.equal((await post(action,session)).status,401);
 row.sessions[0].expires+=700000;
 assert.equal((await finish(await post(action,session),'google-apple',session)).body.result,'linked');
 const linked=await read((await login('google-apple')).session);
 assert.equal(linked.name,original.name);
 assert.equal(linked.provider,'apple');
 assert.equal(linked.googleLinked,true);
});

test('El botón se adapta al girar y vincular en la ventana de Google mantiene la sesión abierta',async()=>{
 const requests=[],widths=[];
 let callback,resize,linked=false,observed=false;
 const host={isConnected:true,clientWidth:394,replaceChildren(){}};
 const target={addEventListener(){},getElementById:()=>null};
 const api={
  initialize(options){callback=options.callback},
  renderButton(el,options){
   assert.equal(el,host);assert.equal(options.locale,'es');
   widths.push(options.width);
  }
 };
 class ResizeObserver{
  constructor(fn){resize=fn}
  observe(el){observed=el===host}
  disconnect(){observed=false}
 }
 const env={
  document:target,window:{...target,ResizeObserver,google:{accounts:{id:api}}},ResizeObserver,
  location:{hash:'',reload:()=>assert.fail('No recargar la sesión')},
  localStorage:{getItem:()=>1},sessionStorage:{getItem:()=>null,removeItem(){}},
  youtubeExport:{prepare:async()=>true},
  async fetch(url,{body}){
   const data=JSON.parse(body);requests.push(data);
   if(url==='/api/auth')return Response.json({result:'linked'});
   if(data.action==='read')return Response.json({name:'perfil',preferences:{language:'es'}});
   return Response.json({clientId:client,nonce:'nonce'});
  }
 };
 const source=readFileSync(new URL('../src/features/account/session.js',import.meta.url),'utf8');
 const session=await spanishModule(...Object.keys(env),'return (async()=>{'+source+';return profileSession})()')(...Object.values(env));
 await session.authorize('google',{host,link:true,password,onLinked:()=>{linked=true}});
 assert.deepEqual(requests.at(-1),link('perfil'));
 assert(observed);
 for(const width of [540,520,284,284]){host.clientWidth=width;resize()}
 assert.deepEqual(widths,['394','400','284']);
 await callback({credential:'test-token'});
 assert.deepEqual(requests.at(-1),{credential:'test-token'});
 assert(linked&&session.googleLinked);
 assert.equal(session.name,'perfil');
 assert.equal(session.value('language'),'es');
 host.isConnected=false;resize();
 assert(!observed);
});
