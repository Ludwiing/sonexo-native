// Solo grabaciones con permiso de sincronización y de entrega al navegador.
// Las muestras de los servicios de reproducción no forman parte de este catálogo.
const base='https://incompetech.com/music/royalty-free/';
const artist='kevin macleod';
const normalize=s=>typeof s==='string'?s.normalize().trim().replace(/\s+/gu,' ').toLowerCase():'';
const valid=s=>typeof s==='string'&&s.length<=256&&!/[\x00-\x1f\x7f\ufffd]/.test(s);
const known=new Map([
 ['Monkeys Spinning Monkeys','e/e9/Monkeys_Spinning_Monkeys_%28ISRC_USUAN1400011%29.mp3'],
 ['Sneaky Snitch','1/1f/Sneaky_Snitch_%28ISRC_USUAN1100772%29.mp3'],
 ['Carefree','f/f5/Carefree_%28ISRC_USUAN1400037%29.mp3']
].map(([title,mirror])=>[normalize(title),{file:title+'.mp3',mirror}]));

function query(url){
 if(typeof url!=='string'||url.length>4096)return;
 const params=new URL(url,'https://sonexo.app').searchParams;
 for(const [k,v] of params){
  if(!['title','artist','album'].includes(k)||params.getAll(k).length!==1||!valid(v))return;
 }
 const title=normalize(params.get('title')),artist=normalize(params.get('artist'));
 if(title&&artist)return {artist,title,album:normalize(params.get('album'))};
}

// El administrador configura archivos de audio públicos ya autorizados.
// Ninguna URL ni parte de una ruta de descarga se toma de la consulta.
function configured(song){
 const json=process.env.SONEXO_STORY_CLIPS;
 if(!json)return;
 const rows=JSON.parse(json);
 if(!Array.isArray(rows))throw Error('config');
 const matches=rows.filter(row=>row&&normalize(row.artist)===song.artist&&normalize(row.title)===song.title&&
  (row.album===undefined||valid(row.album))&&normalize(row.album)===song.album);
 if(matches.length!==1)return;
 const url=new URL(matches[0].url);
 if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||
   !/^(?:(?:www\.)?sonexo\.app|[a-z0-9-]+\.public\.blob\.vercel-storage\.com)$/.test(url.hostname)||
   !/\.(mp3|m4a|wav|aac|ogg|opus)$/i.test(url.pathname))throw Error('source');
 return url.href;
}

async function read(url,limit,ms,prefix=false){
 const headers={'User-Agent':'Sonexo/1.0 (https://sonexo.app)'};
 if(prefix)headers.Range='bytes=0-'+(limit-1);
 const response=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(ms)});
 if(response.status!==200&&!(prefix&&response.status===206))throw Error('upstream');
 const chunks=[];
 let length=0;
 for await(const chunk of response.body){
  if(!prefix&&length+chunk.byteLength>limit)throw Error('size');
  const part=chunk.subarray(0,limit-length);
  chunks.push(part);
  length+=part.length;
  if(prefix&&length===limit)break;
 }
 if(!length)throw Error('empty');
 return Buffer.concat(chunks);
}

// Índice CC BY 4.0 de Kevin MacLeod, https://incompetech.com/agent-section/
// Compartir únicamente el índice. Una colisión de títulos es ambigua.
let catalog;
async function findTrack(title){
 if(known.has(title))return known.get(title);
 if(!catalog||catalog.until<Date.now()){
  const job=read(base+'pieces.json',4*1024*1024,3000).then(data=>{
   const parsed=JSON.parse(data);
   const pieces=parsed.pieces??parsed;
   const rows=Array.isArray(pieces)?pieces:Object.values(pieces);
   const files=new Map();
   for(const row of rows){
    const name=normalize(row?.title);
    if(!name||!valid(row.filename)||!row.filename.trim())continue;
    let file;
    try{file=decodeURIComponent(row.filename)}catch{continue}
    if(!valid(file)||!/^[^/\\?#]+\.mp3$/i.test(file))continue;
    files.set(name,files.has(name)?null:{file});
   }
   if(!files.size)throw Error('catalog');
   return files;
  });
  catalog={job,until:Date.now()+3600000};
  job.catch(()=>{if(catalog?.job===job)catalog.until=Date.now()+30000});
 }
 return (await catalog.job).get(title);
}

async function recording(song){
 if(song.artist!==artist){
  const url=configured(song);
  if(!url)return;
  const type={mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',aac:'audio/aac',ogg:'audio/ogg',opus:'audio/ogg'};
  return {data:await read(url,4*1024*1024,6000),type:type[new URL(url).pathname.split('.').pop().toLowerCase()]};
 }
 const track=await findTrack(song.title);
 if(!track)return;
 // Un prefijo de 1 MiB cubre 15 s incluso a 320 kbps. Web Audio selecciona
 // las muestras exactas y aplica los fundidos en la grabación.
 const load=async url=>{
  const audio=await read(url,1024*1024,3500,true);
  if(audio.toString('ascii',0,3)!=='ID3'&&!(audio[0]===255&&(audio[1]&224)===224))throw Error('mp3');
  return audio;
 };
 const data=await load(base+'mp3-royaltyfree/'+encodeURIComponent(track.file)).catch(error=>{
  if(!track.mirror)throw error;
  return load('https://upload.wikimedia.org/wikipedia/commons/'+track.mirror);
 });
 return {data,type:'audio/mpeg',credit:'incompetech'};
}

export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 function send(status,reason){
  res.statusCode=status;
  if(reason)res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(reason&&req.method!=='HEAD'?JSON.stringify({error:reason}):undefined);
 }
 if(req.method!=='GET'&&req.method!=='HEAD'){
  res.setHeader('Allow','GET, HEAD');
  return send(405,'method_not_allowed');
 }
 let song;
 try{song=query(req.url)}catch{}
 if(!song)return send(400,'invalid_request');
 let audio;
 try{audio=await recording(song)}catch{return send(502,'audio_unavailable')}
 if(!audio)return send(204);
 res.statusCode=200;
 res.setHeader('Content-Type',audio.type);
 if(audio.credit)res.setHeader('X-Sonexo-Credit',audio.credit);
 res.end(req.method==='HEAD'?undefined:audio.data);
}
