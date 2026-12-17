import {spotifyConfig,spotifyAction} from './spotify-link.js';
import {identityService} from './identity.js';
import {readPrivateJson} from './private-json.js';
import {applyOrbit} from '../src/core/orbit.js';
import {randomBytes, createHash, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {put, del, BlobPreconditionFailedError, BlobError, BlobAccessError,
  BlobStoreSuspendedError, BlobServiceRateLimited} from '@vercel/blob';

const derive=promisify(scrypt);
const secret=()=>randomBytes(32).toString('hex');
const hash=s=>createHash('sha256').update(s).digest('hex');
const life=30*24*3600, maxBytes=512*1024;
const permitted=new Set(['theme','covers','language','weights','affinityPreset','affinityLanguage','affinityOtherArtist','mapDimension',
  'mapDrag','stillMap','youtubeAutoplay','youtubeVideos','saved','galaxies','lastMix','playlists','harmony']);
const path=id=>'profiles/v1/'+id+'.json';

// Un documento privado por cuenta. Cada escritura compara la revisión
// leída para que un inicio de sesión no borre cambios de otro dispositivo.
export const privateStore={
  async load(id){
    const row=await readPrivateJson(path(id));
    if(!row)return null;
    if(row.statusCode!==200||!row.blob.etag)throw Error();
    return {etag:row.blob.etag.replace(/^W\//,''),data:await new Response(row.stream).json()};
  },
  async write(id,data,etag){
    await put(path(id),JSON.stringify(data),{access:'private',contentType:'application/json',
      addRandomSuffix:false,...(etag?{ifMatch:etag}:{allowOverwrite:false})});
  },
  async remove(id,etag){await del(path(id),{access:'private',ifMatch:etag})}
};

async function parse(req){
  if(Number(req.headers['content-length'])>maxBytes)throw Error();
  if(req.body!=null){
    const body=typeof req.body==='string'?req.body:JSON.stringify(req.body);
    if(Buffer.byteLength(body)>maxBytes)throw Error();
    return JSON.parse(body);
  }
  let n=0;const parts=[];
  for await(const chunk of req){
    n+=chunk.length;
    if(n>maxBytes)throw Error();
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString());
}

const attempts=new Map();
function throttle(key,limit){
  const now=Date.now();
  if(attempts.size>3000)for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);
  const row=attempts.get(key);
  if(row?.until>now)return ++row.count>limit;
  if(attempts.size>5000)return true;
  attempts.set(key,{until:now+60000,count:1});
  return false;
}
function passwordHash(password,salt){
  return derive(password,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024});
}
function view(row){
  return {name:row.name,preferences:row.preferences,revision:row.revision,
    ...(row.googleLink?{googleLinked:true}:{}),
    ...(row.provider?{provider:row.provider}:{}),...(row.orbit?{orbit:row.orbit}:{})};
}
const cookieName=local=>local?'sonexo-dev':'__Host-sonexo';
const sessionCookie=(local,value)=>cookieName(local)+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+
  (value?life:0)+(local?'':'; Secure');
function readSession(req,local){
  const name=cookieName(local)+'=';
  const raw=req.headers.cookie?.split(/;\s*/).find(pair=>pair.startsWith(name))?.slice(name.length);
  if(!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(raw||''))return {};
  const [id,token]=raw.split('.');
  return {id,session:hash(token)};
}
const validSession=(row,session)=>row?.sessions?.find(s=>s.id===session&&s.expires>Date.now());
const conflict=e=>e instanceof BlobPreconditionFailedError||/already exists/i.test(e?.message);

// No registrar la excepción del SDK. Puede contener la ruta privada del perfil.
class ProfileStoreError extends Error {}
function storeFailure(e){
  if(e instanceof BlobAccessError)return 'access';
  if(e instanceof BlobStoreSuspendedError)return 'suspended';
  if(e instanceof BlobServiceRateLimited)return 'rate-limit';
  if(e instanceof BlobError){
    const status=e.message.match(/Failed to fetch blob: ([45]\d\d)\b/)?.[1];
    if(status)return 'http-'+status;
    if(/No blob credentials|Invalid token/.test(e.message))return 'configuration';
    return 'blob';
  }
  if(e instanceof SyntaxError)return 'json';
  if(e instanceof TypeError)return 'transport';
  return 'unknown';
}
function profileStore(store){
  const call=op=>async(...args)=>{
    try{return await store[op](...args)}
    catch(e){
      if(conflict(e))throw e;
      throw new ProfileStoreError(op+' '+storeFailure(e));
    }
  };
  return {load:call('load'),write:call('write'),remove:call('remove')};
}
function unavailable(e){
  if(!(e instanceof ProfileStoreError))return false;
  console.error('profile-store '+e.message);
  return true;
}
async function startSession(store,id,row,etag){
  const token=secret();
  row.sessions=row.sessions.filter(s=>s.expires>Date.now()).slice(-4);
  row.sessions.push({id:hash(token),expires:Date.now()+life*1000});
  await store.write(id,row,etag);
  return id+'.'+token;
}

// El identificador de Google ocupa el mismo espacio que una cuenta creada
// con Google. Solo contiene una referencia. Las dos partes deben coincidir
// incluso si se elimina el perfil y se vuelve a registrar el mismo nombre.
async function resolveIdentity(store,id){
  const entry=await store.load(id);
  const ref=entry?.data;
  if(!ref?.linkedTo)return {id,entry};
  const owner=await store.load(ref.linkedTo);
  const link=owner?.data.googleLink;
  if(link?.id===id&&link.key===ref.key)return {id:ref.linkedTo,entry:owner};
  // Evitar usar o retirar la reserva entre las dos escrituras del vínculo.
  if(ref.until>Date.now()&&owner?.data.sessions.some(s=>s.googleFlow===ref.flow))throw Error();
  // Recuperar una reserva abandonada o un borrado interrumpido.
  await store.remove(id,entry.etag);
  return {id};
}
async function linkGoogle(store,auth,googleId,linkKey){
  if(!auth.id||!linkKey)throw Error();
  const owner=await store.load(auth.id);
  const session=validSession(owner?.data,auth.session);
  if(!session||session.googleFlow!==linkKey||owner.data.provider==='google')throw Error();
  if(owner.data.googleLink||(await resolveIdentity(store,googleId)).entry)return 'conflict';
  const key=secret();
  try{
    await store.write(googleId,{linkedTo:auth.id,key,flow:linkKey,until:Date.now()+600000});
  }catch(e){
    if(conflict(e))return 'conflict';
    if((await store.load(googleId))?.data.key!==key)throw e;
  }
  delete session.googleFlow;
  owner.data.googleLink={id:googleId,key};
  try{
    await store.write(auth.id,owner.data,owner.etag);
  }catch(e){
    // Ante un fallo de red, la escritura pudo haberse completado.
    const latest=await store.load(auth.id);
    if(latest?.data.googleLink?.key===key)return 'linked';
    const alias=await store.load(googleId);
    if(alias?.data.key===key)await store.remove(googleId,alias.etag);
    throw e;
  }
  return 'linked';
}
async function removeProfile(store,id,existing){
  const link=existing.data.googleLink;
  const alias=link&&await store.load(link.id);
  await store.remove(id,existing.etag);
  if(alias?.data.linkedTo===id&&alias.data.key===link.key){
    // El perfil ya se eliminó. Si falla la limpieza, resolveIdentity la reintenta.
    try{await store.remove(link.id,alias.etag)}catch{}
  }
}

export function identityCallback(store=privateStore,local=false,identity=identityService()){
  store=profileStore(store);
  return async (req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    const origin=(local?'http://':'https://')+req.headers.host;
    const popup=req.method==='POST';
    if(!popup&&req.method!=='GET'){res.statusCode=405;return res.end()}
    if(popup&&(req.headers.origin!==origin||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))){
      res.statusCode=403;return res.end();
    }
    const cookies=[identity.clear(local)];
    let result='error';
    try{
      const credential=popup?(await parse(req)).credential:null;
      if(popup&&typeof credential!=='string')throw Error();
      const {provider,action,subject,linkKey}=await identity.finish(req,origin,local,credential);
      // Espacio de nombres independiente de los usuarios con contraseña.
      const id=hash(provider+':'+subject);
      const auth=readSession(req,local);
      if(action==='link'){
        if(provider!=='google')throw Error();
        result=await linkGoogle(store,auth,id,linkKey);
      }else if(action==='delete'){
        const existing=await store.load(id);
        if(auth.id!==id||existing?.data.provider!==provider||!validSession(existing.data,auth.session))throw Error();
        await removeProfile(store,id,existing);
        cookies.push(sessionCookie(local,''));
        result='deleted';
      }else{
        const owner=await resolveIdentity(store,id);
        const row=owner.entry?.data||{provider,name:(provider==='apple'?'Apple':'Google')+' · '+id.slice(0,16),
          sessions:[],preferences:{},revision:0};
        cookies.push(sessionCookie(local,await startSession(store,owner.id,row,owner.entry?.etag)));
        result='ok';
      }
    }catch(e){
      // Los fallos del almacén son independientes de la verificación de identidad.
      if(unavailable(e))result='unavailable';
    }
    res.setHeader('Set-Cookie',cookies);
    if(popup){
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.statusCode=result==='error'?401:result==='conflict'?409:result==='unavailable'?503:200;
      return res.end(JSON.stringify({result}));
    }
    res.setHeader('Location','/#signin='+result);
    res.statusCode=303;res.end();
  };
}

