import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {generateKeyPairSync,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {developerToken} from '../api/musickit.js';
import {compile} from '../build.mjs';

const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const env={
 SONEXO_MUSICKIT_TEAM_ID:'12345ABCDE',
 SONEXO_MUSICKIT_KEY_ID:'ABCDE12345',
 SONEXO_MUSICKIT_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'}).replaceAll('\n','\\n'),
 VERCEL:'1'
};
const decode=value=>JSON.parse(Buffer.from(value,'base64url'));
test('El token de MusicKit es ES256, de corta duración, restringido al sitio y verificable',()=>{
 const {token,expires}=developerToken(env,100000);
 const [header,payload,signature]=token.split('.');
 assert.deepEqual(decode(header),{alg:'ES256',kid:env.SONEXO_MUSICKIT_KEY_ID});
 assert.deepEqual(decode(payload),{iss:env.SONEXO_MUSICKIT_TEAM_ID,iat:100000,exp:186400,origin:[
  'https://www.sonexo.app','https://sonexo.app','https://sonexo-music.vercel.app'
 ]});
 assert.equal(expires,186400);
 assert.ok(verify('sha256',Buffer.from(header+'.'+payload),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url')));
 assert.throws(()=>developerToken({...env,SONEXO_MUSICKIT_ORIGINS:'http://example.org'}));
 assert.throws(()=>developerToken({...env,SONEXO_MUSICKIT_ORIGINS:'https://example.org/path'}));
 assert.throws(()=>developerToken({...env,SONEXO_MUSICKIT_KEY_ID:''}));
 assert.throws(()=>developerToken({...env,SONEXO_MUSICKIT_PRIVATE_KEY:'broken'}));
});
test('El paquete del navegador no incluye la clave privada ni el token fijo si hay firma en el servidor',()=>{
 const prev=process.env;
 try{
  process.env={...process.env,...env,SONEXO_MUSICKIT_WEB_TOKEN:'test.token.fake'};
  const output=compile();
  assert.match(output['assets/sonexo.js'],/"appleServer":true/);
  for(const file of Object.values(output))assert.doesNotMatch(file.toString(),/PRIVATE KEY|SONEXO_MUSICKIT_PRIVATE_KEY|test\.token\.fake/);
 }finally{process.env=prev}
});
test('MusicKit agrupa las consultas simultáneas, reintenta y solo conserva tokens vigentes',async()=>{
 const source=readFileSync(new URL('../src/services/musickit.js',import.meta.url),'utf8');
 const services={appleServer:true,appleToken:''};
 let calls=0;
 const fetch=async url=>{
  assert.equal(url,'/api/musickit');
  return Response.json({token:'app.example.jwt',expires:Date.now()/1000+(++calls===1?-10:4000)});
 };
 const refresh=Function('services','fetch',source+'\nreturn refreshAppleService')(services,fetch);
 assert.equal(await refresh(),false);
 assert.equal(services.appleToken,'');
 assert.deepEqual(await Promise.all([refresh(),refresh()]),[true,true]);
 assert.equal(await refresh(),true);
 assert.equal(calls,2);
 assert.equal(services.appleToken,'app.example.jwt');
});
