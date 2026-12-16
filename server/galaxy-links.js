// Mapas públicos inmutables. El esquema excluye perfil, título privado y ajustes.
import {readFileSync} from 'node:fs';
import {galaxyPage} from './galaxy-page.js';
import {galaxyLayout} from '../src/features/library/galaxy-layout.js';
import {createHash} from 'node:crypto';
import {put} from '@vercel/blob';
import {readPrivateJson} from './private-json.js';
const validId=/^g[A-Za-z0-9_-]{12}$/;
const criteria=new Set(['style','genre','tempo','lyrics','era','chords','progression','structure']);
const text=(x,n)=>typeof x==='string'&&x.length<=n&&!/[\x00-\x1f]/.test(x);
const track=t=>Array.isArray(t)&&text(t[0],120)&&text(t[1],200)&&!!t[1].trim()&&
 (t.length===2||t.length===8&&text(t[2],160)&&!!t[2].trim()&&text(t[3],180)&&
 Number.isInteger(t[4])&&t[4]>=0&&t[4]<=2200&&text(t[5],320)&&
 (!t[5]||/^is\d+[-a-z]*\.mzstatic\.com\/image\/thumb\/[\w./%-]+$/.test(t[5])&&!t[5].includes('..'))&&
 Number.isSafeInteger(t[6])&&t[6]>=0&&Array.isArray(t[7])&&t[7].length<=4&&t[7].every(g=>text(g,60)));
export function validMap(data){
 return Array.isArray(data)&&data.length===2&&track(data[0])&&Array.isArray(data[1])&&data[1].length<=8&&
  data[1].every(e=>Array.isArray(e)&&e.length===6&&track(e[0])&&Number.isInteger(e[1])&&e[1]>=0&&e[1]<=24000&&
   [e[2],e[3],e[5]].every(v=>typeof v==='boolean')&&Array.isArray(e[4])&&e[4].length<=8&&e[4].every(k=>criteria.has(k)));
}
const codeOf=json=>'g'+createHash('sha256').update(json).digest('base64url').slice(0,12);
const path=code=>'public-galaxies/v1/'+code+'.json';
const store={
 async load(code){
  const obj=await readPrivateJson(path(code));
  if(!obj)return null;
  if(obj.statusCode!==200)throw Error();
  return new Response(obj.stream).text();
 },
 async create(code,json){
  await put(path(code),json,{access:'private',contentType:'application/json',addRandomSuffix:false,allowOverwrite:false});
 }
};
async function parse(req){
 const max=24576;
 if(+req.headers['content-length']>max)throw Error();
 if(req.body!=null){
  const data=typeof req.body==='string'?JSON.parse(req.body):req.body;
  if(Buffer.byteLength(JSON.stringify(data))>max)throw Error();
  return data;
 }
 let length=0;
 const chunks=[];
 for await(const chunk of req){
  if((length+=chunk.length)>max)throw Error();
  chunks.push(chunk);
 }
 return JSON.parse(Buffer.concat(chunks).toString());
}
// Original array-only links are immutable. New cards add only bounded geometry.
function selection(value){
 if(validMap(value))return {data:value};
 if(!value||Object.keys(value).length!==2||!validMap(value.data))return;
 const {data,card}=value;
 if(!card||Object.keys(card).length!==3||!['#fa2848','#44d9ff','#1ed760'].includes(card.color)||
    !Number.isInteger(card.lead)||card.lead<0||card.lead>data[1].length||
    !Array.isArray(card.points)||galaxyLayout(data,card).points!==card.points||
    card.points[0][0]!==120||card.points[0][1]!==76)return;
 return {data,card};
}
const template=()=>readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
export function galaxyHandler(db=store,html=template){
 const writers=new Map();
 return async (req,res)=>{
  const send=(status,body={})=>{
   res.setHeader('Content-Type','application/json; charset=utf-8');
   res.setHeader('Cache-Control',req.method==='GET'&&status===200?'public, max-age=86400, immutable':'no-store');
   res.statusCode=status;res.end(JSON.stringify(body));
  };
  try{
   if(req.method==='GET'||req.method==='HEAD'){
    const query=req.query??Object.fromEntries(new URL(req.url,'https://localhost').searchParams);
    const id=query.page??query.image??query.id;
    if(typeof id!=='string'||!validId.test(id))return send(400);
    let map;
    try{
     const json=await db.load(id);
     map=json&&codeOf(json)===id&&selection(JSON.parse(json));
    }catch(error){
     if(query.page==null)throw error;
    }
    if(query.page!=null){
     // Keep the app's own retry and localized error when storage is unavailable.
     const page=map?galaxyPage(html(),id,map.data):html();
     res.setHeader('Content-Type','text/html; charset=utf-8');
     res.setHeader('Cache-Control',map?'public, max-age=0, must-revalidate':'no-store');
     if(map)res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=3600');
     res.statusCode=200;
     return res.end(req.method==='HEAD'?undefined:page);
    }
    if(!map)return send(404);
    const {data,card}=map;
    if(query.image!=null){
     const {galaxyImage}=await import('./galaxy-image.js');
     const {jpeg,complete}=await galaxyImage(data,card);
     res.setHeader('Content-Type','image/jpeg');
     res.setHeader('Content-Length',jpeg.length);
     res.setHeader('Cache-Control',complete?'public, max-age=86400, s-maxage=604800':'public, max-age=300, s-maxage=900');
     res.statusCode=200;
     return res.end(req.method==='HEAD'?undefined:jpeg);
    }
    return send(200,{data});
   }
   if(req.method!=='POST')return send(405);
   if(req.headers['sec-fetch-site']==='cross-site'||!/^application\/json\b/i.test(req.headers['content-type']||''))return send(403);
   const sender=req.headers['x-real-ip']||req.socket?.remoteAddress||'local';
   const minute=Math.floor(Date.now()/60000);
   const record=writers.get(sender);
   if(record?.minute===minute&&record.count>=24)return send(429);
   if(writers.size>2048)writers.clear();
   writers.set(sender,{minute,count:record?.minute===minute?record.count+1:1});
   let data;
   try{data=await parse(req)}catch{return send(400)}
   if(!selection(data))return send(400);
   const json=JSON.stringify(data),id=codeOf(json);
   const existing=await db.load(id);
   if(existing&&existing!==json)return send(409);
   if(!existing){
    try{await db.create(id,json)}catch{if(await db.load(id)!==json)return send(503)}
   }
   return send(200,{id});
  }catch{return send(503)}
 };
}