export function profileHandler(store=privateStore,local=false,identity=identityService()){
  store=profileStore(store);
  return async (req,res)=>{
    const send=(status,data={})=>{res.statusCode=status;res.end(JSON.stringify(data))};
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options','nosniff');
    if(req.method!=='POST')return send(405);
    const origin=(local?'http://':'https://')+req.headers.host;
    if(req.headers.origin!==origin||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(403);
    let body;
    try{body=await parse(req)}catch{return send(400)}
    if(!body||typeof body!=='object')return send(400);
    const {action,name,password}=body;
    const setCookie=value=>res.setHeader('Set-Cookie',sessionCookie(local,value));
    try{
      if(action==='providers')return send(200,{providers:identity.providers(),googleRedirect:identity.googleRedirect()});
      if(action==='authorize'){
        const link=body.link===true;
        const flow=identity.begin(body.provider,origin,local,body.remove===true,link);
        if(!flow)return send(400);
        if(link){
          const auth=readSession(req,local);
          if(!auth.id)return send(401);
          const owner=await store.load(auth.id),row=owner?.data;
          const session=validSession(row,auth.session);
          if(!session||row.name!==name)return send(401);
          if(row.provider==='google'||row.googleLink)return send(409);
          if(row.provider==='apple'){
            // La sesión de Apple debe haberse iniciado en los últimos diez minutos.
            if(session.expires<Date.now()+(life-600)*1000)return send(401);
          }else{
            if(typeof password!=='string'||password.length<12||password.length>128)return send(401);
            if(throttle(auth.id,8))return send(429);
            if(!timingSafeEqual(await passwordHash(password,row.salt),Buffer.from(row.verifier,'hex')))return send(401);
          }
          session.googleFlow=flow.linkKey;
          await store.write(auth.id,row,owner.etag);
        }
        res.setHeader('Set-Cookie',flow.cookie);
        return send(200,flow.url?{url:flow.url}:{clientId:flow.clientId,nonce:flow.nonce});
      }
      if(action==='register'||action==='login'){
        if(typeof name!=='string'||!/^[a-z0-9_-]{3,32}$/i.test(name)||typeof password!=='string'||
           password.length<12||password.length>128)return send(400);
        const id=hash(name.toLowerCase());
        const ip=req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown';
        if(throttle('ip:'+ip,18)||throttle(id,8))return send(429);
        const existing=await store.load(id);
        const current=existing?.data;
        const salt=current?.salt||secret();
        const derived=await passwordHash(password,salt);
        if(action==='login'&&(!current||!timingSafeEqual(derived,Buffer.from(current.verifier,'hex'))))return send(401);
        if(action==='register'&&current)return send(409);
        const row=current||{name,salt,verifier:derived.toString('hex'),sessions:[],preferences:{},revision:0};
        setCookie(await startSession(store,id,row,existing?.etag));
        return send(200,view(row));
      }
      const {id,session}=readSession(req,local);
      if(!id)return send(401);
      const existing=await store.load(id),row=existing?.data;
      if(!validSession(row,session)){setCookie('');return send(401)}
      // La etiqueta solo asocia el trabajo pendiente de una pestaña con su
      // sesión. La autenticación sigue requiriendo la cookie HttpOnly.
      const batchKey=hash('orbit:'+session).slice(0,24);
      if(action==='orbit'){
        if(name!==row.name||body.batchKey!==undefined&&body.batchKey!==batchKey)return send(409);
        const batch=body.events??[body.event];
        if(!Array.isArray(batch)||!batch.length||batch.length>16)return send(400);
        if(batch.every(e=>row.orbitIds?.includes(e?.id)))return send(200,{orbit:row.orbit});
        if(!batch.every(e=>applyOrbit(row,e)))return send(400);
        if(Buffer.byteLength(JSON.stringify(row.orbit))>maxBytes)return send(413);
        await store.write(id,row,existing.etag);
        return send(200,{orbit:row.orbit});
      }
      if(action==='read'||['spotifyBegin','spotifyLink','spotifyToken','spotifyUnlink'].includes(action)){
        const config=spotifyConfig(row,origin,local);
        if(action==='read')return send(200,{...view(row),batchKey,orbitIds:row.orbitIds||[],
          ...(config?{spotifyPlayback:{linked:!!row.spotify,label:row.spotify?.label}}:{})});
        if(!config||body.batchKey!==batchKey||name!==row.name)return send(403);
        if(throttle('spotify:'+id,30))return send(429);
        const owner=validSession(row,session),before=row.spotify?.secret,flow=owner.spotifyFlow;
        // A preference or orbit write may race the OAuth round trip. Merge
        // only when the link and login session have not changed meanwhile.
        async function save(){
          try{await store.write(id,row,existing.etag)}
          catch(e){
            if(!conflict(e))throw e;
            const fresh=await store.load(id),data=fresh?.data;
            const active=validSession(data,session);
            if(!active||active.spotifyFlow?.state!==flow?.state||data.spotify?.secret!==before||
              !spotifyConfig(data,origin,local))throw e;
            if(action==='spotifyUnlink')for(const s of data.sessions)delete s.spotifyFlow;
            else if(owner.spotifyFlow)active.spotifyFlow=owner.spotifyFlow;
            else delete active.spotifyFlow;
            if(row.spotify)data.spotify=row.spotify;
            else delete data.spotify;
            await store.write(id,data,fresh.etag);
          }
        }
        return await spotifyAction({config,id,row,session:owner,body,save,send});
      }
      if(action==='logout'){
        row.sessions=row.sessions.filter(s=>s.id!==session);
        await store.write(id,row,existing.etag);
        setCookie('');return send(200);
      }
      if(action==='delete'){
        if(row.provider||typeof password!=='string'||password.length>128||throttle(id,8))return send(400);
        if(!timingSafeEqual(await passwordHash(password,row.salt),Buffer.from(row.verifier,'hex')))return send(401);
        await removeProfile(store,id,existing);
        setCookie('');return send(200);
      }
      if(action!=='update'||!body.changes||Array.isArray(body.changes)||typeof body.changes!=='object'||
         Object.keys(body.changes).some(k=>!permitted.has(k)))return send(400);
      if(body.revision!==row.revision||name!==row.name)return send(409);
      Object.assign(row.preferences,body.changes);
      if(Buffer.byteLength(JSON.stringify(row.preferences))>maxBytes-2048)return send(413);
      row.revision++;
      await store.write(id,row,existing.etag);
      return send(200,{revision:row.revision});
    }catch(e){
      if(conflict(e))return send(409);
      unavailable(e);
      return send(503);
    }
  };
}
