import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localizedModule} from './localized-module.mjs';

const source=['session','profile'].map(file=>
 readFileSync(new URL('../src/features/account/'+file+'.js',import.meta.url),'utf8')).join('\n');

async function setup(language,{hash='',readStatus}={}){
 const msg={textContent:''},button={},local=new Map();
 if(readStatus)local.set('sonexo.session','1');
 let failure,callback;
 const target={addEventListener(){},isConnected:true,append(){},replaceChildren(){},clientWidth:320};
 const google={accounts:{id:{initialize(options){callback=options.callback},renderButton(){}}}};
 const env={
  window:{...target,google},document:{...target,createElement:()=>({...target})},
  location:{hash,reload:()=>assert.fail('No debe recargar tras un fallo')},
  history:{replaceState:(_,__,url)=>{env.location.hash=new URL(url,'https://example.org').hash}},
  localStorage:{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},
  sessionStorage:{removeItem(){}},youtubeExport:{prepare:async()=>true},
  $:id=>id==='authMsg'?msg:target,showPanel(){},saved:[],galaxyCards:{records:()=>[],bind(){}},myOrbit:{beforeLogin(){}},
  async fetch(url,{body}){
   const {action}=JSON.parse(body);
   if(action==='providers')return Response.json({providers:['google']});
   if(action==='authorize')return Response.json({clientId:'test',nonce:'test'});
   const status=action==='read'?readStatus:failure;
   if(!status)throw new TypeError('offline');
   return Response.json({result:status===503?'unavailable':'error'},{status});
  }
 };
 const make=localizedModule({language},...Object.keys(env),'return (async()=>{'+source+
  '; profilePanel(); return submitProfile})()');
 const submit=await make(...Object.values(env));
 await new Promise(resolve=>setImmediate(resolve));
 return {local,msg,location:env.location,async attempt(action,status){
  failure=status;msg.textContent='';
  if(action==='google')await callback({credential:'test'});
  else{
   await submit(action,{},button);
   assert.equal(button.disabled,false);
  }
  assert.equal(local.has('sonexo.session'),false);
  return msg.textContent;
 }};
}

test('El formulario y Google distinguen una caída del servicio de credenciales, conflictos, límites y desconexión',async()=>{
 const {attempt}=await setup('en');
 for(const method of ['login','google']){
  const message=await attempt(method,503);
  assert.match(message,/temporarily unavailable/);
  if(method==='google')assert.match(message,/Reopen your profile/);
  assert.match(await attempt(method,401),method==='google'?/verify your Google account/:/username and password/);
  assert.match(await attempt(method,409),/profile changed/);
  assert.match(await attempt(method,429),/Wait a minute/);
  assert.match(await attempt(method,0),/connection/);
 }
 assert.match(await attempt('register',409),/Username already taken/);
});

test('El aviso en español aparece al iniciar sesión, volver del proveedor o fallar la lectura inicial',async()=>{
 const {attempt}=await setup('es');
 const message=await attempt('login',503);
 assert.match(message,/servicio de cuentas de Sonexo no está disponible/);
 assert.match(await attempt('google',503),/Vuelve a abrir tu perfil/);
 const redirect=await setup('es',{hash:'#signin=unavailable'});
 assert.equal(redirect.location.hash,'');
 assert.equal(redirect.msg.textContent,message);
 assert.equal(redirect.local.size,0);
 const unavailable=await setup('es',{readStatus:503});
 assert.equal(unavailable.msg.textContent,message);
 assert.equal(unavailable.local.get('sonexo.session'),'1');
 const expired=await setup('es',{readStatus:401});
 assert.equal(expired.msg.textContent,'');
 assert.equal(expired.local.size,0);
});
