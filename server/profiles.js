import {identityService} from './identity.js';
import {applyOrbit} from '../src/core/orbit.js';
import {randomBytes, createHash, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {get, put, del, BlobPreconditionFailedError} from '@vercel/blob';

const derive=promisify(scrypt);
const secret=()=>randomBytes(32).toString('hex');
const hash=s=>createHash('sha256').update(s).digest('hex');
const life=30*24*3600, maxBytes=512*1024;
const permitted=new Set(['theme','covers','language','weights','affinityPreset','affinityLanguage','mapDimension',
  'mapDrag','stillMap','youtubeAutoplay','youtubeVideos','saved','galaxies','lastMix','playlists','harmony']);
const path=id=>'profiles/v1/'+id+'.json';

// Un documento privado por cuenta. Cada escritura compara la revisión
// leída para que un inicio de sesión no borre cambios de otro dispositivo.
export const privateStore={
  async load(id){
    // Leer los bytes originales para obtener el ETag con el que se escribió
    // el perfil, incluso al crecer por encima del umbral de compresión.
    const row=await get(path(id),{access:'private',useCache:false,headers:{'Accept-Encoding':'identity'}});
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
const validSession=(row,session)=>row?.sessions.some(s=>s.id===session&&s.expires>Date.now());
async function startSession(store,id,row,etag){
  const token=secret();
  row.sessions=row.sessions.filter(s=>s.expires>Date.now()).slice(-4);
  row.sessions.push({id:hash(token),expires:Date.now()+life*1000});
  await store.write(id,row,etag);
  return id+'.'+token;
}

export function identityCallback(store=privateStore,local=false,identity=identityService()){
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
      const {provider,action,subject}=await identity.finish(req,origin,local,credential);
      // Espacio de nombres independiente de los usuarios con contraseña.
      const id=hash(provider+':'+subject);
      const existing=await store.load(id);
      if(action==='delete'){
        const auth=readSession(req,local);
        if(auth.id!==id||!validSession(existing?.data,auth.session))throw Error();
        await store.remove(id,existing.etag);
        cookies.push(sessionCookie(local,''));
        result='deleted';
      }else{
        const row=existing?.data||{provider,name:(provider==='apple'?'Apple':'Google')+' · '+id.slice(0,16),
          sessions:[],preferences:{},revision:0};
        cookies.push(sessionCookie(local,await startSession(store,id,row,existing?.etag)));
        result='ok';
      }
    }catch{} // Nunca reenviar códigos, tokens ni errores del proveedor.
    res.setHeader('Set-Cookie',cookies);
    if(popup){
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.statusCode=result==='error'?401:200;
      return res.end(JSON.stringify({result}));
    }
    res.setHeader('Location','/#signin='+result);
    res.statusCode=303;res.end();
  };
}

export function profileHandler(store=privateStore,local=false,identity=identityService()){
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
      if(action==='providers')return send(200,{providers:identity.providers()});
      if(action==='authorize'){
        const flow=identity.begin(body.provider,origin,local,body.remove===true);
        if(!flow)return send(400);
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
      if(action==='read')return send(200,{...view(row),batchKey,orbitIds:row.orbitIds||[]});
      if(action==='logout'){
        row.sessions=row.sessions.filter(s=>s.id!==session);
        await store.write(id,row,existing.etag);
        setCookie('');return send(200);
      }
      if(action==='delete'){
        if(row.provider||typeof password!=='string'||password.length>128||throttle(id,8))return send(400);
        if(!timingSafeEqual(await passwordHash(password,row.salt),Buffer.from(row.verifier,'hex')))return send(401);
        await store.remove(id,existing.etag);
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
      if(e instanceof BlobPreconditionFailedError||/already exists/i.test(e.message))return send(409);
      return send(503);
    }
  };
}
