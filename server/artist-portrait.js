// El nombre, y cuando existe el ID de artista de iTunes, son los únicos
// datos variables. Nunca se aceptan direcciones de descarga del cliente.
import reports from '../src/data/stream-reports.json' with {type:'json'};

const normalize=s=>typeof s==='string'?s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").trim().replace(/\s+/g,' '):'';
const spotifyIds=new Map(Object.entries(reports).map(([name,row])=>[normalize(name),row.id]));
const cache=new Map();
const appleId=/^[1-9]\d{0,14}$/;
const appleImage=/^https:\/\/is\d+(?:-ssl)?\.mzstatic\.com\/image\/thumb\/(?:AMCArtistImages|Features|MusicSocial|ArtistImages)[\w.-]*\/[\w./%-]+\/[^/]+$/i;
const spotifyImage=/^https:\/\/i\.scdn\.co\/image\/[a-f0-9]{32,64}$/i;
const deezerImage=/^https:\/\/[\w-]+\.dzcdn\.net\/images\/artist\/(?!0{32})[a-f0-9]{32}\/[\w.-]+$/i;

async function get(url,end,html=false){
 const ms=Math.min(end-Date.now(),html?2300:1700);
 if(ms<100)throw Error();
 const response=await fetch(url,{redirect:html?'follow':'error',signal:AbortSignal.timeout(ms),
  headers:{Accept:html?'text/html':'application/json'}});
 if(!response.ok)throw Error();
 if(!html)return response.json();
 // Solo interesan las etiquetas públicas de cabecera.
 const decoder=new TextDecoder();
 let head='';
 for await(const chunk of response.body){
  head+=decoder.decode(chunk,{stream:true});
  if(head.includes('</head>')||head.length>512000)break;
 }
 return head.split('</head>')[0];
}
async function spotify(name,end){
 const id=spotifyIds.get(normalize(name));
 if(!id)return;
 const url='https://open.spotify.com/artist/'+id;
 const row=await get('https://open.spotify.com/oembed?'+new URLSearchParams({url}),end);
 if(normalize(row.title)===normalize(name)&&spotifyImage.test(row.thumbnail_url))
  return {source:'Spotify',image:row.thumbnail_url,url};
}
async function apple(name,id,end){
 if(!id){
  const query=new URLSearchParams({term:name,entity:'musicArtist',country:'us',limit:'5'});
  const data=await get('https://itunes.apple.com/search?'+query,end);
  const rows=data.results.filter(row=>normalize(row.artistName)===normalize(name));
  if(rows.length!==1||!appleId.test(rows[0].artistId))return;
  id=rows[0].artistId;
 }
 const url='https://music.apple.com/us/artist/'+id;
 const head=await get(url,end,true);
 const meta={};
 for(const [tag] of head.matchAll(/<meta\b[^>]*>/gi)){
  const key=tag.match(/\bproperty=["']og:(title|image)["']/i)?.[1];
  const value=tag.match(/\bcontent=(["'])(.*?)\1/i)?.[2];
  if(key&&value&&!meta[key])meta[key]=value.replace(/&amp;/g,'&').replace(/&#(?:39|x27);|&apos;/gi,"'").replace(/&quot;/g,'"');
 }
 const title=meta.title?.replace(/[\u200e\u200f]/g,'').replace(/\s+(?:on|[-–—])\s+Apple Music$/i,'');
 if(normalize(title)!==normalize(name)||!appleImage.test(meta.image))return;
 return {source:'Apple Music',image:meta.image.replace(/\/[^/]+$/,'/400x400bb.jpg'),url};
}
async function deezer(name,end){
 const query=new URLSearchParams({q:name,limit:'6'});
 const result=await get('https://api.deezer.com/search/artist?'+query,end);
 const matches=result.data.filter(row=>normalize(row.name)===normalize(name));
 if(matches.length!==1)return;
 const row=matches[0],image=row.picture_medium||row.picture_big;
 if(Number.isSafeInteger(row.id)&&row.id>0&&deezerImage.test(image))
  return {source:'Deezer',image,url:'https://www.deezer.com/artist/'+row.id};
}
async function lookup(name,id){
 const end=Date.now()+6100;
 const sources=[()=>spotify(name,end),()=>apple(name,id,end),()=>deezer(name,end)];
 if(!id)[sources[1],sources[2]]=[sources[2],sources[1]];
 for(const source of sources){
  try{const row=await source();if(row)return row}catch{}
 }
 return null;
}
export async function portraitResponse(params,req,res){
 const name=params.get('portrait')?.trim(),id=params.get('appleId');
 function send(status,data){
  res.statusCode=status;
  res.end(req.method==='HEAD'?undefined:JSON.stringify(data));
 }
 if(!name||name.length>140||!/[\p{L}\p{N}]/u.test(name)||/[\x00-\x1f\x7f\ufffd]/.test(name)||
    params.size!==(id===null?1:2)||(id!==null&&!appleId.test(id)))return send(400,{image:null});
 const key=JSON.stringify([normalize(name),id]);
 let entry=cache.get(key);
 if(!entry||entry.expires<Date.now()){
  if(cache.size>=512)cache.delete(cache.keys().next().value);
  entry={started:Date.now(),expires:Date.now()+10000,promise:lookup(name,id)};
  cache.set(key,entry);
 }
 const row=await entry.promise;
 const ttl=row?43200:900;
 entry.expires=Math.min(entry.expiresAt??=Date.now()+ttl*1000,Date.now()+ttl*1000);
 res.setHeader('Cache-Control','public, max-age='+(row?3600:300));
 res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage='+ttl);
 send(200,row||{image:null});
}
