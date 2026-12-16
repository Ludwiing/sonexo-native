// Buzones independientes para el enlace y para el último estado cifrado
// cuando no hay canal directo. El servidor nunca recibe la clave de cifrado.
const ttl=180,frameTtl=30,maxBytes=20480,maxFrameBytes=48512;
const ciphertext=(value,frame)=>typeof value==='string'&&value.length>=40&&
 value.length<=(frame?48000:20000)&&/^[A-Za-z0-9_-]+$/.test(value);

async function parse(req){
 const size=Number(req.headers['content-length']||0);
 if(size>maxFrameBytes)throw Error();
 let json;
 if(req.body!=null){
  json=typeof req.body==='string'?req.body:JSON.stringify(req.body);
 }else{
  const parts=[];
  let bytes=0;
  for await(const chunk of req){
   if((bytes+=chunk.length)>maxFrameBytes)throw Error();
   parts.push(chunk);
  }
  json=Buffer.concat(parts).toString();
 }
 const bytes=Math.max(size,Buffer.byteLength(json));
 if(bytes>maxFrameBytes)throw Error();
 const body=JSON.parse(json);
 if(body?.action!=='frame'&&bytes>maxBytes)throw Error();
 return body;
}

// El servidor de desarrollo nunca escribe en el entorno de producción.
export function localSignals(){
 const rows=new Map();
 return {
  get:key=>rows.get(key),
  delete:key=>rows.delete(key),
  set(key,row,{ttl}){
   if(rows.size>=512&&!rows.has(key))throw Error();
   rows.set(key,row);
   setTimeout(()=>{if(rows.get(key)===row)rows.delete(key)},ttl*1000).unref();
  }
 };
}

export function withTvSignal(galaxy,cache,{local=false,now=Date.now}={}){
 const clients=new Map(),pending=new Set();
 return async (req,res)=>{
  const mode=req.query?.tv??new URL(req.url||'/', 'https://localhost').searchParams.get('tv');
  if(mode!=='1')return galaxy(req,res);
  function send(status,body={}){
   res.setHeader('Cache-Control','private, no-store');
   res.setHeader('Content-Type','application/json; charset=utf-8');
   res.statusCode=status;
   res.end(JSON.stringify(body));
  }
  if(req.method!=='POST')return send(405);
  const headers=req.headers,site=headers['sec-fetch-site'];
  if(!headers.host||headers.origin!==(local?'http://':'https://')+headers.host||
     site&&site!=='same-origin'||!/^application\/json(?:\s*;|$)/i.test(headers['content-type']||''))return send(403);
  const ip=headers['x-real-ip']||req.socket?.remoteAddress||'local';
  const time=now();
  let client=clients.get(ip);
  if(!client||client.until<=time){
   if(clients.size>=2048)for(const [id,c] of clients)if(c.until<=time)clients.delete(id);
   if(clients.size>=2048)return send(429);
   client={calls:0,writes:0,frames:0,until:time+60000};
   clients.set(ip,client);
  }
  if(++client.calls>240)return send(429);
  let body;
  try{body=await parse(req)}catch{return send(400)}
  if(typeof body?.key!=='string'||!/^[a-f0-9]{64}$/.test(body.key))return send(400);
  const {action,data}=body;
  const frame=['frame','poll','clear'].includes(action);
  const write=action==='put'||action==='frame';
  if(!frame&&!['put','read','remove'].includes(action)||Object.keys(body).length!==(write?3:2)||
      write&&!ciphertext(data,frame))return send(400);
  const key=frame?'frame:'+body.key:body.key;
  try{
   if(action==='frame'){
    if(++client.frames>48)return send(429);
    await cache.set(key,{expires:now()+frameTtl*1000,data},{ttl:frameTtl,name:'sonexo-tv-frame'});
    return send(200);
   }
   if(action==='remove'||action==='clear'){
    await cache.delete(key);
    return send(200);
   }
   if(action==='put'&&++client.writes>24)return send(429);
   const row=await cache.get(key);
   // Comprobar también la fecha del servidor si la caché devuelve una entrada vencida.
   const fresh=row?.expires>now()&&ciphertext(row.data,frame);
   if(action==='read'||action==='poll')return send(200,{data:fresh?row.data:null});
   if(fresh||pending.has(key))return send(409);
   // La caché no ofrece inserción condicional entre instancias.
   pending.add(key);
   try{
    await cache.set(key,{expires:now()+ttl*1000,data},{ttl,name:'sonexo-tv'});
   }finally{pending.delete(key)}
   return send(200);
  }catch{return send(503)}
 };
}
