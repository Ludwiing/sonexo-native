import {createHash,randomBytes} from 'node:crypto';
import {createRemoteJWKSet,importPKCS8,jwtVerify,SignJWT} from 'jose';

const google='https://accounts.google.com',apple='https://appleid.apple.com';
const keys={
 google:createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
 apple:createRemoteJWKSet(new URL(apple+'/auth/keys'))
};
const sha=value=>createHash('sha256').update(value).digest('base64url');
const cookieName=local=>local?'sonexo-dev-flow':'__Host-sonexo-flow';
const flowCookie=(local,value)=>cookieName(local)+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+
 (value?600:0)+(local?'':'; Secure');

function config(provider,env){
 if(provider==='google'&&env.SONEXO_GOOGLE_CLIENT_ID){
  return {client:env.SONEXO_GOOGLE_CLIENT_ID,popup:!env.SONEXO_GOOGLE_CLIENT_SECRET,issuer:[google,'accounts.google.com'],
   authorize:google+'/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',
   secret:()=>env.SONEXO_GOOGLE_CLIENT_SECRET};
 }
 if(provider==='apple'&&env.SONEXO_APPLE_SERVICE_ID&&env.SONEXO_APPLE_TEAM_ID&&
    env.SONEXO_APPLE_KEY_ID&&env.SONEXO_APPLE_PRIVATE_KEY){
  const client=env.SONEXO_APPLE_SERVICE_ID;
  return {client,issuer:apple,authorize:apple+'/auth/authorize',token:apple+'/auth/token',
   secret:async()=>new SignJWT({}).setProtectedHeader({alg:'ES256',kid:env.SONEXO_APPLE_KEY_ID})
    .setIssuer(env.SONEXO_APPLE_TEAM_ID).setSubject(client).setAudience(apple)
    .setIssuedAt().setExpirationTime('5m')
    .sign(await importPKCS8(env.SONEXO_APPLE_PRIVATE_KEY.replace(/\\n/g,'\n'),'ES256'))};
 }
}

// Solo se solicita la identidad. El código vuelve por GET, sin datos de perfil
// ni permisos de reproducción. La cookie temporal nunca viaja al proveedor.
export function identityService({env=process.env,fetchToken=fetch,publicKeys=keys}={}){
 return {
  providers:()=>['google','apple'].filter(p=>config(p,env)),
  googleRedirect:()=>config('google',env)?.popup===false,
  begin(provider,origin,local,remove=false,link=false){
   const service=config(provider,env);
   if(!service||link&&(remove||provider!=='google'))return null;
   const verifier=randomBytes(32).toString('base64url');
   const flow=[provider,link?'link':remove?'delete':'login',Date.now(),verifier].join('.');
   const ticket={cookie:flowCookie(local,flow),...(link?{linkKey:sha('link:'+flow)}:{})};
   if(service.popup)return {clientId:service.client,nonce:sha('nonce:'+flow),...ticket};
   const url=new URL(service.authorize);
   url.search=new URLSearchParams({client_id:service.client,redirect_uri:origin+'/api/auth',
    response_type:'code',response_mode:'query',state:sha(flow),nonce:sha('nonce:'+flow),
    ...(provider==='google'?{scope:'openid',code_challenge:sha(verifier),code_challenge_method:'S256'}:{}),
    ...(link?{prompt:'select_account'}:{})});
   return {url:String(url),...ticket};
  },
  clear:local=>flowCookie(local,''),
  async finish(req,origin,local,credential=null){
   const params=new URL(req.url,origin).searchParams;
   const name=cookieName(local)+'=';
   const flow=req.headers.cookie?.split(/;\s*/).find(pair=>pair.startsWith(name))?.slice(name.length);
   if(!/^(google|apple)\.(login|delete|link)\.\d{13}\.[\w-]{43}$/.test(flow||''))throw Error();
   const [provider,action,started,verifier]=flow.split('.');
   const service=config(provider,env);
   if(!service||Date.now()-started>600000||Number(started)>Date.now()+30000)throw Error();
   let id_token=credential;
   if(service.popup){
    if(typeof credential!=='string'||!credential||credential.length>16384)throw Error();
   }else{
    if(credential!==null||sha(flow)!==params.get('state')||!params.get('code')||params.has('error'))throw Error();
    const response=await fetchToken(service.token,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
     body:new URLSearchParams({grant_type:'authorization_code',code:params.get('code'),
      redirect_uri:origin+'/api/auth',client_id:service.client,client_secret:await service.secret(),
      ...(provider==='google'?{code_verifier:verifier}:{})})});
    if(!response.ok)throw Error();
    id_token=(await response.json()).id_token;
   }
   const {payload}=await jwtVerify(id_token,publicKeys[provider],{
    issuer:service.issuer,audience:service.client,algorithms:['RS256'],
    maxTokenAge:'10m',clockTolerance:10,requiredClaims:['exp','sub','nonce','iat']
   });
   // jose verifica que el cliente aparezca en aud. Solo confiamos en un cliente por proveedor.
   if(Array.isArray(payload.aud)&&payload.aud.some(id=>id!==service.client))throw Error();
   if(payload.nonce!==sha('nonce:'+flow)||typeof payload.sub!=='string'||!payload.sub||
      (payload.azp!==undefined&&payload.azp!==service.client))throw Error();
   return {provider,action,subject:payload.sub,...(action==='link'?{linkKey:sha('link:'+flow)}:{})};
  }
 };
}
